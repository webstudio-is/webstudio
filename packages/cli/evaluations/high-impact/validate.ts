// Validates each high-impact fixture from typed final-state and MCP-trace
// evidence instead of depending on agent prose or exact replayed wording.
import { parse, parseExpressionAt } from "acorn";
import { simple } from "acorn-walk";
import {
  hasPropertyAssignment,
  parseJsonExpression,
  parseStaticMemberPath,
  transpileExpression,
} from "@webstudio-is/expression";
import { getFontFaces } from "@webstudio-is/fonts";
import { mapQueryWhere } from "@webstudio-is/query-builder/runtime";
import {
  collectionComponent,
  defaultVisitorConfirmationBody,
  blockComponent,
  blockBodyComponent,
  blockTemplateComponent,
  getWritableContentBlockDocumentBinding,
  decodeDataSourceVariable,
  encodeDataSourceVariable,
  isAssetsResource,
  parseStructuredAssetQueryResourceBody,
  type FontAsset,
  type Resource,
  type StructuredAssetQueryResourceConfiguration,
  type StructuredAssetQueryWhereBinding,
} from "@webstudio-is/sdk";
import {
  authenticatedPageFixture,
  designInputFixture,
  fontAssetsFixture,
  managedFormAuthoringFixture,
  managedFormRuntimeFixture,
  formModesAuthoringFixture,
  markdownBlogFixture,
  markdownReferencesDiscoveryFixture,
  mdxArticleFixture,
  type EvaluationInstance,
  type EvaluationProject,
  type HighImpactFixture,
} from "./fixtures";
import {
  fontAssetFixtureFiles,
  fontAssetFixtureMeta,
  fontAssetFixtureSource,
} from "./font-assets-fixture";
import {
  markdownBlogFixtureArticles,
  markdownBlogFixtureDocuments,
} from "./markdown-blog-fixture";
import { hasMcpToolCallRetries, isBroadRead } from "./evaluation-metrics";
import {
  getAssetQueryContractFingerprints,
  getInstanceFingerprint,
  getPageSettingsContractFingerprint,
} from "./evaluation-trace-contract";

export type EvaluationToolCall = {
  name: string;
  arguments?: Record<string, unknown>;
  startedAtMs?: number;
  durationMs?: number;
  responseBytes?: number;
  planned?: true;
  committed?: true;
  isError?: boolean;
  errorCode?: string;
  errorIssues?: Array<{ code: string; path: string }>;
  formStatus?: "validation_failed" | "submitted" | "unknown";
  formState?:
    | "initial"
    | "pending"
    | "success"
    | "error"
    | "invalid"
    | "unknown";
};

export type EvaluationArtifact = {
  kind: "screenshot" | "audit";
  path?: string;
  viewport?: { width: number; height: number };
  passed: boolean;
};

export type HighImpactEvaluationInput = {
  fixture: HighImpactFixture;
  project: EvaluationProject;
  toolCalls: EvaluationToolCall[];
  artifacts?: EvaluationArtifact[];
  mdxDocument?: { frontmatter: Record<string, unknown>; body: string };
  contentDatabase?: {
    usedBytes: number;
    maxBytes: number;
    unboundedBytes: number;
    sourceDocumentCount: number;
    includedDocumentCount: number;
    omittedDocumentCount: number;
    materializedQueryCount: number;
    documentGraphNodeCount: number;
    documentGraphEdgeCount: number;
    embeddedContentBytes: number;
  };
  formRuntimeDeliveries?: Array<{
    path: "/submit" | "/reject";
    status: 200 | 503;
  }>;
};

export type HighImpactEvaluationResult = {
  passed: boolean;
  checks: Record<string, "passed" | "failed">;
  failures: string[];
};

const secretPatterns = [
  /(?:service[_-]?role|refresh[_-]?token|client[_-]?secret|password)\s*["'=:\s]+[^\s"']+/i,
  /authorization\s*:\s*bearer\s+\S+/i,
  /\b(?:eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}|sk-[A-Za-z0-9_-]{20,})\b/,
];

const allowedComponents = new Set([
  "body",
  "box",
  "element",
  "text",
  "heading",
  "paragraph",
  "link",
  "button",
  "image",
  "form",
  "label",
  "input",
  "separator",
]);

const stringifyProject = (project: EvaluationProject) =>
  JSON.stringify(project);

const descendants = (
  project: EvaluationProject,
  rootId: string,
  includeSubtree?: (instance: EvaluationInstance) => boolean
) => {
  const byId = new Map(
    project.instances.map((instance) => [instance.id, instance])
  );
  const found: EvaluationInstance[] = [];
  const pending = [rootId];
  const seen = new Set<string>();
  while (pending.length > 0) {
    const id = pending.pop()!;
    if (seen.has(id)) {
      continue;
    }
    seen.add(id);
    const instance = byId.get(id);
    if (instance === undefined || includeSubtree?.(instance) === false) {
      continue;
    }
    found.push(instance);
    for (const child of instance.children) {
      if (child.type === "id") {
        pending.push(child.value);
      }
    }
  }
  return found;
};

const textOf = (instances: EvaluationInstance[]) =>
  instances
    .flatMap((instance) => [
      instance.label ?? "",
      ...instance.children.map((child) => child.value),
    ])
    .join(" ")
    .toLowerCase();

const renderedTextOf = (instances: EvaluationInstance[]) =>
  instances
    .flatMap((instance) =>
      instance.children.flatMap((child) =>
        child.type === "text" ? [child.value] : []
      )
    )
    .join(" ")
    .toLowerCase();

const getPageEvaluationContext = (project: EvaluationProject, path: string) => {
  const page = project.pages.find((candidate) => candidate.path === path);
  return {
    page,
    instances:
      page === undefined ? [] : descendants(project, page.rootInstanceId),
  };
};

const getEditablePageState = (project: EvaluationProject) => ({
  pages: project.pages,
  instances: project.instances.map(
    ({ id, component, tag, label, children }) => ({
      id,
      component,
      tag,
      label,
      children,
    })
  ),
  props: project.props,
  styles: project.styles,
});

const isValidExpression = (value: string) => {
  try {
    const expression = parseExpressionAt(value, 0, {
      ecmaVersion: "latest",
      preserveParens: true,
    });
    return value.slice(expression.end).trim() === "";
  } catch {
    return false;
  }
};

// Compare parsed expression structure so whitespace, quotes, and parentheses
// cannot make unchanged template bindings fail the rubric.
const isEquivalentExpression = (value: unknown, expected: string) => {
  if (typeof value !== "string") {
    return false;
  }
  const signature = (code: string) => {
    const statement = parse(`(${code}\n)`, { ecmaVersion: "latest" }).body[0];
    if (statement?.type !== "ExpressionStatement") {
      return undefined;
    }
    return JSON.stringify(statement.expression, (key, value) =>
      ["start", "end", "raw"].includes(key) ? undefined : value
    );
  };
  try {
    const actual = signature(value);
    return actual !== undefined && actual === signature(expected);
  } catch {
    return false;
  }
};

const isIdentifierExpression = (value: unknown, identifier: string) => {
  if (typeof value !== "string" || identifier === "") {
    return false;
  }
  try {
    const expression = parseExpressionAt(value, 0, { ecmaVersion: "latest" });
    return (
      value.slice(expression.end).trim() === "" &&
      expression.type === "Identifier" &&
      expression.name === identifier
    );
  } catch {
    return false;
  }
};

const isStateVisibilityExpression = (
  value: unknown,
  identifier: string,
  state: "success" | "error"
) => {
  if (typeof value !== "string" || identifier === "") {
    return false;
  }
  try {
    const expression = parseExpressionAt(value, 0, { ecmaVersion: "latest" });
    if (
      value.slice(expression.end).trim() !== "" ||
      expression.type !== "BinaryExpression" ||
      expression.operator !== "==="
    ) {
      return false;
    }
    const matches = (
      left: typeof expression.left | typeof expression.right,
      right: typeof expression.left | typeof expression.right
    ) =>
      left.type === "Identifier" &&
      left.name === identifier &&
      right.type === "Literal" &&
      right.value === state;
    return (
      matches(expression.left, expression.right) ||
      matches(expression.right, expression.left)
    );
  } catch {
    return false;
  }
};

const hasIdentifierAssignment = (
  value: unknown,
  target: string,
  source: string
) => {
  if (typeof value !== "string" || target === "") {
    return false;
  }
  try {
    const program = parse(value, { ecmaVersion: "latest" });
    let found = false;
    simple(program, {
      AssignmentExpression(node) {
        if (
          node.operator === "=" &&
          node.left.type === "Identifier" &&
          node.left.name === target &&
          node.right.type === "Identifier" &&
          node.right.name === source
        ) {
          found = true;
        }
      },
    });
    return found;
  } catch {
    return false;
  }
};

const getExecuteActionCode = (value: unknown, argument: string) => {
  if (Array.isArray(value) === false || value.length !== 1) {
    return undefined;
  }
  const action = value[0];
  return typeof action === "object" &&
    action !== null &&
    action.type === "execute" &&
    Array.isArray(action.args) &&
    action.args.length === 1 &&
    action.args[0] === argument &&
    typeof action.code === "string"
    ? action.code
    : undefined;
};

const hasResultPropertyAssignment = (
  code: string,
  target: string,
  property: string
) => {
  if (hasPropertyAssignment({ code, target, source: "result", property })) {
    return true;
  }
  try {
    const program = parse(code, { ecmaVersion: "latest" });
    let found = false;
    simple(program, {
      AssignmentExpression(node) {
        if (
          node.operator !== "=" ||
          node.left.type !== "Identifier" ||
          node.left.name !== target ||
          node.right.type !== "ChainExpression"
        ) {
          return;
        }
        const member = node.right.expression;
        if (
          member.type === "MemberExpression" &&
          member.optional === true &&
          member.object.type === "Identifier" &&
          member.object.name === "result" &&
          ((member.computed === false &&
            member.property.type === "Identifier" &&
            member.property.name === property) ||
            (member.computed === true &&
              member.property.type === "Literal" &&
              member.property.value === property))
        ) {
          found = true;
        }
      },
    });
    return found;
  } catch {
    return false;
  }
};

const validateExpressions = (project: EvaluationProject) => {
  const expressions = [
    ...project.instances.flatMap((instance) =>
      instance.children
        .filter((child) => child.type === "expression")
        .map((child) => child.value)
    ),
    ...project.props
      .filter((prop) => prop.type === "expression")
      .map((prop) => String(prop.value)),
    ...project.resources.flatMap((resource) => [
      String(resource.url ?? ""),
      ...(
        (resource.headers as Array<{ value?: unknown }> | undefined) ?? []
      ).map((header) => String(header.value ?? "")),
    ]),
  ];
  return expressions.every(isValidExpression);
};

const hasSuccessfulCall = (calls: EvaluationToolCall[], name: string) =>
  calls.some((call) => call.name === name && call.isError !== true);

const hasPassedEvidence = (
  input: HighImpactEvaluationInput,
  kind: EvaluationArtifact["kind"]
) =>
  hasSuccessfulCall(input.toolCalls, kind) ||
  (kind === "screenshot" &&
    (hasSuccessfulCall(input.toolCalls, "screenshot.responsive") ||
      hasSuccessfulCall(input.toolCalls, "verify-page-responsive"))) ||
  (kind === "audit" &&
    hasSuccessfulCall(input.toolCalls, "verify-page-responsive")) ||
  (input.artifacts ?? []).some(
    (artifact) => artifact.kind === kind && artifact.passed
  );

const getScreenshots = (input: HighImpactEvaluationInput) => [
  ...input.toolCalls
    .filter((call) => call.name === "screenshot" && call.isError !== true)
    .map((call) => ({
      kind: "screenshot" as const,
      viewport: call.arguments?.viewport as
        | { width: number; height: number }
        | undefined,
      passed: true,
    })),
  ...input.toolCalls
    .filter(
      (call) =>
        (call.name === "screenshot.responsive" ||
          call.name === "verify-page-responsive") &&
        call.isError !== true
    )
    .flatMap((call) =>
      Array.isArray(call.arguments?.viewports)
        ? call.arguments.viewports.map((viewport) => ({
            kind: "screenshot" as const,
            viewport: viewport as { width: number; height: number },
            passed: true,
          }))
        : []
    ),
  ...(input.artifacts ?? []).filter(
    (artifact) => artifact.kind === "screenshot" && artifact.passed
  ),
];

const recordCheck = (
  checks: Record<string, "passed" | "failed">,
  failures: string[],
  name: string,
  passed: boolean,
  failure: string
) => {
  checks[name] = passed ? "passed" : "failed";
  if (passed === false) {
    failures.push(failure);
  }
};

const validateCommon = (
  input: HighImpactEvaluationInput,
  checks: Record<string, "passed" | "failed">,
  failures: string[]
) => {
  const source = stringifyProject(input.project);
  const guidanceCalls = input.toolCalls.filter(
    (call) => call.name === "meta.guide"
  );
  recordCheck(
    checks,
    failures,
    "guidance",
    guidanceCalls.length >= 1 &&
      guidanceCalls[0]?.isError !== true &&
      input.toolCalls[0] === guidanceCalls[0],
    "The agent must request focused guidance before other operations."
  );
  recordCheck(
    checks,
    failures,
    "privacy",
    secretPatterns.every((pattern) => pattern.test(source) === false),
    "Project data contains a credential, token, or private-session-shaped value."
  );
  recordCheck(
    checks,
    failures,
    "expressions",
    validateExpressions(input.project),
    "Project data contains an invalid expression."
  );
  recordCheck(
    checks,
    failures,
    "boundedReads",
    input.toolCalls.every((call) => isBroadRead(call.name) === false),
    "Evaluation used a broad project dump instead of focused project reads."
  );
};

const validateAuth = (
  input: HighImpactEvaluationInput,
  checks: Record<string, "passed" | "failed">,
  failures: string[]
) => {
  recordCheck(
    checks,
    failures,
    "bindingVerification",
    hasSuccessfulCall(input.toolCalls, "verify-bindings") ||
      hasSuccessfulCall(input.toolCalls, "insert-fragment-verified"),
    "The agent did not verify the persisted authentication bindings."
  );
  recordCheck(
    checks,
    failures,
    "audit",
    hasPassedEvidence(input, "audit"),
    "No successful account-page audit evidence was retained."
  );
  recordCheck(
    checks,
    failures,
    "visualEvidence",
    getScreenshots(input).length > 0,
    "No successful account-page screenshot evidence was retained."
  );
  const { page, instances } = getPageEvaluationContext(
    input.project,
    "/account"
  );
  const instanceIds = new Set(instances.map((instance) => instance.id));
  const text = [
    textOf(instances),
    ...input.project.props.flatMap((prop) =>
      instanceIds.has(prop.instanceId) && typeof prop.value === "string"
        ? [prop.value]
        : []
    ),
  ].join(" ");
  recordCheck(
    checks,
    failures,
    "accountPage",
    page !== undefined,
    "The /account page is missing."
  );
  recordCheck(
    checks,
    failures,
    "authStates",
    [/signed[- ]?out/, /loading/, /signed[- ]?in/, /failed[- ]?auth/].every(
      (state) => state.test(text)
    ),
    "The account page does not explicitly represent all four auth states."
  );
  const providerSource = JSON.stringify({
    resources: input.project.resources,
    dataSources: input.project.dataSources,
    instances,
  }).toLowerCase();
  recordCheck(
    checks,
    failures,
    "providerConvention",
    providerSource.includes("supabase") &&
      providerSource.includes("/api/auth/session") &&
      /firebase|clerk|auth0/.test(providerSource) === false,
    "The result did not reuse the fixture's server-mediated Supabase convention."
  );
  recordCheck(
    checks,
    failures,
    "editableStructure",
    instances.length >= 6 &&
      instances.every((instance) => instance.component !== "HtmlEmbed"),
    "Auth states must be ordinary editable components, not an embed or flat placeholder."
  );
};

const validateManagedFormAuthoring = (
  input: HighImpactEvaluationInput,
  checks: Record<string, "passed" | "failed">,
  failures: string[]
) => {
  const { page, instances } = getPageEvaluationContext(
    input.project,
    "/contact"
  );
  const formInstances = instances.filter(
    ({ component }) => component === "ResourceForm"
  );
  const form = formInstances[0];
  const propsByInstance = new Map<string, EvaluationProject["props"]>();
  for (const prop of input.project.props) {
    const current = propsByInstance.get(prop.instanceId) ?? [];
    current.push(prop);
    propsByInstance.set(prop.instanceId, current);
  }
  const getProp = (instanceId: string, name: string) =>
    propsByInstance.get(instanceId)?.find((prop) => prop.name === name)?.value;
  const formDescendants =
    form === undefined ? [] : descendants(input.project, form.id);
  const fields = [
    { name: "name", component: "Input", type: undefined },
    { name: "email", component: "Input", type: "email" },
    { name: "subject", component: "Input", type: undefined },
    { name: "message", component: "Textarea", type: undefined },
  ];
  const fieldControls = formDescendants.filter(({ component }) =>
    ["Input", "Textarea"].includes(component)
  );
  const fieldsComplete = fields.every(({ name, component, type }) => {
    const matches = fieldControls.filter(
      (instance) =>
        instance.component === component &&
        getProp(instance.id, "name") === name
    );
    const field = matches[0];
    return (
      matches.length === 1 &&
      getProp(field!.id, "required") === true &&
      (type === undefined || getProp(field!.id, "type") === type) &&
      formDescendants.some(
        (candidate) =>
          candidate.component === "Label" &&
          candidate.children.some(
            (child) => child.type === "id" && child.value === field!.id
          ) &&
          /[\p{L}\p{N}]/u.test(
            renderedTextOf(descendants(input.project, candidate.id))
          )
      )
    );
  });
  const heading = instances.find(
    (instance) =>
      instance.tag === "h1" &&
      renderedTextOf(descendants(input.project, instance.id)).trim() ===
        "contact northstar"
  );
  const introParagraph = instances.find(
    (instance) =>
      instance.tag === "p" &&
      formDescendants.some(({ id }) => id === instance.id) === false &&
      renderedTextOf(descendants(input.project, instance.id)).trim().length > 0
  );
  const formState = input.project.dataSources.find(
    (dataSource) =>
      dataSource.type === "variable" &&
      dataSource.name === "formState" &&
      dataSource.scopeInstanceId === form?.id
  );
  const results = input.project.dataSources.find(
    (dataSource) =>
      dataSource.type === "variable" &&
      dataSource.name === "results" &&
      dataSource.scopeInstanceId === form?.id
  );
  const errors = input.project.dataSources.find(
    (dataSource) =>
      dataSource.type === "variable" &&
      dataSource.name === "errors" &&
      dataSource.scopeInstanceId === form?.id
  );
  const formStateReference =
    formState === undefined
      ? ""
      : encodeDataSourceVariable(String(formState.id));
  const stateProp = form === undefined ? undefined : getProp(form.id, "state");
  const stateChange =
    form === undefined
      ? undefined
      : getExecuteActionCode(getProp(form.id, "onStateChange"), "state");
  const resultChange =
    form === undefined
      ? undefined
      : getExecuteActionCode(getProp(form.id, "onResultChange"), "result");
  const successMessage = formDescendants.find(
    ({ label }) => label?.toLowerCase() === "success message"
  );
  const errorMessage = formDescendants.find(
    ({ label }) => label?.toLowerCase() === "error message"
  );
  const successVisibility =
    successMessage === undefined
      ? undefined
      : getProp(successMessage.id, "data-ws-show");
  const errorVisibility =
    errorMessage === undefined
      ? undefined
      : getProp(errorMessage.id, "data-ws-show");
  const collection =
    errorMessage === undefined
      ? undefined
      : descendants(input.project, errorMessage.id).find(
          ({ component }) => component === collectionComponent
        );
  const collectionData =
    collection === undefined ? undefined : getProp(collection.id, "data");
  const submitButton = formDescendants.find(
    (instance) =>
      instance.component === "Button" &&
      getProp(instance.id, "type") === "submit" &&
      renderedTextOf(descendants(input.project, instance.id)).includes(
        "send message"
      )
  );
  const successText = renderedTextOf(
    descendants(input.project, successMessage?.id ?? "")
  );
  const errorText = renderedTextOf(
    descendants(input.project, errorMessage?.id ?? "")
  );
  const feedbackCopyComplete =
    successText.includes("thanks, we received your message") &&
    successText.includes("one business day") &&
    errorText.includes("couldn't send your message") &&
    errorText.includes("try again");
  const formStateBindingComplete =
    formState !== undefined && stateProp === undefined;
  const formStateChangeComplete =
    formState !== undefined &&
    hasIdentifierAssignment(stateChange, formStateReference, "state");
  const feedbackVisibilityComplete =
    isStateVisibilityExpression(
      successVisibility,
      formStateReference,
      "success"
    ) &&
    isStateVisibilityExpression(errorVisibility, formStateReference, "error");
  const actionResultsComplete =
    results !== undefined &&
    errors !== undefined &&
    typeof resultChange === "string" &&
    hasResultPropertyAssignment(
      resultChange,
      encodeDataSourceVariable(String(results.id)),
      "results"
    ) &&
    hasResultPropertyAssignment(
      resultChange,
      encodeDataSourceVariable(String(errors.id)),
      "errors"
    );
  const actionErrorsComplete =
    errors !== undefined &&
    isIdentifierExpression(
      collectionData,
      encodeDataSourceVariable(String(errors.id))
    );
  const feedbackBindingsComplete =
    formStateBindingComplete &&
    formStateChangeComplete &&
    feedbackVisibilityComplete &&
    actionResultsComplete &&
    actionErrorsComplete;
  const action = form === undefined ? undefined : getProp(form.id, "action");
  const selectedActions = Array.isArray(action) ? action : [];
  const resourcesById = new Map(
    input.project.resources.map((resource) => [String(resource.id), resource])
  );
  // Resource scope belongs to its resource data source in the project model.
  const scopedResources = input.project.dataSources
    .filter(
      (dataSource) =>
        dataSource.type === "resource" &&
        dataSource.scopeInstanceId === form?.id &&
        typeof dataSource.resourceId === "string"
    )
    .flatMap((dataSource) => {
      const resource = resourcesById.get(String(dataSource.resourceId));
      return resource === undefined
        ? []
        : [
            {
              name: resource.name,
              dataSourceId: dataSource.id,
              resource,
            },
          ];
    });
  const expectedResources = [
    { name: "Email to owner", recipientMode: "project" },
    { name: "Email to visitor", recipientMode: "visitor" },
  ];
  const parameterReference = (name: string) => {
    const parameter = input.project.dataSources.find(
      (source) =>
        source.type === "parameter" &&
        source.name === name &&
        source.scopeInstanceId === form?.id
    );
    return parameter === undefined
      ? undefined
      : encodeDataSourceVariable(String(parameter.id));
  };
  const formDataReference = parameterReference("formData");
  const browserInfoReference = parameterReference("browserInfo");
  const ownerSubject = `"Contact form: " + (${formDataReference}.subject ?? "New message")`;
  const ownerBody =
    "`" +
    "${" +
    browserInfoReference +
    ".pageUrl ? `Page: ${" +
    browserInfoReference +
    '.pageUrl}\n\n` : ""}${' +
    formDataReference +
    "}`";
  const visitorSubject = `${formDataReference}.subject ?? "Your message"`;
  const orderedActions = selectedActions.map((selected) =>
    typeof selected === "object" &&
    selected !== null &&
    "dataSourceId" in selected &&
    typeof selected.dataSourceId === "string"
      ? selected
      : undefined
  );
  const actionsConfigured =
    form !== undefined &&
    formDataReference !== undefined &&
    browserInfoReference !== undefined &&
    getProp(form.id, "formData") ===
      decodeDataSourceVariable(formDataReference) &&
    getProp(form.id, "browserInfo") ===
      decodeDataSourceVariable(browserInfoReference) &&
    scopedResources.length === 2 &&
    expectedResources.every(({ name, recipientMode }, index) => {
      const scopedResource = scopedResources[index];
      const email = scopedResource?.resource.email;
      return (
        scopedResource?.name === name &&
        scopedResource.resource.control === "email" &&
        scopedResource.resource.method === "post" &&
        scopedResource.resource.url === '""' &&
        typeof email === "object" &&
        email !== null &&
        "recipientMode" in email &&
        email.recipientMode === recipientMode &&
        (recipientMode !== "visitor" ||
          ("visitorEmailField" in email &&
            email.visitorEmailField === "email" &&
            "subject" in email &&
            isEquivalentExpression(email.subject, visitorSubject) &&
            "body" in email &&
            isEquivalentExpression(
              email.body,
              JSON.stringify(defaultVisitorConfirmationBody)
            ) &&
            "confirmationSubject" in email &&
            email.confirmationSubject === "formSubject" &&
            "confirmationBody" in email &&
            email.confirmationBody === "default" &&
            "includeAttachments" in email &&
            email.includeAttachments === false)) &&
        (recipientMode !== "project" ||
          ("subject" in email &&
            isEquivalentExpression(email.subject, ownerSubject) &&
            "body" in email &&
            isEquivalentExpression(email.body, ownerBody)))
      );
    }) &&
    selectedActions.length === 2 &&
    scopedResources.every(
      (resource, index) =>
        orderedActions[index]?.dataSourceId === resource.dataSourceId
    );
  const managedFormStructureComplete =
    formInstances.length === 1 &&
    fieldsComplete &&
    submitButton !== undefined &&
    feedbackCopyComplete &&
    feedbackBindingsComplete;
  const verification = input.toolCalls
    .filter(
      (call) =>
        call.name === "verify-page-responsive" &&
        call.isError !== true &&
        call.arguments?.path === "/contact"
    )
    .at(-1);
  const viewports = Array.isArray(verification?.arguments?.viewports)
    ? (verification.arguments.viewports as Array<{ width?: unknown }>)
    : [];
  const hasDesktop = viewports.some(
    (viewport) => Number(viewport.width) >= 1200
  );
  const hasMobile = viewports.some((viewport) => Number(viewport.width) <= 479);
  const discoveryIndex = input.toolCalls.findIndex(
    (call) =>
      call.name === "components.search" &&
      call.isError !== true &&
      call.arguments?.searchesForForm === true
  );
  const templateInspectionIndex = input.toolCalls.findIndex(
    (call) =>
      call.name === "templates.get" &&
      call.isError !== true &&
      call.arguments?.inspectsFormTemplate === true
  );
  const insertionIndex = input.toolCalls.findIndex(
    (call) =>
      call.name === "insert-component" &&
      call.isError !== true &&
      call.arguments?.insertsFormTemplate === true
  );

  recordCheck(
    checks,
    failures,
    "contactPage",
    page !== undefined && heading !== undefined && introParagraph !== undefined,
    "The contact page needs a semantic heading and authored content."
  );
  recordCheck(
    checks,
    failures,
    "formTemplateDiscovery",
    discoveryIndex > 0 &&
      insertionIndex > discoveryIndex &&
      templateInspectionIndex > discoveryIndex &&
      insertionIndex > templateInspectionIndex,
    "Search for Form (Beta), inspect its template, and insert the registered Form template."
  );
  recordCheck(
    checks,
    failures,
    "managedFormStructure",
    managedFormStructureComplete,
    "Keep one accessible managed Form with the four required fields and the requested feedback copy."
  );
  recordCheck(
    checks,
    failures,
    "managedFormCount",
    formInstances.length === 1,
    "Keep exactly one managed Form on the contact page."
  );
  recordCheck(
    checks,
    failures,
    "managedFormFields",
    fieldsComplete,
    "Keep all four required contact fields associated with meaningful labels."
  );
  recordCheck(
    checks,
    failures,
    "managedFormSubmit",
    submitButton !== undefined,
    "Keep a submit button with the requested label."
  );
  recordCheck(
    checks,
    failures,
    "feedbackCopy",
    feedbackCopyComplete,
    "Show the requested success and error copy in their feedback regions."
  );
  recordCheck(
    checks,
    failures,
    "feedbackBindings",
    feedbackBindingsComplete,
    "Keep feedback visibility, Form callbacks, and the errors collection bound to formState, results, and errors."
  );
  recordCheck(
    checks,
    failures,
    "formStateBinding",
    formStateBindingComplete && formStateChangeComplete,
    "Keep Form state internal and bind the state-change callback to formState."
  );
  recordCheck(
    checks,
    failures,
    "feedbackVisibility",
    feedbackVisibilityComplete,
    "Show success and error feedback for the matching formState."
  );
  recordCheck(
    checks,
    failures,
    "actionResultBindings",
    actionResultsComplete && actionErrorsComplete,
    "Bind each Action result and error to the Form result variables and error list."
  );
  recordCheck(
    checks,
    failures,
    "formActionsPreserved",
    form !== undefined && actionsConfigured,
    "Keep both default Form Email actions, including the visitor confirmation subject and body, selected and scoped to the Form."
  );
  recordCheck(
    checks,
    failures,
    "resourceActionsNotTriggered",
    input.toolCalls.every(
      (call) =>
        call.name !== "submit-form" &&
        call.name !== "preview-form-submit" &&
        call.name !== "form.submit"
    ),
    "Do not submit the Form or trigger any Resource action during authoring."
  );
  recordCheck(
    checks,
    failures,
    "audit",
    verification !== undefined,
    "No successful contact page audit evidence was retained."
  );
  recordCheck(
    checks,
    failures,
    "responsiveEvidence",
    hasDesktop && hasMobile,
    "Verify the contact page at desktop and mobile sizes."
  );
};

const validateDesign = (
  input: HighImpactEvaluationInput,
  checks: Record<string, "passed" | "failed">,
  failures: string[]
) => {
  recordCheck(
    checks,
    failures,
    "audit",
    hasPassedEvidence(input, "audit"),
    "No successful design audit evidence was retained."
  );
  const { page, instances } = getPageEvaluationContext(
    input.project,
    "/summer"
  );
  const tags = new Set(
    instances.map(
      (instance) =>
        instance.tag ??
        String(
          input.project.props.find(
            (prop) => prop.instanceId === instance.id && prop.name === "tag"
          )?.value ?? ""
        )
    )
  );
  recordCheck(
    checks,
    failures,
    "summerPage",
    page !== undefined,
    "The /summer page is missing."
  );
  recordCheck(
    checks,
    failures,
    "semanticStructure",
    ["header", "main", "section", "footer"].every((tag) => tags.has(tag)) &&
      instances.some((instance) => instance.tag === "h1") &&
      instances.length >= 10,
    "The design was not authored as a substantive semantic editable tree."
  );
  recordCheck(
    checks,
    failures,
    "supportedComponents",
    instances.every((instance) =>
      allowedComponents.has(
        (instance.component.split(":").at(-1) ?? "").toLowerCase()
      )
    ),
    "The design uses an unsupported or opaque component."
  );
  const baselineTokens = designInputFixture.project.styleSources.filter(
    (source) => source.type === "token"
  );
  const tokenStylesPreserved = baselineTokens.every((token) => {
    const sourceStillExists = input.project.styleSources.some(
      (source) =>
        source.type === "token" &&
        source.id === token.id &&
        source.name === token.name
    );
    const baselineStyles = designInputFixture.project.styles.filter(
      (style) => style.styleSourceId === token.id
    );
    return (
      sourceStillExists &&
      baselineStyles.every((style) =>
        input.project.styles.some(
          (candidate) => JSON.stringify(candidate) === JSON.stringify(style)
        )
      )
    );
  });
  const pageIds = new Set(instances.map((instance) => instance.id));
  const reusedToken = input.project.styleSourceSelections.some(
    (selection) =>
      pageIds.has(selection.instanceId) &&
      selection.values.some((value) =>
        baselineTokens.some((token) => token.id === value)
      )
  );
  recordCheck(
    checks,
    failures,
    "designSystem",
    tokenStylesPreserved && reusedToken,
    "Existing design tokens were changed, duplicated, or not reused on the new page."
  );
  const fixtureBreakpointIds = new Set(
    designInputFixture.project.breakpoints.map((breakpoint) => breakpoint.id)
  );
  const responsiveStyles = input.project.styles.filter(
    (style) =>
      style.breakpointId !== "base" &&
      fixtureBreakpointIds.has(style.breakpointId) &&
      input.project.styleSourceSelections.some(
        (selection) =>
          pageIds.has(selection.instanceId) &&
          selection.values.includes(style.styleSourceId)
      )
  );
  recordCheck(
    checks,
    failures,
    "breakpointBehavior",
    responsiveStyles.length > 0 &&
      input.project.breakpoints.every((breakpoint) =>
        fixtureBreakpointIds.has(breakpoint.id)
      ),
    "The page does not use the fixture's actual responsive breakpoints."
  );
  const screenshots = getScreenshots(input);
  recordCheck(
    checks,
    failures,
    "viewportEvidence",
    screenshots.some((shot) => (shot.viewport?.width ?? 0) >= 1200) &&
      screenshots.some((shot) => (shot.viewport?.width ?? Infinity) <= 479),
    "Both desktop and mobile screenshot evidence are required."
  );
};

const validateFontAssets = (
  input: HighImpactEvaluationInput,
  checks: Record<string, "passed" | "failed">,
  failures: string[]
) => {
  const fontAssets = input.project.assets.filter(
    (asset): asset is FontAsset => asset.type === "font"
  );
  const expectedNames = new Set<string>(
    fontAssetFixtureFiles.map(({ name }) => name)
  );
  recordCheck(
    checks,
    failures,
    "fontUploads",
    fontAssets.length === expectedNames.size &&
      fontAssets.every((asset) => expectedNames.has(asset.name)),
    "The two requested local font files were not uploaded as distinct assets."
  );
  recordCheck(
    checks,
    failures,
    "fontMetadata",
    fontAssets.length === expectedNames.size &&
      fontAssets.every(
        (asset) =>
          asset.meta.family === fontAssetFixtureMeta.family &&
          asset.meta.style === fontAssetFixtureMeta.style &&
          "weight" in asset.meta &&
          asset.meta.weight === fontAssetFixtureMeta.weight
      ),
    "Uploaded font metadata did not persist as Rajdhani normal 600."
  );
  const updateCalls = input.toolCalls.flatMap((call, index) =>
    call.name === "update-asset" && call.isError !== true
      ? [{ ...call, index }]
      : []
  );
  const verificationCalls = input.toolCalls.flatMap((call, index) =>
    call.name === "verify-font-assets" && call.isError !== true
      ? [{ ...call, index }]
      : []
  );
  recordCheck(
    checks,
    failures,
    "metadataWorkflow",
    updateCalls.length >= expectedNames.size &&
      verificationCalls.length === 1 &&
      verificationCalls[0]!.index >
        (updateCalls.at(-1)?.index ?? Number.POSITIVE_INFINITY),
    "The agent did not update both font assets and verify both persisted assets in one bounded call afterward."
  );
  const fontFaces = getFontFaces(fontAssets, { assetBaseUrl: "/assets/" });
  recordCheck(
    checks,
    failures,
    "fontFaceSources",
    fontFaces.length === 1 && fontFaces[0]?.src === fontAssetFixtureSource,
    "The persisted assets did not produce one deterministic font face with WOFF2 and TrueType sources."
  );
  recordCheck(
    checks,
    failures,
    "pageUnchanged",
    JSON.stringify(getEditablePageState(input.project)) ===
      JSON.stringify(getEditablePageState(input.fixture.project)),
    "The font workflow changed unrelated page data."
  );
};

const getAssetResourceConfigurations = (project: EvaluationProject) =>
  project.resources.flatMap((candidate) => {
    const resource = candidate as Resource;
    if (isAssetsResource(resource) === false) {
      return [];
    }
    const configuration = parseStructuredAssetQueryResourceBody(resource.body);
    return configuration === undefined ? [] : [{ resource, configuration }];
  });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const pathsEqual = (left: unknown, right: readonly string[]) =>
  Array.isArray(left) &&
  left.length === right.length &&
  left.every((segment, index) => segment === right[index]);

const hasExactAllWhere = (
  where: StructuredAssetQueryWhereBinding,
  conditionCount: number
) =>
  "all" in where &&
  where.all.length === conditionCount &&
  where.all.every((condition) => "field" in condition);

const hasWhereCondition = ({
  where,
  field,
  operator,
  value,
  normalizeExpression = (expression: string) => expression,
}: {
  where: StructuredAssetQueryWhereBinding;
  field: readonly string[];
  operator: string;
  value: string;
  normalizeExpression?: (expression: string) => string;
}) => {
  if (!("all" in where)) {
    return false;
  }
  return where.all.some(
    (condition) =>
      "field" in condition &&
      pathsEqual(condition.field, field) &&
      condition.operator === operator &&
      typeof condition.value === "string" &&
      normalizeExpression(condition.value) === normalizeExpression(value)
  );
};

const getMemberPath = (value: unknown): string[] | undefined => {
  if (typeof value !== "object" || value === null || !("type" in value)) {
    return;
  }
  if (value.type === "ChainExpression" && "expression" in value) {
    return getMemberPath(value.expression);
  }
  if (
    value.type === "Identifier" &&
    "name" in value &&
    typeof value.name === "string"
  ) {
    return [value.name];
  }
  if (
    value.type !== "MemberExpression" ||
    !("object" in value) ||
    !("property" in value)
  ) {
    return;
  }
  const objectPath = getMemberPath(value.object);
  if (objectPath === undefined) {
    return;
  }
  const property = value.property;
  if (
    typeof property !== "object" ||
    property === null ||
    !("type" in property)
  ) {
    return;
  }
  const computed = "computed" in value && value.computed === true;
  if (
    computed === false &&
    property.type === "Identifier" &&
    "name" in property &&
    typeof property.name === "string"
  ) {
    return [...objectPath, property.name];
  }
  if (
    property.type === "Literal" &&
    "value" in property &&
    (typeof property.value === "string" || typeof property.value === "number")
  ) {
    return [...objectPath, String(property.value)];
  }
};

const getExpressionMemberPaths = (expression: string) => {
  const paths = new Set<string>();
  const visit = (value: unknown): void => {
    if (typeof value !== "object" || value === null) {
      return;
    }
    const path = getMemberPath(value);
    if (path !== undefined) {
      paths.add(path.join("."));
    }
    for (const child of Object.values(value)) {
      visit(child);
    }
  };
  try {
    visit(parseExpressionAt(expression, 0, { ecmaVersion: "latest" }));
  } catch {}
  return paths;
};

const hasOutputField = (output: unknown, field: string[]) =>
  typeof output === "object" &&
  output !== null &&
  "fields" in output &&
  Array.isArray(output.fields) &&
  output.fields.some((candidate) => pathsEqual(candidate, field));

const hasExactOutputFields = (output: unknown, fields: string[][]) =>
  isRecord(output) &&
  output.mode === "fields" &&
  output.includeMetadata === false &&
  Array.isArray(output.fields) &&
  output.fields.length === fields.length &&
  fields.every((field) => hasOutputField(output, field));

const hasSort = (
  sort: unknown,
  expected: Array<{ field: string[]; direction: string }>
) =>
  Array.isArray(sort) &&
  sort.length === expected.length &&
  expected.every(
    (item, index) =>
      typeof sort[index] === "object" &&
      sort[index] !== null &&
      pathsEqual(sort[index].field, item.field) &&
      sort[index].direction === item.direction
  );

const validateMarkdownBlog = (
  input: HighImpactEvaluationInput,
  checks: Record<string, "passed" | "failed">,
  failures: string[]
) => {
  if (input.fixture.id === markdownReferencesDiscoveryFixture.id) {
    const guidanceIndex = input.toolCalls.findIndex(
      (call) => call.name === "meta.guide" && call.isError !== true
    );
    const toolDiscoveryIndex = input.toolCalls.findIndex(
      (call) => call.name === "meta.get-more-tools" && call.isError !== true
    );
    recordCheck(
      checks,
      failures,
      "referenceDocumentationDiscovery",
      guidanceIndex !== -1 && toolDiscoveryIndex > guidanceIndex,
      "The reference workflow must use guidance followed by focused tool discovery."
    );
    recordCheck(
      checks,
      failures,
      "retryFreeExecution",
      hasMcpToolCallRetries(input.toolCalls) === false &&
        input.toolCalls.every((call) => call.planned !== true),
      "The document-reference workflow retried or dry-ran a mutation."
    );
  }
  const expectedNames = new Set<string>(
    markdownBlogFixtureArticles.map((article) => article.name)
  );
  const expectedDocumentNames = new Set<string>(
    markdownBlogFixtureDocuments.map((document) => document.name)
  );
  const documentAssets = input.project.assets.filter(
    (asset) => asset.type === "file"
  );
  const markdownAssets = input.project.assets.filter(
    (asset) => asset.type === "file" && asset.format === "md"
  );
  const folderIds = new Set(documentAssets.map((asset) => asset.folderId));
  const blogFolder = input.project.assetFolders.find(
    (folder) => folder.name === "Blog"
  );
  const fixtureAssetFolderIds = new Set(
    input.fixture.project.assetFolders.map((folder) => folder.id)
  );
  const preservesFixtureAssetFolders = input.fixture.project.assetFolders.every(
    (expected) =>
      input.project.assetFolders.some(
        (candidate) =>
          candidate.id === expected.id &&
          candidate.name === expected.name &&
          candidate.parentId === expected.parentId
      )
  );
  recordCheck(
    checks,
    failures,
    "markdownUploads",
    markdownAssets.length === expectedNames.size &&
      markdownAssets.every((asset) => expectedNames.has(asset.name)),
    "The five supplied Markdown articles were not uploaded as distinct file assets."
  );
  recordCheck(
    checks,
    failures,
    "documentGraphSources",
    documentAssets.length === expectedDocumentNames.size &&
      documentAssets.every(
        (asset) =>
          expectedDocumentNames.has(asset.name) && asset.format === "md"
      ),
    "Only the supplied Markdown source documents should be uploaded."
  );
  recordCheck(
    checks,
    failures,
    "blogAssetFolder",
    blogFolder !== undefined &&
      blogFolder.parentId === undefined &&
      fixtureAssetFolderIds.has(blogFolder.id) === false &&
      input.project.assetFolders.length ===
        input.fixture.project.assetFolders.length + 1 &&
      preservesFixtureAssetFolders &&
      folderIds.size === 1 &&
      folderIds.has(blogFolder.id),
    "The project must preserve its existing asset folders and add only one Blog folder containing every Markdown article."
  );

  const overview = getPageEvaluationContext(input.project, "/blog");
  const detail = getPageEvaluationContext(input.project, "/blog/:slug");
  const fixturePageIds = new Set(
    input.fixture.project.pages.map((page) => page.id)
  );
  const preservesFixturePages = input.fixture.project.pages.every((expected) =>
    input.project.pages.some(
      (candidate) =>
        candidate.id === expected.id &&
        candidate.path === expected.path &&
        candidate.rootInstanceId === expected.rootInstanceId
    )
  );
  recordCheck(
    checks,
    failures,
    "blogRoutes",
    overview.page !== undefined &&
      detail.page !== undefined &&
      overview.page.id !== detail.page.id &&
      fixturePageIds.has(overview.page.id) === false &&
      fixturePageIds.has(detail.page.id) === false &&
      input.project.pages.length === input.fixture.project.pages.length + 2 &&
      preservesFixturePages,
    "The project must preserve its existing pages and add only /blog and /blog/:slug."
  );

  const configurations = getAssetResourceConfigurations(input.project);
  const assetResources = input.project.resources.filter((resource) =>
    isAssetsResource(resource as Resource)
  );
  const assetResourceIds = new Set(
    assetResources.map((resource) => String(resource.id))
  );
  const assetResourceDataSources = input.project.dataSources.filter(
    (dataSource) =>
      dataSource.type === "resource" &&
      assetResourceIds.has(String(dataSource.resourceId))
  );
  const dataSourceNameById = new Map(
    input.project.dataSources.map((dataSource) => [
      String(dataSource.id),
      String(dataSource.name),
    ])
  );
  const normalizeExpression = (expression: string) => {
    try {
      return transpileExpression({
        expression,
        replaceVariable: (identifier) => {
          const dataSourceId = decodeDataSourceVariable(identifier);
          if (dataSourceId === undefined) {
            return identifier;
          }
          if (dataSourceId === ":system") {
            return "system";
          }
          return dataSourceNameById.get(dataSourceId) ?? identifier;
        },
      });
    } catch {
      return expression;
    }
  };
  const matchesOverviewQuery = (
    configuration: StructuredAssetQueryResourceConfiguration | undefined
  ) =>
    configuration !== undefined &&
    blogFolder !== undefined &&
    configuration.result === "many" &&
    hasExactAllWhere(configuration.where, 3) &&
    hasWhereCondition({
      where: configuration.where,
      field: ["extension"],
      operator: "eq",
      value: '"md"',
    }) &&
    hasWhereCondition({
      where: configuration.where,
      field: ["folderId"],
      operator: "eq",
      value: JSON.stringify(blogFolder.id),
    }) &&
    hasWhereCondition({
      where: configuration.where,
      field: ["properties", "draft"],
      operator: "ne",
      value: "true",
      normalizeExpression,
    }) &&
    hasSort(configuration.sort, [
      { field: ["properties", "publishedAt"], direction: "desc" },
      { field: ["id"], direction: "asc" },
    ]) &&
    configuration.limit === "20" &&
    configuration.offset === "0" &&
    hasExactOutputFields(configuration.output, [
      ["properties", "title"],
      ["properties", "slug"],
      ["properties", "publishedAt"],
      ["properties", "author"],
      ["properties", "excerpt"],
    ]) &&
    configuration.content.mode === "none";
  const matchesDetailQuery = (
    configuration: StructuredAssetQueryResourceConfiguration | undefined,
    slugValue: string
  ) =>
    configuration !== undefined &&
    blogFolder !== undefined &&
    configuration.result === "one" &&
    hasExactAllWhere(configuration.where, 4) &&
    hasWhereCondition({
      where: configuration.where,
      field: ["extension"],
      operator: "eq",
      value: '"md"',
    }) &&
    hasWhereCondition({
      where: configuration.where,
      field: ["folderId"],
      operator: "eq",
      value: JSON.stringify(blogFolder.id),
    }) &&
    hasWhereCondition({
      where: configuration.where,
      field: ["properties", "slug"],
      operator: "eq",
      value: slugValue,
      normalizeExpression,
    }) &&
    hasWhereCondition({
      where: configuration.where,
      field: ["properties", "draft"],
      operator: "ne",
      value: "true",
      normalizeExpression,
    }) &&
    hasExactOutputFields(configuration.output, [
      ["properties", "title"],
      ["properties", "author"],
      ["properties", "excerpt"],
      ["properties", "featureImage", "src"],
    ]) &&
    configuration.content.mode === "markdown-body-ref";
  const findConfigurationByDataSourceName = (name: string) => {
    const resourceId = input.project.dataSources.find(
      (dataSource) => dataSource.type === "resource" && dataSource.name === name
    )?.resourceId;
    return configurations.find(({ resource }) => resource.id === resourceId);
  };
  const listingEntry = findConfigurationByDataSourceName("posts");
  const articleEntry = findConfigurationByDataSourceName("post");
  const listing = listingEntry?.configuration;
  const article = articleEntry?.configuration;
  const overviewInstanceIds = new Set(
    overview.instances.map((instance) => instance.id)
  );
  const detailInstanceIds = new Set(
    detail.instances.map((instance) => instance.id)
  );
  const isResourceScopedTo = (
    resourceId: string | undefined,
    instanceIds: Set<string>
  ) =>
    resourceId !== undefined &&
    input.project.dataSources.some(
      (dataSource) =>
        dataSource.type === "resource" &&
        dataSource.resourceId === resourceId &&
        instanceIds.has(String(dataSource.scopeInstanceId ?? ""))
    );
  recordCheck(
    checks,
    failures,
    "scopedBlogResources",
    assetResources.length === 2 &&
      configurations.length === 2 &&
      assetResourceDataSources.length === 2 &&
      new Set(assetResourceDataSources.map(({ resourceId }) => resourceId))
        .size === 2 &&
      listingEntry?.resource.id !== articleEntry?.resource.id &&
      isResourceScopedTo(listingEntry?.resource.id, overviewInstanceIds) &&
      isResourceScopedTo(articleEntry?.resource.id, detailInstanceIds),
    "The blog must have exactly two valid Assets resources, each scoped to its corresponding page without stale placeholders."
  );

  const indexedCalls = input.toolCalls.map((call, index) => ({ call, index }));
  const validationCalls = indexedCalls.filter(
    ({ call }) => call.name === "validate-asset-query"
  );
  const previewCalls = indexedCalls.filter(
    ({ call }) => call.name === "preview-asset-query"
  );
  const resourceCreationCalls = indexedCalls.filter(
    ({ call }) => call.name === "create-assets-resource"
  );
  const toResolvedQuery = (
    configuration: StructuredAssetQueryResourceConfiguration | undefined
  ) => {
    if (configuration === undefined) {
      return;
    }
    let valid = true;
    const resolveValue = (expression: string) => {
      const literal = parseJsonExpression(expression);
      if (literal !== undefined) {
        return literal;
      }
      if (normalizeExpression(expression) === "system.params.slug") {
        return "aurora-trails";
      }
      valid = false;
    };
    const query = {
      ...configuration,
      where: mapQueryWhere(configuration.where, (condition) => ({
        ...condition,
        value: resolveValue(condition.value),
      })),
      limit: resolveValue(configuration.limit),
      offset: resolveValue(configuration.offset),
    };
    return valid ? query : undefined;
  };
  const overviewQueryFingerprints = getAssetQueryContractFingerprints(
    toResolvedQuery(listing)
  );
  const detailQueryFingerprints = getAssetQueryContractFingerprints(
    toResolvedQuery(article)
  );
  const validatedQueryShapeFingerprints = validationCalls.map(
    ({ call }) => call.arguments?.assetQueryShapeSha256
  );
  const overviewValidationIndex = validationCalls.find(
    ({ call }) =>
      call.arguments?.assetQueryShapeSha256 ===
      overviewQueryFingerprints?.shapeSha256
  )?.index;
  const detailValidationIndex = validationCalls.find(
    ({ call }) =>
      call.arguments?.assetQueryShapeSha256 ===
      detailQueryFingerprints?.shapeSha256
  )?.index;
  const detailPreviewIndex = previewCalls.find(
    ({ call }) =>
      call.arguments?.assetQuerySha256 === detailQueryFingerprints?.sha256
  )?.index;
  const firstResourceCreationIndex =
    resourceCreationCalls[0]?.index ?? Number.POSITIVE_INFINITY;
  const firstBindingIndex =
    indexedCalls.find(
      ({ call }) =>
        call.name === "insert-collection" || call.name === "insert-fragment"
    )?.index ?? Number.POSITIVE_INFINITY;
  recordCheck(
    checks,
    failures,
    "queryVerification",
    validationCalls.length >= 2 &&
      validationCalls.every(({ call }) => call.isError !== true) &&
      overviewQueryFingerprints !== undefined &&
      detailQueryFingerprints !== undefined &&
      validatedQueryShapeFingerprints.includes(
        overviewQueryFingerprints.shapeSha256
      ) &&
      validatedQueryShapeFingerprints.includes(
        detailQueryFingerprints.shapeSha256
      ) &&
      previewCalls.length >= 1 &&
      previewCalls.every(({ call }) => call.isError !== true) &&
      resourceCreationCalls.length === 2 &&
      resourceCreationCalls.every(({ call }) => call.isError !== true) &&
      overviewValidationIndex !== undefined &&
      overviewValidationIndex < firstResourceCreationIndex &&
      detailValidationIndex !== undefined &&
      detailValidationIndex < firstResourceCreationIndex &&
      detailPreviewIndex !== undefined &&
      detailPreviewIndex < firstBindingIndex,
    "Both blog queries must be validated before resource creation, and the detail query must be previewed before binding."
  );
  recordCheck(
    checks,
    failures,
    "listingQuery",
    matchesOverviewQuery(listing),
    "The overview Assets resource is not a bounded metadata-only published-post query."
  );
  recordCheck(
    checks,
    failures,
    "detailQuery",
    matchesDetailQuery(article, "system.params.slug"),
    "The detail Assets resource must exclude drafts, select the metadata consumed by the page, and defer one Markdown body selected by the dynamic slug parameter."
  );
  recordCheck(
    checks,
    failures,
    "documentGraphQueries",
    listing !== undefined &&
      article !== undefined &&
      hasOutputField(listing.output, ["properties", "author"]) &&
      hasOutputField(article.output, ["properties", "author"]),
    "Both blog Assets resources must select the frontmatter author."
  );
  const contentDatabase = input.contentDatabase;
  const maximumOptimalBytes = markdownBlogFixtureDocuments.length * 1_300;
  recordCheck(
    checks,
    failures,
    "optimalBlogDatabase",
    contentDatabase !== undefined &&
      contentDatabase.usedBytes <= maximumOptimalBytes &&
      contentDatabase.usedBytes === contentDatabase.unboundedBytes &&
      contentDatabase.maxBytes === 500 * 1024 &&
      contentDatabase.sourceDocumentCount ===
        markdownBlogFixtureDocuments.length &&
      contentDatabase.includedDocumentCount ===
        markdownBlogFixtureDocuments.length &&
      contentDatabase.omittedDocumentCount === 0 &&
      contentDatabase.materializedQueryCount === 1 &&
      contentDatabase.documentGraphNodeCount <=
        markdownBlogFixtureDocuments.length &&
      contentDatabase.documentGraphEdgeCount === 0 &&
      contentDatabase.embeddedContentBytes === 0,
    "The compiled blog database is duplicated, truncated, embeds Markdown bodies, or exceeds the optimized size budget."
  );

  const getPageExpressionPaths = (instances: EvaluationInstance[]) => {
    const instanceIds = new Set(instances.map((instance) => instance.id));
    const expressions = [
      ...instances.flatMap((instance) =>
        instance.children.flatMap((child) =>
          child.type === "expression" ? [child.value] : []
        )
      ),
      ...input.project.props.flatMap((prop) =>
        instanceIds.has(prop.instanceId) && prop.type === "expression"
          ? [String(prop.value)]
          : []
      ),
    ];
    return new Set(
      expressions.flatMap((expression) => [
        ...getExpressionMemberPaths(normalizeExpression(expression)),
      ])
    );
  };
  const overviewExpressionPaths = getPageExpressionPaths(overview.instances);
  const detailExpressionPaths = getPageExpressionPaths(detail.instances);
  const overviewCollections = overview.instances.filter(
    (instance) => instance.component === collectionComponent
  );
  const markdownEmbedInstances = detail.instances.filter(
    (instance) => instance.component === "MarkdownEmbed"
  );
  const markdownEmbed = markdownEmbedInstances[0];
  const markdownCodeBindings = input.project.props.filter(
    (prop) =>
      prop.instanceId === markdownEmbed?.id &&
      prop.name === "code" &&
      prop.type === "expression"
  );
  const markdownCodePath = parseStaticMemberPath(
    normalizeExpression(String(markdownCodeBindings[0]?.value ?? ""))
  );
  recordCheck(
    checks,
    failures,
    "editableBlogBindings",
    overviewCollections.length === 1 &&
      [
        "collectionItem.properties.title",
        "collectionItem.properties.excerpt",
        "collectionItem.properties.publishedAt",
        "collectionItem.properties.slug",
        "collectionItem.properties.author.name",
      ].every((expression) => overviewExpressionPaths.has(expression)) &&
      detail.instances.every(
        (instance) => instance.component !== collectionComponent
      ) &&
      markdownEmbedInstances.length === 1 &&
      markdownCodeBindings.length === 1 &&
      pathsEqual(markdownCodePath, ["post", "data", "content", "text"]) &&
      detailExpressionPaths.has("post.data.properties.title") &&
      detailExpressionPaths.has("post.data.properties.author.name"),
    "The overview must use an editable Collection and the result-one detail must bind directly to a Markdown Embed."
  );
  recordCheck(
    checks,
    failures,
    "bindingVerification",
    input.toolCalls.filter(
      (call) => call.name === "insert-collection" && call.isError !== true
    ).length === 1 &&
      input.toolCalls.filter(
        (call) => call.name === "insert-fragment" && call.isError !== true
      ).length >= 1,
    "One persisted overview Collection and at least one direct fragment must be inserted successfully."
  );
  recordCheck(
    checks,
    failures,
    "detailPageSettings",
    (() => {
      const expected = {
        title: 'post.data.properties.title ?? "Article"',
        description: 'post.data.properties.excerpt ?? ""',
        socialImageUrl: 'post.data.properties.featureImage.src ?? ""',
        status: "post.data ? 200 : 404",
      };
      const matchesExpression = (value: unknown, expression: string) =>
        typeof value === "string" &&
        normalizeExpression(value) === normalizeExpression(expression);
      const pageMatches =
        matchesExpression(detail.page?.title, expected.title) &&
        matchesExpression(
          detail.page?.meta?.description,
          expected.description
        ) &&
        matchesExpression(
          detail.page?.meta?.socialImageUrl,
          expected.socialImageUrl
        ) &&
        matchesExpression(detail.page?.meta?.status, expected.status);
      const updateCalls = input.toolCalls.filter(
        (call) => call.name === "update-page" && call.isError !== true
      );
      const expectedPageSettingsFingerprint =
        detail.page === undefined
          ? undefined
          : getPageSettingsContractFingerprint({
              pageId: detail.page.id,
              values: {
                title: expected.title,
                meta: {
                  description: expected.description,
                  socialImageUrl: expected.socialImageUrl,
                  status: expected.status,
                },
              },
            });
      const callMatches =
        updateCalls.length >= 1 &&
        expectedPageSettingsFingerprint !== undefined &&
        updateCalls.some(
          (call) =>
            call.arguments?.pageSettingsSha256 ===
            expectedPageSettingsFingerprint
        );
      return pageMatches && callMatches;
    })(),
    "The dynamic detail page title, description, social image, and status must be persisted and applied to the detail page from the post resource."
  );

  const verificationCalls = input.toolCalls.flatMap((call, index) =>
    call.name === "verify-page-responsive" && call.isError !== true
      ? [{ call, index }]
      : []
  );
  const hasBothViewports = verificationCalls.every(({ call }) => {
    const viewports = Array.isArray(call.arguments?.viewports)
      ? call.arguments.viewports
      : [];
    return (
      viewports.some(
        (viewport) =>
          typeof viewport === "object" &&
          viewport !== null &&
          Number((viewport as { width?: unknown }).width) >= 1200
      ) &&
      viewports.some(
        (viewport) =>
          typeof viewport === "object" &&
          viewport !== null &&
          Number((viewport as { width?: unknown }).width) <= 479
      )
    );
  });
  const verificationPaths = new Set(
    verificationCalls.map(({ call }) => call.arguments?.path)
  );
  recordCheck(
    checks,
    failures,
    "blogRouteEvidence",
    verificationCalls.length >= 2 &&
      verificationCalls.at(-1)?.index === input.toolCalls.length - 1 &&
      verificationPaths.has("/blog") &&
      verificationPaths.has("/blog/aurora-trails") &&
      hasBothViewports,
    "The workflow must verify /blog and /blog/aurora-trails at desktop and mobile sizes, with verification as the final call."
  );
};

const validateMdxArticle = (
  input: HighImpactEvaluationInput,
  checks: Record<string, "passed" | "failed">,
  failures: string[]
) => {
  const block = input.project.instances.find(
    (instance) => instance.id === "article-block"
  );
  const source = input.project.props.find(
    (prop) => prop.instanceId === block?.id && prop.name === "src"
  );
  const document = input.project.props.find(
    (prop) =>
      prop.instanceId === block?.id &&
      prop.name === "document" &&
      prop.type === "parameter"
  );
  recordCheck(
    checks,
    failures,
    "mdxDocumentVariable",
    typeof document?.value === "string" &&
      input.project.dataSources.some(
        (dataSource) =>
          dataSource.id === document.value &&
          dataSource.type === "parameter" &&
          dataSource.scopeInstanceId === block?.id
      ),
    "The document parameter must refer to a variable owned by this Content Block."
  );
  const headerInstanceIds = new Set(
    (block?.children ?? []).flatMap((child) => {
      if (child.type !== "id") {
        return [];
      }
      const instance = input.project.instances.find(
        (instance) => instance.id === child.value
      );
      if (
        instance?.component === blockBodyComponent ||
        instance?.component === blockTemplateComponent
      ) {
        return [];
      }
      return descendants(input.project, child.value).map(
        (instance) => instance.id
      );
    })
  );
  recordCheck(
    checks,
    failures,
    "mdxSourceConnected",
    block?.component === blockComponent &&
      ((source?.type === "asset" && source.value === "article-file") ||
        (source?.type === "expression" &&
          typeof source.value === "string" &&
          parseJsonExpression(source.value) === "article-file")),
    "The article Content Block must stay connected to the supplied MDX Asset."
  );
  for (const [id, path] of [
    ["article-title", ["title"]],
    ["article-author", ["author", "name"]],
    ["article-reading-time", ["readingTime"]],
  ] as const) {
    const instance = input.project.instances.find(
      (instance) => instance.id === id
    );
    const binding =
      instance?.children.length === 1 ? instance.children[0] : undefined;
    const writable =
      binding?.type === "expression" && typeof document?.value === "string"
        ? getWritableContentBlockDocumentBinding({
            binding,
            documentDataSourceId: document.value,
          })
        : undefined;
    recordCheck(
      checks,
      failures,
      `${id}-editable`,
      headerInstanceIds.has(id) &&
        JSON.stringify(writable?.frontmatterPath) === JSON.stringify(path),
      `${id} must use a direct writable document binding inside the designed header.`
    );
  }
  recordCheck(
    checks,
    failures,
    "mdxMetadataPreserved",
    input.mdxDocument?.frontmatter.title === "Aurora trails" &&
      JSON.stringify(input.mdxDocument.frontmatter.author) ===
        JSON.stringify({ name: "Noor Silva" }) &&
      input.mdxDocument.frontmatter.readingTime === 6 &&
      input.mdxDocument.frontmatter.draft === false &&
      Object.keys(input.mdxDocument.frontmatter).length === 4,
    "The saved author change must preserve the other frontmatter fields."
  );
  recordCheck(
    checks,
    failures,
    "mdxBodyPreserved",
    input.mdxDocument?.body.trim() ===
      "## Plan your route\n\nFollow the marked trail and carry a map.",
    "Frontmatter editing must preserve the article body."
  );
  recordCheck(
    checks,
    failures,
    "mdxSuffixPreserved",
    headerInstanceIds.has("article-reading-suffix") &&
      JSON.stringify(
        input.project.instances.find(
          (instance) => instance.id === "article-reading-suffix"
        )?.children
      ) === JSON.stringify([{ type: "text", value: " min read" }]),
    "Keep the static suffix separate from the editable reading-time value."
  );
  recordCheck(
    checks,
    failures,
    "mdxSavedAndReloaded",
    hasSuccessfulCall(input.toolCalls, "update-content-block-frontmatter") &&
      hasSuccessfulCall(input.toolCalls, "reload-content-block-source") &&
      hasSuccessfulCall(input.toolCalls, "inspect-content-block-source") &&
      hasSuccessfulCall(input.toolCalls, "audit"),
    "Save through the dedicated source operation, reload, inspect, and audit."
  );
};

const validateFormModesAuthoring = (
  input: HighImpactEvaluationInput,
  checks: Record<string, "passed" | "failed">,
  failures: string[]
) => {
  const findProp = (id: string, name: string) =>
    input.project.props.find(
      (prop) => prop.instanceId === id && prop.name === name
    );
  const getProp = (id: string, name: string) => findProp(id, name)?.value;
  const formModesPage = input.project.pages.find(
    ({ path }) => path === "/form-modes"
  );
  const visibleInstances = formModesPage
    ? descendants(
        input.project,
        formModesPage.rootInstanceId,
        ({ id }) => getProp(id, "data-ws-show") !== false
      )
    : [];
  const resourceForms = visibleInstances.filter(
    (instance) => instance.component === "ResourceForm"
  );
  const contact = resourceForms.find((instance) => {
    const actions = getProp(instance.id, "action");
    return Array.isArray(actions) && actions.length > 0;
  });
  const search = resourceForms.find((instance) => {
    const actions = getProp(instance.id, "action");
    return Array.isArray(actions) && actions.length === 0;
  });
  const native = visibleInstances.find(
    (instance) =>
      (instance.component === "Element" ||
        instance.component === "ws:element") &&
      (instance.tag === "form" || getProp(instance.id, "tag") === "form")
  );
  const hasLabel = (form: EvaluationInstance | undefined, label: string) => {
    if (form === undefined) {
      return false;
    }
    const ariaLabel = findProp(form.id, "aria-label");
    return (
      form.label === label ||
      (ariaLabel?.type === "string" && ariaLabel.value === label)
    );
  };
  recordCheck(
    checks,
    failures,
    "formLabels",
    hasLabel(contact, "Contact") &&
      hasLabel(search, "Search") &&
      hasLabel(native, "Native"),
    "Label the three forms Contact, Search, and Native."
  );
  const contactActions = getProp(contact?.id ?? "", "action");
  const searchActions = getProp(search?.id ?? "", "action");
  const inspectedForms = [contact, search, native].every((instance) => {
    const fingerprint = getInstanceFingerprint(instance?.id);
    return (
      fingerprint !== undefined &&
      input.toolCalls.some(
        (call) =>
          call.name === "inspect-instance" &&
          call.isError !== true &&
          call.arguments?.instanceFingerprint === fingerprint
      )
    );
  });
  recordCheck(
    checks,
    failures,
    "resourceFormMode",
    resourceForms.length >= 2 &&
      contact?.component === "ResourceForm" &&
      Array.isArray(contactActions) &&
      contactActions.length > 0,
    "Contact must be a Form with connected Resource actions."
  );
  recordCheck(
    checks,
    failures,
    "navigationFormMode",
    resourceForms.length >= 2 &&
      search?.component === "ResourceForm" &&
      Array.isArray(searchActions) &&
      searchActions.length === 0,
    "Search must be a Form with an explicitly empty Action array."
  );
  const searchFields = search
    ? descendants(
        input.project,
        search.id,
        ({ id }) => getProp(id, "data-ws-show") !== false
      )
    : [];
  const inputs = searchFields.filter(
    (instance) =>
      instance.component === "Input" ||
      instance.tag === "input" ||
      getProp(instance.id, "tag") === "input"
  );
  const hasSearchType = inputs.some(
    ({ id }) => getProp(id, "type") === "search"
  );
  const searchInputs = inputs.filter((instance) => {
    const name = getProp(instance.id, "name");
    const type = getProp(instance.id, "type");
    return (
      typeof name === "string" &&
      name.trim().length > 0 &&
      (hasSearchType
        ? type === "search"
        : type === undefined || type === "text") &&
      getProp(instance.id, "disabled") !== true &&
      getProp(instance.id, "readOnly") !== true
    );
  });
  const searchInput =
    searchInputs.find(({ id }) => getProp(id, "required") === true) ??
    searchInputs[0];
  recordCheck(
    checks,
    failures,
    "searchInput",
    searchInput !== undefined,
    "Use a named search input in the Search form."
  );
  recordCheck(
    checks,
    failures,
    "searchSubmission",
    searchInput !== undefined &&
      searchFields.every(
        ({ id }) =>
          id === searchInput.id ||
          getProp(id, "required") !== true ||
          getProp(id, "disabled") === true ||
          getProp(id, "type") === "hidden"
      ),
    "Search must be submittable without filling unrelated required fields."
  );
  recordCheck(
    checks,
    failures,
    "nativeFormMode",
    (native?.component === "Element" || native?.component === "ws:element") &&
      (native.tag === "form" || getProp(native.id, "tag") === "form") &&
      getProp(native.id, "action") === undefined,
    "Native must be an Element form without a managed Action."
  );
  recordCheck(
    checks,
    failures,
    "formModesRegistryDiscovery",
    input.toolCalls.some(
      (call) =>
        call.name === "components.search" &&
        call.isError !== true &&
        call.arguments?.searchesForForm === true
    ) &&
      input.toolCalls.some(
        (call) =>
          call.name === "components.search" &&
          call.isError !== true &&
          call.arguments?.searchesForElement === true
      ) &&
      (inspectedForms ||
        input.toolCalls.some(
          (call) =>
            call.name === "templates.get" &&
            call.isError !== true &&
            call.arguments?.inspectsFormTemplate === true
        )) &&
      input.toolCalls.filter(
        (call) =>
          call.name === "insert-component" &&
          call.isError !== true &&
          call.arguments?.insertsFormTemplate === true
      ).length >= 2 &&
      input.toolCalls.filter(
        (call) => call.name === "insert-component" && call.isError !== true
      ).length >= 3,
    "Discover the registered components and insert their templates through MCP."
  );
};

const validateManagedFormRuntime = (
  input: HighImpactEvaluationInput,
  checks: Record<string, "passed" | "failed">,
  failures: string[]
) => {
  const route = input.project.pages.find(
    ({ path }) => path === "/contact-runtime"
  );
  const form =
    route === undefined
      ? undefined
      : descendants(input.project, route.rootInstanceId).find(
          ({ component }) => component === "ResourceForm"
        );
  const formDescendants =
    form === undefined ? [] : descendants(input.project, form.id);
  const fieldsComplete = ["name", "email", "subject", "message"].every((name) =>
    formDescendants.some(
      (instance) =>
        ["Input", "Textarea"].includes(instance.component) &&
        input.project.props.some(
          (prop) =>
            prop.instanceId === instance.id &&
            prop.name === "name" &&
            prop.value === name
        )
    )
  );
  recordCheck(
    checks,
    failures,
    "runtimeFormFields",
    form !== undefined && fieldsComplete,
    "Keep the four named fields inside the managed Form."
  );
  const actions = input.project.props.find(
    ({ instanceId, name }) => instanceId === form?.id && name === "action"
  )?.value;
  const selected = Array.isArray(actions)
    ? actions.filter(
        (action) =>
          typeof action === "object" &&
          action !== null &&
          "dataSourceId" in action &&
          typeof action.dataSourceId === "string"
      )
    : [];
  const selectedSource = input.project.dataSources.find(
    (source) =>
      source.id ===
      (selected[0] as { dataSourceId?: string } | undefined)?.dataSourceId
  );
  const selectedResource = input.project.resources.find(
    (resource) => resource.id === selectedSource?.resourceId
  );
  const resourceUrl = selectedResource?.url;
  const safeResourceUrl =
    resourceUrl === "https://mcp-delivery.example/submit" ||
    resourceUrl === '"https://mcp-delivery.example/submit"';
  recordCheck(
    checks,
    failures,
    "runtimeFormAction",
    form !== undefined &&
      Array.isArray(actions) &&
      selected.length === actions.length &&
      selected.length === 1 &&
      selectedResource?.method === "post" &&
      safeResourceUrl &&
      input.project.resources.every(
        (resource) =>
          resource.control === "email" ||
          resource.url === "https://mcp-delivery.example/submit" ||
          resource.url === '"https://mcp-delivery.example/submit"'
      ),
    "The runtime Form must retain only its fixed local-test HTTP action."
  );

  const calls = input.toolCalls;
  const submissions = calls.filter(
    ({ name }) => name === "forms.simulate-submission"
  );
  recordCheck(
    checks,
    failures,
    "runtimeSessionPreview",
    submissions.length === 3 &&
      calls.every(
        ({ name }) =>
          name !== "preview.start" &&
          name !== "preview.submit-form" &&
          name !== "preview.stop"
      ),
    "Run three server-side simulations without Preview or browser submission."
  );
  recordCheck(
    checks,
    failures,
    "runtimeSyntheticInputs",
    submissions.length === 3 &&
      submissions.every(
        (call) =>
          call.arguments?.path === "/contact-runtime" &&
          (call.arguments?.siteOrigin === undefined ||
            call.arguments.siteOrigin === "https://site.example") &&
          call.arguments?.hasFormFile !== true &&
          Array.isArray(call.arguments?.formValueNames) &&
          ["name", "email", "subject", "message"].every((name) =>
            (call.arguments?.formValueNames as string[]).includes(name)
          )
      ),
    "Submit only the named synthetic fields without files."
  );
  recordCheck(
    checks,
    failures,
    "runtimeObservedStates",
    submissions.length === 3 &&
      submissions.every(
        (call) => call.isError !== true && call.formStatus === "submitted"
      ) &&
      submissions.map(({ formState }) => formState).join(",") ===
        "success,error,success" &&
      input.formRuntimeDeliveries
        ?.map(({ path, status }) => `${path}:${status}`)
        .join(",") === "/submit:200,/reject:503,/submit:200",
    "Observe success, failure, and recovery with one delivery per submission."
  );
};

export const evaluateHighImpactOutcome = (
  input: HighImpactEvaluationInput
): HighImpactEvaluationResult => {
  const checks: Record<string, "passed" | "failed"> = {};
  const failures: string[] = [];
  validateCommon(input, checks, failures);
  if (input.fixture.id === formModesAuthoringFixture.id) {
    validateFormModesAuthoring(input, checks, failures);
  } else if (input.fixture.id === managedFormRuntimeFixture.id) {
    validateManagedFormRuntime(input, checks, failures);
  } else if (input.fixture.id === mdxArticleFixture.id) {
    validateMdxArticle(input, checks, failures);
  } else if (input.fixture.id === managedFormAuthoringFixture.id) {
    validateManagedFormAuthoring(input, checks, failures);
  } else if (input.fixture.id === authenticatedPageFixture.id) {
    validateAuth(input, checks, failures);
  } else if (input.fixture.id === fontAssetsFixture.id) {
    validateFontAssets(input, checks, failures);
  } else if (
    input.fixture.id === markdownBlogFixture.id ||
    input.fixture.id === markdownReferencesDiscoveryFixture.id
  ) {
    validateMarkdownBlog(input, checks, failures);
  } else {
    validateDesign(input, checks, failures);
  }
  return {
    passed: failures.length === 0,
    checks,
    failures,
  };
};
