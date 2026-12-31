import {
  detectFragmentRootStyleConflicts,
  extractWebstudioFragment,
  insertWebstudioFragmentCopy,
  mergeWebstudioFragments,
  resolveFragmentRootStyleConflicts,
  webstudioFragmentMutationInput,
} from "./fragment";
import { describe, expect, test } from "vitest";
import {
  createRegularStyleSheet,
  type StyleProperty,
} from "@webstudio-is/css-engine";
import { createDefaultPages } from "@webstudio-is/project-build";
import {
  collectGlobalRootAnimationKeyframes,
  encodeDataVariableId,
  getStyleDeclKey,
  ROOT_INSTANCE_ID,
  webstudioFragment,
  type StyleDecl,
  type WebstudioData,
  type WebstudioFragment,
} from "@webstudio-is/sdk";
import {
  createTemplateComponentFixture,
  ws,
  css,
  renderData,
  type TemplateStyleDecl,
  expression,
  Variable,
  ResourceValue,
  ActionValue,
  renderTemplate,
  Parameter,
  token,
} from "@webstudio-is/template";
import { duplicateInstanceAfterItselfMutable } from "./instance-duplicate";
import { findAvailableVariables } from "./data";

const Body = createTemplateComponentFixture("Body");
const Box = createTemplateComponentFixture("Box");
const CodeText = createTemplateComponentFixture("CodeText");
const Fragment = createTemplateComponentFixture("Fragment");
const HtmlEmbed = createTemplateComponentFixture("HtmlEmbed");
const Paragraph = createTemplateComponentFixture("Paragraph");
const Slot = createTemplateComponentFixture("Slot");
const Text = createTemplateComponentFixture("Text");
const ResourceForm = createTemplateComponentFixture("ResourceForm");

test("rejects an ambiguous historical Form before mutating fragment data", () => {
  const data = renderData(<Body ws:id="bodyId" />);
  const fragment = renderTemplate(<Box ws:id="boxId" />);
  fragment.instances[0].component = "Form";
  const before = structuredClone(data);

  expect(() =>
    insertWebstudioFragmentCopy({
      data,
      fragment,
      availableVariables: [],
      projectId: "project",
    })
  ).toThrow(/Copy it again/);
  expect(data).toEqual(before);
});

test("copying Email Resources restores parent bindings by name in the target scope", () => {
  const parentVariable = new Variable("Owner", "Source owner");
  const emailVariable = new ResourceValue("Email", {
    method: "post",
    url: expression`""`,
    headers: [],
  });
  const source = renderData(
    <Body ws:id="bodyId" vars={expression`${parentVariable}`}>
      <ResourceForm ws:id="formId" vars={expression`${emailVariable}`} />
    </Body>
  );
  const originalResource = Array.from(source.resources.values())[0];
  originalResource.control = "email";
  originalResource.email = {
    senderExpression: encodeDataVariableId("0"),
    recipientsExpression: encodeDataVariableId("0"),
    subject: encodeDataVariableId("0"),
    body: encodeDataVariableId("0"),
  };
  const fragment = extractWebstudioFragment(source, "formId");
  expect(fragment.resources[0].email).toEqual({
    senderExpression: "Owner",
    recipientsExpression: "Owner",
    subject: "Owner",
    body: "Owner",
  });

  const target = createStub(<Body ws:id="targetBody" />);
  const targetVariable = {
    id: "targetOwner",
    type: "variable" as const,
    name: "Owner",
    scopeInstanceId: "targetBody",
    value: { type: "string" as const, value: "Target owner" },
  };
  target.dataSources.set(targetVariable.id, targetVariable);
  insertWebstudioFragmentCopy({
    data: target,
    fragment,
    availableVariables: [targetVariable],
    projectId: "",
  });
  expect(Array.from(target.resources.values())[0].email).toEqual({
    senderExpression: encodeDataVariableId("targetOwner"),
    recipientsExpression: encodeDataVariableId("targetOwner"),
    subject: encodeDataVariableId("targetOwner"),
    body: encodeDataVariableId("targetOwner"),
  });
});

test("copying a Form remaps its local Resource actions", () => {
  const data = createStub(
    <Body ws:id="bodyId">
      <ResourceForm ws:id="formId" />
    </Body>
  );
  data.dataSources.set("localResourceVariable", {
    type: "resource",
    id: "localResourceVariable",
    name: "Submission",
    scopeInstanceId: "formId",
    resourceId: "localResource",
  });
  data.dataSources.set("formDataVariable", {
    type: "parameter",
    id: "formDataVariable",
    name: "formData",
    scopeInstanceId: "formId",
  });
  data.resources.set("localResource", {
    id: "localResource",
    name: "Submission",
    method: "post",
    url: '"https://example.com"',
    headers: [],
    body: encodeDataVariableId("formDataVariable"),
    control: "email",
    email: {
      senderExpression: encodeDataVariableId("formDataVariable"),
      recipientsExpression: encodeDataVariableId("formDataVariable"),
      subject: `\`Submission \${${encodeDataVariableId("formDataVariable")}.name}\``,
      body: encodeDataVariableId("formDataVariable"),
    },
  });
  data.props.set("formData", {
    id: "formData",
    instanceId: "formId",
    name: "formData",
    type: "parameter",
    value: "formDataVariable",
  });
  data.props.set("formSubmission", {
    id: "formSubmission",
    instanceId: "formId",
    name: "action",
    type: "json",
    value: [{ dataSourceId: "localResourceVariable" }],
  });

  const fragment = webstudioFragment.parse(
    JSON.parse(JSON.stringify(extractWebstudioFragment(data, "formId")))
  );
  insertWebstudioFragmentCopy({
    data,
    fragment,
    availableVariables: [],
    projectId: "",
  });
  const copiedForm = Array.from(data.instances.values()).find(
    ({ id, component }) => id !== "formId" && component === "ResourceForm"
  );
  const copiedSubmission = Array.from(data.props.values()).find(
    ({ instanceId, name }) => instanceId === copiedForm?.id && name === "action"
  );
  expect(copiedSubmission?.type).toBe("json");
  if (copiedSubmission?.type === "json") {
    const destinationId = (
      copiedSubmission.value as { dataSourceId: string }[]
    )[0].dataSourceId;
    expect(destinationId).not.toBe("localResourceVariable");
    expect(copiedSubmission.value).toEqual([{ dataSourceId: destinationId }]);
    expect(data.dataSources.get(destinationId)).toMatchObject({
      scopeInstanceId: copiedForm?.id,
      resourceId: expect.not.stringMatching(/^localResource$/),
    });
    const copiedParameter = Array.from(data.dataSources.values()).find(
      ({ scopeInstanceId, name }) =>
        scopeInstanceId === copiedForm?.id && name === "formData"
    );
    expect(copiedParameter?.id).not.toBe("formDataVariable");
    const copiedResource = data.resources.get(
      (data.dataSources.get(destinationId) as { resourceId: string }).resourceId
    );
    expect(copiedResource?.body).toBe(
      encodeDataVariableId(copiedParameter?.id ?? "")
    );
    expect(copiedResource?.email).toEqual({
      senderExpression: encodeDataVariableId(copiedParameter?.id ?? ""),
      recipientsExpression: encodeDataVariableId(copiedParameter?.id ?? ""),
      subject: `\`Submission \${${encodeDataVariableId(copiedParameter?.id ?? "")}.name}\``,
      body: encodeDataVariableId(copiedParameter?.id ?? ""),
    });
    expect(copiedResource?.email?.senderExpression).not.toBe(
      encodeDataVariableId("formDataVariable")
    );
    expect(copiedResource?.email?.recipientsExpression).not.toBe(
      encodeDataVariableId("formDataVariable")
    );
  }
});

const stripIndent = (value: string) => {
  const lines = value.replace(/^\n|\n\s*$/g, "").split("\n");
  const indent = Math.min(
    ...lines
      .filter((line) => line.trim() !== "")
      .map((line) => line.match(/^\s*/)?.[0].length ?? 0)
  );
  return lines.map((line) => line.slice(indent)).join("\n");
};

const camelCaseProperty = (property: string): StyleProperty =>
  property.replace(/-([a-z])/g, (_match, char: string) =>
    char.toUpperCase()
  ) as StyleProperty;

const createStub = (element: JSX.Element) => {
  const project = {
    pages: createDefaultPages({ rootInstanceId: "" }),
    ...renderData(element),
  };
  // global root instance is never stored in data
  project.instances.delete(ROOT_INSTANCE_ID);
  return project;
};

const toCss = (data: WebstudioData) => {
  const sheet = createRegularStyleSheet();
  sheet.addMediaRule("base");
  for (const { instanceId, values } of data.styleSourceSelections.values()) {
    for (const styleSourceId of values) {
      const styleSource = data.styleSources.get(styleSourceId);
      let name;
      if (styleSource?.type === "local") {
        name = `${instanceId}:local`;
      }
      if (styleSource?.type === "token") {
        name = `${instanceId}:token(${styleSource.name})`;
      }
      if (name) {
        const rule = sheet.addNestingRule(name);
        for (const styleDecl of data.styles.values()) {
          if (styleDecl.styleSourceId === styleSourceId) {
            rule.setDeclaration({
              breakpoint: styleDecl.breakpointId,
              selector: styleDecl.state ?? "",
              property: styleDecl.property,
              value: styleDecl.value,
            });
          }
        }
      }
    }
  }
  return sheet.cssText;
};

test("merges multiple copied fragments and preserves requested roots", () => {
  const first = renderTemplate(
    <Box ws:id="box">
      <Text ws:id="text">Hello</Text>
    </Box>
  );
  const second = renderTemplate(<Paragraph ws:id="paragraph">World</Paragraph>);

  const fragment = mergeWebstudioFragments(
    ["box", "paragraph"],
    [first, second]
  );

  expect(fragment.children).toEqual([
    { type: "id", value: "box" },
    { type: "id", value: "paragraph" },
  ]);
  expect(fragment.instances.map((instance) => instance.id)).toEqual([
    "box",
    "text",
    "paragraph",
  ]);
});

test("includes assets referenced by copied variable values", () => {
  const data = createStub(<Box ws:id="boxId" />);
  data.assets.set("post", {
    id: "post",
    projectId: "source-project",
    type: "file",
    format: "mdx",
    name: "post.mdx",
    size: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    meta: {},
  });
  data.dataSources.set("items", {
    id: "items",
    scopeInstanceId: "boxId",
    type: "variable",
    name: "items",
    value: { type: "json", value: [{ source: "post" }] },
  });

  expect(extractWebstudioFragment(data, "boxId").assets).toEqual([
    data.assets.get("post"),
  ]);
});

const insertStyles = ({
  data,
  breakpointId,
  styleSourceId,
  style,
}: {
  data: WebstudioData;
  breakpointId: string;
  styleSourceId: string;
  style: TemplateStyleDecl[];
}) => {
  for (const { state, property, value } of style) {
    const newStyleDecl = {
      breakpointId,
      styleSourceId,
      state,
      property: camelCaseProperty(property),
      value,
    };
    data.styles.set(getStyleDeclKey(newStyleDecl), newStyleDecl);
  }
};

test("extract the instance by id and all its descendants including slot instances", () => {
  const data = renderData(
    <Body ws:id="bodyId">
      <Box ws:id="boxId">
        <Slot>
          <Fragment></Fragment>
        </Slot>
      </Box>
      <Text ws:id="textId"></Text>
    </Body>
  );
  const { instances } = extractWebstudioFragment(data, "boxId");
  expect(instances).toEqual([
    expect.objectContaining({ component: "Box" }),
    expect.objectContaining({ component: "Slot" }),
    expect.objectContaining({ component: "Fragment" }),
  ]);
});

test("insert instances with slots", () => {
  const data = renderData(<Body ws:id="bodyId"></Body>);
  const fragment = renderTemplate(
    <Slot ws:id="slotId">
      <Fragment ws:id="fragmentId">
        <Box ws:id="boxId"></Box>
      </Fragment>
    </Slot>
  );
  expect(data.instances.size).toEqual(1);
  insertWebstudioFragmentCopy({
    data,
    fragment,
    availableVariables: [],
    projectId: "",
  });
  expect(data.instances.size).toEqual(4);
  insertWebstudioFragmentCopy({
    data,
    fragment,
    availableVariables: [],
    projectId: "",
  });
  expect(data.instances.size).toEqual(5);
  expect(Array.from(data.instances.values())).toEqual([
    expect.objectContaining({ component: "Body" }),
    // id of slot instances are preserved
    expect.objectContaining({ component: "Fragment", id: "fragmentId" }),
    expect.objectContaining({ component: "Box", id: "boxId" }),
    expect.objectContaining({ component: "Slot" }),
    expect.objectContaining({ component: "Slot" }),
  ]);
});

test("remap token selections in inserted slot content", () => {
  const data = renderData(<Body ws:id="bodyId"></Body>);
  const fragment = renderTemplate(
    <Slot ws:id="slotId">
      <Fragment ws:id="fragmentId">
        <HtmlEmbed
          ws:id="iconId"
          ws:tokens={[
            token(
              "Accordion Icon",
              css`
                color: red;
              `
            ),
          ]}
        />
      </Fragment>
    </Slot>
  );

  insertWebstudioFragmentCopy({
    data,
    fragment,
    availableVariables: [],
    projectId: "",
  });

  const [insertedTokenId] =
    data.styleSourceSelections.get("iconId")?.values ?? [];
  expect(data.styleSources.get(insertedTokenId)).toMatchObject({
    type: "token",
    name: "Accordion Icon",
  });
});

test("preserves legacy HtmlEmbed code when copying internal fragments", () => {
  const data = renderData(<Body ws:id="bodyId"></Body>);
  const fragment = renderTemplate(<HtmlEmbed code="<div><span></div>" />);

  insertWebstudioFragmentCopy({
    data,
    fragment,
    availableVariables: [],
    projectId: "",
  });

  expect(Array.from(data.props.values())).toContainEqual(
    expect.objectContaining({
      name: "code",
      type: "string",
      value: "<div><span></div>",
    })
  );
});

test("moves legacy Code Text properties into copied text content", () => {
  const data = renderData(<Body ws:id="bodyId" />);
  const fragment = renderTemplate(<CodeText code="const answer = 42;" />);

  insertWebstudioFragmentCopy({
    data,
    fragment,
    availableVariables: [],
    projectId: "",
  });

  const codeText = Array.from(data.instances.values()).find(
    (instance) => instance.component === "CodeText"
  );
  expect(codeText?.children).toEqual([
    { type: "text", value: "const answer = 42;" },
  ]);
  expect(
    Array.from(data.props.values()).find(
      (prop) => prop.instanceId === codeText?.id && prop.name === "code"
    )
  ).toBeUndefined();
});

test("insert instances with multiple roots", () => {
  const data = renderData(<Body ws:id="bodyId"></Body>);
  const fragment = renderTemplate(
    <>
      <Box>
        <Text></Text>
      </Box>
      <Box>
        <Text></Text>
      </Box>
    </>
  );
  expect(data.instances.size).toEqual(1);
  insertWebstudioFragmentCopy({
    data,
    fragment,
    availableVariables: [],
    projectId: "",
  });
  expect(data.instances.size).toEqual(5);
});

test("should add :root local styles", () => {
  const oldProject = createStub(
    <ws.root
      ws:id={ROOT_INSTANCE_ID}
      ws:style={css`
        color: red;
      `}
    >
      <Body></Body>
    </ws.root>
  );
  const newProject = createStub(<Body></Body>);
  const fragment = extractWebstudioFragment(oldProject, ROOT_INSTANCE_ID);
  insertWebstudioFragmentCopy({
    data: newProject,
    fragment,
    availableVariables: [],
    projectId: "",
  });
  expect(toCss(newProject)).toEqual(
    stripIndent(`
      @media all {
        :root:local {
          color: red
        }
      }
    `).trim()
  );
});

test("should merge :root local styles", () => {
  const oldProject = createStub(
    <ws.root
      ws:id={ROOT_INSTANCE_ID}
      ws:style={css`
        color: red;
      `}
    >
      <Body></Body>
    </ws.root>
  );
  const newProject = createStub(
    <ws.root
      ws:id={ROOT_INSTANCE_ID}
      ws:style={css`
        font-size: medium;
      `}
    >
      <Body></Body>
    </ws.root>
  );
  const fragment = extractWebstudioFragment(oldProject, ROOT_INSTANCE_ID);
  insertWebstudioFragmentCopy({
    data: newProject,
    fragment,
    availableVariables: [],
    projectId: "",
  });
  expect(toCss(newProject)).toEqual(
    stripIndent(`
      @media all {
        :root:local {
          font-size: medium;
          color: red
        }
      }
    `).trim()
  );
});

test("does not conflict when a breakpoint id is remapped during insertion", () => {
  const source = createStub(
    <ws.root
      ws:id={ROOT_INSTANCE_ID}
      ws:style={css`
        color: red;
      `}
    >
      <Body></Body>
    </ws.root>
  );
  const target = createStub(
    <ws.root
      ws:id={ROOT_INSTANCE_ID}
      ws:style={css`
        color: blue;
      `}
    >
      <Body></Body>
    </ws.root>
  );
  const sourceBreakpoint = source.breakpoints.values().next().value;
  const targetBreakpoint = target.breakpoints.values().next().value;
  const sourceStyle = source.styles.values().next().value;
  if (
    sourceBreakpoint === undefined ||
    targetBreakpoint === undefined ||
    sourceStyle === undefined
  ) {
    throw new Error("Expected root style fixtures");
  }
  source.breakpoints.clear();
  source.breakpoints.set(targetBreakpoint.id, {
    ...sourceBreakpoint,
    id: targetBreakpoint.id,
    minWidth: 640,
  });
  source.styles.clear();
  const remappedSourceStyle = {
    ...sourceStyle,
    breakpointId: targetBreakpoint.id,
  };
  source.styles.set(getStyleDeclKey(remappedSourceStyle), remappedSourceStyle);

  expect(
    detectFragmentRootStyleConflicts({
      fragment: extractWebstudioFragment(source, ROOT_INSTANCE_ID),
      targetData: target,
    })
  ).toEqual([]);
});

test("should copy local styles of duplicated instance", () => {
  const project = createStub(
    <Body>
      <Box
        ws:id="boxId"
        ws:style={css`
          color: red;
        `}
      ></Box>
    </Body>
  );
  const fragment = extractWebstudioFragment(project, "boxId");
  insertWebstudioFragmentCopy({
    data: project,
    fragment,
    availableVariables: [],
    projectId: "",
  });
  const newInstanceId = Array.from(project.instances.keys()).at(-1);
  expect(toCss(project)).toEqual(
    stripIndent(`
      @media all {
        boxId:local {
          color: red
        }
        ${newInstanceId}:local {
          color: red
        }
      }
    `).trim()
  );
  // modify original style
  insertStyles({
    data: project,
    breakpointId: "base",
    styleSourceId: project.styleSourceSelections.get("boxId")?.values[0] ?? "",
    style: css`
      font-size: medium;
    `,
  });
  expect(toCss(project)).toEqual(
    stripIndent(`
      @media all {
        boxId:local {
          color: red;
          font-size: medium
        }
        ${newInstanceId}:local {
          color: red
        }
      }
    `).trim()
  );
});

describe("props", () => {
  test("extract all props bound to fragment instances", () => {
    const data = renderData(
      <Body ws:id="bodyId" data-body="">
        <Box ws:id="boxId" data-box="">
          <Text ws:id="textId" data-text=""></Text>
        </Box>
      </Body>
    );
    const { props } = extractWebstudioFragment(data, "boxId");
    expect(props).toEqual([
      expect.objectContaining({ name: "data-box" }),
      expect.objectContaining({ name: "data-text" }),
    ]);
  });

  test("insert props with new ids", () => {
    const data = renderData(<Body ws:id="bodyId"></Body>);
    const fragment = renderTemplate(
      <Box ws:id="boxId" data-box="">
        <Text ws:id="textId" data-text=""></Text>
      </Box>
    );
    insertWebstudioFragmentCopy({
      data,
      fragment,
      availableVariables: [],
      projectId: "",
    });
    expect(Array.from(data.props.values())).toEqual([
      expect.objectContaining({
        id: expect.toSatisfy((value) => value !== fragment.props[0].id),
        name: "data-box",
      }),
      expect.objectContaining({
        id: expect.toSatisfy((value) => value !== fragment.props[1].id),
        name: "data-text",
      }),
    ]);
  });

  test("preserve ids when insert props from slots", () => {
    const data = renderData(<Body ws:id="bodyId"></Body>);
    const fragment = renderTemplate(
      <Slot>
        <Fragment>
          <Box ws:id="boxId" data-box="">
            <Text ws:id="textId" data-text=""></Text>
          </Box>
        </Fragment>
      </Slot>
    );
    insertWebstudioFragmentCopy({
      data,
      fragment,
      availableVariables: [],
      projectId: "",
    });
    expect(Array.from(data.props.values())).toEqual([
      expect.objectContaining({
        id: fragment.props[0].id,
        name: "data-box",
      }),
      expect.objectContaining({
        id: fragment.props[1].id,
        name: "data-text",
      }),
    ]);
  });
});

describe("variables", () => {
  test("extract variable", () => {
    const boxVariable = new Variable("Box Variable", "");
    const data = renderData(
      <Body ws:id="bodyId">
        <Box ws:id="boxId" vars={expression`${boxVariable}`}></Box>
      </Body>
    );
    const fragment = extractWebstudioFragment(data, "boxId");
    expect(fragment.dataSources).toEqual([
      expect.objectContaining({ id: "0", type: "variable" }),
    ]);
    expect(fragment.props).toEqual([
      expect.objectContaining({
        instanceId: "boxId",
        value: "$ws$dataSource$0",
      }),
    ]);
  });

  test("unset variable outside of scope", () => {
    const bodyVariable = new Variable("Body Variable", "");
    const data = renderData(
      <Body ws:id="bodyId" vars={expression`${bodyVariable}`}>
        <Box
          ws:id="boxId"
          vars={expression`${bodyVariable}`}
          action={
            new ActionValue(["state"], expression`${bodyVariable} = state`)
          }
        >
          {expression`${bodyVariable}`}
        </Box>
      </Body>
    );
    const fragment = extractWebstudioFragment(data, "boxId");
    expect(fragment.dataSources).toEqual([]);
    expect(fragment.props).toEqual([
      expect.objectContaining({
        instanceId: "boxId",
        value: "Body$32$Variable",
      }),
      expect.objectContaining({
        instanceId: "boxId",
        value: [
          {
            type: "execute",
            args: ["state"],
            code: "Body$32$Variable = state",
          },
        ],
      }),
    ]);
    expect(fragment.instances).toEqual([
      expect.objectContaining({
        id: "boxId",
        children: [
          {
            type: "expression",
            value: "Body$32$Variable",
            mode: "read",
          },
        ],
      }),
    ]);
  });

  test("insert variables with new ids", () => {
    const boxParameter = new Parameter("My Parameter");
    const data = renderData(<Body ws:id="bodyId"></Body>);
    const fragment = renderTemplate(
      <Box
        ws:id="boxId"
        vars={expression`${boxParameter}`}
        action={new ActionValue([], expression`${boxParameter}`)}
        parameter={boxParameter}
      >
        {expression`${boxParameter}`}
      </Box>
    );
    insertWebstudioFragmentCopy({
      data,
      fragment,
      availableVariables: [],
      projectId: "",
    });
    const [newDataSourceId] = data.dataSources.keys();
    expect(Array.from(data.dataSources.values())).toEqual([
      expect.objectContaining({
        id: expect.toSatisfy((value) => value !== fragment.dataSources[0].id),
        name: "My Parameter",
      }),
    ]);
    expect(Array.from(data.props.values())).toEqual([
      expect.objectContaining({
        name: "vars",
        value: encodeDataVariableId(newDataSourceId),
      }),
      expect.objectContaining({
        name: "action",
        value: [
          {
            type: "execute",
            args: [],
            code: encodeDataVariableId(newDataSourceId),
          },
        ],
      }),
      expect.objectContaining({
        name: "parameter",
        value: newDataSourceId,
      }),
    ]);
  });

  test("preserve ids when insert variables from portals", () => {
    const boxParameter = new Parameter("My Parameter");
    const data = renderData(<Body ws:id="bodyId"></Body>);
    const fragment = renderTemplate(
      <Slot>
        <Fragment>
          <Box
            ws:id="boxId"
            vars={expression`${boxParameter}`}
            action={new ActionValue([], expression`${boxParameter}`)}
            parameter={boxParameter}
          >
            {expression`${boxParameter}`}
          </Box>
        </Fragment>
      </Slot>
    );
    insertWebstudioFragmentCopy({
      data,
      fragment,
      availableVariables: [],
      projectId: "",
    });
    expect(Array.from(data.dataSources.values())).toEqual([
      expect.objectContaining({
        id: fragment.dataSources[0].id,
        name: "My Parameter",
      }),
    ]);
    expect(Array.from(data.props.values())).toEqual([
      expect.objectContaining({
        name: "vars",
        value: encodeDataVariableId(fragment.dataSources[0].id),
      }),
      expect.objectContaining({
        name: "action",
        value: [
          {
            type: "execute",
            args: [],
            code: encodeDataVariableId(fragment.dataSources[0].id),
          },
        ],
      }),
      expect.objectContaining({
        name: "parameter",
        value: fragment.dataSources[0].id,
      }),
    ]);
  });

  test("restore unset variables when insert fragment", () => {
    const bodyVariable = new Variable("Body Variable", "");
    const data = renderData(
      <Body ws:id="bodyId" vars={expression`${bodyVariable}`}>
        <Box
          ws:id="boxId"
          vars={expression`${bodyVariable} + unknownVariable`}
          action={
            new ActionValue(["state"], expression`${bodyVariable} = state`)
          }
        >
          {expression`${bodyVariable}`}
        </Box>
      </Body>
    );
    const fragment = extractWebstudioFragment(data, "boxId");
    insertWebstudioFragmentCopy({
      data,
      fragment,
      availableVariables: findAvailableVariables({
        ...data,
        startingInstanceId: "bodyId",
      }),
      projectId: "",
    });
    const newInstanceId = Array.from(data.instances.keys()).at(-1) ?? "";
    expect(newInstanceId).not.toEqual("boxId");
    expect(data.instances.get(newInstanceId)?.children).toEqual([
      { type: "expression", value: "$ws$dataSource$0", mode: "read" },
    ]);
    expect(
      Array.from(data.props.values()).filter(
        (item) => item.instanceId === newInstanceId
      )
    ).toEqual([
      expect.objectContaining({
        value: "$ws$dataSource$0 + unknownVariable",
      }),
      expect.objectContaining({
        value: [expect.objectContaining({ code: "$ws$dataSource$0 = state" })],
      }),
    ]);
  });
});

describe("resources", () => {
  test("extract resource variable with dependant variables", () => {
    const boxVariable = new Variable("Box Variable", "");
    const resourceVariable = new ResourceValue("Box Resource", {
      url: expression`${boxVariable}`,
      method: "get",
      searchParams: [{ name: "filter", value: expression`${boxVariable}` }],
      headers: [{ name: "auth", value: expression`${boxVariable}` }],
      body: expression`${boxVariable}`,
    });
    const data = renderData(
      <Body ws:id="bodyId">
        <Box ws:id="boxId" vars={expression`${resourceVariable}`}></Box>
      </Body>
    );
    const fragment = extractWebstudioFragment(data, "boxId");
    expect(fragment.dataSources).toEqual([
      expect.objectContaining({ id: "1", type: "variable" }),
      expect.objectContaining({ id: "0", type: "resource" }),
    ]);
    expect(fragment.resources).toEqual([
      expect.objectContaining({
        url: "$ws$dataSource$1",
        searchParams: [{ name: "filter", value: "$ws$dataSource$1" }],
        headers: [{ name: "auth", value: "$ws$dataSource$1" }],
        body: "$ws$dataSource$1",
      }),
    ]);
  });

  test("extract resource variable and unset variables outside of scope", () => {
    const bodyVariable = new Variable("Body Variable", "");
    const resourceVariable = new ResourceValue("Box Resource", {
      url: expression`${bodyVariable}`,
      method: "get",
      searchParams: [{ name: "filter", value: expression`${bodyVariable}` }],
      headers: [{ name: "auth", value: expression`${bodyVariable}` }],
      body: expression`${bodyVariable}`,
    });
    const data = renderData(
      <Body ws:id="bodyId" vars={expression`${bodyVariable}`}>
        <Box ws:id="boxId" vars={expression`${resourceVariable}`}></Box>
      </Body>
    );
    const fragment = extractWebstudioFragment(data, "boxId");
    expect(fragment.dataSources).toEqual([
      expect.objectContaining({ id: "1", type: "resource" }),
    ]);
    expect(fragment.resources).toEqual([
      expect.objectContaining({
        url: "Body$32$Variable",
        searchParams: [{ name: "filter", value: "Body$32$Variable" }],
        headers: [{ name: "auth", value: "Body$32$Variable" }],
        body: "Body$32$Variable",
      }),
    ]);
  });

  test("restore unset variables in resource variable", () => {
    const bodyVariable = new Variable("Body Variable", "");
    const resourceVariable = new ResourceValue("Box Resource", {
      url: expression`${bodyVariable}`,
      method: "get",
      searchParams: [{ name: "filter", value: expression`${bodyVariable}` }],
      headers: [{ name: "auth", value: expression`${bodyVariable}` }],
      body: expression`${bodyVariable}`,
    });
    const data = renderData(
      <Body ws:id="bodyId" vars={expression`${bodyVariable}`}>
        <Box ws:id="boxId" vars={expression`${resourceVariable}`}></Box>
      </Body>
    );
    const fragment = extractWebstudioFragment(data, "boxId");
    insertWebstudioFragmentCopy({
      data,
      fragment,
      availableVariables: findAvailableVariables({
        ...data,
        startingInstanceId: "bodyId",
      }),
      projectId: "",
    });
    const newInstanceId = Array.from(data.instances.keys()).at(-1);
    expect(newInstanceId).not.toEqual("boxId");
    expect(Array.from(data.resources.values())).toEqual([
      expect.objectContaining({
        url: "$ws$dataSource$0",
        searchParams: [{ name: "filter", value: "$ws$dataSource$0" }],
        headers: [{ name: "auth", value: "$ws$dataSource$0" }],
        body: "$ws$dataSource$0",
      }),
      expect.objectContaining({
        url: "$ws$dataSource$0",
        searchParams: [{ name: "filter", value: "$ws$dataSource$0" }],
        headers: [{ name: "auth", value: "$ws$dataSource$0" }],
        body: "$ws$dataSource$0",
      }),
    ]);
  });

  test("extract resource prop with dependant variables", () => {
    const boxVariable = new Variable("Box Variable", "");
    const resourceProp = new ResourceValue("Box Resource", {
      url: expression`${boxVariable}`,
      method: "get",
      searchParams: [{ name: "filter", value: expression`${boxVariable}` }],
      headers: [{ name: "auth", value: expression`${boxVariable}` }],
      body: expression`${boxVariable}`,
    });
    const data = renderData(
      <Body ws:id="bodyId">
        <Box ws:id="boxId" resource={resourceProp}></Box>
      </Body>
    );
    const fragment = extractWebstudioFragment(data, "boxId");
    expect(fragment.dataSources).toEqual([
      expect.objectContaining({ id: "1", type: "variable" }),
    ]);
    expect(fragment.resources).toEqual([
      expect.objectContaining({
        url: "$ws$dataSource$1",
        searchParams: [{ name: "filter", value: "$ws$dataSource$1" }],
        headers: [{ name: "auth", value: "$ws$dataSource$1" }],
        body: "$ws$dataSource$1",
      }),
    ]);
  });

  test("extract resource prop and unset variables outside of scope", () => {
    const bodyVariable = new Variable("Body Variable", "");
    const resourceProp = new ResourceValue("Box Resource", {
      url: expression`${bodyVariable}`,
      method: "get",
      searchParams: [{ name: "filter", value: expression`${bodyVariable}` }],
      headers: [{ name: "auth", value: expression`${bodyVariable}` }],
      body: expression`${bodyVariable}`,
    });
    const data = renderData(
      <Body ws:id="bodyId" vars={expression`${bodyVariable}`}>
        <Box ws:id="boxId" resource={resourceProp}></Box>
      </Body>
    );
    const fragment = extractWebstudioFragment(data, "boxId");
    expect(fragment.dataSources).toEqual([]);
    expect(fragment.resources).toEqual([
      expect.objectContaining({
        url: "Body$32$Variable",
        searchParams: [{ name: "filter", value: "Body$32$Variable" }],
        headers: [{ name: "auth", value: "Body$32$Variable" }],
        body: "Body$32$Variable",
      }),
    ]);
  });

  test("restore unset variables in resource prop", () => {
    const bodyVariable = new Variable("Body Variable", "");
    const resourceProp = new ResourceValue("Box Resource", {
      url: expression`${bodyVariable}`,
      method: "get",
      searchParams: [{ name: "filter", value: expression`${bodyVariable}` }],
      headers: [{ name: "auth", value: expression`${bodyVariable}` }],
      body: expression`${bodyVariable}`,
    });
    const data = renderData(
      <Body ws:id="bodyId" vars={expression`${bodyVariable}`}>
        <Box ws:id="boxId" resource={resourceProp}></Box>
      </Body>
    );
    const fragment = extractWebstudioFragment(data, "boxId");
    insertWebstudioFragmentCopy({
      data,
      fragment,
      availableVariables: findAvailableVariables({
        ...data,
        startingInstanceId: "bodyId",
      }),
      projectId: "",
    });
    const newInstanceId = Array.from(data.instances.keys()).at(-1);
    expect(newInstanceId).not.toEqual("boxId");
    expect(Array.from(data.resources.values())).toEqual([
      expect.objectContaining({
        url: "$ws$dataSource$0",
        searchParams: [{ name: "filter", value: "$ws$dataSource$0" }],
        headers: [{ name: "auth", value: "$ws$dataSource$0" }],
        body: "$ws$dataSource$0",
      }),
      expect.objectContaining({
        url: "$ws$dataSource$0",
        searchParams: [{ name: "filter", value: "$ws$dataSource$0" }],
        headers: [{ name: "auth", value: "$ws$dataSource$0" }],
        body: "$ws$dataSource$0",
      }),
    ]);
  });

  test("insert resources with new ids", () => {
    const boxVariable = new Variable("Box Variable", "");
    const resourceProp = new ResourceValue("Box Resource", {
      url: expression`${boxVariable}`,
      method: "get",
      searchParams: [{ name: "filter", value: expression`${boxVariable}` }],
      headers: [{ name: "auth", value: expression`${boxVariable}` }],
      body: expression`${boxVariable}`,
    });
    const resourceVariable = new ResourceValue("Box Resource", {
      url: expression`${boxVariable}`,
      method: "get",
      searchParams: [{ name: "filter", value: expression`${boxVariable}` }],
      headers: [{ name: "auth", value: expression`${boxVariable}` }],
      body: expression`${boxVariable}`,
    });
    const data = renderData(<Body ws:id="bodyId"></Body>);
    const fragment = renderTemplate(
      <Box
        ws:id="boxId"
        action={resourceProp}
        vars={expression`${resourceVariable}`}
      ></Box>
    );
    insertWebstudioFragmentCopy({
      data,
      fragment,
      availableVariables: [],
      projectId: "",
    });
    const [newPropResourceId, newVariableResourceId] = data.resources.keys();
    const [newBoxVariableId] = data.dataSources.keys();
    const newVariableIdentifier = encodeDataVariableId(newBoxVariableId);
    expect(Array.from(data.dataSources.values())).toEqual([
      expect.objectContaining({
        name: "Box Variable",
      }),
      expect.objectContaining({
        name: "Box Resource",
        resourceId: newVariableResourceId,
      }),
    ]);
    expect(Array.from(data.resources.values())).toEqual([
      expect.objectContaining({
        id: expect.toSatisfy((value) => value !== fragment.resources[0].id),
        url: newVariableIdentifier,
        searchParams: [{ name: "filter", value: newVariableIdentifier }],
        headers: [{ name: "auth", value: newVariableIdentifier }],
        body: newVariableIdentifier,
      }),
      expect.objectContaining({
        id: expect.toSatisfy((value) => value !== fragment.resources[1].id),
        url: newVariableIdentifier,
        searchParams: [{ name: "filter", value: newVariableIdentifier }],
        headers: [{ name: "auth", value: newVariableIdentifier }],
        body: newVariableIdentifier,
      }),
    ]);
    expect(Array.from(data.props.values())).toEqual([
      expect.objectContaining({
        name: "action",
        value: newPropResourceId,
      }),
      expect.objectContaining({ name: "vars" }),
    ]);
  });

  test("preserve ids when insert resource from slot", () => {
    const boxVariable = new Variable("Box Variable", "");
    const resourceProp = new ResourceValue("Box Resource", {
      url: expression`${boxVariable}`,
      method: "get",
      searchParams: [{ name: "filter", value: expression`${boxVariable}` }],
      headers: [{ name: "auth", value: expression`${boxVariable}` }],
      body: expression`${boxVariable}`,
    });
    const resourceVariable = new ResourceValue("Box Resource", {
      url: expression`${boxVariable}`,
      method: "get",
      searchParams: [{ name: "filter", value: expression`${boxVariable}` }],
      headers: [{ name: "auth", value: expression`${boxVariable}` }],
      body: expression`${boxVariable}`,
    });
    const data = renderData(<Body ws:id="bodyId"></Body>);
    const fragment = renderTemplate(
      <Slot ws:id="slotId">
        <Fragment ws:id="fragmentId">
          <Box
            ws:id="boxId"
            action={resourceProp}
            vars={expression`${resourceVariable}`}
          ></Box>
        </Fragment>
      </Slot>
    );
    insertWebstudioFragmentCopy({
      data,
      fragment,
      availableVariables: [],
      projectId: "",
    });
    expect(Array.from(data.dataSources.values())).toEqual([
      expect.objectContaining({
        name: "Box Variable",
      }),
      expect.objectContaining({
        name: "Box Resource",
        resourceId: fragment.resources[1].id,
      }),
    ]);
    const oldVariableIdentifier = encodeDataVariableId(
      fragment.dataSources[0].id
    );
    expect(Array.from(data.resources.values())).toEqual([
      expect.objectContaining({
        id: fragment.resources[0].id,
        url: oldVariableIdentifier,
        searchParams: [{ name: "filter", value: oldVariableIdentifier }],
        headers: [{ name: "auth", value: oldVariableIdentifier }],
        body: oldVariableIdentifier,
      }),
      expect.objectContaining({
        id: fragment.resources[1].id,
        url: oldVariableIdentifier,
        searchParams: [{ name: "filter", value: oldVariableIdentifier }],
        headers: [{ name: "auth", value: oldVariableIdentifier }],
        body: oldVariableIdentifier,
      }),
    ]);
    expect(Array.from(data.props.values())).toEqual([
      expect.objectContaining({
        name: "action",
        value: fragment.resources[0].id,
      }),
      expect.objectContaining({ name: "vars" }),
    ]);
  });
});

describe("keyframes", () => {
  const createTargetDataWithBaseBreakpoint = () => {
    const baseBreakpointId = "base";
    const targetData: WebstudioData = {
      ...renderData(<Body ws:id="bodyId" />),
      pages: createDefaultPages({
        rootInstanceId: "bodyId",
        homePageId: "pageId",
      }),
    };
    targetData.breakpoints.set(baseBreakpointId, {
      id: baseBreakpointId,
      label: "Base",
    });
    return { targetData, baseBreakpointId };
  };

  const createOpacityKeyframes = (
    ...opacities: number[]
  ): StyleDecl["value"] => ({
    type: "keyframes",
    value: opacities.map((value, index) => ({
      offset: opacities.length === 1 ? 0 : index / (opacities.length - 1),
      styles: { opacity: { type: "unit", unit: "number", value } },
    })),
  });

  test("copies referenced Global Root keyframes with an instance subtree", () => {
    const source = renderData(
      <Body ws:id="sourceBody">
        <Box ws:id="animatedBox" />
      </Body>
    );
    const breakpointId = source.breakpoints.keys().next().value!;
    source.styleSources.set("source-root-local", {
      type: "local",
      id: "source-root-local",
    });
    source.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["source-root-local"],
    });
    source.styleSources.set("animated-local", {
      type: "local",
      id: "animated-local",
    });
    source.styleSourceSelections.set("animatedBox", {
      instanceId: "animatedBox",
      values: ["animated-local"],
    });
    const keyframes: StyleDecl = {
      styleSourceId: "source-root-local",
      breakpointId,
      property: "@keyframes fadeIn",
      value: createOpacityKeyframes(0, 1),
    };
    const unusedKeyframes: StyleDecl = {
      ...keyframes,
      property: "@keyframes unused",
    };
    const animation: StyleDecl = {
      styleSourceId: "animated-local",
      breakpointId,
      property: "animationName",
      value: { type: "unparsed", value: "fadeIn" },
    };
    source.styles.set(getStyleDeclKey(keyframes), keyframes);
    source.styles.set(getStyleDeclKey(unusedKeyframes), unusedKeyframes);
    source.styles.set(getStyleDeclKey(animation), animation);

    const fragment = extractWebstudioFragment(source, "animatedBox");

    expect(fragment.styles).toContainEqual(keyframes);
    expect(fragment.styles).not.toContainEqual(unusedKeyframes);
    expect(fragment.styleSourceSelections).toContainEqual({
      instanceId: ROOT_INSTANCE_ID,
      values: ["source-root-local"],
    });

    const target = renderData(<Body ws:id="targetBody" />);
    const targetBreakpointId = target.breakpoints.keys().next().value!;
    target.styleSources.set("target-root-local", {
      type: "local",
      id: "target-root-local",
    });
    target.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["target-root-local"],
    });
    insertWebstudioFragmentCopy({
      data: target,
      fragment,
      availableVariables: [],
      projectId: "target-project",
    });

    expect(
      Array.from(target.styles.values()).some(
        (style) =>
          style.styleSourceId === "target-root-local" &&
          style.breakpointId === targetBreakpointId &&
          style.property === "@keyframes fadeIn"
      )
    ).toBe(true);
    expect(
      Array.from(target.styles.values()).some(
        (style) =>
          style.property === "animationName" &&
          style.value.type === "unparsed" &&
          style.value.value === "fadeIn"
      )
    ).toBe(true);
  });

  test("normalizes keyframe stop property names when inserting a fragment with :root @keyframes", () => {
    const source = renderData(
      <Body ws:id="sourceBody">
        <Box ws:id="animatedBox" />
      </Body>
    );
    const sourceBreakpointId = source.breakpoints.keys().next().value!;
    source.styleSources.set("source-root-local", {
      type: "local",
      id: "source-root-local",
    });
    source.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["source-root-local"],
    });
    source.styleSources.set("box-local", {
      type: "local",
      id: "box-local",
    });
    source.styleSourceSelections.set("animatedBox", {
      instanceId: "animatedBox",
      values: ["box-local"],
    });
    const rawKeyframes: StyleDecl = {
      styleSourceId: "source-root-local",
      breakpointId: sourceBreakpointId,
      property: "@keyframes mixedCaseStops",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: {
              backgroundColor: { type: "keyword", value: "red" },
              "BORDER-TOP-COLOR": { type: "keyword", value: "blue" },
              "--BrandAccent": { type: "keyword", value: "green" },
            },
          },
          {
            offset: 1,
            styles: {
              opacity: { type: "unit", unit: "number", value: 1 },
            },
          },
        ],
      },
    };
    const boxAnim: StyleDecl = {
      styleSourceId: "box-local",
      breakpointId: sourceBreakpointId,
      property: "animationName",
      value: { type: "unparsed", value: "mixedCaseStops" },
    };
    source.styles.set(getStyleDeclKey(rawKeyframes), rawKeyframes);
    source.styles.set(getStyleDeclKey(boxAnim), boxAnim);

    const fragment = extractWebstudioFragment(source, "animatedBox");

    const target = renderData(<Body ws:id="targetBody" />);
    const targetBreakpointId = target.breakpoints.keys().next().value!;
    target.styleSources.set("target-root-local", {
      type: "local",
      id: "target-root-local",
    });
    target.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["target-root-local"],
    });
    insertWebstudioFragmentCopy({
      data: target,
      fragment,
      availableVariables: [],
      projectId: "target-project",
    });

    const inserted = Array.from(target.styles.values()).find(
      (style) =>
        style.styleSourceId === "target-root-local" &&
        style.breakpointId === targetBreakpointId &&
        style.property === "@keyframes mixedCaseStops"
    );
    expect(inserted?.value).toEqual({
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: {
            "background-color": { type: "keyword", value: "red" },
            "border-top-color": { type: "keyword", value: "blue" },
            "--BrandAccent": { type: "keyword", value: "green" },
          },
        },
        {
          offset: 1,
          styles: {
            opacity: { type: "unit", unit: "number", value: 1 },
          },
        },
      ],
    });
  });

  test("resolves conflicting pasted global @keyframes with keepBoth while preserving HtmlEmbed comments", () => {
    const { targetData, baseBreakpointId } =
      createTargetDataWithBaseBreakpoint();
    targetData.styleSources.set("root-local", {
      type: "local",
      id: "root-local",
    });
    targetData.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["root-local"],
    });
    const existingFadeIn: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: baseBreakpointId,
      property: "@keyframes fadeIn",
      value: createOpacityKeyframes(0, 1),
    };
    targetData.styles.set(getStyleDeclKey(existingFadeIn), existingFadeIn);

    const incomingFragment: WebstudioFragment = {
      children: [
        { type: "id", value: "pastedBox" },
        { type: "id", value: "pastedEmbed" },
      ],
      instances: [
        {
          type: "instance",
          id: "pastedBox",
          component: "Box",
          children: [],
        },
        {
          type: "instance",
          id: "pastedEmbed",
          component: "HtmlEmbed",
          children: [],
        },
      ],
      props: [
        {
          id: "embed-code",
          instanceId: "pastedEmbed",
          name: "code",
          type: "string",
          value: `<style>
  /* preserve header comment */
  div {
    /* preserve inline comment */
    animation: /* fast */ fadeIn 1s ease !important;
    animation-name: fadeIn, /* keep */ externalSpin;
    color: rebeccapurple;
  }
  @keyframes fadeIn {
    from { opacity: 0; }
    to { opacity: 1; }
  }
</style>`,
        },
      ],
      dataSources: [],
      resources: [],
      breakpoints: [{ id: baseBreakpointId, label: "Base" }],
      assets: [],
      styleSources: [
        { type: "local", id: "in-root" },
        { type: "local", id: "in-box" },
      ],
      styleSourceSelections: [
        { instanceId: ROOT_INSTANCE_ID, values: ["in-root"] },
        { instanceId: "pastedBox", values: ["in-box"] },
      ],
      styles: [
        {
          styleSourceId: "in-root",
          breakpointId: baseBreakpointId,
          property: "@keyframes fadeIn",
          value: createOpacityKeyframes(0.3, 1),
        },
        {
          styleSourceId: "in-box",
          breakpointId: baseBreakpointId,
          property: "animationName",
          value: {
            type: "layers",
            value: [
              {
                type: "unparsed",
                value: "fadeIn",
              },
            ],
          },
        },
      ],
    };

    const conflicts = detectFragmentRootStyleConflicts({
      fragment: incomingFragment,
      targetData,
    });
    expect(conflicts).toHaveLength(1);

    const resolved = resolveFragmentRootStyleConflicts({
      fragment: incomingFragment,
      targetData,
      resolution: "keepBoth",
    });

    expect(
      resolved.styles.some((style) => style.property === "@keyframes fadeIn-1")
    ).toBe(true);
    expect(resolved.props[0]).toEqual(
      expect.objectContaining({
        value: `<style>
  /* preserve header comment */
  div {
    /* preserve inline comment */
    animation: /* fast */ fadeIn-1 1s ease !important;
    animation-name: fadeIn-1, /* keep */ externalSpin;
    color: rebeccapurple;
  }
  @keyframes fadeIn {
    from { opacity: 0; }
    to { opacity: 1; }
  }
</style>`,
      })
    );

    insertWebstudioFragmentCopy({
      data: targetData,
      fragment: resolved,
      availableVariables: [],
      projectId: "",
    });

    const rootStyleDecls = Array.from(targetData.styles.values()).filter(
      (style) => style.styleSourceId === "root-local"
    );
    expect(rootStyleDecls.map((style) => style.property).sort()).toEqual([
      "@keyframes fadeIn",
      "@keyframes fadeIn-1",
    ]);

    const pastedAnimDecl = Array.from(targetData.styles.values()).find(
      (style) => style.property === "animationName"
    );
    expect(pastedAnimDecl?.value).toEqual({
      type: "layers",
      value: [
        {
          type: "unparsed",
          value: "fadeIn-1",
        },
      ],
    });
  });

  test("resolves conflicting pasted global @keyframes with ours and theirs", () => {
    const createScenario = () => {
      const { targetData, baseBreakpointId } =
        createTargetDataWithBaseBreakpoint();
      targetData.styleSources.set("root-local", {
        type: "local",
        id: "root-local",
      });
      targetData.styleSourceSelections.set(ROOT_INSTANCE_ID, {
        instanceId: ROOT_INSTANCE_ID,
        values: ["root-local"],
      });
      const existingPulse: StyleDecl = {
        styleSourceId: "root-local",
        breakpointId: baseBreakpointId,
        property: "@keyframes pulse",
        value: createOpacityKeyframes(0.2, 1),
      };
      targetData.styles.set(getStyleDeclKey(existingPulse), existingPulse);

      const incomingFragment: WebstudioFragment = {
        children: [{ type: "id", value: "pastedBox" }],
        instances: [
          {
            type: "instance",
            id: "pastedBox",
            component: "Box",
            children: [],
          },
        ],
        props: [],
        dataSources: [],
        resources: [],
        breakpoints: [{ id: baseBreakpointId, label: "Base" }],
        assets: [],
        styleSources: [{ type: "local", id: "in-root" }],
        styleSourceSelections: [
          { instanceId: ROOT_INSTANCE_ID, values: ["in-root"] },
        ],
        styles: [
          {
            styleSourceId: "in-root",
            breakpointId: baseBreakpointId,
            property: "@keyframes pulse",
            value: createOpacityKeyframes(0.8, 1),
          },
          {
            styleSourceId: "in-root",
            breakpointId: baseBreakpointId,
            property: "@keyframes slideIn",
            value: createOpacityKeyframes(0, 1),
          },
        ],
      };

      return { targetData, incomingFragment };
    };

    const oursScenario = createScenario();
    const resolvedOurs = resolveFragmentRootStyleConflicts({
      fragment: oursScenario.incomingFragment,
      targetData: oursScenario.targetData,
      resolution: "ours",
    });
    insertWebstudioFragmentCopy({
      data: oursScenario.targetData,
      fragment: resolvedOurs,
      availableVariables: [],
      projectId: "",
    });
    const oursRootStyles = Array.from(oursScenario.targetData.styles.values());
    expect(
      oursRootStyles.find((s) => s.property === "@keyframes pulse")?.value
    ).toEqual(createOpacityKeyframes(0.2, 1));
    expect(
      oursRootStyles.find((s) => s.property === "@keyframes slideIn")?.value
    ).toEqual(createOpacityKeyframes(0, 1));

    const theirsScenario = createScenario();
    const resolvedTheirs = resolveFragmentRootStyleConflicts({
      fragment: theirsScenario.incomingFragment,
      targetData: theirsScenario.targetData,
      resolution: "theirs",
    });
    insertWebstudioFragmentCopy({
      data: theirsScenario.targetData,
      fragment: resolvedTheirs,
      availableVariables: [],
      projectId: "",
    });
    const theirsRootStyles = Array.from(
      theirsScenario.targetData.styles.values()
    );
    expect(
      theirsRootStyles.find((s) => s.property === "@keyframes pulse")?.value
    ).toEqual(createOpacityKeyframes(0.8, 1));
    expect(
      theirsRootStyles.find((s) => s.property === "@keyframes slideIn")?.value
    ).toEqual(createOpacityKeyframes(0, 1));
  });

  test("treats identical :root @keyframes as non-conflicting", () => {
    const { targetData, baseBreakpointId } =
      createTargetDataWithBaseBreakpoint();
    targetData.styleSources.set("root-local", {
      type: "local",
      id: "root-local",
    });
    targetData.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["root-local"],
    });
    const existingSteady: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: baseBreakpointId,
      property: "@keyframes steady",
      value: createOpacityKeyframes(0, 1),
    };
    targetData.styles.set(getStyleDeclKey(existingSteady), existingSteady);

    const incomingFragment: WebstudioFragment = {
      children: [{ type: "id", value: "pastedBox" }],
      instances: [
        {
          type: "instance",
          id: "pastedBox",
          component: "Box",
          children: [],
        },
      ],
      props: [],
      dataSources: [],
      resources: [],
      breakpoints: [{ id: baseBreakpointId, label: "Base" }],
      assets: [],
      styleSources: [{ type: "local", id: "in-root" }],
      styleSourceSelections: [
        { instanceId: ROOT_INSTANCE_ID, values: ["in-root"] },
      ],
      styles: [
        {
          styleSourceId: "in-root",
          breakpointId: baseBreakpointId,
          property: "@keyframes steady",
          value: createOpacityKeyframes(0, 1),
        },
      ],
    };

    expect(
      detectFragmentRootStyleConflicts({
        fragment: incomingFragment,
        targetData,
      })
    ).toEqual([]);
  });

  test("content-mode insertion preserves existing :root styleSourceSelections when fragment contains :root @keyframes", () => {
    const { targetData, baseBreakpointId } =
      createTargetDataWithBaseBreakpoint();
    targetData.styleSources.set("root-token", {
      type: "token",
      id: "root-token",
      name: "RootToken",
    });
    targetData.styleSources.set("root-local", {
      type: "local",
      id: "root-local",
    });
    targetData.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["root-token", "root-local"],
    });
    const existingKf: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: baseBreakpointId,
      property: "@keyframes existingFade",
      value: createOpacityKeyframes(0, 1),
    };
    targetData.styles.set(getStyleDeclKey(existingKf), existingKf);

    const incomingFragment: WebstudioFragment = {
      children: [{ type: "id", value: "pastedBox" }],
      instances: [
        {
          type: "instance",
          id: "pastedBox",
          component: "Box",
          children: [],
        },
      ],
      props: [],
      dataSources: [],
      resources: [],
      breakpoints: [{ id: baseBreakpointId, label: "Base" }],
      assets: [],
      styleSources: [
        { type: "local", id: "in-root" },
        { type: "local", id: "in-box" },
      ],
      styleSourceSelections: [
        { instanceId: ROOT_INSTANCE_ID, values: ["in-root"] },
        { instanceId: "pastedBox", values: ["in-box"] },
      ],
      styles: [
        {
          styleSourceId: "in-root",
          breakpointId: baseBreakpointId,
          property: "@keyframes incomingFade",
          value: createOpacityKeyframes(0.2, 1),
        },
        {
          styleSourceId: "in-box",
          breakpointId: baseBreakpointId,
          property: "animationName",
          value: { type: "unparsed", value: "incomingFade" },
        },
      ],
    };

    insertWebstudioFragmentCopy({
      data: targetData,
      fragment: incomingFragment,
      availableVariables: [],
      projectId: "project-id",
      contentMode: true,
    });

    expect(targetData.styleSourceSelections.get(ROOT_INSTANCE_ID)).toEqual({
      instanceId: ROOT_INSTANCE_ID,
      values: ["root-token", "root-local"],
    });
    expect(targetData.styles.get(getStyleDeclKey(existingKf))).toEqual(
      existingKf
    );
  });

  test("extractWebstudioFragment(data, ROOT_INSTANCE_ID) does not duplicate :root selections or @keyframes", () => {
    const { targetData, baseBreakpointId } =
      createTargetDataWithBaseBreakpoint();
    targetData.styleSources.set("root-local", {
      type: "local",
      id: "root-local",
    });
    targetData.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["root-local"],
    });
    const rootKf: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: baseBreakpointId,
      property: "@keyframes fadeIn",
      value: createOpacityKeyframes(0, 1),
    };
    const rootAnim: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: baseBreakpointId,
      property: "animationName",
      value: { type: "unparsed", value: "fadeIn" },
    };
    targetData.styles.set(getStyleDeclKey(rootKf), rootKf);
    targetData.styles.set(getStyleDeclKey(rootAnim), rootAnim);

    const extracted = extractWebstudioFragment(targetData, ROOT_INSTANCE_ID);
    expect(
      extracted.styleSourceSelections.filter(
        (selection) => selection.instanceId === ROOT_INSTANCE_ID
      )
    ).toHaveLength(1);
    expect(
      extracted.styles.filter((style) => style.property === "@keyframes fadeIn")
    ).toHaveLength(1);
  });

  test("extractWebstudioFragment omits referenced :root @keyframes when includeRootKeyframes is false", () => {
    const { targetData, baseBreakpointId } =
      createTargetDataWithBaseBreakpoint();
    targetData.instances.set("box", {
      type: "instance",
      id: "box",
      component: "Box",
      children: [],
    });
    targetData.styleSources.set("root-local", {
      type: "local",
      id: "root-local",
    });
    targetData.styleSources.set("box-local", {
      type: "local",
      id: "box-local",
    });
    targetData.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["root-local"],
    });
    targetData.styleSourceSelections.set("box", {
      instanceId: "box",
      values: ["box-local"],
    });
    const rootKf: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: baseBreakpointId,
      property: "@keyframes fadeIn",
      value: createOpacityKeyframes(0, 1),
    };
    const boxAnim: StyleDecl = {
      styleSourceId: "box-local",
      breakpointId: baseBreakpointId,
      property: "animationName",
      value: { type: "unparsed", value: "fadeIn" },
    };
    targetData.styles.set(getStyleDeclKey(rootKf), rootKf);
    targetData.styles.set(getStyleDeclKey(boxAnim), boxAnim);

    const withRoot = extractWebstudioFragment(targetData, "box");
    expect(
      withRoot.styles.some((style) => style.property === "@keyframes fadeIn")
    ).toBe(true);

    const withoutRoot = extractWebstudioFragment(targetData, "box", {
      includeRootKeyframes: false,
    });
    expect(
      withoutRoot.styleSourceSelections.some(
        (selection) => selection.instanceId === ROOT_INSTANCE_ID
      )
    ).toBe(false);
    expect(
      withoutRoot.styles.some((style) => style.property === "@keyframes fadeIn")
    ).toBe(false);
    expect(
      withoutRoot.styles.some((style) => style.property === "animationName")
    ).toBe(true);
  });

  test("extractWebstudioFragment copies and keepBoth renames :root @keyframes referenced via var() fallbacks in HtmlEmbed style tags", () => {
    const { targetData, baseBreakpointId } =
      createTargetDataWithBaseBreakpoint();
    targetData.instances.set("embed", {
      type: "instance",
      id: "embed",
      component: "HtmlEmbed",
      children: [],
    });
    targetData.props.set("embed-code", {
      id: "embed-code",
      instanceId: "embed",
      name: "code",
      type: "string",
      value: `<style>
        .card { animation-name: var(--name, fadeIn); }
        .hero { animation: 1s ease var(--anim, var(--fallback, fadeIn)); }
      </style>`,
    });
    targetData.styleSources.set("root-local", {
      type: "local",
      id: "root-local",
    });
    targetData.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["root-local"],
    });
    const existingFadeIn: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: baseBreakpointId,
      property: "@keyframes fadeIn",
      value: createOpacityKeyframes(0, 1),
    };
    targetData.styles.set(getStyleDeclKey(existingFadeIn), existingFadeIn);

    const extracted = extractWebstudioFragment(targetData, "embed");
    expect(
      extracted.styles.some((style) => style.property === "@keyframes fadeIn")
    ).toBe(true);

    const conflictingFragment: WebstudioFragment = {
      ...extracted,
      styles: extracted.styles.map((style) =>
        style.property === "@keyframes fadeIn"
          ? { ...style, value: createOpacityKeyframes(0.4, 1) }
          : style
      ),
    };
    const resolved = resolveFragmentRootStyleConflicts({
      fragment: conflictingFragment,
      targetData,
      resolution: "keepBoth",
    });
    expect(
      resolved.styles.some((style) => style.property === "@keyframes fadeIn-1")
    ).toBe(true);
    expect(resolved.props[0]).toEqual(
      expect.objectContaining({
        value: `<style>
        .card { animation-name: var(--name, fadeIn-1); }
        .hero { animation: 1s ease var(--anim, var(--fallback, fadeIn-1)); }
      </style>`,
      })
    );
  });

  test("extractWebstudioFragment copies :root @keyframes referenced inside HtmlEmbed @supports and range @media rules", () => {
    const { targetData, baseBreakpointId } =
      createTargetDataWithBaseBreakpoint();
    targetData.instances.set("embed", {
      type: "instance",
      id: "embed",
      component: "HtmlEmbed",
      children: [],
    });
    targetData.props.set("embed-code", {
      id: "embed-code",
      instanceId: "embed",
      name: "code",
      type: "string",
      value: `<style>
        @supports (animation-timeline: scroll()) { .a { animation: reveal 1s; } }
        @media (width > 600px) { .b { animation-name: slideIn; } }
      </style>`,
    });
    targetData.styleSources.set("root-local", {
      type: "local",
      id: "root-local",
    });
    targetData.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["root-local"],
    });
    for (const name of ["reveal", "slideIn", "unused"]) {
      const decl: StyleDecl = {
        styleSourceId: "root-local",
        breakpointId: baseBreakpointId,
        property: `@keyframes ${name}`,
        value: createOpacityKeyframes(0, 1),
      };
      targetData.styles.set(getStyleDeclKey(decl), decl);
    }

    const extracted = extractWebstudioFragment(targetData, "embed");
    expect(
      extracted.styles
        .filter((style) => style.property.startsWith("@keyframes "))
        .map((style) => style.property)
        .sort()
    ).toEqual(["@keyframes reveal", "@keyframes slideIn"]);
  });

  test("resolves multi-breakpoint @keyframes conflicts cleanly for ours, detects conflicts across multiple :root local sources, and merges :root selections", () => {
    const { targetData, baseBreakpointId } =
      createTargetDataWithBaseBreakpoint();
    const mobileBpId = "mobile";
    targetData.breakpoints.set(mobileBpId, {
      id: mobileBpId,
      label: "Mobile",
      maxWidth: 767,
    });
    targetData.styleSources.set("root-local-1", {
      type: "local",
      id: "root-local-1",
    });
    targetData.styleSources.set("root-local-2", {
      type: "local",
      id: "root-local-2",
    });
    targetData.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["root-local-1", "root-local-2"],
    });
    const existingBase: StyleDecl = {
      styleSourceId: "root-local-1",
      breakpointId: baseBreakpointId,
      property: "@keyframes fadeIn",
      value: createOpacityKeyframes(0, 1),
    };
    targetData.styles.set(getStyleDeclKey(existingBase), existingBase);

    const incomingFragment: WebstudioFragment = {
      children: [{ type: "id", value: "box" }],
      instances: [
        { type: "instance", id: "box", component: "Box", children: [] },
      ],
      props: [],
      dataSources: [],
      resources: [],
      breakpoints: [
        { id: baseBreakpointId, label: "Base" },
        { id: mobileBpId, label: "Mobile", maxWidth: 767 },
      ],
      assets: [],
      styleSources: [{ type: "local", id: "in-root" }],
      styleSourceSelections: [
        { instanceId: ROOT_INSTANCE_ID, values: ["in-root"] },
      ],
      styles: [
        {
          styleSourceId: "in-root",
          breakpointId: baseBreakpointId,
          property: "@keyframes fadeIn",
          value: createOpacityKeyframes(0.4, 1),
        },
        {
          styleSourceId: "in-root",
          breakpointId: mobileBpId,
          property: "@keyframes fadeIn",
          value: createOpacityKeyframes(0.6, 1),
        },
        {
          styleSourceId: "in-root",
          breakpointId: baseBreakpointId,
          property: "@keyframes otherAnim",
          value: createOpacityKeyframes(0, 1),
        },
      ],
    };

    // Detects conflicts against root-local-1 even when root-local-2 comes later,
    // exposing both differing (base) and extra incoming (mobile) variants.
    const conflicts = detectFragmentRootStyleConflicts({
      fragment: incomingFragment,
      targetData,
    });
    expect(conflicts).toHaveLength(2);
    expect(
      conflicts.every(
        (conflict) => conflict.existingStyle.styleSourceId === "root-local-1"
      )
    ).toBe(true);
    expect(
      conflicts.map((conflict) => conflict.incomingStyle.breakpointId)
    ).toEqual([baseBreakpointId, mobileBpId]);

    // "ours" drops ALL breakpoints of conflicting @keyframes fadeIn, keeping non-conflicting @keyframes otherAnim
    const resolved = resolveFragmentRootStyleConflicts({
      fragment: incomingFragment,
      targetData,
      resolution: "ours",
    });
    expect(resolved.styles.map((style) => style.property)).toEqual([
      "@keyframes otherAnim",
    ]);

    // mergeWebstudioFragments consolidates multiple :root selections into one entry
    const secondFragment: WebstudioFragment = {
      ...incomingFragment,
      styleSources: [{ type: "local", id: "in-root-2" }],
      styleSourceSelections: [
        { instanceId: ROOT_INSTANCE_ID, values: ["in-root-2"] },
      ],
      styles: [],
    };
    const merged = mergeWebstudioFragments(
      ["box"],
      [incomingFragment, secondFragment]
    );
    expect(
      merged.styleSourceSelections.filter(
        (selection) => selection.instanceId === ROOT_INSTANCE_ID
      )
    ).toEqual([
      { instanceId: ROOT_INSTANCE_ID, values: ["in-root", "in-root-2"] },
    ]);
  });

  test("webstudioFragmentMutationInput rejects non-root, token, stateful, and malformed @keyframes", () => {
    const baseFragment: WebstudioFragment = {
      children: [{ type: "id", value: "box" }],
      instances: [
        { type: "instance", id: "box", component: "Box", children: [] },
      ],
      props: [],
      dataSources: [],
      resources: [],
      breakpoints: [{ id: "base", label: "Base" }],
      assets: [],
      styleSources: [
        { type: "local", id: "box-local" },
        { type: "local", id: "root-local" },
        { type: "token", id: "root-token", name: "Token" },
      ],
      styleSourceSelections: [
        { instanceId: ROOT_INSTANCE_ID, values: ["root-token", "root-local"] },
        { instanceId: "box", values: ["box-local"] },
      ],
      styles: [],
    };

    // Valid :root local keyframes passes
    expect(
      webstudioFragmentMutationInput.safeParse({
        ...baseFragment,
        styles: [
          {
            styleSourceId: "root-local",
            breakpointId: "base",
            property: "@keyframes fadeIn",
            value: createOpacityKeyframes(0, 1),
          },
        ],
      }).success
    ).toBe(true);

    // Non-root local keyframes rejected
    expect(
      webstudioFragmentMutationInput.safeParse({
        ...baseFragment,
        styles: [
          {
            styleSourceId: "box-local",
            breakpointId: "base",
            property: "@keyframes fadeIn",
            value: createOpacityKeyframes(0, 1),
          },
        ],
      }).success
    ).toBe(false);

    // Token keyframes on :root rejected
    expect(
      webstudioFragmentMutationInput.safeParse({
        ...baseFragment,
        styles: [
          {
            styleSourceId: "root-token",
            breakpointId: "base",
            property: "@keyframes fadeIn",
            value: createOpacityKeyframes(0, 1),
          },
        ],
      }).success
    ).toBe(false);

    // Stateful keyframes on :root rejected
    expect(
      webstudioFragmentMutationInput.safeParse({
        ...baseFragment,
        styles: [
          {
            styleSourceId: "root-local",
            breakpointId: "base",
            state: ":hover",
            property: "@keyframes fadeIn",
            value: createOpacityKeyframes(0, 1),
          },
        ],
      }).success
    ).toBe(false);

    // Local styleSourceId shared between :root and a non-root instance rejected
    expect(
      webstudioFragmentMutationInput.safeParse({
        ...baseFragment,
        styleSources: [{ type: "local", id: "shared-local" }],
        styleSourceSelections: [
          { instanceId: ROOT_INSTANCE_ID, values: ["shared-local"] },
          { instanceId: "box", values: ["shared-local"] },
        ],
        styles: [
          {
            styleSourceId: "shared-local",
            breakpointId: "base",
            property: "@keyframes fadeIn",
            value: createOpacityKeyframes(0, 1),
          },
        ],
      }).success
    ).toBe(false);
  });

  test("treats same-name @keyframes as a cross-breakpoint family for detection, ours, theirs (removing stale variants), and keepBoth", () => {
    const mobileBp = { id: "mobile", label: "Mobile", maxWidth: 767 };
    const makeTarget = (
      variants: Array<{ breakpointId: string; from: number; to: number }>
    ) => {
      const { targetData, baseBreakpointId } =
        createTargetDataWithBaseBreakpoint();
      targetData.breakpoints.set(mobileBp.id, mobileBp);
      targetData.styleSources.set("root-local", {
        type: "local",
        id: "root-local",
      });
      targetData.styleSourceSelections.set(ROOT_INSTANCE_ID, {
        instanceId: ROOT_INSTANCE_ID,
        values: ["root-local"],
      });
      const keepUntouched: StyleDecl = {
        styleSourceId: "root-local",
        breakpointId: baseBreakpointId,
        property: "@keyframes keepMe",
        value: createOpacityKeyframes(0, 1),
      };
      targetData.styles.set(getStyleDeclKey(keepUntouched), keepUntouched);
      for (const variant of variants) {
        const decl: StyleDecl = {
          styleSourceId: "root-local",
          breakpointId: variant.breakpointId,
          property: "@keyframes fadeIn",
          value: createOpacityKeyframes(variant.from, variant.to),
        };
        targetData.styles.set(getStyleDeclKey(decl), decl);
      }
      return { targetData, baseBreakpointId };
    };

    const makeIncoming = (
      variants: Array<{ breakpointId: string; from: number; to: number }>
    ): WebstudioFragment => ({
      children: [{ type: "id", value: "box" }],
      instances: [
        { type: "instance", id: "box", component: "Box", children: [] },
      ],
      props: [],
      dataSources: [],
      resources: [],
      breakpoints: [
        { id: "in-base", label: "Base" },
        { ...mobileBp, id: "in-mobile" },
      ],
      assets: [],
      styleSources: [
        { type: "local", id: "in-root" },
        { type: "local", id: "in-box" },
      ],
      styleSourceSelections: [
        { instanceId: ROOT_INSTANCE_ID, values: ["in-root"] },
        { instanceId: "box", values: ["in-box"] },
      ],
      styles: [
        ...variants.map((variant) => ({
          styleSourceId: "in-root",
          breakpointId:
            variant.breakpointId === "base" ? "in-base" : "in-mobile",
          property: "@keyframes fadeIn" as const,
          value: createOpacityKeyframes(variant.from, variant.to),
        })),
        {
          styleSourceId: "in-box",
          breakpointId: "in-base",
          property: "animationName",
          value: { type: "unparsed", value: "fadeIn" },
        },
      ],
    });

    const getFadeInBreakpoints = (data: WebstudioData) =>
      Array.from(data.styles.values())
        .filter((style) => style.property === "@keyframes fadeIn")
        .map((style) => ({
          breakpointId: style.breakpointId,
          value: style.value,
        }))
        .sort((a, b) => a.breakpointId.localeCompare(b.breakpointId));

    // 1. Target base-only vs incoming mobile-only
    {
      const { baseBreakpointId } = createTargetDataWithBaseBreakpoint();
      const { targetData: target } = makeTarget([
        { breakpointId: baseBreakpointId, from: 0, to: 1 },
      ]);
      const incoming = makeIncoming([
        { breakpointId: "mobile", from: 0.2, to: 1 },
      ]);

      expect(
        detectFragmentRootStyleConflicts({
          fragment: incoming,
          targetData: target,
        })
      ).toHaveLength(1);

      // "ours" keeps target base-only
      const oursTarget = structuredClone(target);
      insertWebstudioFragmentCopy({
        data: oursTarget,
        fragment: resolveFragmentRootStyleConflicts({
          fragment: incoming,
          targetData: oursTarget,
          resolution: "ours",
        }),
        availableVariables: [],
        projectId: "p1",
      });
      expect(getFadeInBreakpoints(oursTarget)).toEqual([
        { breakpointId: baseBreakpointId, value: createOpacityKeyframes(0, 1) },
      ]);

      // "theirs" removes stale target base variant and writes incoming mobile-only
      const theirsTarget = structuredClone(target);
      insertWebstudioFragmentCopy({
        data: theirsTarget,
        fragment: resolveFragmentRootStyleConflicts({
          fragment: incoming,
          targetData: theirsTarget,
          resolution: "theirs",
        }),
        availableVariables: [],
        projectId: "p1",
      });
      expect(getFadeInBreakpoints(theirsTarget)).toEqual([
        { breakpointId: "mobile", value: createOpacityKeyframes(0.2, 1) },
      ]);
      expect(
        Array.from(theirsTarget.styles.values()).some(
          (style) => style.property === "@keyframes keepMe"
        )
      ).toBe(true);

      // "keepBoth" keeps target base fadeIn and renames incoming mobile variant to fadeIn-1
      const bothTarget = structuredClone(target);
      insertWebstudioFragmentCopy({
        data: bothTarget,
        fragment: resolveFragmentRootStyleConflicts({
          fragment: incoming,
          targetData: bothTarget,
          resolution: "keepBoth",
        }),
        availableVariables: [],
        projectId: "p1",
      });
      expect(getFadeInBreakpoints(bothTarget)).toEqual([
        { breakpointId: baseBreakpointId, value: createOpacityKeyframes(0, 1) },
      ]);
      expect(
        Array.from(bothTarget.styles.values()).filter(
          (style) => style.property === "@keyframes fadeIn-1"
        )
      ).toHaveLength(1);
    }

    // 2. Target mobile-only vs incoming base-only
    {
      const { targetData, baseBreakpointId } = makeTarget([
        { breakpointId: "mobile", from: 0.3, to: 1 },
      ]);
      const incoming = makeIncoming([
        { breakpointId: "base", from: 0.1, to: 1 },
      ]);

      expect(
        detectFragmentRootStyleConflicts({ fragment: incoming, targetData })
      ).toHaveLength(1);

      const theirsTarget = structuredClone(targetData);
      insertWebstudioFragmentCopy({
        data: theirsTarget,
        fragment: resolveFragmentRootStyleConflicts({
          fragment: incoming,
          targetData: theirsTarget,
          resolution: "theirs",
        }),
        availableVariables: [],
        projectId: "p1",
      });
      expect(getFadeInBreakpoints(theirsTarget)).toEqual([
        {
          breakpointId: baseBreakpointId,
          value: createOpacityKeyframes(0.1, 1),
        },
      ]);
    }

    // 3. Target base+mobile vs incoming base-only (even when base values match!)
    {
      const { baseBreakpointId } = createTargetDataWithBaseBreakpoint();
      const { targetData } = makeTarget([
        { breakpointId: baseBreakpointId, from: 0, to: 1 },
        { breakpointId: "mobile", from: 0.5, to: 1 },
      ]);
      const incoming = makeIncoming([{ breakpointId: "base", from: 0, to: 1 }]);

      expect(
        detectFragmentRootStyleConflicts({ fragment: incoming, targetData })
      ).toHaveLength(1);

      const theirsTarget = structuredClone(targetData);
      insertWebstudioFragmentCopy({
        data: theirsTarget,
        fragment: resolveFragmentRootStyleConflicts({
          fragment: incoming,
          targetData: theirsTarget,
          resolution: "theirs",
        }),
        availableVariables: [],
        projectId: "p1",
      });
      // Stale mobile variant absent in incoming fragment is removed
      expect(getFadeInBreakpoints(theirsTarget)).toEqual([
        { breakpointId: baseBreakpointId, value: createOpacityKeyframes(0, 1) },
      ]);
    }

    // 4. Target base-only vs incoming base+mobile (even when base values match!)
    {
      const { baseBreakpointId } = createTargetDataWithBaseBreakpoint();
      const { targetData } = makeTarget([
        { breakpointId: baseBreakpointId, from: 0, to: 1 },
      ]);
      const incoming = makeIncoming([
        { breakpointId: "base", from: 0, to: 1 },
        { breakpointId: "mobile", from: 0.5, to: 1 },
      ]);

      expect(
        detectFragmentRootStyleConflicts({ fragment: incoming, targetData })
      ).toHaveLength(1);

      const oursTarget = structuredClone(targetData);
      insertWebstudioFragmentCopy({
        data: oursTarget,
        fragment: resolveFragmentRootStyleConflicts({
          fragment: incoming,
          targetData: oursTarget,
          resolution: "ours",
        }),
        availableVariables: [],
        projectId: "p1",
      });
      expect(getFadeInBreakpoints(oursTarget)).toEqual([
        { breakpointId: baseBreakpointId, value: createOpacityKeyframes(0, 1) },
      ]);
    }

    // 5. Identical base+mobile family produces zero conflicts
    {
      const { baseBreakpointId } = createTargetDataWithBaseBreakpoint();
      const { targetData } = makeTarget([
        { breakpointId: baseBreakpointId, from: 0, to: 1 },
        { breakpointId: "mobile", from: 0.5, to: 1 },
      ]);
      const incoming = makeIncoming([
        { breakpointId: "base", from: 0, to: 1 },
        { breakpointId: "mobile", from: 0.5, to: 1 },
      ]);

      expect(
        detectFragmentRootStyleConflicts({ fragment: incoming, targetData })
      ).toEqual([]);
    }
  });

  test("exposes all differing and unmatched @keyframes family variants while preserving one family-wide decision and single rename", () => {
    const { targetData, baseBreakpointId } =
      createTargetDataWithBaseBreakpoint();
    targetData.breakpoints.set("mobile", {
      id: "mobile",
      label: "Mobile",
      maxWidth: 767,
    });
    targetData.breakpoints.set("tablet", {
      id: "tablet",
      label: "Tablet",
      maxWidth: 991,
    });
    targetData.styleSources.set("root-local", {
      type: "local",
      id: "root-local",
    });
    targetData.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["root-local"],
    });
    const existingBase: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: baseBreakpointId,
      property: "@keyframes fadeIn",
      value: createOpacityKeyframes(0, 1),
    };
    const existingMobile: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "mobile",
      property: "@keyframes fadeIn",
      value: createOpacityKeyframes(0.2, 1),
    };
    targetData.styles.set(getStyleDeclKey(existingBase), existingBase);
    targetData.styles.set(getStyleDeclKey(existingMobile), existingMobile);

    const incoming: WebstudioFragment = {
      children: [{ type: "id", value: "box" }],
      instances: [
        {
          type: "instance",
          id: "box",
          component: "Box",
          children: [{ type: "id", value: "embed" }],
        },
        { type: "instance", id: "embed", component: "HtmlEmbed", children: [] },
      ],
      props: [
        {
          id: "embed-code",
          instanceId: "embed",
          name: "code",
          type: "string",
          value: "<style>.hero { animation: fadeIn 1s ease; }</style>",
        },
      ],
      dataSources: [],
      resources: [],
      breakpoints: [
        { id: "in-base", label: "Base" },
        { id: "in-tablet", label: "Tablet", maxWidth: 991 },
      ],
      assets: [],
      styleSources: [
        { type: "local", id: "in-root" },
        { type: "local", id: "in-box" },
      ],
      styleSourceSelections: [
        { instanceId: ROOT_INSTANCE_ID, values: ["in-root"] },
        { instanceId: "box", values: ["in-box"] },
      ],
      styles: [
        {
          styleSourceId: "in-root",
          breakpointId: "in-base",
          property: "@keyframes fadeIn",
          value: createOpacityKeyframes(0.5, 1),
        },
        {
          styleSourceId: "in-root",
          breakpointId: "in-tablet",
          property: "@keyframes fadeIn",
          value: createOpacityKeyframes(0.7, 1),
        },
        {
          styleSourceId: "in-box",
          breakpointId: "in-base",
          property: "animationName",
          value: { type: "unparsed", value: "fadeIn" },
        },
      ],
    };

    // Both differing (base) and unmatched (mobile -> tablet) variants are reported
    const conflicts = detectFragmentRootStyleConflicts({
      fragment: incoming,
      targetData,
    });
    expect(conflicts).toHaveLength(2);
    expect(
      conflicts.map((conflict) => ({
        existingBp: conflict.existingStyle.breakpointId,
        incomingBp: conflict.incomingStyle.breakpointId,
        existingValue: conflict.existingStyle.value,
        incomingValue: conflict.incomingStyle.value,
      }))
    ).toEqual([
      {
        existingBp: baseBreakpointId,
        incomingBp: "in-base",
        existingValue: createOpacityKeyframes(0, 1),
        incomingValue: createOpacityKeyframes(0.5, 1),
      },
      {
        existingBp: "mobile",
        incomingBp: "in-tablet",
        existingValue: createOpacityKeyframes(0.2, 1),
        incomingValue: createOpacityKeyframes(0.7, 1),
      },
    ]);

    // keepBoth renames the family once and rewrites all incoming variants + references once
    const renames: Array<[string, string]> = [];
    const keepBothTarget = structuredClone(targetData);
    const keepBothFragment = resolveFragmentRootStyleConflicts({
      fragment: incoming,
      targetData: keepBothTarget,
      resolution: "keepBoth",
      onKeyframeRename: (oldName, newName) => {
        renames.push([oldName, newName]);
      },
    });
    expect(renames).toEqual([["fadeIn", "fadeIn-1"]]);
    insertWebstudioFragmentCopy({
      data: keepBothTarget,
      fragment: keepBothFragment,
      availableVariables: [],
      projectId: "p1",
    });
    expect(
      Array.from(keepBothTarget.styles.values())
        .filter((style) => style.property.startsWith("@keyframes "))
        .map((style) => `${style.property}@${style.breakpointId}`)
        .sort()
    ).toEqual([
      `@keyframes fadeIn-1@${baseBreakpointId}`,
      "@keyframes fadeIn-1@tablet",
      `@keyframes fadeIn@${baseBreakpointId}`,
      "@keyframes fadeIn@mobile",
    ]);
    expect(
      Array.from(keepBothTarget.styles.values()).find(
        (style) => style.property === "animationName"
      )?.value
    ).toEqual({ type: "unparsed", value: "fadeIn-1" });
    expect(
      Array.from(keepBothTarget.props.values()).find(
        (prop) => prop.name === "code"
      )?.value
    ).toBe("<style>.hero { animation: fadeIn-1 1s ease; }</style>");

    // ours keeps the entire existing family and drops all incoming variants
    const oursTarget = structuredClone(targetData);
    insertWebstudioFragmentCopy({
      data: oursTarget,
      fragment: resolveFragmentRootStyleConflicts({
        fragment: incoming,
        targetData: oursTarget,
        resolution: "ours",
      }),
      availableVariables: [],
      projectId: "p1",
    });
    expect(
      Array.from(oursTarget.styles.values())
        .filter((style) => style.property === "@keyframes fadeIn")
        .map((style) => style.breakpointId)
        .sort()
    ).toEqual([baseBreakpointId, "mobile"].sort());

    // theirs replaces the entire existing family with all incoming variants
    const theirsTarget = structuredClone(targetData);
    insertWebstudioFragmentCopy({
      data: theirsTarget,
      fragment: resolveFragmentRootStyleConflicts({
        fragment: incoming,
        targetData: theirsTarget,
        resolution: "theirs",
      }),
      availableVariables: [],
      projectId: "p1",
    });
    expect(
      Array.from(theirsTarget.styles.values())
        .filter((style) => style.property === "@keyframes fadeIn")
        .map((style) => style.breakpointId)
        .sort()
    ).toEqual([baseBreakpointId, "tablet"].sort());
  });

  test("detects root style and @keyframes conflicts for differing asset-valued images while allowing identical asset ids", () => {
    const { targetData, baseBreakpointId } =
      createTargetDataWithBaseBreakpoint();
    targetData.styleSources.set("root-local", {
      type: "local",
      id: "root-local",
    });
    targetData.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["root-local"],
    });
    const makeAssetImage = (assetId: string): StyleDecl["value"] => ({
      type: "image",
      value: { type: "asset", value: assetId },
    });
    const makeAssetKeyframes = (assetId: string): StyleDecl["value"] => ({
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: { backgroundImage: makeAssetImage(assetId) },
        },
        {
          offset: 1,
          styles: { backgroundImage: makeAssetImage(assetId) },
        },
      ],
    });
    const existingBg: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: baseBreakpointId,
      property: "backgroundImage",
      value: makeAssetImage("asset-existing"),
    };
    const existingKf: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: baseBreakpointId,
      property: "@keyframes bgSwap",
      value: makeAssetKeyframes("asset-existing"),
    };
    targetData.styles.set(getStyleDeclKey(existingBg), existingBg);
    targetData.styles.set(getStyleDeclKey(existingKf), existingKf);

    const makeIncomingFragment = (
      bgValue: StyleDecl["value"],
      kfValue: StyleDecl["value"]
    ): WebstudioFragment => ({
      children: [],
      instances: [],
      props: [],
      dataSources: [],
      resources: [],
      breakpoints: [{ id: "in-base", label: "Base" }],
      assets: [],
      styleSources: [{ type: "local", id: "in-root" }],
      styleSourceSelections: [
        { instanceId: ROOT_INSTANCE_ID, values: ["in-root"] },
      ],
      styles: [
        {
          styleSourceId: "in-root",
          breakpointId: "in-base",
          property: "backgroundImage",
          value: bgValue,
        },
        {
          styleSourceId: "in-root",
          breakpointId: "in-base",
          property: "@keyframes bgSwap",
          value: kfValue,
        },
      ],
    });

    // Different asset IDs must report conflicts for both :root style and @keyframes stop
    const differingConflicts = detectFragmentRootStyleConflicts({
      fragment: makeIncomingFragment(
        makeAssetImage("asset-incoming"),
        makeAssetKeyframes("asset-incoming")
      ),
      targetData,
    });
    expect(differingConflicts.map((c) => c.incomingStyle.property)).toEqual([
      "backgroundImage",
      "@keyframes bgSwap",
    ]);

    // Asset vs keyword "none" must also report a conflict
    const noneConflicts = detectFragmentRootStyleConflicts({
      fragment: makeIncomingFragment(
        { type: "keyword", value: "none" },
        makeAssetKeyframes("asset-existing")
      ),
      targetData,
    });
    expect(noneConflicts.map((c) => c.incomingStyle.property)).toEqual([
      "backgroundImage",
    ]);

    // Identical asset IDs produce zero conflicts
    expect(
      detectFragmentRootStyleConflicts({
        fragment: makeIncomingFragment(
          makeAssetImage("asset-existing"),
          makeAssetKeyframes("asset-existing")
        ),
        targetData,
      })
    ).toEqual([]);
  });

  test("retries only the selected keyframe conflict without resolving other root styles", () => {
    const makeProject = (color: string) =>
      createStub(
        <ws.root
          ws:id={ROOT_INSTANCE_ID}
          ws:style={css`
            color: ${color};
            animation-name: fade-1, spin;
            @keyframes fade-1 {
              to {
                color: ${color};
              }
            }
            @keyframes spin {
              to {
                color: ${color};
              }
            }
          `}
        />
      );
    const fragment = extractWebstudioFragment(
      makeProject("red"),
      ROOT_INSTANCE_ID
    );
    const result = resolveFragmentRootStyleConflicts({
      fragment,
      targetData: makeProject("blue"),
      resolution: "keepBoth",
      onlyKeyframeNames: new Set(["fade-1"]),
      keyframeBaseNames: new Map([["fade-1", "fade"]]),
    });
    expect(result.styles.map(({ property }) => property)).toEqual([
      "color",
      "animationName",
      "@keyframes fade-2",
      "@keyframes spin",
    ]);
    expect(
      result.styles.find(({ property }) => property === "animationName")?.value
    ).toMatchObject({ value: "fade-2,spin" });
  });

  test("preserves existing non-keyframe :root styles when preserveNonKeyframeRootStyles is true", () => {
    const { targetData, baseBreakpointId } =
      createTargetDataWithBaseBreakpoint();
    targetData.styleSources.set("root-local", {
      type: "local",
      id: "root-local",
    });
    targetData.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["root-local"],
    });
    const existingColor: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: baseBreakpointId,
      property: "color",
      value: { type: "keyword", value: "navy" },
    };
    const existingFadeIn: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: baseBreakpointId,
      property: "@keyframes fade-in",
      value: createOpacityKeyframes(0.2, 1),
    };
    targetData.styles.set(getStyleDeclKey(existingColor), existingColor);
    targetData.styles.set(getStyleDeclKey(existingFadeIn), existingFadeIn);

    const incomingFragment: WebstudioFragment = {
      children: [{ type: "id", value: "box" }],
      instances: [
        { type: "instance", id: "box", component: "Box", children: [] },
      ],
      props: [],
      dataSources: [],
      resources: [],
      breakpoints: [{ id: "in-base", label: "Base" }],
      assets: [],
      styleSources: [
        { type: "local", id: "in-root" },
        { type: "local", id: "box-local" },
      ],
      styleSourceSelections: [
        { instanceId: ROOT_INSTANCE_ID, values: ["in-root"] },
        { instanceId: "box", values: ["box-local"] },
      ],
      styles: [
        {
          styleSourceId: "in-root",
          breakpointId: "in-base",
          property: "color",
          value: { type: "keyword", value: "crimson" },
        },
        {
          styleSourceId: "in-root",
          breakpointId: "in-base",
          property: "@keyframes fade-in",
          value: createOpacityKeyframes(0, 1),
        },
        {
          styleSourceId: "box-local",
          breakpointId: "in-base",
          property: "animationName",
          value: { type: "unparsed", value: "fade-in" },
        },
      ],
    };

    const resolvedTheirs = resolveFragmentRootStyleConflicts({
      fragment: incomingFragment,
      targetData,
      resolution: "theirs",
      preserveNonKeyframeRootStyles: true,
    });
    expect(
      resolvedTheirs.styles.some((style) => style.property === "color")
    ).toBe(false);
    expect(
      resolvedTheirs.styles.find(
        (style) => style.property === "@keyframes fade-in"
      )?.value
    ).toEqual(createOpacityKeyframes(0, 1));

    const keyframeRenames: Array<[string, string]> = [];
    const resolvedKeepBoth = resolveFragmentRootStyleConflicts({
      fragment: incomingFragment,
      targetData,
      resolution: "keepBoth",
      preserveNonKeyframeRootStyles: true,
      onKeyframeRename: (oldName, newName) => {
        keyframeRenames.push([oldName, newName]);
      },
    });
    expect(keyframeRenames).toEqual([["fade-in", "fade-in-1"]]);
    expect(
      resolvedKeepBoth.styles.some((style) => style.property === "color")
    ).toBe(false);
    expect(
      resolvedKeepBoth.styles.some(
        (style) => style.property === "@keyframes fade-in-1"
      )
    ).toBe(true);
    expect(
      resolvedKeepBoth.styles.find(
        (style) => style.property === "animationName"
      )?.value
    ).toEqual({ type: "unparsed", value: "fade-in-1" });
  });

  test("drops every colliding incoming :root non-keyframe declaration across multiple incoming root sources when preserving target styles", () => {
    const mobileBp = { id: "mobile", label: "Mobile", maxWidth: 767 };
    const createTarget = () => {
      const { targetData, baseBreakpointId } =
        createTargetDataWithBaseBreakpoint();
      targetData.breakpoints.set(mobileBp.id, mobileBp);
      targetData.styleSources.set("root-local", {
        type: "local",
        id: "root-local",
      });
      targetData.styleSourceSelections.set(ROOT_INSTANCE_ID, {
        instanceId: ROOT_INSTANCE_ID,
        values: ["root-local"],
      });
      const existingColor: StyleDecl = {
        styleSourceId: "root-local",
        breakpointId: baseBreakpointId,
        property: "color",
        value: { type: "keyword", value: "navy" },
      };
      const existingFadeIn: StyleDecl = {
        styleSourceId: "root-local",
        breakpointId: baseBreakpointId,
        property: "@keyframes fade-in",
        value: createOpacityKeyframes(0.2, 1),
      };
      targetData.styles.set(getStyleDeclKey(existingColor), existingColor);
      targetData.styles.set(getStyleDeclKey(existingFadeIn), existingFadeIn);
      return { targetData, baseBreakpointId };
    };

    const incomingFragment: WebstudioFragment = {
      children: [{ type: "id", value: "box" }],
      instances: [
        { type: "instance", id: "box", component: "Box", children: [] },
      ],
      props: [],
      dataSources: [],
      resources: [],
      breakpoints: [
        { id: "in-base-1", label: "Base 1" },
        { id: "in-base-2", label: "Base 2" },
        { id: "in-mobile", label: "Mobile", maxWidth: 767 },
      ],
      assets: [],
      styleSources: [
        { type: "local", id: "in-root-1" },
        { type: "local", id: "in-root-2" },
        { type: "local", id: "box-local" },
      ],
      styleSourceSelections: [
        { instanceId: ROOT_INSTANCE_ID, values: ["in-root-1", "in-root-2"] },
        { instanceId: "box", values: ["box-local"] },
      ],
      styles: [
        // Earlier incoming root source also defines color on a breakpoint merging to base
        {
          styleSourceId: "in-root-1",
          breakpointId: "in-base-1",
          property: "color",
          value: { type: "keyword", value: "green" },
        },
        // Later incoming root source overrides color on base
        {
          styleSourceId: "in-root-2",
          breakpointId: "in-base-2",
          property: "color",
          value: { type: "keyword", value: "crimson" },
        },
        // Unrelated :root property, state, and breakpoint should be preserved
        {
          styleSourceId: "in-root-1",
          breakpointId: "in-base-1",
          property: "fontSize",
          value: { type: "unit", unit: "px", value: 18 },
        },
        {
          styleSourceId: "in-root-1",
          breakpointId: "in-base-1",
          state: ":hover",
          property: "color",
          value: { type: "keyword", value: "purple" },
        },
        {
          styleSourceId: "in-root-1",
          breakpointId: "in-mobile",
          property: "color",
          value: { type: "keyword", value: "orange" },
        },
        {
          styleSourceId: "in-root-2",
          breakpointId: "in-base-2",
          property: "@keyframes fade-in",
          value: createOpacityKeyframes(0, 1),
        },
        // Non-root style with same property must not be dropped
        {
          styleSourceId: "box-local",
          breakpointId: "in-base-1",
          property: "color",
          value: { type: "keyword", value: "teal" },
        },
        {
          styleSourceId: "box-local",
          breakpointId: "in-base-1",
          property: "animationName",
          value: { type: "unparsed", value: "fade-in" },
        },
      ],
    };

    for (const policy of [
      { resolution: "ours" as const, preserveNonKeyframeRootStyles: false },
      { resolution: "keepBoth" as const, preserveNonKeyframeRootStyles: false },
      { resolution: "theirs" as const, preserveNonKeyframeRootStyles: true },
    ]) {
      const { targetData, baseBreakpointId } = createTarget();
      const resolved = resolveFragmentRootStyleConflicts({
        fragment: incomingFragment,
        targetData,
        resolution: policy.resolution,
        preserveNonKeyframeRootStyles: policy.preserveNonKeyframeRootStyles,
      });
      insertWebstudioFragmentCopy({
        data: targetData,
        fragment: resolved,
        availableVariables: [],
        projectId: "p1",
      });

      // Target base :root color must remain navy (earlier incoming green must not overwrite it)
      expect(
        targetData.styles.get(
          getStyleDeclKey({
            styleSourceId: "root-local",
            breakpointId: baseBreakpointId,
            property: "color",
          })
        )?.value,
        JSON.stringify(policy)
      ).toEqual({ type: "keyword", value: "navy" });

      // Unrelated :root declarations are preserved
      expect(
        targetData.styles.get(
          getStyleDeclKey({
            styleSourceId: "root-local",
            breakpointId: baseBreakpointId,
            property: "fontSize",
          })
        )?.value,
        JSON.stringify(policy)
      ).toEqual({ type: "unit", unit: "px", value: 18 });
      expect(
        targetData.styles.get(
          getStyleDeclKey({
            styleSourceId: "root-local",
            breakpointId: baseBreakpointId,
            state: ":hover",
            property: "color",
          })
        )?.value,
        JSON.stringify(policy)
      ).toEqual({ type: "keyword", value: "purple" });
      expect(
        targetData.styles.get(
          getStyleDeclKey({
            styleSourceId: "root-local",
            breakpointId: mobileBp.id,
            property: "color",
          })
        )?.value,
        JSON.stringify(policy)
      ).toEqual({ type: "keyword", value: "orange" });

      // Non-root box style is preserved
      const copiedBox = Array.from(targetData.instances.values()).find(
        (instance) => instance.component === "Box"
      );
      const copiedBoxStyleSourceId = targetData.styleSourceSelections.get(
        copiedBox?.id ?? ""
      )?.values[0];
      expect(
        targetData.styles.get(
          getStyleDeclKey({
            styleSourceId: copiedBoxStyleSourceId ?? "",
            breakpointId: baseBreakpointId,
            property: "color",
          })
        )?.value,
        JSON.stringify(policy)
      ).toEqual({ type: "keyword", value: "teal" });
    }

    // Plain "theirs" keeps incoming cascade-winning value (crimson)
    {
      const { targetData, baseBreakpointId } = createTarget();
      const resolved = resolveFragmentRootStyleConflicts({
        fragment: incomingFragment,
        targetData,
        resolution: "theirs",
      });
      insertWebstudioFragmentCopy({
        data: targetData,
        fragment: resolved,
        availableVariables: [],
        projectId: "p1",
      });
      expect(
        targetData.styles.get(
          getStyleDeclKey({
            styleSourceId: "root-local",
            breakpointId: baseBreakpointId,
            property: "color",
          })
        )?.value
      ).toEqual({ type: "keyword", value: "crimson" });
    }
  });

  test("extractWebstudioFragment includes Global Root keyframes referenced by Animation Group keyframeName and keepBoth rewrites prop references", () => {
    const sourceData = renderData(
      <Body ws:id="bodyId">
        <Box ws:id="animGroupId"></Box>
      </Body>
    );
    const baseBreakpointId = Array.from(sourceData.breakpoints.keys())[0];
    sourceData.styleSources.set("src-root-local", {
      id: "src-root-local",
      type: "local",
    });
    sourceData.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["src-root-local"],
    });
    const sourceKeyframeDecl = {
      styleSourceId: "src-root-local",
      breakpointId: baseBreakpointId,
      property: "@keyframes fade-in" as const,
      value: {
        type: "keyframes" as const,
        value: [
          {
            offset: 0,
            styles: {
              opacity: {
                type: "unit" as const,
                unit: "number" as const,
                value: 0,
              },
            },
          },
          {
            offset: 1,
            styles: {
              opacity: {
                type: "unit" as const,
                unit: "number" as const,
                value: 1,
              },
            },
          },
        ],
      },
    };
    sourceData.styles.set(
      getStyleDeclKey(sourceKeyframeDecl),
      sourceKeyframeDecl
    );
    sourceData.props.set("anim-action-prop", {
      id: "anim-action-prop",
      instanceId: "animGroupId",
      name: "action",
      type: "animationAction",
      value: {
        type: "view",
        animations: [
          {
            keyframeName: "fade-in",
            timing: { fill: "both" },
            keyframes: [],
          },
        ],
      },
    });

    const fragment = extractWebstudioFragment(sourceData, "animGroupId");
    expect(
      fragment.styles.some((style) => style.property === "@keyframes fade-in")
    ).toBe(true);

    const targetData = {
      ...renderData(<Body ws:id="targetBodyId"></Body>),
      pages: {
        meta: {},
        homePageId: "home",
        rootFolderId: "root",
        homePage: {
          id: "home",
          name: "Home",
          path: "",
          title: "Home",
          meta: {},
          rootInstanceId: "targetBodyId",
        },
        pages: new Map(),
        folders: new Map(),
      },
    };
    const targetBaseBp = Array.from(targetData.breakpoints.keys())[0];
    targetData.styleSources.set("target-root-local", {
      id: "target-root-local",
      type: "local",
    });
    targetData.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["target-root-local"],
    });
    const targetKeyframeDecl = {
      styleSourceId: "target-root-local",
      breakpointId: targetBaseBp,
      property: "@keyframes fade-in" as const,
      value: {
        type: "keyframes" as const,
        value: [
          {
            offset: 0,
            styles: {
              opacity: {
                type: "unit" as const,
                unit: "number" as const,
                value: 0.3,
              },
            },
          },
          {
            offset: 1,
            styles: {
              opacity: {
                type: "unit" as const,
                unit: "number" as const,
                value: 1,
              },
            },
          },
        ],
      },
    };
    targetData.styles.set(
      getStyleDeclKey(targetKeyframeDecl),
      targetKeyframeDecl
    );

    const resolved = resolveFragmentRootStyleConflicts({
      fragment,
      targetData,
      resolution: "keepBoth",
    });
    expect(
      resolved.styles.some((style) => style.property === "@keyframes fade-in-1")
    ).toBe(true);
    const resolvedActionProp = resolved.props.find(
      (prop) => prop.type === "animationAction"
    );
    expect(resolvedActionProp).toBeDefined();
    expect(
      resolvedActionProp?.type === "animationAction"
        ? resolvedActionProp.value.animations[0]?.keyframeName
        : undefined
    ).toBe("fade-in-1");
  });
});

test("copies animation-only breakpoints and maps enabled IDs onto equivalent target conditions", () => {
  const source = renderData(<Box ws:id="group" />);
  const reduce = {
    label: "Reduce",
    condition: "prefers-reduced-motion:reduce",
  };
  source.breakpoints.set("reduce", { id: "reduce", ...reduce });
  source.breakpoints.set("other", { id: "other", ...reduce });
  source.props.set("action", {
    type: "animationAction",
    id: "action",
    name: "action",
    instanceId: "group",
    value: {
      type: "view",
      animations: [
        {
          timing: {},
          keyframes: [],
          enabled: [
            ["other", false],
            ["reduce", true],
          ],
        },
      ],
    },
  });
  const fragment = extractWebstudioFragment(source, "group");
  expect(fragment.breakpoints).toContainEqual({ id: "reduce", ...reduce });
  expect(fragment.breakpoints).toContainEqual({ id: "other", ...reduce });
  const original = structuredClone(fragment.props);
  const target = renderData(<Body ws:id="body" />);
  target.breakpoints.set("motion", { id: "motion", ...reduce });
  insertWebstudioFragmentCopy({
    data: target,
    fragment,
    availableVariables: [],
    projectId: "target",
  });
  expect([...target.props.values()]).toContainEqual(
    expect.objectContaining({
      type: "animationAction",
      value: {
        type: "view",
        animations: [
          { timing: {}, keyframes: [], enabled: [["motion", true]] },
        ],
      },
    })
  );
  expect(fragment.props).toEqual(original);
});

test("keeps duplicate reduced-motion IDs separate from the destination width with the same ID", () => {
  const source = renderData(<Box ws:id="group" />);
  const reduce = {
    label: "Reduce",
    condition: "prefers-reduced-motion:reduce",
  };
  source.breakpoints.set("phone", { id: "phone", ...reduce });
  source.breakpoints.set("motion", { id: "motion", ...reduce });
  source.breakpoints.set("width", {
    id: "width",
    maxWidth: 767,
    label: "Phone",
  });
  source.props.set("action", {
    type: "animationAction",
    id: "action",
    name: "action",
    instanceId: "group",
    value: {
      type: "view",
      animations: [
        {
          timing: {},
          keyframes: [],
          enabled: [
            ["phone", false],
            ["motion", true],
            ["width", false],
          ],
        },
      ],
    },
  });
  const fragment = extractWebstudioFragment(source, "group");
  const target = renderData(<Body ws:id="body" />);
  target.breakpoints.set("phone", {
    id: "phone",
    maxWidth: 767,
    label: "Phone",
  });
  insertWebstudioFragmentCopy({
    data: target,
    fragment,
    availableVariables: [],
    projectId: "target",
  });
  const created = [...target.breakpoints.values()].find(
    (bp) => bp.condition === reduce.condition
  );
  expect(created).toBeDefined();
  expect([...target.props.values()]).toContainEqual(
    expect.objectContaining({
      type: "animationAction",
      value: {
        type: "view",
        animations: [
          {
            timing: {},
            keyframes: [],
            enabled: [
              [created?.id, true],
              ["phone", false],
            ],
          },
        ],
      },
    })
  );
});

test("merging copied fragments preserves the last occurrence in a root selection", () => {
  const first = renderTemplate(<Box ws:id="box" />);
  first.styleSourceSelections.push({
    instanceId: ROOT_INSTANCE_ID,
    values: ["a", "b", "a"],
  });
  const second = renderTemplate(<Box ws:id="other" />);
  second.styleSourceSelections.push({
    instanceId: ROOT_INSTANCE_ID,
    values: ["a", "b", "a"],
  });
  const merged = mergeWebstudioFragments(["box", "other"], [first, second]);
  expect(
    merged.styleSourceSelections.find(
      (selection) => selection.instanceId === ROOT_INSTANCE_ID
    )?.values
  ).toEqual(["b", "a"]);
});

const createMultiCopyKeyframeSource = (hideLast = false) => {
  const source = renderData(
    <Body ws:id="sourceBody">
      <Box ws:id="one" />
      <Box ws:id="two" />
    </Body>
  );
  const breakpointId = "base";
  source.breakpoints.set(breakpointId, { id: breakpointId, label: "Base" });
  for (const id of ["a", "b", "local-one", "local-two"]) {
    source.styleSources.set(id, { type: "local", id });
  }
  source.styleSourceSelections.set(ROOT_INSTANCE_ID, {
    instanceId: ROOT_INSTANCE_ID,
    values: ["a", "b"],
  });
  source.styleSourceSelections.set("one", {
    instanceId: "one",
    values: ["local-one"],
  });
  source.styleSourceSelections.set("two", {
    instanceId: "two",
    values: ["local-two"],
  });
  const keyframe = (
    styleSourceId: string,
    name: string,
    opacity: number,
    hidden = false
  ): StyleDecl => ({
    styleSourceId,
    breakpointId,
    property: `@keyframes ${name}`,
    value: {
      type: "keyframes",
      ...(hidden ? { hidden: true } : {}),
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: opacity } },
        },
      ],
    },
  });
  const decls: StyleDecl[] = [
    keyframe("a", "fade", 0.1),
    keyframe("b", "fade", 0.9, hideLast),
    keyframe("b", "pulse", 0.5),
    {
      styleSourceId: "local-one",
      breakpointId,
      property: "animationName",
      value: { type: "unparsed", value: "pulse" },
    },
    {
      styleSourceId: "local-two",
      breakpointId,
      property: "animationName",
      value: { type: "unparsed", value: "fade" },
    },
  ];
  for (const decl of decls) {
    source.styles.set(getStyleDeclKey(decl), decl);
  }
  return source;
};

const getCopiedFade = (
  source: ReturnType<typeof renderData>,
  ids: string[]
) => {
  const fragments = ids.map((id) => extractWebstudioFragment(source, id));
  const fragment =
    ids.length === 1
      ? fragments[0]
      : mergeWebstudioFragments(
          ids,
          fragments,
          source.styleSourceSelections.get(ROOT_INSTANCE_ID)?.values
        );
  const target = renderData(<Body ws:id="targetBody" />);
  target.breakpoints.set("base", { id: "base", label: "Base" });
  insertWebstudioFragmentCopy({
    data: target,
    fragment,
    availableVariables: [],
    projectId: "target",
  });
  const keyframes = collectGlobalRootAnimationKeyframes({
    ...target,
    styles: target.styles.values(),
  });
  return { target, opacity: keyframes.fade?.[0]?.[1]?.[0]?.styles.opacity };
};

test("multi-selection copy preserves root order regardless of selected element order", () => {
  const source = createMultiCopyKeyframeSource();
  for (const ids of [
    ["one", "two"],
    ["two", "one"],
  ]) {
    expect(getCopiedFade(source, ids).opacity).toEqual({
      type: "unit",
      unit: "number",
      value: 0.9,
    });
  }
  const pulse = source.styles.get("b:base:@keyframes pulse:")!;
  source.styles.delete(getStyleDeclKey(pulse));
  const movedPulse = { ...pulse, styleSourceId: "a" };
  source.styles.set(getStyleDeclKey(movedPulse), movedPulse);
  for (const ids of [
    ["one", "two"],
    ["two", "one"],
  ]) {
    expect(getCopiedFade(source, ids).opacity).toEqual({
      type: "unit",
      unit: "number",
      value: 0.9,
    });
  }
});

test("copying an element retains visible and hidden keyframe definitions", () => {
  const source = createMultiCopyKeyframeSource(true);
  const { target, opacity } = getCopiedFade(source, ["two"]);
  expect(opacity).toEqual({ type: "unit", unit: "number", value: 0.1 });
  const definitions = Array.from(target.styles.values()).filter(
    (style) => style.property === "@keyframes fade"
  );
  expect(definitions).toHaveLength(2);
  expect(
    definitions.map((style) => style.value.hidden === true).sort()
  ).toEqual([false, true]);
});

test("copy preserves multiple hidden definitions without growing root sources on repeat", () => {
  const source = createMultiCopyKeyframeSource();
  const visible = source.styles.get("b:base:@keyframes fade:")!;
  const firstHidden = source.styles.get("a:base:@keyframes fade:")!;
  firstHidden.value.hidden = true;
  source.styleSources.set("c", { id: "c", type: "local" });
  source.styleSourceSelections.set(ROOT_INSTANCE_ID, {
    instanceId: ROOT_INSTANCE_ID,
    values: ["a", "b", "c"],
  });
  const lastHidden: StyleDecl = {
    ...visible,
    styleSourceId: "c",
    value: { ...visible.value, hidden: true },
  };
  source.styles.set(getStyleDeclKey(lastHidden), lastHidden);
  const fragment = extractWebstudioFragment(source, "two");
  const target = renderData(<Body ws:id="targetBody" />);
  target.breakpoints.set("base", { id: "base", label: "Base" });
  insertWebstudioFragmentCopy({
    data: target,
    fragment,
    availableVariables: [],
    projectId: "target",
  });
  const getDefinitions = () =>
    [...target.styles.values()].filter(
      (style) => style.property === "@keyframes fade"
    );
  expect(getDefinitions()).toHaveLength(3);
  const firstSourceCount =
    target.styleSourceSelections.get(ROOT_INSTANCE_ID)?.values.length;
  const firstMap = collectGlobalRootAnimationKeyframes({
    ...target,
    styles: target.styles.values(),
  });
  expect(firstMap.fade?.[0]?.[1]?.[0]?.styles.opacity).toEqual({
    type: "unit",
    unit: "number",
    value: 0.9,
  });
  insertWebstudioFragmentCopy({
    data: target,
    fragment,
    availableVariables: [],
    projectId: "target",
  });
  expect(getDefinitions()).toHaveLength(3);
  expect(
    target.styleSourceSelections.get(ROOT_INSTANCE_ID)?.values.length
  ).toBe(firstSourceCount);
});

test("repeating an identical keyframe-family copy reuses root sources", () => {
  const source = createMultiCopyKeyframeSource(true);
  source.styleSources.set("c", { id: "c", type: "local" });
  source.styleSourceSelections.set(ROOT_INSTANCE_ID, {
    instanceId: ROOT_INSTANCE_ID,
    values: ["a", "b", "c"],
  });
  const hidden = source.styles.get("b:base:@keyframes fade:")!;
  const anotherHidden: StyleDecl = { ...hidden, styleSourceId: "c" };
  source.styles.set(getStyleDeclKey(anotherHidden), anotherHidden);
  const fragment = extractWebstudioFragment(source, "two");
  const target = renderData(<Body ws:id="targetBody" />);
  target.breakpoints.set("base", { id: "base", label: "Base" });
  insertWebstudioFragmentCopy({
    data: target,
    fragment,
    availableVariables: [],
    projectId: "target",
  });
  const count =
    target.styleSourceSelections.get(ROOT_INSTANCE_ID)?.values.length;
  expect(
    [...target.styles.values()].filter(
      (style) => style.property === "@keyframes fade"
    )
  ).toHaveLength(3);
  insertWebstudioFragmentCopy({
    data: target,
    fragment,
    availableVariables: [],
    projectId: "target",
  });
  expect(
    target.styleSourceSelections.get(ROOT_INSTANCE_ID)?.values.length
  ).toBe(count);
  expect(
    [...target.styles.values()].filter(
      (style) => style.property === "@keyframes fade"
    )
  ).toHaveLength(3);
});

test("copying a Group with a player remaps the chosen ancestor and preserves the entry", () => {
  const Lottie = createTemplateComponentFixture("Lottie");
  const Rive = createTemplateComponentFixture("Rive");
  const source = renderData(
    <Box ws:id="group">
      <Lottie ws:id="player" />
      <Rive ws:id="rive" modelProperties-a-path={["size"]} />
    </Box>
  );
  source.instances.get("group")!.component =
    "@webstudio-is/sdk-components-animation:AnimateChildren";
  for (const [instanceId, name] of [
    ["player", "progress"],
    ["rive", "modelProperties-a-value"],
  ]) {
    source.props.set(name, {
      id: name,
      instanceId,
      name,
      type: "expression",
      value: encodeDataVariableId("$animation$group") + ".entry.progress",
    });
  }
  source.props.set("action", {
    type: "animationAction",
    instanceId: "group",
    name: "action",
    id: "action",
    value: {
      type: "scroll",
      animations: [
        { name: "new", keyframes: [], timing: {} },
        {
          name: "entry",
          keyframes: [],
          timing: {},
        },
      ],
    },
  });
  const target = renderData(<Body ws:id="body" />);
  const { newInstanceIds } = insertWebstudioFragmentCopy({
    data: target,
    fragment: extractWebstudioFragment(source, "group"),
    availableVariables: [],
    projectId: "target",
  });
  const action = [...target.props.values()].find(
    (prop) => prop.type === "animationAction"
  );
  expect(action?.value.animations[1].name).toBe("entry");
  const binding =
    encodeDataVariableId("$animation$" + newInstanceIds.get("group")) +
    ".entry.progress";
  expect([...target.props.values()]).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        instanceId: newInstanceIds.get("rive"),
        name: "modelProperties-a-value",
        value: binding,
      }),
      expect.objectContaining({
        instanceId: newInstanceIds.get("player"),
        name: "progress",
        value: binding,
      }),
    ])
  );
});

test("copying a group rebinds its animated child to the copy and leaves outside references portable", () => {
  const data = renderData(
    <Body ws:id="body">
      <Box ws:id="group">
        <Text ws:id="child" />
      </Box>
    </Body>
  );
  const group = data.instances.get("group")!;
  group.component = "@webstudio-is/sdk-components-animation:AnimateChildren";
  group.label = "My Hero";
  data.instances.get("child")!.children = [
    {
      type: "expression",
      value: encodeDataVariableId("$animation$group") + ".Fade.progress",
    },
  ];
  const { newInstanceIds } = insertWebstudioFragmentCopy({
    data,
    fragment: extractWebstudioFragment(data, "group"),
    availableVariables: [],
    projectId: "project",
  });
  const copied = data.instances.get(newInstanceIds.get("child")!);
  expect(copied?.children[0].value).toBe(
    encodeDataVariableId("$animation$" + newInstanceIds.get("group")) +
      ".Fade.progress"
  );
  const fragment = extractWebstudioFragment(data, "child");
  expect(fragment.instances[0].children[0].value).toBe("myHero.Fade.progress");
  data.dataSources.set("name", {
    type: "variable",
    id: "name",
    name: "myHero",
    scopeInstanceId: "child",
    value: { type: "string", value: "test" },
  });
  const duplicated = duplicateInstanceAfterItselfMutable({
    data,
    sourceInstanceId: "child",
    parentInstanceId: "group",
    projectId: "project",
  });
  expect(data.instances.get(duplicated!)?.children[0].value).toBe(
    encodeDataVariableId("$animation$group") + ".Fade.progress"
  );
});

test("duplicating a Collection child preserves both item and group references", () => {
  const data = renderData(
    <Box ws:id="group">
      <Box ws:id="collection">
        <Text ws:id="child" />
      </Box>
    </Box>
  );
  const group = data.instances.get("group")!;
  group.component = "@webstudio-is/sdk-components-animation:AnimateChildren";
  group.label = "Item";
  data.instances.get("collection")!.component = "ws:collection";
  data.dataSources.set("item", {
    id: "item",
    type: "parameter",
    name: "item",
    scopeInstanceId: "collection",
  });
  const value =
    encodeDataVariableId("$animation$group") +
    ".Fade.progress + " +
    encodeDataVariableId("item");
  data.instances.get("child")!.children = [{ type: "expression", value }];
  const id = duplicateInstanceAfterItselfMutable({
    data,
    sourceInstanceId: "child",
    parentInstanceId: "collection",
    projectId: "project",
  });
  expect(data.instances.get(id!)?.children[0].value).toBe(value);
});
