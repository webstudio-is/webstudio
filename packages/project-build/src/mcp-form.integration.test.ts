import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { expect, test } from "vitest";
import {
  encodeDataSourceVariable,
  resolveEmailResourceSettings,
  resolveVisitorConfirmationCopy,
} from "@webstudio-is/sdk";
import { runtimeOperationContracts } from "./contracts/builder-runtime";
import { createProjectSessionMcpServer, type PublicMcpOperation } from "./mcp";
import {
  createProjectSession,
  type ProjectSessionPersistedSnapshot,
  type ProjectSessionRemoteSnapshot,
} from "./project-session";
import {
  applyBuilderPatchTransactions,
  createBuilderStateFromSnapshot,
  type BuilderStateSnapshot,
} from "./state";
import {
  executeBuilderRuntimeOperation,
  type BuilderRuntimeMutation,
} from "./runtime";

const operationCommands = new Set([
  "insert-component",
  "insert-fragment",
  "list-instances",
  "inspect-instance",
  "list-resources",
  "list-variables",
  "create-resource",
  "update-resource",
  "update-props",
  "update-text",
  "set-text-content",
  "bind-props",
  "update-styles",
  "get-project-settings",
  "update-project-settings",
]);
const operations: PublicMcpOperation[] = runtimeOperationContracts
  .filter(({ command }) => operationCommands.has(command))
  .map((contract) => ({
    command: contract.command,
    id: contract.id,
    method: contract.kind === "mutation" ? "mutation" : "query",
    permit: contract.permit ?? "view",
    description: contract.command,
    inputSchema: contract.inputSchema,
    outputSchema: contract.outputSchema,
    localCapable: true,
    serverOnly: false,
    readNamespaces: contract.readNamespaces,
    writeNamespaces: contract.writeNamespaces,
    invalidatesNamespaces: contract.invalidatesNamespaces,
    retryOnConflict: contract.retryOnConflict,
    requiresConfirm: contract.requiresConfirm,
  }));

const fixtureBuild = {
  pages: {
    homePageId: "page-home",
    rootFolderId: "folder-root",
    meta: {},
    compiler: {},
    pages: new Map([
      [
        "page-home",
        {
          id: "page-home",
          name: "Home",
          title: "Home",
          path: "",
          rootInstanceId: "instance-root",
          meta: {},
        },
      ],
    ]),
    folders: new Map([
      [
        "folder-root",
        {
          id: "folder-root",
          name: "Root",
          slug: "",
          children: ["page-home"],
        },
      ],
    ]),
  },
  instances: [
    [
      "instance-root",
      {
        type: "instance" as const,
        id: "instance-root",
        component: "Body",
        children: [],
      },
    ],
  ],
  props: [],
  styles: [],
  styleSources: [],
  styleSourceSelections: [],
  dataSources: [],
  resources: [],
  assets: [],
  breakpoints: [],
  projectSettings: { meta: {}, compiler: {} },
} satisfies BuilderStateSnapshot;

test("discovers, commits, and reads back the new Form through MCP", async () => {
  let remote: ProjectSessionRemoteSnapshot = {
    projectId: "mcp-form-fixture",
    buildId: "fixture-build",
    version: 1,
    state: createBuilderStateFromSnapshot(fixtureBuild),
  };
  let stored: ProjectSessionPersistedSnapshot | undefined;
  let revision = 0;
  let commits = 0;
  let nextId = 0;
  const session = createProjectSession({
    projectId: remote.projectId,
    compatibilityVersion: "mcp-form-fixture-v1",
    runtimeContext: { createId: () => `form-fixture-${nextId++}` },
    storage: {
      load: async () => stored,
      save: async (snapshot, options) => {
        expect(options.expectedRevision).toBe(stored?.revision);
        stored = { ...snapshot, revision: `revision-${++revision}` };
        return { revision: stored.revision };
      },
      clear: async () => {
        stored = undefined;
      },
    },
    transport: {
      fetchNamespaces: async () => remote,
      commitPatch: async ({ baseVersion, transactions }) => {
        expect(baseVersion).toBe(remote.version);
        remote = {
          ...remote,
          version: remote.version + 1,
          state: applyBuilderPatchTransactions(remote.state, transactions)
            .state,
        };
        commits++;
        return { version: remote.version };
      },
      commitRestorePoint: async () => {
        throw new Error("Restore point commits are not part of this fixture");
      },
      getPermissions: async () => ({
        canView: true,
        canEdit: true,
        canBuild: true,
        canAdmin: false,
        canUseApi: true,
      }),
      getCompatibility: async () => ({
        sessionVersion: "mcp-form-fixture-v1",
        runtimeContractVersion: "test-runtime-contracts",
        projectSchemaVersion: "test-project-schema",
        apiCompatibilityVersion: "test-api",
      }),
      executeServerOperation: async <Result>({
        operationId,
        input,
      }: {
        operationId: string;
        input: unknown;
      }): Promise<Result> => {
        const mutation =
          await executeBuilderRuntimeOperation<BuilderRuntimeMutation>({
            id: operationId,
            state: remote.state,
            input,
            context: {
              createId: () => `server-form-fixture-${nextId++}`,
              projectId: remote.projectId,
              projectVersion: remote.version,
            },
          });
        expect(mutation.kind).toBe("mutation");
        remote = {
          ...remote,
          version: remote.version + 1,
          state: applyBuilderPatchTransactions(remote.state, [
            {
              id: `form-transaction-${nextId++}`,
              payload: mutation.payload,
            },
          ]).state,
        };
        commits++;
        return mutation.result as Result;
      },
    },
  });
  const server = await createProjectSessionMcpServer({
    operations,
    createProjectSession: () => session,
    executeOperation: async ({ command, input, dryRun }) => {
      const operation = operations.find(
        (operation) => operation.command === command
      );
      if (operation === undefined) {
        throw new Error(`Unexpected operation: ${command}`);
      }
      const runtimeOperation = runtimeOperationContracts.find(
        ({ id }) => id === operation.id
      );
      if (runtimeOperation === undefined) {
        throw new Error(`Unexpected runtime operation: ${command}`);
      }
      const scopedInput = { ...(input as object), projectId: remote.projectId };
      const result =
        operation.method === "mutation"
          ? await session.mutate(runtimeOperation.id, scopedInput, {
              permit: operation.permit,
              dryRun,
            })
          : await session.read(runtimeOperation.id, scopedInput, {
              permit: operation.permit,
            });
      const failure = result.diagnostics.find(({ level }) => level === "error");
      if (failure) {
        throw Object.assign(new Error(failure.message), {
          code: failure.code,
          issues: failure.issues,
        });
      }
      return result;
    },
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "form-e2e-test", version: "1.0.0" });
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    expect(
      result.isError,
      `${name}: ${JSON.stringify(result.structuredContent)}`
    ).not.toBe(true);
    const payload = result.structuredContent as {
      ok: boolean;
      data: Record<string, unknown>;
      meta?: {
        session?: { committed?: boolean };
        recipe?: { tool: string; input: Record<string, unknown> };
      };
    };
    expect(payload.ok, name).toBe(true);
    return payload;
  };

  try {
    const tools = await client.listTools();
    expect(tools.tools.map(({ name }) => name)).toEqual(
      expect.arrayContaining([
        "components.search",
        "templates.get",
        "insert-component",
        "list-instances",
        "inspect-instance",
        "update-props",
        "list-resources",
        "list-variables",
        "create-resource",
        "update-resource",
        "get-project-settings",
        "update-project-settings",
      ])
    );
    expect(
      tools.tools.find(({ name }) => name === "list-instances")?.inputSchema
        .properties
    ).toMatchObject({
      rootInstanceId: { type: "string" },
      limit: { maximum: 200 },
      cursor: { type: "string" },
    });
    expect(
      tools.tools.find(({ name }) => name === "inspect-instance")?.inputSchema
        .properties
    ).toMatchObject({
      include: {
        type: "array",
        items: {
          enum: expect.arrayContaining([
            "children",
            "bindings",
            "sources",
            "ancestors",
          ]),
        },
      },
    });
    expect(
      tools.tools.find(({ name }) => name === "update-text")?.inputSchema
        .properties
    ).toMatchObject({
      mode: { enum: ["text", "expression"] },
      expressionBindingMode: { enum: ["read", "readwrite"] },
    });
    const clearAction = {
      instanceId: "form-id",
      name: "action",
      type: "json",
      value: [],
    };
    const details = await call("meta.get-more-tools", {
      tools: ["update-props"],
    });
    expect(details.data.tools).toMatchObject([
      {
        mcpExamples: expect.arrayContaining([
          {
            updates: [
              {
                instanceId: expect.any(String),
                name: "action",
                type: "json",
                value: [{ dataSourceId: expect.any(String) }],
              },
            ],
          },
          { updates: [clearAction] },
        ]),
      },
    ]);
    const discovered = await call("components.search", {
      brief: "Form (Beta)",
    });
    const component = (
      discovered.data.components as Array<{
        component: string;
        template?: string;
      }>
    ).find(({ template }) => template === "template:form");
    expect(component?.component).toBe("form");
    const inspectTemplate = discovered.data.inspectTemplate as {
      tool: string;
      input: { template: string };
    };
    expect(inspectTemplate).toEqual({
      tool: "templates.get",
      input: { template: component?.template },
    });
    const template = await call(inspectTemplate.tool, inspectTemplate.input);
    expect(template.data).toMatchObject({
      found: true,
      name: "template:form",
      meta: { component: "form" },
    });
    for (const input of [
      { component: "form" },
      { name: component?.template },
    ]) {
      expect((await call("templates.get", input)).data.name).toBe(
        template.data.name
      );
    }
    const inserted = await call("insert-component", {
      parentInstanceId: "instance-root",
      component: "form",
    });
    expect(inserted.meta?.session?.committed).toBe(true);
    expect(commits).toBe(1);
    expect(remote.version).toBe(2);

    await call("refresh");
    const instances = await call("list-instances", { pagePath: "/" });
    const resources = await call("list-resources", { limit: 50 });
    const variables = await call("list-variables", { limit: 50 });
    const form = (
      instances.data.instances as Array<{ id: string; component: string }>
    ).find(({ component }) => component === "ResourceForm");
    expect(form).toBeDefined();
    const formInspection = await call("inspect-instance", {
      instanceId: form?.id,
      include: ["props"],
    });
    const action = (
      formInspection.data.props as Array<{
        name: string;
        type: string;
        value: unknown;
      }>
    ).find(({ name }) => name === "action");
    expect(action).toMatchObject({ type: "json" });
    const resourceList = resources.data.resources as Array<{
      id: string;
      name: string;
      dataSourceId: string;
      scopeInstanceId: string;
    }>;
    const projectResource = resourceList.find(
      ({ name }) => name === "Email to owner"
    );
    const visitorResource = resourceList.find(
      ({ name }) => name === "Email to visitor"
    );
    expect(projectResource).toMatchObject({ scopeInstanceId: form?.id });
    expect(visitorResource).toMatchObject({ scopeInstanceId: form?.id });
    expect(action?.value).toEqual([
      { dataSourceId: projectResource?.dataSourceId },
      { dataSourceId: visitorResource?.dataSourceId },
    ]);
    const formVariables = variables.data.variables as Array<{
      id: string;
      name: string;
      scopeInstanceId: string;
    }>;
    const formState = formVariables.find(({ name }) => name === "formState");
    const progress = formVariables.find(({ name }) => name === "formProgress");
    const results = formVariables.find(({ name }) => name === "results");
    const errors = formVariables.find(({ name }) => name === "errors");
    expect([formState, progress, results, errors]).toEqual([
      expect.objectContaining({ scopeInstanceId: form?.id }),
      expect.objectContaining({ scopeInstanceId: form?.id }),
      expect.objectContaining({ scopeInstanceId: form?.id }),
      expect.objectContaining({ scopeInstanceId: form?.id }),
    ]);
    expect(formInspection.data.props).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "onStateChange",
          type: "action",
          value: [
            expect.objectContaining({
              type: "execute",
              args: ["state"],
              code: `${encodeDataSourceVariable(formState?.id ?? "")} = state`,
            }),
          ],
        }),
        expect.objectContaining({
          name: "onProgressChange",
          type: "action",
          value: [
            expect.objectContaining({
              type: "execute",
              args: ["value"],
              code: `${encodeDataSourceVariable(progress?.id ?? "")} = value`,
            }),
          ],
        }),
        expect.objectContaining({
          name: "onResultChange",
          type: "action",
          value: [
            expect.objectContaining({
              type: "execute",
              args: ["result"],
              code: expect.stringContaining(
                `${encodeDataSourceVariable(results?.id ?? "")} = result.results`
              ),
            }),
          ],
        }),
      ])
    );
    const resultCallback = (
      formInspection.data.props as Array<{
        name: string;
        value: Array<{ code?: string }>;
      }>
    ).find(({ name }) => name === "onResultChange");
    expect(resultCallback?.value[0]?.code).toContain(
      `${encodeDataSourceVariable(errors?.id ?? "")} = result.errors`
    );
    expect(
      remote.state.resources?.get(projectResource?.id ?? "")
    ).toMatchObject({
      control: "email",
      method: "post",
      email: { recipientMode: "project" },
    });
    const visitorEmail = remote.state.resources?.get(
      visitorResource?.id ?? ""
    )?.email;
    expect(visitorEmail?.confirmationBody).toBe("default");
    expect(
      remote.state.resources?.get(visitorResource?.id ?? "")
    ).toMatchObject({
      control: "email",
      method: "post",
      email: {
        recipientMode: "visitor",
        visitorEmailField: "email",
        subject: expect.any(String),
        body: expect.any(String),
      },
    });

    const updated = await call("update-resource", {
      resourceId: visitorResource?.id,
      values: {
        name: "Visitor confirmation",
        email: {
          subject: JSON.stringify("Thanks for your message"),
        },
      },
    });
    expect(updated.meta?.session?.committed).toBe(true);
    expect(commits).toBe(2);
    expect(remote.version).toBe(3);
    await call("refresh");
    const committedResources = await call("list-resources", { limit: 50 });
    expect(committedResources.data.resources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: visitorResource?.id,
          name: "Visitor confirmation",
          dataSourceId: visitorResource?.dataSourceId,
        }),
      ])
    );
    expect(
      remote.state.resources?.get(visitorResource?.id ?? "")
    ).toMatchObject({
      email: {
        recipientMode: "visitor",
        visitorEmailField: "email",
        subject: JSON.stringify("Thanks for your message"),
        body: visitorEmail?.body,
        includeAttachments: false,
      },
    });
    expect(
      remote.state.resources?.get(visitorResource?.id ?? "")?.email
        ?.confirmationBody
    ).toBe("default");
    const bodyUpdate = await call("update-resource", {
      resourceId: visitorResource?.id,
      values: { email: { body: '"Custom visitor confirmation"' } },
    });
    expect(bodyUpdate.meta?.session?.committed).toBe(true);
    const savedVisitorEmail = remote.state.resources?.get(
      visitorResource?.id ?? ""
    )?.email;
    expect(savedVisitorEmail).toMatchObject({
      recipientMode: "visitor",
      visitorEmailField: "email",
      subject: JSON.stringify("Thanks for your message"),
      body: '"Custom visitor confirmation"',
      includeAttachments: false,
    });
    expect(savedVisitorEmail).not.toHaveProperty("confirmationBody");
    const resolvedVisitorEmail = resolveEmailResourceSettings({
      settings: savedVisitorEmail,
    });
    expect(
      resolveVisitorConfirmationCopy({
        subject: "Thanks for your message",
        body: JSON.parse(resolvedVisitorEmail.body),
        fromName: resolvedVisitorEmail.fromName,
        confirmationBody: resolvedVisitorEmail.confirmationBody,
      }).body
    ).toBe("Custom visitor confirmation");
    const emptyBodyUpdate = await call("update-resource", {
      resourceId: visitorResource?.id,
      values: { email: { body: '""' } },
    });
    expect(emptyBodyUpdate.meta?.session?.committed).toBe(true);
    const emptyBodyEmail = remote.state.resources?.get(
      visitorResource?.id ?? ""
    )?.email;
    expect(emptyBodyEmail).toMatchObject({
      recipientMode: "visitor",
      visitorEmailField: "email",
      body: '""',
      includeAttachments: false,
    });
    expect(emptyBodyEmail).not.toHaveProperty("confirmationBody");
    const resolvedEmptyBodyEmail = resolveEmailResourceSettings({
      settings: emptyBodyEmail,
    });
    expect(
      resolveVisitorConfirmationCopy({
        subject: "Thanks for your message",
        body: JSON.parse(resolvedEmptyBodyEmail.body),
        fromName: resolvedEmptyBodyEmail.fromName,
        confirmationBody: resolvedEmptyBodyEmail.confirmationBody,
      }).body
    ).toBe("");
    expect(
      remote.state.resources?.get(projectResource?.id ?? "")
    ).toMatchObject({
      email: { recipientMode: "project" },
    });

    for (const type of ["resource", "parameter"] as const) {
      const invalid = await client.callTool({
        name: "update-props",
        arguments: {
          updates: [
            { instanceId: form?.id, name: "action", type, value: "source" },
          ],
        },
      });
      expect(invalid.isError).toBe(true);
      expect(JSON.stringify(invalid)).toContain("form_action_json_array");
      expect(JSON.stringify(invalid)).toContain("dataSourceId");
      expect(commits).toBe(4);
    }
    const invalidBinding = await client.callTool({
      name: "bind-props",
      arguments: {
        bindings: [
          {
            instanceId: form?.id,
            name: "action",
            binding: { type: "resource", value: "source" },
          },
        ],
      },
    });
    expect(invalidBinding.isError).toBe(true);
    expect(commits).toBe(4);
    const malformedAction = await client.callTool({
      name: "update-props",
      arguments: {
        updates: [
          {
            instanceId: form?.id,
            name: "action",
            type: "json",
            value: ["source"],
          },
        ],
      },
    });
    expect(malformedAction.isError).toBe(true);
    expect(commits).toBe(4);
    const actionUpdate = await call("update-props", {
      updates: [
        {
          instanceId: form?.id,
          name: "action",
          type: "json",
          value: [
            { dataSourceId: visitorResource?.dataSourceId },
            { dataSourceId: projectResource?.dataSourceId },
          ],
        },
      ],
    });
    expect(actionUpdate.meta?.session?.committed).toBe(true);
    expect(commits).toBe(5);
    expect(remote.version).toBe(6);
    await call("refresh");
    const committedForm = await call("inspect-instance", {
      instanceId: form?.id,
      include: ["props"],
    });
    expect(committedForm.data.props).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "action",
          type: "json",
          value: [
            { dataSourceId: visitorResource?.dataSourceId },
            { dataSourceId: projectResource?.dataSourceId },
          ],
        }),
      ])
    );

    const formData = (
      formInspection.data.props as Array<{ name: string; value: unknown }>
    ).find(({ name }) => name === "formData");
    const formDataExpression = encodeDataSourceVariable(
      String(formData?.value)
    );
    const http = await call("create-resource", {
      resource: {
        name: "HTTP submission",
        method: "post",
        url: "https://example.com/submit",
        headers: [],
      },
      scopeInstanceId: form?.id,
      dataSourceName: "HTTP submission",
      exposeAsDataSource: true,
    });
    const httpResourceId = http.data.resourceId as string;
    const httpDataSourceId = http.data.dataSourceId as string;
    expect(http.meta?.session?.committed).toBe(true);
    await call("update-resource", {
      resourceId: httpResourceId,
      scopeInstanceId: form?.id,
      exposeAsDataSource: true,
      values: {
        method: "put",
        headers: [
          { name: "X-Form-Subject", value: `${formDataExpression}.subject` },
        ],
        searchParams: [
          { name: "source", value: { type: "literal", value: "contact" } },
        ],
        body: `{ subject: ${formDataExpression}.subject }`,
        bodyFormat: "json",
      },
    });
    await call("refresh");
    const scopedResources = await call("list-resources", {
      scopeInstanceId: form?.id,
      limit: 50,
    });
    expect(scopedResources.data.resources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: httpResourceId,
          dataSourceId: httpDataSourceId,
          name: "HTTP submission",
          method: "put",
          scopeInstanceId: form?.id,
        }),
      ])
    );
    expect(remote.state.resources?.get(httpResourceId)).toMatchObject({
      method: "put",
      headers: [
        { name: "X-Form-Subject", value: `${formDataExpression}.subject` },
      ],
      searchParams: [{ name: "source", value: JSON.stringify("contact") }],
      body: `{ subject: ${formDataExpression}.subject }`,
      bodyFormat: "json",
    });

    await call("update-project-settings", {
      meta: {
        contactEmail: "team@example.com",
        emailSender: "Site <sender@example.com>",
      },
    });
    await call("refresh");
    const settings = await call("get-project-settings");
    expect(settings.data.meta).toMatchObject({
      contactEmail: "team@example.com",
      emailSender: "Site <sender@example.com>",
    });
    await call("update-resource", {
      resourceId: projectResource?.id,
      values: {
        email: {
          recipientMode: "custom",
          recipients: "forms@example.com",
          subject: JSON.stringify("Custom notification"),
        },
      },
    });
    expect(
      remote.state.resources?.get(projectResource?.id ?? "")
    ).toMatchObject({
      email: { recipientMode: "custom", recipients: "forms@example.com" },
    });
    await call("update-resource", {
      resourceId: projectResource?.id,
      values: { email: { recipientMode: "project" } },
    });
    expect(
      remote.state.resources?.get(projectResource?.id ?? "")
    ).toMatchObject({
      email: { recipientMode: "project" },
    });

    const extraActions: Array<{ dataSourceId: string }> = [];
    for (let index = 0; index < 7; index++) {
      const created = await call("create-resource", {
        resource: {
          name: `Additional action ${index + 1}`,
          method: "post",
          url: "https://example.com/submit",
          headers: [],
        },
        scopeInstanceId: form?.id,
        exposeAsDataSource: true,
      });
      extraActions.push({
        dataSourceId: created.data.dataSourceId as string,
      });
    }
    const tenActions = [
      { dataSourceId: projectResource?.dataSourceId },
      { dataSourceId: visitorResource?.dataSourceId },
      { dataSourceId: httpDataSourceId },
      ...extraActions,
    ];
    expect(tenActions).toHaveLength(10);
    await call("update-props", {
      updates: [
        {
          instanceId: form?.id,
          name: "action",
          type: "json",
          value: tenActions,
        },
      ],
    });
    await call("refresh");
    const tenActionForm = await call("inspect-instance", {
      instanceId: form?.id,
    });
    expect(tenActionForm.data.props).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "action", value: tenActions }),
      ])
    );
    const commitsBeforeRejection = commits;
    const elevenActionUpdate = await client.callTool({
      name: "update-props",
      arguments: {
        updates: [
          {
            instanceId: form?.id,
            name: "action",
            type: "json",
            value: [...tenActions, { dataSourceId: "one-too-many" }],
          },
        ],
      },
    });
    expect(elevenActionUpdate.isError).toBe(true);
    expect(JSON.stringify(elevenActionUpdate)).toContain(
      "Select no more than 10 Resource actions"
    );
    expect(commits).toBe(commitsBeforeRejection);
    const remainingActions = [
      { dataSourceId: httpDataSourceId },
      { dataSourceId: projectResource?.dataSourceId },
    ];
    await call("update-props", {
      updates: [
        {
          instanceId: form?.id,
          name: "action",
          type: "json",
          value: remainingActions,
        },
      ],
    });
    await call("refresh");
    const finalForm = await call("inspect-instance", { instanceId: form?.id });
    expect(finalForm.data.props).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "action", value: remainingActions }),
      ])
    );

    await call("update-props", {
      updates: [{ ...clearAction, instanceId: form?.id }],
    });
    await call("refresh");
    const cleared = await call("inspect-instance", { instanceId: form?.id });
    expect(cleared.data.props).toContainEqual(
      expect.objectContaining({ name: "action", type: "json", value: [] })
    );

    const statusInstances = await call("list-instances", { pagePath: "/" });
    const status = (
      statusInstances.data.instances as Array<{
        id: string;
        component: string;
        label?: string;
      }>
    ).find(({ label }) => label === "Progress");
    expect(status?.component).toBe("ws:element");
    const progressInspection = await call("inspect-instance", {
      instanceId: status?.id,
      include: ["children"],
    });
    expect(progressInspection.data.children).toEqual([
      expect.objectContaining({ tag: "span", indexWithinParent: 0 }),
      expect.objectContaining({ tag: "span", indexWithinParent: 1 }),
    ]);
    const progressReference = encodeDataSourceVariable(progress?.id ?? "");
    await call("bind-props", {
      bindings: [
        {
          instanceId: status?.id,
          name: "aria-label",
          binding: {
            type: "expression",
            value: `${progressReference}.loaded + " / " + ${progressReference}.total`,
          },
        },
      ],
    });
    await call("update-styles", {
      updates: [
        {
          instanceId: status?.id,
          property: "color",
          value: { type: "keyword", value: "red" },
        },
      ],
    });
    await call("refresh");
    const styledStatus = await call("inspect-instance", {
      instanceId: status?.id,
      include: ["props", "styles"],
    });
    expect(styledStatus.data.props).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "aria-label",
          type: "expression",
          value: `${progressReference}.loaded + " / " + ${progressReference}.total`,
        }),
      ])
    );
    expect(styledStatus.data.styles).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          instanceId: status?.id,
          property: "color",
          value: { type: "keyword", value: "red" },
        }),
      ])
    );

    const textContainer = await call("insert-fragment", {
      parentInstanceId: "instance-root",
      fragment: "<div>test</div>",
    });
    const textContainerId = (textContainer.data.rootInstanceIds as string[])[0];
    await call("insert-fragment", {
      parentInstanceId: textContainerId,
      fragment: "<span>bytes</span>",
    });
    const element = await call("templates.get", { component: "ws:element" });
    const { insert } = element.data.recipe as {
      insert: { tool: string; input: Record<string, unknown> };
    };
    expect(insert.input).toMatchObject({ component: "ws:element", tag: "div" });
    expect(
      tools.tools.find(({ name }) => name === "insert-component")?.inputSchema
        .properties
    ).toMatchObject({
      tag: { type: "string", minLength: 1 },
    });
    const native = await call(insert.tool, {
      ...insert.input,
      parentInstanceId: "instance-root",
      tag: "form",
    });
    expect(native.meta?.recipe).toBeUndefined();
    expect(inserted.meta?.recipe).toBeUndefined();
    for (const input of [
      { component: "heading" },
      { component: "ws:element", tag: "p" },
    ]) {
      const blank = await call("insert-component", {
        parentInstanceId: "instance-root",
        ...input,
      });
      const instanceId = (blank.data.rootInstanceIds as string[])[0]!;
      expect(blank.meta?.recipe).toMatchObject({
        tool: "set-text-content",
        childCount: 0,
        input: { instanceId, operation: "set" },
      });
      const emptyText = blank.meta!.recipe!;
      await call(emptyText.tool, { ...emptyText.input, text: "Contact" });
      expect(remote.state.instances?.get(instanceId)?.children).toEqual([
        { type: "text", value: "Contact" },
      ]);
    }
    const nativeId = (native.data.rootInstanceIds as string[])[0];
    expect(remote.state.instances?.get(nativeId)).toMatchObject({
      component: "ws:element",
      tag: "form",
    });
    const recipe = template.data.recipe as {
      discoverChildren: { tool: string; input: Record<string, unknown> };
    };
    const subtree = await call(recipe.discoverChildren.tool, {
      ...recipe.discoverChildren.input,
      rootInstanceId: (inserted.data.rootInstanceIds as string[])[0],
    });
    expect(subtree.data.nextCursor).toBeNull();
    const ids = (subtree.data.instances as Array<{ id: string }>).map(
      ({ id }) => id
    );
    expect(ids).toContain(form?.id);
    expect(ids).toContain(status?.id);
    expect(ids).not.toContain("instance-root");
    expect(ids).not.toContain(textContainerId);
    const [wrappedText, insertedSpan] =
      remote.state.instances?.get(textContainerId)?.children ?? [];
    expect(wrappedText?.type).toBe("id");
    expect(insertedSpan?.type).toBe("id");
    expect(remote.state.instances?.get(wrappedText?.value ?? "")).toMatchObject(
      {
        tag: "span",
        children: [{ type: "text", value: "test" }],
      }
    );
  } finally {
    await client.close();
    await server.close();
  }
});
