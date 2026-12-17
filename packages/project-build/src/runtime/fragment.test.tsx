import {
  findSafeFragmentPasteTarget,
  getCommonAncestorSelector,
  getPasteRootInstanceIds,
  copyWebstudioFragmentMutable,
  detectFragmentRootStyleConflicts,
  extractWebstudioFragment,
  insertWebstudioFragmentCopy,
  mapFragmentChildrenToCopiedChildren,
  mergeWebstudioFragments,
  resolveFragmentRootStyleConflicts,
} from "./fragment";
import { describe, expect, test } from "vitest";
import {
  createKeyframesId,
  createRegularStyleSheet,
  type StyleProperty,
} from "@webstudio-is/css-engine";
import { createDefaultPages } from "@webstudio-is/project-build";
import {
  encodeDataVariableId,
  getStyleDeclKey,
  portalComponent,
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

test("copies a fragment for a target instance and maps root children", () => {
  const data = renderData(<Body ws:id="bodyId"></Body>);
  const fragment = renderTemplate(
    <Box ws:id="boxId">
      <Paragraph ws:id="paragraphId">Hello</Paragraph>
    </Box>
  );
  const ids = ["boxCopyId", "paragraphCopyId"];

  const { newInstanceIds } = copyWebstudioFragmentMutable({
    data,
    fragment,
    targetInstanceId: "bodyId",
    projectId: "",
    createId: () => ids.shift() ?? "missing",
  });

  expect(
    mapFragmentChildrenToCopiedChildren({
      children: fragment.children,
      newInstanceIds,
    })
  ).toEqual([{ type: "id", value: "boxCopyId" }]);
  expect(data.instances.get("boxCopyId")).toEqual(
    expect.objectContaining({
      id: "boxCopyId",
      children: [{ type: "id", value: "paragraphCopyId" }],
    })
  );
  expect(data.instances.get("paragraphCopyId")).toEqual(
    expect.objectContaining({
      id: "paragraphCopyId",
      children: [{ type: "text", value: "Hello" }],
    })
  );
});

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

test("filters multi-root paste ids to unique ids present in fragment roots", () => {
  const fragment = renderTemplate(
    <>
      <Box ws:id="box"></Box>
      <Paragraph ws:id="paragraph"></Paragraph>
    </>
  );

  expect(
    getPasteRootInstanceIds({
      rootInstanceIds: ["missing", "box", "box", "paragraph"],
      fragment,
    })
  ).toEqual(["box", "paragraph"]);
});

test("finds common ancestor selector from selected instance selectors", () => {
  expect(
    getCommonAncestorSelector([
      ["child-a", "section", "body"],
      ["child-b", "section", "body"],
    ])
  ).toEqual(["section", "body"]);
  expect(
    getCommonAncestorSelector([
      ["child-a", "section", "body"],
      ["aside-child", "aside", "body"],
    ])
  ).toEqual(["body"]);
  expect(getCommonAncestorSelector([])).toBeUndefined();
});

test("prevents pasting a portal fragment into one of its preserved children", () => {
  const fragment = {
    children: [{ type: "id" as const, value: "portal" }],
    instances: [
      {
        type: "instance" as const,
        id: "portal",
        component: portalComponent,
        children: [{ type: "id" as const, value: "fragment" }],
      },
      {
        type: "instance" as const,
        id: "fragment",
        component: "Fragment",
        children: [],
      },
    ],
    props: [],
    dataSources: [],
    styleSourceSelections: [],
    styleSources: [],
    styles: [],
    assets: [],
    breakpoints: [],
    resources: [],
  };
  const instances = new Map([
    [
      "body",
      {
        type: "instance" as const,
        id: "body",
        component: "Body",
        children: [{ type: "id" as const, value: "targetPortal" }],
      },
    ],
    [
      "targetPortal",
      {
        type: "instance" as const,
        id: "targetPortal",
        component: portalComponent,
        children: [{ type: "id" as const, value: "fragment" }],
      },
    ],
    [
      "fragment",
      {
        type: "instance" as const,
        id: "fragment",
        component: "Fragment",
        children: [],
      },
    ],
  ]);

  expect(
    findSafeFragmentPasteTarget({
      fragment,
      instances,
      insertTarget: {
        parentSelector: ["targetPortal", "body"],
        position: "end",
      },
    })
  ).toBeUndefined();
  expect(
    findSafeFragmentPasteTarget({
      fragment,
      instances,
      insertTarget: { parentSelector: ["body"], position: "end" },
    })
  ).toEqual({ parentSelector: ["body"], position: "end" });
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

  const createGlobalOpacityKeyframes = (
    name: string,
    ...opacities: number[]
  ): StyleDecl["value"] => ({
    type: "keyframes",
    name,
    value: opacities.map((value, index) => ({
      offset: opacities.length === 1 ? 0 : index / (opacities.length - 1),
      styles: { opacity: { type: "unit", unit: "number", value } },
    })),
  });

  const createLocalOpacityKeyframes = (
    ...opacities: number[]
  ): StyleDecl["value"] => ({
    type: "keyframes",
    value: opacities.map((value, index) => ({
      offset: opacities.length === 1 ? 0 : index / (opacities.length - 1),
      styles: { opacity: { type: "unit", unit: "number", value } },
    })),
  });

  test("resolves conflicting pasted global @keyframes with keepBoth while preserving row labels and cloning private local keyframes", () => {
    const localKeyframeId = createKeyframesId("localA123");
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
      property: `@keyframes ${createKeyframesId("target:fadeIn")}`,
      value: createGlobalOpacityKeyframes("fadeIn", 0, 1),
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
          property: `@keyframes ${createKeyframesId("incoming:fadeIn")}`,
          value: createGlobalOpacityKeyframes("fadeIn", 0.3, 1),
        },
        {
          styleSourceId: "in-box",
          breakpointId: baseBreakpointId,
          property: `@keyframes ${localKeyframeId}`,
          value: createLocalOpacityKeyframes(0, 1),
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
                label: "Global fade",
              },
              {
                type: "unparsed" as const,
                value: localKeyframeId,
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
      resolved.styles.some(
        (style) =>
          style.value.type === "keyframes" && style.value.name === "fadeIn-1"
      )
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
    expect(
      rootStyleDecls
        .map((style) =>
          style.value.type === "keyframes" ? style.value.name : undefined
        )
        .sort()
    ).toEqual(["fadeIn", "fadeIn-1"]);

    const pastedAnimDecl = Array.from(targetData.styles.values()).find(
      (style) => style.property === "animationName"
    );
    expect(pastedAnimDecl?.value.type).toBe("layers");
    if (pastedAnimDecl?.value.type === "layers") {
      expect(pastedAnimDecl.value.value[0]).toEqual({
        type: "unparsed",
        value: "fadeIn-1",
        label: "Global fade",
      });
      const clonedLocalItem = pastedAnimDecl.value.value[1];
      expect(clonedLocalItem.type).toBe("unparsed");
      if (clonedLocalItem.type === "unparsed") {
        expect(clonedLocalItem.value).toMatch(/^k[0-9a-z]+$/);
        expect(clonedLocalItem.value).not.toBe(localKeyframeId);
        expect(
          Array.from(targetData.styles.values()).some(
            (style) => style.property === `@keyframes ${clonedLocalItem.value}`
          )
        ).toBe(true);
      }
    }
  });

  test("preserves :root private local keyframe ID when merging across projects and remaps colliding token local keyframe on fork", () => {
    const { targetData, baseBreakpointId } =
      createTargetDataWithBaseBreakpoint();
    const rootLocalId = createKeyframesId("root1234");
    const cardLocalId = createKeyframesId("card1234");
    targetData.styleSources.set("target-root-local", {
      type: "local",
      id: "target-root-local",
    });
    targetData.styleSources.set("existing-card-token", {
      type: "token",
      id: "existing-card-token",
      name: "Card",
    });
    targetData.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["target-root-local"],
    });
    const rootLocalKf: StyleDecl = {
      styleSourceId: "target-root-local",
      breakpointId: baseBreakpointId,
      property: `@keyframes ${rootLocalId}`,
      value: createLocalOpacityKeyframes(0.1),
    };
    const tokenKf: StyleDecl = {
      styleSourceId: "existing-card-token",
      breakpointId: baseBreakpointId,
      property: `@keyframes ${cardLocalId}`,
      value: createLocalOpacityKeyframes(0),
    };
    const tokenAnim: StyleDecl = {
      styleSourceId: "existing-card-token",
      breakpointId: baseBreakpointId,
      property: "animationName",
      value: { type: "unparsed", value: cardLocalId },
    };
    targetData.styles.set(getStyleDeclKey(rootLocalKf), rootLocalKf);
    targetData.styles.set(getStyleDeclKey(tokenKf), tokenKf);
    targetData.styles.set(getStyleDeclKey(tokenAnim), tokenAnim);

    const fragment: WebstudioFragment = {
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
      styleSources: [
        { type: "local", id: "src-root-local" },
        { type: "token", id: "src-card-token", name: "Card" },
      ],
      styleSourceSelections: [
        { instanceId: ROOT_INSTANCE_ID, values: ["src-root-local"] },
        { instanceId: "pastedBox", values: ["src-card-token"] },
      ],
      styles: [
        {
          styleSourceId: "src-root-local",
          breakpointId: baseBreakpointId,
          property: `@keyframes ${rootLocalId}`,
          value: createLocalOpacityKeyframes(0.9),
        },
        {
          styleSourceId: "src-card-token",
          breakpointId: baseBreakpointId,
          property: `@keyframes ${cardLocalId}`,
          value: createLocalOpacityKeyframes(0.5),
        },
        {
          styleSourceId: "src-card-token",
          breakpointId: baseBreakpointId,
          property: "animationName",
          value: { type: "unparsed", value: cardLocalId },
        },
      ],
      assets: [],
    };

    insertWebstudioFragmentCopy({
      data: targetData,
      fragment,
      availableVariables: [],
      projectId: "",
      conflictResolution: "theirs",
    });

    // Merging into existing :root local style source must keep the local keyframe ID (no duplicate).
    const rootKeyframes = Array.from(targetData.styles.values()).filter(
      (style) =>
        style.styleSourceId === "target-root-local" &&
        style.property.startsWith("@keyframes ")
    );
    expect(rootKeyframes.map((style) => style.property)).toEqual([
      `@keyframes ${rootLocalId}`,
    ]);

    // Forked token ("Card-1") must remap its colliding local keyframe.
    const forkedToken = Array.from(targetData.styleSources.values()).find(
      (source) => source.type === "token" && source.name === "Card-1"
    );
    expect(forkedToken).toBeDefined();
    const forkedStyles = Array.from(targetData.styles.values()).filter(
      (style) => style.styleSourceId === forkedToken!.id
    );
    const forkedKf = forkedStyles.find((style) =>
      style.property.startsWith("@keyframes ")
    );
    const forkedAnim = forkedStyles.find(
      (style) => style.property === "animationName"
    );
    expect(forkedKf?.property).not.toBe(`@keyframes ${cardLocalId}`);
    expect(forkedAnim?.value).toEqual({
      type: "unparsed",
      value: forkedKf?.property.slice("@keyframes ".length),
    });
  });

  test("renames colliding local keyframes between two new tokens in the same fragment", () => {
    const sharedLocalId = createKeyframesId("dup12345");
    const { targetData, baseBreakpointId } =
      createTargetDataWithBaseBreakpoint();
    const stopValue = createLocalOpacityKeyframes(0, 1);
    const fragment: WebstudioFragment = {
      instances: [
        {
          type: "instance",
          id: "frag-root",
          component: "Box",
          children: [],
        },
      ],
      children: [{ type: "id", value: "frag-root" }],
      props: [],
      dataSources: [],
      resources: [],
      assets: [],
      breakpoints: [{ id: baseBreakpointId, label: "Base" }],
      styleSources: [
        { type: "token", id: "tok-a", name: "TokenA" },
        { type: "token", id: "tok-b", name: "TokenB" },
      ],
      styleSourceSelections: [
        { instanceId: "frag-root", values: ["tok-a", "tok-b"] },
      ],
      styles: [
        {
          styleSourceId: "tok-a",
          breakpointId: baseBreakpointId,
          property: `@keyframes ${sharedLocalId}`,
          value: stopValue,
        },
        {
          styleSourceId: "tok-a",
          breakpointId: baseBreakpointId,
          property: "animationName",
          value: { type: "unparsed", value: sharedLocalId },
        },
        {
          styleSourceId: "tok-b",
          breakpointId: baseBreakpointId,
          property: `@keyframes ${sharedLocalId}`,
          value: stopValue,
        },
        {
          styleSourceId: "tok-b",
          breakpointId: baseBreakpointId,
          property: "animationName",
          value: { type: "unparsed", value: sharedLocalId },
        },
      ],
    };

    insertWebstudioFragmentCopy({
      data: targetData,
      fragment,
      availableVariables: [],
      projectId: "",
      conflictResolution: "theirs",
    });
    const insertedKeyframes = Array.from(targetData.styles.values()).filter(
      (decl) => /^@keyframes k[0-9a-z]+$/.test(decl.property)
    );
    expect(insertedKeyframes).toHaveLength(2);
    expect(new Set(insertedKeyframes.map((decl) => decl.property)).size).toBe(
      2
    );
    for (const kfDecl of insertedKeyframes) {
      const kfId = kfDecl.property.slice("@keyframes ".length);
      const animDecl = Array.from(targetData.styles.values()).find(
        (decl) =>
          decl.styleSourceId === kfDecl.styleSourceId &&
          decl.property === "animationName"
      );
      expect(animDecl?.value).toEqual({ type: "unparsed", value: kfId });
    }
  });

  test("clears shadowed :root token @keyframes when incoming :root local @keyframes win via theirs without clearing identical rules", () => {
    const { targetData, baseBreakpointId } =
      createTargetDataWithBaseBreakpoint();
    targetData.styleSources.set("root-local", {
      type: "local",
      id: "root-local",
    });
    targetData.styleSources.set("root-token", {
      type: "token",
      id: "root-token",
      name: "Theme",
    });
    targetData.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["root-local", "root-token"],
    });
    const existingKf: StyleDecl = {
      styleSourceId: "root-token",
      breakpointId: baseBreakpointId,
      property: `@keyframes ${createKeyframesId("token:pulse")}`,
      value: createGlobalOpacityKeyframes("pulse", 0.2),
    };
    const identicalKfValue = createGlobalOpacityKeyframes("steady", 0.5);
    const existingIdenticalKf: StyleDecl = {
      styleSourceId: "root-token",
      breakpointId: baseBreakpointId,
      property: `@keyframes ${createKeyframesId("token:steady")}`,
      value: identicalKfValue,
    };
    const existingTokenColor: StyleDecl = {
      styleSourceId: "root-token",
      breakpointId: baseBreakpointId,
      property: "color",
      value: { type: "keyword", value: "red" },
    };
    targetData.styles.set(getStyleDeclKey(existingKf), existingKf);
    targetData.styles.set(
      getStyleDeclKey(existingIdenticalKf),
      existingIdenticalKf
    );
    targetData.styles.set(
      getStyleDeclKey(existingTokenColor),
      existingTokenColor
    );

    const incomingPulseId = createKeyframesId("in:pulse");
    const incomingKfValue = createGlobalOpacityKeyframes("pulse", 0.8);
    const fragment: WebstudioFragment = {
      instances: [
        {
          type: "instance",
          id: "frag-root",
          component: "Box",
          children: [],
        },
      ],
      children: [{ type: "id", value: "frag-root" }],
      props: [],
      breakpoints: [{ id: baseBreakpointId, label: "Base" }],
      styleSources: [{ type: "local", id: "incoming-root-local" }],
      styleSourceSelections: [
        { instanceId: ROOT_INSTANCE_ID, values: ["incoming-root-local"] },
      ],
      styles: [
        {
          styleSourceId: "incoming-root-local",
          breakpointId: baseBreakpointId,
          property: `@keyframes ${incomingPulseId}`,
          value: incomingKfValue,
        },
        {
          styleSourceId: "incoming-root-local",
          breakpointId: baseBreakpointId,
          property: `@keyframes ${createKeyframesId("in:steady")}`,
          value: identicalKfValue,
        },
      ],
      dataSources: [],
      resources: [],
      assets: [],
    };

    const resolved = resolveFragmentRootStyleConflicts({
      fragment,
      targetData,
      resolution: "theirs",
    });
    insertWebstudioFragmentCopy({
      data: targetData,
      fragment: resolved,
      availableVariables: [],
      projectId: "",
      conflictResolution: "theirs",
    });

    // Cascade order of :root sources, unrelated token styles, and identical @keyframes remain intact,
    // while shadowed conflicting :root token @keyframes pulse is cleared so incoming wins.
    expect(
      targetData.styleSourceSelections.get(ROOT_INSTANCE_ID)?.values
    ).toEqual(["root-local", "root-token"]);
    expect(targetData.styles.has(getStyleDeclKey(existingTokenColor))).toBe(
      true
    );
    expect(targetData.styles.has(getStyleDeclKey(existingIdenticalKf))).toBe(
      true
    );
    expect(targetData.styles.has(getStyleDeclKey(existingKf))).toBe(false);
    expect(
      targetData.styles.get(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: baseBreakpointId,
          property: `@keyframes ${incomingPulseId}`,
        })
      )?.value
    ).toEqual(incomingKfValue);
  });

  test("ignores private local keyframes on :root tokens for root conflict detection and renames colliding local keyframes when merging into a non-owning token", () => {
    const sharedLocalId = createKeyframesId("shared12");
    const { targetData, baseBreakpointId } =
      createTargetDataWithBaseBreakpoint();
    targetData.styleSources.set("other-token", {
      type: "token",
      id: "other-token",
      name: "Other",
    });
    targetData.styleSources.set("card-token", {
      type: "token",
      id: "card-token",
      name: "Card",
    });
    targetData.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["other-token"],
    });
    const otherKf: StyleDecl = {
      styleSourceId: "other-token",
      breakpointId: baseBreakpointId,
      property: `@keyframes ${sharedLocalId}`,
      value: createLocalOpacityKeyframes(0.1),
    };
    targetData.styles.set(getStyleDeclKey(otherKf), otherKf);

    const fragment: WebstudioFragment = {
      instances: [
        {
          type: "instance",
          id: "frag-root",
          component: "Box",
          children: [],
        },
      ],
      children: [{ type: "id", value: "frag-root" }],
      props: [],
      breakpoints: [{ id: baseBreakpointId, label: "Base" }],
      styleSources: [{ type: "token", id: "incoming-card", name: "Card" }],
      styleSourceSelections: [
        { instanceId: ROOT_INSTANCE_ID, values: ["incoming-card"] },
        { instanceId: "frag-root", values: ["incoming-card"] },
      ],
      styles: [
        {
          styleSourceId: "incoming-card",
          breakpointId: baseBreakpointId,
          property: `@keyframes ${sharedLocalId}`,
          value: createLocalOpacityKeyframes(0.9),
        },
        {
          styleSourceId: "incoming-card",
          breakpointId: baseBreakpointId,
          property: "animationName",
          value: { type: "unparsed", value: sharedLocalId },
        },
      ],
      dataSources: [],
      resources: [],
      assets: [],
    };

    // Private local keyframes on a :root token must not trigger Global Root style conflicts.
    expect(
      detectFragmentRootStyleConflicts({ fragment, targetData })
    ).toHaveLength(0);

    // Merging into existing "Card" (which does not own sharedLocalId) must rename
    // sharedLocalId so it does not collide with "Other".
    insertWebstudioFragmentCopy({
      data: targetData,
      fragment,
      availableVariables: [],
      projectId: "",
      conflictResolution: "merge",
    });
    const cardKeyframes = Array.from(targetData.styles.values()).filter(
      (decl) =>
        decl.styleSourceId === "card-token" &&
        decl.property.startsWith("@keyframes ")
    );
    expect(cardKeyframes).toHaveLength(1);
    expect(cardKeyframes[0].property).not.toBe(`@keyframes ${sharedLocalId}`);
    const renamedId = cardKeyframes[0].property.slice("@keyframes ".length);
    expect(
      targetData.styles.get(
        getStyleDeclKey({
          styleSourceId: "card-token",
          breakpointId: baseBreakpointId,
          property: "animationName",
        })
      )?.value
    ).toEqual({ type: "unparsed", value: renamedId });
    expect(targetData.styles.get(getStyleDeclKey(otherKf))).toEqual(otherKf);
  });

  test("assigns fresh internal ID on keepBoth for :root local keyframes, avoids token fork on ours, and clears shadowed :root local on token theirs", () => {
    const { targetData, baseBreakpointId } =
      createTargetDataWithBaseBreakpoint();
    const privateId = createKeyframesId("root1234");
    targetData.styleSources.set("target-theme", {
      type: "token",
      id: "target-theme",
      name: "Theme",
    });
    targetData.styleSources.set("root-local", {
      type: "local",
      id: "root-local",
    });
    targetData.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["target-theme", "root-local"],
    });
    const existingPrivateKf: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: baseBreakpointId,
      property: `@keyframes ${privateId}`,
      value: createLocalOpacityKeyframes(0.1),
    };
    const existingRootPulse: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: baseBreakpointId,
      property: `@keyframes ${createKeyframesId("root:pulse")}`,
      value: createGlobalOpacityKeyframes("pulse", 0.2),
    };
    const existingThemeColor: StyleDecl = {
      styleSourceId: "target-theme",
      breakpointId: baseBreakpointId,
      property: "color",
      value: { type: "keyword", value: "red" },
    };
    const existingThemeFade: StyleDecl = {
      styleSourceId: "target-theme",
      breakpointId: baseBreakpointId,
      property: `@keyframes ${createKeyframesId("theme:fadeIn")}`,
      value: createGlobalOpacityKeyframes("fadeIn", 0, 1),
    };
    targetData.styles.set(
      getStyleDeclKey(existingPrivateKf),
      existingPrivateKf
    );
    targetData.styles.set(
      getStyleDeclKey(existingRootPulse),
      existingRootPulse
    );
    targetData.styles.set(
      getStyleDeclKey(existingThemeColor),
      existingThemeColor
    );
    targetData.styles.set(
      getStyleDeclKey(existingThemeFade),
      existingThemeFade
    );

    // 1. keepBoth on conflicting :root local keyframes assigns a new internal ID without a custom name.
    const privateConflictFragment: WebstudioFragment = {
      instances: [
        { type: "instance", id: "b1", component: "Box", children: [] },
      ],
      children: [{ type: "id", value: "b1" }],
      props: [],
      breakpoints: [{ id: baseBreakpointId, label: "Base" }],
      styleSources: [{ type: "local", id: "in-root-local" }],
      styleSourceSelections: [
        { instanceId: ROOT_INSTANCE_ID, values: ["in-root-local"] },
      ],
      styles: [
        {
          styleSourceId: "in-root-local",
          breakpointId: baseBreakpointId,
          property: `@keyframes ${privateId}`,
          value: createLocalOpacityKeyframes(0.9),
        },
      ],
      dataSources: [],
      resources: [],
      assets: [],
    };
    const keepBothResolved = resolveFragmentRootStyleConflicts({
      fragment: privateConflictFragment,
      targetData,
      resolution: "keepBoth",
    });
    const renamedPrivateProp = keepBothResolved.styles[0]?.property;
    expect(renamedPrivateProp).not.toBe(`@keyframes ${privateId}`);
    expect(renamedPrivateProp).toMatch(/^@keyframes k[0-9a-z]+$/);

    // 2. ours on :root token differing only in global @keyframes preserves existing token value (no token conflict/fork).
    const oursTokenFragment: WebstudioFragment = {
      instances: [
        { type: "instance", id: "b2", component: "Box", children: [] },
      ],
      children: [{ type: "id", value: "b2" }],
      props: [],
      breakpoints: [{ id: baseBreakpointId, label: "Base" }],
      styleSources: [{ type: "token", id: "in-theme", name: "Theme" }],
      styleSourceSelections: [
        { instanceId: ROOT_INSTANCE_ID, values: ["in-theme"] },
      ],
      styles: [
        {
          styleSourceId: "in-theme",
          breakpointId: baseBreakpointId,
          property: "color",
          value: { type: "keyword", value: "red" },
        },
        {
          styleSourceId: "in-theme",
          breakpointId: baseBreakpointId,
          property: `@keyframes ${createKeyframesId("in-theme:fadeIn")}`,
          value: createGlobalOpacityKeyframes("fadeIn", 0.4, 1),
        },
      ],
      dataSources: [],
      resources: [],
      assets: [],
    };
    const oursResolved = resolveFragmentRootStyleConflicts({
      fragment: oursTokenFragment,
      targetData,
      resolution: "ours",
    });
    expect(
      oursResolved.styles.find(
        (style) =>
          style.value.type === "keyframes" && style.value.name === "fadeIn"
      )?.value
    ).toEqual(existingThemeFade.value);

    // 3. theirs on :root token with unrelated :root local styles still clears
    //    shadowed @keyframes pulse on later root-local.
    const incomingPulseId = createKeyframesId("in-theme-2:pulse");
    const incomingPulseValue = createGlobalOpacityKeyframes("pulse", 0.8);
    const theirsTokenFragment: WebstudioFragment = {
      instances: [
        { type: "instance", id: "b3", component: "Box", children: [] },
      ],
      children: [{ type: "id", value: "b3" }],
      props: [],
      breakpoints: [{ id: baseBreakpointId, label: "Base" }],
      styleSources: [
        { type: "token", id: "in-theme-2", name: "Theme" },
        { type: "local", id: "in-root-local-2" },
      ],
      styleSourceSelections: [
        {
          instanceId: ROOT_INSTANCE_ID,
          values: ["in-theme-2", "in-root-local-2"],
        },
      ],
      styles: [
        {
          styleSourceId: "in-theme-2",
          breakpointId: baseBreakpointId,
          property: `@keyframes ${incomingPulseId}`,
          value: incomingPulseValue,
        },
        {
          styleSourceId: "in-root-local-2",
          breakpointId: baseBreakpointId,
          property: "--brand",
          value: { type: "keyword", value: "green" },
        },
      ],
      dataSources: [],
      resources: [],
      assets: [],
    };
    insertWebstudioFragmentCopy({
      data: targetData,
      fragment: theirsTokenFragment,
      availableVariables: [],
      projectId: "",
      conflictResolution: "merge",
    });
    expect(targetData.styles.has(getStyleDeclKey(existingRootPulse))).toBe(
      false
    );
    expect(
      targetData.styles.get(
        getStyleDeclKey({
          styleSourceId: "target-theme",
          breakpointId: baseBreakpointId,
          property: `@keyframes ${incomingPulseId}`,
        })
      )?.value
    ).toEqual(incomingPulseValue);

    // 4. Multi-source incoming :root global @keyframes uses only effective winner
    //    for conflict detection, drops all conflicting incoming sources on "ours",
    //    and clears shadowed newly appended :root tokens on "theirs".
    const { targetData: multiTargetData } =
      createTargetDataWithBaseBreakpoint();
    const multiTargetThemeFade: StyleDecl = {
      styleSourceId: "target-theme",
      breakpointId: baseBreakpointId,
      property: `@keyframes ${createKeyframesId("mt-theme:fadeIn")}`,
      value: createGlobalOpacityKeyframes("fadeIn", 0.1),
    };
    const multiTargetLocalFade: StyleDecl = {
      styleSourceId: "target-root-local",
      breakpointId: baseBreakpointId,
      property: `@keyframes ${createKeyframesId("mt-local:fadeIn")}`,
      value: createGlobalOpacityKeyframes("fadeIn", 0.2),
    };
    multiTargetData.styleSources.set("target-theme", {
      type: "token",
      id: "target-theme",
      name: "Theme",
    });
    multiTargetData.styleSources.set("target-root-local", {
      type: "local",
      id: "target-root-local",
    });
    multiTargetData.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["target-theme", "target-root-local"],
    });
    multiTargetData.styles.set(
      getStyleDeclKey(multiTargetThemeFade),
      multiTargetThemeFade
    );
    multiTargetData.styles.set(
      getStyleDeclKey(multiTargetLocalFade),
      multiTargetLocalFade
    );

    const identicalCascadeFragment: WebstudioFragment = {
      instances: [
        { type: "instance", id: "m1", component: "Box", children: [] },
      ],
      children: [{ type: "id", value: "m1" }],
      props: [],
      breakpoints: [{ id: baseBreakpointId, label: "Base" }],
      styleSources: [
        { type: "token", id: "in-theme", name: "Theme" },
        { type: "local", id: "in-root-local" },
      ],
      styleSourceSelections: [
        {
          instanceId: ROOT_INSTANCE_ID,
          values: ["in-theme", "in-root-local"],
        },
      ],
      styles: [
        {
          styleSourceId: "in-theme",
          breakpointId: baseBreakpointId,
          property: `@keyframes ${createKeyframesId("id-theme:fadeIn")}`,
          value: createGlobalOpacityKeyframes("fadeIn", 0.1),
        },
        {
          styleSourceId: "in-root-local",
          breakpointId: baseBreakpointId,
          property: `@keyframes ${createKeyframesId("id-local:fadeIn")}`,
          value: createGlobalOpacityKeyframes("fadeIn", 0.2),
        },
      ],
      dataSources: [],
      resources: [],
      assets: [],
    };
    expect(
      detectFragmentRootStyleConflicts({
        fragment: identicalCascadeFragment,
        targetData: multiTargetData,
      })
    ).toEqual([]);

    const multiIncomingBrandFadeId = createKeyframesId("brand:fadeIn");
    const multiIncomingLocalFadeId = createKeyframesId("brand-local:fadeIn");
    const multiIncomingFragment: WebstudioFragment = {
      ...identicalCascadeFragment,
      styleSources: [
        { type: "token", id: "in-brand", name: "Brand" },
        { type: "local", id: "in-root-local" },
      ],
      styleSourceSelections: [
        {
          instanceId: ROOT_INSTANCE_ID,
          values: ["in-brand", "in-root-local"],
        },
      ],
      styles: [
        {
          styleSourceId: "in-brand",
          breakpointId: baseBreakpointId,
          property: `@keyframes ${multiIncomingBrandFadeId}`,
          value: createGlobalOpacityKeyframes("fadeIn", 0.6),
        },
        {
          styleSourceId: "in-root-local",
          breakpointId: baseBreakpointId,
          property: `@keyframes ${multiIncomingLocalFadeId}`,
          value: createGlobalOpacityKeyframes("fadeIn", 0.9),
        },
      ],
    };
    expect(
      detectFragmentRootStyleConflicts({
        fragment: multiIncomingFragment,
        targetData: multiTargetData,
      })
    ).toHaveLength(1);
    const multiOursResolved = resolveFragmentRootStyleConflicts({
      fragment: multiIncomingFragment,
      targetData: multiTargetData,
      resolution: "ours",
    });
    expect(multiOursResolved.styles).toEqual([]);

    insertWebstudioFragmentCopy({
      data: multiTargetData,
      fragment: multiIncomingFragment,
      availableVariables: [],
      projectId: "",
      conflictResolution: "merge",
    });
    const insertedBrandId = Array.from(
      multiTargetData.styleSources.values()
    ).find((source) => source.type === "token" && source.name === "Brand")?.id;
    expect(insertedBrandId).toBeDefined();
    expect(
      multiTargetData.styles.has(
        getStyleDeclKey({
          styleSourceId: insertedBrandId!,
          breakpointId: baseBreakpointId,
          property: `@keyframes ${multiIncomingBrandFadeId}`,
        })
      )
    ).toBe(false);
    expect(
      multiTargetData.styles.get(getStyleDeclKey(multiTargetLocalFade))?.value
    ).toEqual(createGlobalOpacityKeyframes("fadeIn", 0.9));

    // 5. "ours" followed by insertWebstudioFragmentCopy preserves later
    //    target-root-local override (both when matching token merges and when it forks).
    const oursInsertFragment: WebstudioFragment = {
      ...identicalCascadeFragment,
      styleSources: [{ type: "token", id: "in-theme-ours", name: "Theme" }],
      styleSourceSelections: [
        { instanceId: ROOT_INSTANCE_ID, values: ["in-theme-ours"] },
      ],
      styles: [
        {
          styleSourceId: "in-theme-ours",
          breakpointId: baseBreakpointId,
          property: "color",
          value: { type: "keyword", value: "blue" },
        },
        {
          styleSourceId: "in-theme-ours",
          breakpointId: baseBreakpointId,
          property: `@keyframes ${createKeyframesId("ours-theme:fadeIn")}`,
          value: createGlobalOpacityKeyframes("fadeIn", 0.4),
        },
      ],
    };
    const oursTargetForMerge = createTargetDataWithBaseBreakpoint().targetData;
    oursTargetForMerge.styleSources.set("target-theme", {
      type: "token",
      id: "target-theme",
      name: "Theme",
    });
    oursTargetForMerge.styleSources.set("target-root-local", {
      type: "local",
      id: "target-root-local",
    });
    oursTargetForMerge.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["target-theme", "target-root-local"],
    });
    oursTargetForMerge.styles.set(
      getStyleDeclKey(multiTargetThemeFade),
      multiTargetThemeFade
    );
    oursTargetForMerge.styles.set(
      getStyleDeclKey(multiTargetLocalFade),
      multiTargetLocalFade
    );
    const oursResolvedForInsert = resolveFragmentRootStyleConflicts({
      fragment: oursInsertFragment,
      targetData: oursTargetForMerge,
      resolution: "ours",
    });
    insertWebstudioFragmentCopy({
      data: oursTargetForMerge,
      fragment: oursResolvedForInsert,
      availableVariables: [],
      projectId: "",
      conflictResolution: "theirs",
    });
    expect(
      oursTargetForMerge.styles.get(getStyleDeclKey(multiTargetLocalFade))
        ?.value
    ).toEqual(createGlobalOpacityKeyframes("fadeIn", 0.2));
    const rootOrderAfterOurs =
      oursTargetForMerge.styleSourceSelections.get(ROOT_INSTANCE_ID)?.values ??
      [];
    const lastFadeInAfterOurs = [...rootOrderAfterOurs]
      .reverse()
      .flatMap((styleSourceId) =>
        Array.from(oursTargetForMerge.styles.values()).filter(
          (decl) =>
            decl.styleSourceId === styleSourceId &&
            decl.breakpointId === baseBreakpointId &&
            decl.value.type === "keyframes" &&
            decl.value.name === "fadeIn"
        )
      )
      .at(0);
    expect(lastFadeInAfterOurs?.value).toEqual(
      createGlobalOpacityKeyframes("fadeIn", 0.2)
    );
  });

  test("preserves existing :root global and local keyframes when incoming :root keyframes collide on internal ID", () => {
    const sharedId = createKeyframesId("shared-root-id");
    const targetLocalId = createKeyframesId("target-root-local-id");
    const incomingLocalCollidingId = createKeyframesId("target-global-id");

    // 1. Incoming global keyframe ("heroReveal") shares internal ID with target global ("fadeIn")
    //    AND another incoming global ("slideIn") shares internal ID with target :root local keyframe
    //    AND an incoming :root local keyframe shares internal ID with target global ("pulse").
    const { targetData, baseBreakpointId } =
      createTargetDataWithBaseBreakpoint();
    targetData.styleSources.set("target-root-local", {
      type: "local",
      id: "target-root-local",
    });
    targetData.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["target-root-local"],
    });
    const targetGlobalFade: StyleDecl = {
      styleSourceId: "target-root-local",
      breakpointId: baseBreakpointId,
      property: `@keyframes ${sharedId}`,
      value: createGlobalOpacityKeyframes("fadeIn", 0.1),
    };
    const targetLocalKf: StyleDecl = {
      styleSourceId: "target-root-local",
      breakpointId: baseBreakpointId,
      property: `@keyframes ${targetLocalId}`,
      value: createLocalOpacityKeyframes(0.2),
    };
    const targetGlobalPulse: StyleDecl = {
      styleSourceId: "target-root-local",
      breakpointId: baseBreakpointId,
      property: `@keyframes ${incomingLocalCollidingId}`,
      value: createGlobalOpacityKeyframes("pulse", 0.3),
    };
    targetData.styles.set(getStyleDeclKey(targetGlobalFade), targetGlobalFade);
    targetData.styles.set(getStyleDeclKey(targetLocalKf), targetLocalKf);
    targetData.styles.set(
      getStyleDeclKey(targetGlobalPulse),
      targetGlobalPulse
    );

    const incomingFragment: WebstudioFragment = {
      instances: [
        { type: "instance", id: "box-1", component: "Box", children: [] },
      ],
      children: [{ type: "id", value: "box-1" }],
      dataSources: [],
      resources: [],
      props: [],
      breakpoints: [{ id: baseBreakpointId, label: "Base" }],
      styleSources: [{ type: "local", id: "incoming-root-local" }],
      styleSourceSelections: [
        { instanceId: ROOT_INSTANCE_ID, values: ["incoming-root-local"] },
      ],
      styles: [
        {
          styleSourceId: "incoming-root-local",
          breakpointId: baseBreakpointId,
          property: `@keyframes ${sharedId}`,
          value: createGlobalOpacityKeyframes("heroReveal", 0.7),
        },
        {
          styleSourceId: "incoming-root-local",
          breakpointId: baseBreakpointId,
          property: `@keyframes ${targetLocalId}`,
          value: createGlobalOpacityKeyframes("slideIn", 0.8),
        },
        {
          styleSourceId: "incoming-root-local",
          breakpointId: baseBreakpointId,
          property: `@keyframes ${incomingLocalCollidingId}`,
          value: createLocalOpacityKeyframes(0.3),
        },
        {
          styleSourceId: "incoming-root-local",
          breakpointId: baseBreakpointId,
          property: "animationName",
          value: { type: "unparsed", value: incomingLocalCollidingId },
        },
      ],
      assets: [],
    };

    // No spurious conflict should be reported for unrelated keyframes sharing an internal ID.
    expect(
      detectFragmentRootStyleConflicts({
        fragment: incomingFragment,
        targetData,
      })
    ).toEqual([]);

    insertWebstudioFragmentCopy({
      data: targetData,
      fragment: incomingFragment,
      availableVariables: [],
      projectId: "",
      conflictResolution: "theirs",
    });

    const rootStyles = Array.from(targetData.styles.values()).filter(
      (decl) => decl.styleSourceId === "target-root-local"
    );
    const rootGlobalsByName = new Map(
      rootStyles
        .filter(
          (decl) =>
            decl.value.type === "keyframes" && decl.value.name !== undefined
        )
        .map((decl) => [
          decl.value.type === "keyframes" ? decl.value.name! : "",
          decl,
        ])
    );
    const rootLocals = rootStyles.filter(
      (decl) => decl.value.type === "keyframes" && decl.value.name === undefined
    );

    // All 4 global keyframes exist without overwriting one another.
    expect(Array.from(rootGlobalsByName.keys()).sort()).toEqual([
      "fadeIn",
      "heroReveal",
      "pulse",
      "slideIn",
    ]);
    expect(rootGlobalsByName.get("fadeIn")?.property).toBe(
      `@keyframes ${sharedId}`
    );
    expect(rootGlobalsByName.get("fadeIn")?.value).toEqual(
      createGlobalOpacityKeyframes("fadeIn", 0.1)
    );
    expect(rootGlobalsByName.get("heroReveal")?.property).not.toBe(
      `@keyframes ${sharedId}`
    );
    expect(rootGlobalsByName.get("pulse")?.property).toBe(
      `@keyframes ${incomingLocalCollidingId}`
    );
    expect(rootGlobalsByName.get("slideIn")?.property).not.toBe(
      `@keyframes ${targetLocalId}`
    );

    // Both target local and remapped incoming local survive, and animationName points to the remapped ID.
    expect(rootLocals).toHaveLength(2);
    expect(
      rootLocals.find((decl) => decl.property === `@keyframes ${targetLocalId}`)
        ?.value
    ).toEqual(createLocalOpacityKeyframes(0.2));
    const remappedIncomingLocal = rootLocals.find(
      (decl) => decl.property !== `@keyframes ${targetLocalId}`
    );
    expect(remappedIncomingLocal).toBeDefined();
    expect(remappedIncomingLocal?.property).not.toBe(
      `@keyframes ${incomingLocalCollidingId}`
    );
    const remappedIncomingLocalId = remappedIncomingLocal?.property.slice(
      "@keyframes ".length
    );
    const rootAnimDecl = rootStyles.find(
      (decl) => decl.property === "animationName"
    );
    expect(rootAnimDecl?.value).toEqual({
      type: "unparsed",
      value: remappedIncomingLocalId,
    });
  });
});
