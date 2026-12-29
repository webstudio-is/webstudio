import { expect, test } from "vitest";
import { collectAnimationNamesInStyleValue } from "@webstudio-is/css-data";
import {
  blockTemplateComponent,
  blockBodyComponent,
  blockComponent,
  collectionComponent,
  elementComponent,
  encodeDataVariableId,
  getStyleDeclKey,
  ROOT_INSTANCE_ID,
  type Instance,
  type Page,
  type PageTemplate,
  type Pages,
  type Prop,
  type StyleDecl,
  type WsComponentMeta,
  type WebstudioData,
  type WebstudioFragment,
} from "@webstudio-is/sdk";
import { componentMetas } from "@webstudio-is/sdk-components-registry/metas";
import {
  detectComponentInsertRootKeyframeConflicts,
  insertCollection,
  insertComponent,
  insertComponentInput,
  insertFragment,
  insertFragmentInput,
  insertHtml,
} from "./components";
import { updateProps } from "./props";
import { getZodValidationIssues } from "./errors";
import { getComponentTemplates } from "./component-templates";
import { createEmptyWebstudioFragment } from "./component-template";
import { insertCollectionInput } from "./collection";
import { isLikelyWebstudioJsxFragment, parseWebstudioJsxFragment } from "./jsx";
import { inspectWebstudioJsxFragmentSyntax } from "./jsx/syntax";
import { applyBuilderPatchTransactions } from "../state/patch";

const createPages = (
  rootInstanceId: Instance["id"],
  documentType?: Page["meta"]["documentType"]
): Pages => ({
  homePageId: "page",
  rootFolderId: "root",
  pages: new Map([
    [
      "page",
      {
        id: "page",
        name: "Page",
        path: "",
        title: "Page",
        rootInstanceId,
        meta: { documentType },
      },
    ],
  ]),
  folders: new Map([
    ["root", { id: "root", name: "Root", slug: "", children: ["page"] }],
  ]),
});

const createState = (
  parent: Instance,
  documentType?: Page["meta"]["documentType"]
): WebstudioData => ({
  pages: createPages(parent.id, documentType),
  instances: new Map([[parent.id, parent]]),
  props: new Map(),
  dataSources: new Map(),
  resources: new Map(),
  styleSources: new Map(),
  styleSourceSelections: new Map(),
  styles: new Map(),
  breakpoints: new Map(),
  assets: new Map(),
});

const addFragmentStyles = (
  state: WebstudioData,
  fragment: Awaited<ReturnType<typeof parseWebstudioJsxFragment>>
) => {
  for (const styleSource of fragment.styleSources) {
    state.styleSources.set(styleSource.id, styleSource);
  }
  for (const style of fragment.styles) {
    state.styles.set(getStyleDeclKey(style), style);
  }
  for (const breakpoint of fragment.breakpoints) {
    state.breakpoints.set(breakpoint.id, breakpoint);
  }
};

const createTemplateState = ({
  root,
  parent,
  documentType,
}: {
  root: Instance;
  parent: Instance;
  documentType?: PageTemplate["meta"]["documentType"];
}): WebstudioData => {
  const pageRoot = createParent();
  return {
    ...createState(pageRoot),
    pages: {
      ...createPages(pageRoot.id),
      pageTemplates: new Map([
        [
          "template",
          {
            id: "template",
            name: "Template",
            title: "Template",
            rootInstanceId: root.id,
            meta: { documentType },
          },
        ],
      ]),
    },
    instances: new Map([
      [pageRoot.id, pageRoot],
      [root.id, root],
      [parent.id, parent],
    ]),
  };
};

const createParent = (): Instance => ({
  type: "instance",
  id: "parent",
  component: elementComponent,
  children: [],
});

const createIdFactory = () => {
  let index = 0;
  return () => `generated-${index++}`;
};

test("validates object paths and overlaps when inserting JSX fragments", async () => {
  const parent = createParent();
  const state = createState(parent);
  const insert = async (jsx: string) =>
    insertFragment(
      state,
      insertFragmentInput.parse({
        parentInstanceId: parent.id,
        fragment: await parseWebstudioJsxFragment(jsx),
      }),
      { createId: createIdFactory() }
    );
  await expect(
    insert(
      '<Rive modelProperties-a-path={["price"]} modelProperties-a-value={5} />'
    )
  ).resolves.toBeDefined();
  const expressionPath = await parseWebstudioJsxFragment(
    '<Rive modelProperties-a-path={["price"]} modelProperties-a-value={5} />'
  );
  const path = expressionPath.props.find(
    (prop) => prop.name === "modelProperties-a-path"
  )!;
  expressionPath.props = expressionPath.props.map((prop) =>
    prop === path ? { ...prop, type: "expression", value: '["price"]' } : prop
  );
  expect(() =>
    insertFragment(
      state,
      insertFragmentInput.parse({
        parentInstanceId: parent.id,
        fragment: expressionPath,
      }),
      { createId: createIdFactory() }
    )
  ).toThrow(
    expect.objectContaining({
      issues: [
        expect.objectContaining({ code: "INVALID_OBJECT_PROPERTY_PATH" }),
      ],
    })
  );
  await expect(
    insert(
      '<Rive modelProperties={{}} modelProperties-a-path={["price"]} modelProperties-a-value={5} />'
    )
  ).rejects.toMatchObject({
    issues: [expect.objectContaining({ code: "NESTED_PROPERTY_CONFLICT" })],
  });
});

test("rejects Add-panel components inside MDX before changing state, but allows shell and unconnected content", () => {
  const block: Instance = {
    type: "instance",
    id: "block",
    component: blockComponent,
    children: [
      { type: "id", value: "mdx" },
      { type: "id", value: "shell" },
    ],
  };
  const state = createState(block);
  state.instances.set("mdx", {
    type: "instance",
    id: "mdx",
    component: blockBodyComponent,
    children: [{ type: "id", value: "paragraph" }],
  });
  state.instances.set("paragraph", {
    type: "instance",
    id: "paragraph",
    component: elementComponent,
    tag: "p",
    children: [],
  });
  state.instances.set("shell", {
    type: "instance",
    id: "shell",
    component: elementComponent,
    tag: "div",
    children: [],
  });
  state.props.set("source", {
    id: "source",
    instanceId: "block",
    name: "src",
    type: "asset",
    value: "article",
  });
  const original = structuredClone(state);
  const component = "@webstudio-is/sdk-components-react-radix:Accordion";
  for (const parentInstanceId of ["mdx", "paragraph"]) {
    expect(() =>
      insertComponent(
        state,
        { parentInstanceId, component },
        { createId: createIdFactory() }
      )
    ).toThrow("template picker");
    expect(state).toEqual(original);
  }
  expect(
    insertComponent(
      state,
      { parentInstanceId: "shell", component },
      { createId: createIdFactory() }
    ).result.rootInstanceIds
  ).toHaveLength(1);
  expect(
    insertComponent(
      state,
      { parentInstanceId: "mdx", component: elementComponent, tag: "p" },
      { createId: createIdFactory() }
    ).result.rootInstanceIds
  ).toHaveLength(1);
  state.instances.set("templates", {
    type: "instance",
    id: "templates",
    component: blockTemplateComponent,
    children: [],
  });
  block.children = [{ type: "id", value: "templates" }];
  state.instances = new Map(state.instances);
  expect(
    insertComponent(
      state,
      { parentInstanceId: "templates", component },
      { createId: createIdFactory() }
    ).result.rootInstanceIds
  ).toHaveLength(1);
  block.children.push({ type: "id", value: "mdx" });
  state.props.delete("source");
  expect(
    insertComponent(
      state,
      { parentInstanceId: "mdx", component },
      { createId: createIdFactory() }
    ).result.rootInstanceIds
  ).toHaveLength(1);
});

test("assigns a unique name when inserting into a Templates list", async () => {
  const parent: Instance = {
    type: "instance",
    id: "templates",
    component: blockTemplateComponent,
    children: [{ type: "id", value: "existing" }],
  };
  const state = createState(parent);
  state.instances.set("existing", {
    type: "instance",
    id: "existing",
    component: "Box",
    children: [],
  });
  const fragment = await parseWebstudioJsxFragment("<Box />");

  const mutation = insertFragment(
    state,
    { parentInstanceId: parent.id, fragment },
    { createId: createIdFactory() }
  );

  expect(getAddedValues<Instance>(mutation, "instances")).toContainEqual(
    expect.objectContaining({
      id: "generated-0",
      component: "Box",
      name: "Box2",
    })
  );
});

test("replaces only the child at an explicit insert index", async () => {
  const parent: Instance = {
    type: "instance",
    id: "parent",
    component: "Box",
    children: [
      { type: "id", value: "first" },
      { type: "id", value: "second" },
    ],
  };
  const state = createState(parent);
  state.instances.set("first", {
    type: "instance",
    id: "first",
    component: "Box",
    children: [],
  });
  state.instances.set("second", {
    type: "instance",
    id: "second",
    component: "Text",
    children: [{ type: "text", value: "Keep me" }],
  });
  const fragment = await parseWebstudioJsxFragment("<Box />");

  const mutation = insertFragment(
    state,
    {
      parentInstanceId: parent.id,
      fragment,
      mode: "replace",
      insertIndex: 0,
    },
    { createId: createIdFactory() }
  );

  expect(mutation.result.removedInstanceIds).toEqual(["first"]);
  expect(
    mutation.payload
      .find(({ namespace }) => namespace === "instances")
      ?.patches.filter(
        ({ op, path }) =>
          op === "remove" && path[0] === "parent" && path[1] === "children"
      )
  ).toEqual([{ op: "remove", path: ["parent", "children", 0] }]);
  expect(
    mutation.payload
      .flatMap(({ patches }) => patches)
      .some(({ op, path }) => op === "remove" && path.includes("second"))
  ).toBe(false);
});

test("keeps existing text editable when inserting an element beside it", async () => {
  const parent: Instance = {
    type: "instance",
    id: "parent",
    component: elementComponent,
    tag: "div",
    children: [{ type: "text", value: "test" }],
  };
  const state = createState(parent);
  const fragment = await parseWebstudioJsxFragment("<span>bytes</span>");
  const mutation = insertFragment(
    state,
    { parentInstanceId: parent.id, fragment },
    { createId: createIdFactory() }
  );
  const next = applyBuilderPatchTransactions(state, [
    { id: "insert", payload: mutation.payload },
  ]).state;
  const [textChild, insertedChild] =
    next.instances?.get(parent.id)?.children ?? [];
  expect(textChild?.type).toBe("id");
  expect(insertedChild).toEqual({
    type: "id",
    value: mutation.result.rootInstanceIds[0],
  });
  expect(next.instances?.get(textChild?.value ?? "")).toMatchObject({
    tag: "span",
    children: [{ type: "text", value: "test" }],
  });
  expect(mutation.result.instanceIds).toContain(textChild?.value);
  expect(mutation.result.rootInstanceIds).toEqual([insertedChild?.value]);
});

test("wraps existing text when prepending an element", async () => {
  const parent: Instance = {
    type: "instance",
    id: "parent",
    component: elementComponent,
    tag: "div",
    children: [{ type: "text", value: "test" }],
  };
  const state = createState(parent);
  const mutation = insertFragment(
    state,
    {
      parentInstanceId: parent.id,
      fragment: await parseWebstudioJsxFragment("<span>first</span>"),
      mode: "prepend",
    },
    { createId: createIdFactory() }
  );
  const next = applyBuilderPatchTransactions(state, [
    { id: "prepend", payload: mutation.payload },
  ]).state;
  const [insertedChild, wrappedText] =
    next.instances?.get(parent.id)?.children ?? [];
  expect(insertedChild?.value).toBe(mutation.result.rootInstanceIds[0]);
  expect(next.instances?.get(wrappedText?.value ?? "")?.children).toEqual([
    { type: "text", value: "test" },
  ]);
});

test("rejects wrapper ID collisions without changing the original tree", async () => {
  const parent: Instance = {
    type: "instance",
    id: "parent",
    component: elementComponent,
    tag: "div",
    children: [{ type: "text", value: "test" }],
  };
  const state = createState(parent);
  state.instances.set("generated-1", {
    type: "instance",
    id: "generated-1",
    component: elementComponent,
    tag: "span",
    children: [],
  });
  const fragment = await parseWebstudioJsxFragment("<span>new</span>");
  expect(() =>
    insertFragment(
      state,
      { parentInstanceId: parent.id, fragment },
      { createId: createIdFactory() }
    )
  ).toThrow("Generated record ID already exists in instances.");
  expect(state.instances.get(parent.id)?.children).toEqual([
    { type: "text", value: "test" },
  ]);
  expect(state.instances.size).toBe(2);
});

test("keeps the raw child position when replacing inside rich text", async () => {
  const parent: Instance = {
    type: "instance",
    id: "parent",
    component: elementComponent,
    tag: "div",
    children: [
      { type: "text", value: "before" },
      { type: "id", value: "old" },
      { type: "text", value: "after" },
    ],
  };
  const state = createState(parent);
  state.instances.set("old", {
    type: "instance",
    id: "old",
    component: elementComponent,
    tag: "span",
    children: [{ type: "text", value: "old" }],
  });
  const mutation = insertFragment(
    state,
    {
      parentInstanceId: parent.id,
      fragment: await parseWebstudioJsxFragment("<span>new</span>"),
      mode: "replace",
      insertIndex: 1,
    },
    { createId: createIdFactory() }
  );
  const next = applyBuilderPatchTransactions(state, [
    { id: "replace", payload: mutation.payload },
  ]).state;
  const children = next.instances?.get(parent.id)?.children ?? [];
  expect(children).toHaveLength(3);
  expect(children[1]).toEqual({
    type: "id",
    value: mutation.result.rootInstanceIds[0],
  });
  expect(next.instances?.get(children[0]?.value ?? "")?.children).toEqual([
    { type: "text", value: "before" },
  ]);
  expect(next.instances?.get(children[2]?.value ?? "")?.children).toEqual([
    { type: "text", value: "after" },
  ]);
  expect(next.instances?.has("old")).toBe(false);
});

test("does not keep wrapper spans when replacing all rich text", async () => {
  const parent: Instance = {
    type: "instance",
    id: "parent",
    component: elementComponent,
    tag: "div",
    children: [{ type: "text", value: "old" }],
  };
  const state = createState(parent);
  const mutation = insertFragment(
    state,
    {
      parentInstanceId: parent.id,
      fragment: await parseWebstudioJsxFragment("<span>new</span>"),
      mode: "replace",
    },
    { createId: createIdFactory() }
  );
  const next = applyBuilderPatchTransactions(state, [
    { id: "replace", payload: mutation.payload },
  ]).state;
  expect(next.instances?.get(parent.id)?.children).toEqual([
    { type: "id", value: mutation.result.rootInstanceIds[0] },
  ]);
  expect(mutation.result.instanceIds).toEqual(mutation.result.rootInstanceIds);
});

test("preserves intentionally mixed text inside an inserted fragment", async () => {
  const state = createState(createParent());
  const mutation = insertFragment(
    state,
    {
      parentInstanceId: "parent",
      fragment: await parseWebstudioJsxFragment(
        "<div>intro <span>emphasis</span></div>"
      ),
    },
    { createId: createIdFactory() }
  );
  const next = applyBuilderPatchTransactions(state, [
    { id: "insert", payload: mutation.payload },
  ]).state;
  expect(
    next.instances?.get(mutation.result.rootInstanceIds[0] ?? "")?.children
  ).toEqual([
    { type: "text", value: "intro " },
    { type: "id", value: expect.any(String) },
  ]);
});

test("uses the public collision-safe component identifier as the template name", async () => {
  const parent: Instance = {
    type: "instance",
    id: "templates",
    component: blockTemplateComponent,
    children: [],
  };
  const fragment = await parseWebstudioJsxFragment("<RadixCheckbox />");

  const mutation = insertFragment(
    createState(parent),
    { parentInstanceId: parent.id, fragment },
    { createId: createIdFactory() }
  );

  expect(getAddedValues<Instance>(mutation, "instances")).toContainEqual(
    expect.objectContaining({
      component: "@webstudio-is/sdk-components-react-radix:Checkbox",
      name: "RadixCheckbox",
    })
  );
});

const getAddedValues = <Value>(
  mutation: { payload: Awaited<ReturnType<typeof insertComponent>>["payload"] },
  namespace: string
) => {
  return (
    mutation.payload
      .find((change) => change.namespace === namespace)
      ?.patches.flatMap((patch) =>
        patch.op === "add" && patch.path.length === 1
          ? [patch.value as Value]
          : []
      ) ?? []
  );
};

const getReplacedValues = <Value>(
  mutation: { payload: Awaited<ReturnType<typeof insertComponent>>["payload"] },
  namespace: string
) => {
  return (
    mutation.payload
      .find((change) => change.namespace === namespace)
      ?.patches.flatMap((patch) =>
        patch.op === "replace" && patch.path.length === 1
          ? [patch.value as Value]
          : []
      ) ?? []
  );
};

test("validates component ids with canonical instance schema", () => {
  expect(
    insertComponentInput.safeParse({
      parentInstanceId: "parent",
      component: "",
    }).success
  ).toBe(false);
});

test("explains the required parent for fragments with children", () => {
  const result = insertFragmentInput.safeParse({
    fragment: {
      ...createEmptyWebstudioFragment(),
      children: [{ type: "id", value: "child" }],
    },
  });
  if (result.success) {
    throw new Error("Expected fragment input to require a parent");
  }

  expect(getZodValidationIssues(result.error)).toEqual([
    expect.objectContaining({
      code: "missing_fragment_parent",
      path: ["parentInstanceId"],
      constraint: "required_when:fragment.children.length>0",
      example: "parent-instance-id",
    }),
  ]);
});

test("requires tag when inserting ws.element component", async () => {
  const parent = createParent();

  expect(() =>
    insertComponent(
      createState(parent),
      {
        parentInstanceId: parent.id,
        component: elementComponent,
      },
      {
        createId: createIdFactory(),
      }
    )
  ).toThrow('Component "ws:element" requires "tag"');
});

test("inserts ws.element component with tag", async () => {
  const parent = createParent();
  const mutation = await insertComponent(
    createState(parent),
    {
      parentInstanceId: parent.id,
      component: elementComponent,
      tag: "section",
    },
    {
      createId: createIdFactory(),
    }
  );

  expect(mutation.result).not.toHaveProperty("fieldInstanceIds");
  expect(mutation.result.rootInstanceIds).toEqual(["generated-0"]);
  expect(getAddedValues<Instance>(mutation, "instances")).toContainEqual(
    expect.objectContaining({
      id: "generated-0",
      component: elementComponent,
      tag: "section",
    })
  );
});

test("returns the actual field IDs for each inserted Form", () => {
  const parent = createParent();
  const state = createState(parent);
  const context = { createId: createIdFactory() };
  const seen = new Set<string>();
  for (let index = 0; index < 2; index++) {
    const mutation = insertComponent(
      state,
      { parentInstanceId: parent.id, component: "form" },
      context
    );
    const props = getAddedValues<Prop>(mutation, "props");
    const instances = getAddedValues<Instance>(mutation, "instances");
    for (const name of ["name", "email", "subject", "message", "attachment"]) {
      const field = props.find(
        (prop) => prop.name === "name" && prop.value === name
      )!;
      expect(mutation.result).toMatchObject({
        fieldInstanceIds: { [name]: field.instanceId },
      });
      expect(
        instances.find((item) => item.id === field.instanceId)?.component
      ).toBe(name === "message" ? "Textarea" : "Input");
      expect(seen.has(field.instanceId)).toBe(false);
      seen.add(field.instanceId);
    }
  }
});

test("keeps Collection item expressions linked to each inserted parameter", () => {
  for (let insertion = 0; insertion < 2; insertion += 1) {
    const parent = createParent();
    const mutation = insertComponent(
      createState(parent),
      {
        parentInstanceId: parent.id,
        component: collectionComponent,
      },
      { createId: createIdFactory() }
    );
    const props = getAddedValues<{
      name: string;
      type: string;
      value: string;
    }>(mutation, "props");
    const itemParameterId = props.find(
      (prop) => prop.name === "item" && prop.type === "parameter"
    )?.value;
    const expressions = getAddedValues<Instance>(mutation, "instances").flatMap(
      (instance) =>
        instance.children.flatMap((child) =>
          child.type === "expression" ? [child.value] : []
        )
    );

    expect(itemParameterId).toBeDefined();
    expect(expressions).toContain(encodeDataVariableId(itemParameterId ?? ""));
  }
});

test("inserts a semantic Collection with literal data and bound item expressions", async () => {
  const parent = createParent();
  const mutation = insertCollection(
    createState(parent),
    {
      parentInstanceId: parent.id,
      data: {
        type: "json",
        value: [{ name: "Starter" }, { name: "Pro" }],
      },
      itemFragment: await parseWebstudioJsxFragment(
        '<ws.element ws:tag="article" ws:style={css`display: grid;`}><ws.element ws:tag="h2">{expression`collectionItem.name`}</ws.element></ws.element>'
      ),
    },
    { createId: createIdFactory() }
  );
  const instances = getAddedValues<Instance>(mutation, "instances");
  const props = getAddedValues<Prop>(mutation, "props");
  const styles = getAddedValues<StyleDecl>(mutation, "styles");

  expect(mutation.result).toMatchObject({
    parentInstanceId: parent.id,
    collectionInstanceId: expect.any(String),
    itemRootInstanceId: expect.any(String),
    itemParameterId: expect.any(String),
    itemKeyParameterId: expect.any(String),
  });
  expect(instances).toContainEqual(
    expect.objectContaining({
      id: mutation.result.collectionInstanceId,
      component: collectionComponent,
      children: [{ type: "id", value: mutation.result.itemRootInstanceId }],
    })
  );
  expect(
    instances.find(
      (instance) => instance.id === mutation.result.collectionInstanceId
    )
  ).not.toHaveProperty("tag");
  expect(props).toContainEqual(
    expect.objectContaining({
      instanceId: mutation.result.collectionInstanceId,
      name: "data",
      type: "json",
      value: [{ name: "Starter" }, { name: "Pro" }],
    })
  );
  expect(styles).toContainEqual(
    expect.objectContaining({
      property: "display",
      value: { type: "keyword", value: "grid" },
    })
  );
  expect(props).toContainEqual(
    expect.objectContaining({
      instanceId: mutation.result.collectionInstanceId,
      name: "item",
      type: "parameter",
      value: mutation.result.itemParameterId,
    })
  );
  expect(
    instances.flatMap((instance) =>
      instance.children.flatMap((child) =>
        child.type === "expression" ? [child.value] : []
      )
    )
  ).toContain(`${encodeDataVariableId(mutation.result.itemParameterId)}.name`);
});

test("binds semantic Collection data to outer scope and item props to its parameter", async () => {
  const parent = createParent();
  const state = createState(parent);
  state.dataSources.set("posts", {
    id: "posts",
    type: "variable",
    name: "Posts",
    scopeInstanceId: parent.id,
    value: { type: "json", value: { data: { items: [] } } },
  });
  const mutation = insertCollection(
    state,
    {
      parentInstanceId: parent.id,
      data: { type: "expression", value: "Posts.data.items" },
      itemFragment: await parseWebstudioJsxFragment(
        '<ws.element ws:tag="article" title={expression`collectionItem.title`}>Item</ws.element>'
      ),
    },
    { createId: createIdFactory() }
  );
  const props = getAddedValues<Prop>(mutation, "props");

  expect(props).toContainEqual(
    expect.objectContaining({
      instanceId: mutation.result.collectionInstanceId,
      name: "data",
      type: "expression",
      value: `${encodeDataVariableId("posts")}.data.items`,
    })
  );
  expect(props).toContainEqual(
    expect.objectContaining({
      instanceId: mutation.result.itemRootInstanceId,
      name: "title",
      type: "expression",
      value: `${encodeDataVariableId(mutation.result.itemParameterId)}.title`,
    })
  );
});

test("binds semantic Collection data to an HTTP resource result", async () => {
  const parent = createParent();
  const state = createState(parent);
  state.dataSources.set("posts", {
    id: "posts",
    type: "resource",
    name: "Posts",
    scopeInstanceId: parent.id,
    resourceId: "posts-resource",
  });
  const mutation = insertCollection(
    state,
    {
      parentInstanceId: parent.id,
      data: { type: "expression", value: "Posts.data.items" },
      itemFragment: await parseWebstudioJsxFragment(
        '<ws.element ws:tag="article">{expression`collectionItem.title`}</ws.element>'
      ),
    },
    { createId: createIdFactory() }
  );
  const dataProp = getAddedValues<Prop>(mutation, "props").find(
    (prop) =>
      prop.instanceId === mutation.result.collectionInstanceId &&
      prop.name === "data"
  );

  expect(dataProp).toMatchObject({
    type: "expression",
    value: `${encodeDataVariableId("posts")}.data.items`,
  });
});

test("requires and honors Collection item token conflict resolution", async () => {
  const parent = createParent();
  const state = createState(parent);
  const existingFragment = await parseWebstudioJsxFragment(
    `<ws.element ws:tag="div" ws:tokens={[token("brand", css\`color: blue;\`)]} />`
  );
  addFragmentStyles(state, existingFragment);
  const itemFragment = await parseWebstudioJsxFragment(
    `<ws.element ws:tag="article" ws:tokens={[token("brand", css\`color: red;\`)]}>Item</ws.element>`
  );

  expect(() =>
    insertCollection(
      state,
      {
        parentInstanceId: parent.id,
        data: { type: "json", value: [] },
        itemFragment,
      },
      { createId: createIdFactory(), projectId: "project-id" }
    )
  ).toThrow(/explicit conflictResolution.*brand/);

  const mutation = insertCollection(
    state,
    {
      parentInstanceId: parent.id,
      data: { type: "json", value: [] },
      itemFragment,
      conflictResolution: "ours",
    },
    { createId: createIdFactory(), projectId: "project-id" }
  );

  expect(
    getAddedValues<{ type: string; name: string }>(
      mutation,
      "styleSources"
    ).filter((styleSource) => styleSource.type === "token")
  ).toEqual([]);
  expect(
    getAddedValues<{ instanceId: string; values: string[] }>(
      mutation,
      "styleSourceSelections"
    )
  ).toContainEqual(
    expect.objectContaining({ values: [existingFragment.styleSources[0]?.id] })
  );
});

test("binds object Collection keys to the generated itemKey parameter", async () => {
  const parent = createParent();
  const mutation = insertCollection(
    createState(parent),
    {
      parentInstanceId: parent.id,
      data: {
        type: "json",
        value: { starter: { name: "Starter" }, pro: { name: "Pro" } },
      },
      itemFragment: await parseWebstudioJsxFragment(
        '<ws.element ws:tag="article">{expression`collectionItemKey`}</ws.element>'
      ),
    },
    { createId: createIdFactory() }
  );
  const itemRoot = getAddedValues<Instance>(mutation, "instances").find(
    (instance) => instance.id === mutation.result.itemRootInstanceId
  );

  expect(itemRoot?.children).toContainEqual({
    type: "expression",
    value: encodeDataVariableId(mutation.result.itemKeyParameterId),
    mode: "read",
  });
});

test("requires one semantic Collection item root", async () => {
  const parent = createParent();
  const itemFragment = await parseWebstudioJsxFragment(
    '<ws.element ws:tag="div" /><ws.element ws:tag="div" />'
  );
  expect(() =>
    insertCollection(
      createState(parent),
      {
        parentInstanceId: parent.id,
        data: { type: "json", value: [] },
        itemFragment,
      },
      { createId: createIdFactory() }
    )
  ).toThrow("exactly one root instance");
});

test.each([
  {
    name: "duplicate ids",
    createExtra: (root: Instance) => ({ ...root }),
    message: "instance ids must be unique",
  },
  {
    name: "a disconnected instance",
    createExtra: (root: Instance) => ({ ...root, id: "disconnected" }),
    message: "must not contain instances disconnected from its root",
  },
])(
  "rejects Collection item fragments with $name",
  ({ createExtra, message }) => {
    const parent = createParent();
    const root: Instance = {
      type: "instance",
      id: "item-root",
      component: elementComponent,
      tag: "article",
      children: [],
    };
    expect(() =>
      insertCollection(
        createState(parent),
        {
          parentInstanceId: parent.id,
          data: { type: "json", value: [] },
          itemFragment: {
            ...createEmptyWebstudioFragment(),
            children: [{ type: "id", value: root.id }],
            instances: [root, createExtra(root)],
          },
        },
        { createId: createIdFactory() }
      )
    ).toThrow(message);
  }
);

test.each([
  {
    name: "a missing child",
    childId: "missing",
    message: 'references missing instance "missing"',
  },
  {
    name: "a cycle",
    childId: "item-root",
    message: "instance tree must not contain a cycle",
  },
])("rejects Collection item fragments with $name", ({ childId, message }) => {
  const parent = createParent();
  expect(() =>
    insertCollection(
      createState(parent),
      {
        parentInstanceId: parent.id,
        data: { type: "json", value: [] },
        itemFragment: {
          ...createEmptyWebstudioFragment(),
          children: [{ type: "id", value: "item-root" }],
          instances: [
            {
              type: "instance",
              id: "item-root",
              component: elementComponent,
              tag: "article",
              children: [{ type: "id", value: childId }],
            },
          ],
        },
      },
      { createId: createIdFactory() }
    )
  ).toThrow(message);
});

test("rejects Collection item ids that collide with its canonical template", () => {
  const parent = createParent();
  const template = getComponentTemplates().get(collectionComponent)?.template;
  const collectionRoot = template?.children[0];
  expect(collectionRoot?.type).toBe("id");
  if (collectionRoot?.type !== "id") {
    throw new Error("Collection template root is unavailable");
  }

  expect(() =>
    insertCollection(
      createState(parent),
      {
        parentInstanceId: parent.id,
        data: { type: "json", value: [] },
        itemFragment: {
          ...createEmptyWebstudioFragment(),
          children: [{ type: "id", value: collectionRoot.value }],
          instances: [
            {
              type: "instance",
              id: collectionRoot.value,
              component: elementComponent,
              tag: "article",
              children: [],
            },
          ],
        },
      },
      { createId: createIdFactory() }
    )
  ).toThrow("conflicts with the generated Collection template");
});

test("inserts fragment into page template", async () => {
  const parent = createParent();
  const root: Instance = {
    type: "instance",
    id: "template-root",
    component: elementComponent,
    children: [{ type: "id", value: parent.id }],
  };
  const fragment = await parseWebstudioJsxFragment("<Box />");

  const mutation = insertFragment(
    createTemplateState({ root, parent }),
    {
      parentInstanceId: parent.id,
      fragment,
    },
    {
      createId: createIdFactory(),
    }
  );

  expect(mutation.result.rootInstanceIds).toEqual(["generated-0"]);
  expect(getAddedValues<Instance>(mutation, "instances")).toContainEqual(
    expect.objectContaining({
      id: "generated-0",
      component: "Box",
    })
  );
});

test("rejects invalid HtmlEmbed code from externally authored fragments", async () => {
  const parent = createParent();
  const fragment = await parseWebstudioJsxFragment(
    `<HtmlEmbed code={"<div><span></div>"} />`
  );

  expect(() =>
    insertFragment(
      createState(parent),
      { parentInstanceId: parent.id, fragment },
      { createId: createIdFactory() }
    )
  ).toThrow("Entered HTML has a validation error");
});

test("rejects fragment trees that violate the HTML content model", async () => {
  const parent = createParent();
  const fragment = await parseWebstudioJsxFragment(
    `<ws.element ws:tag="a"><ws.element ws:tag="span"><ws.element ws:tag="a">Nested link</ws.element></ws.element></ws.element>`
  );

  expect(() =>
    insertFragment(
      createState(parent),
      { parentInstanceId: parent.id, fragment },
      { createId: createIdFactory() }
    )
  ).toThrow("Placing <a> element inside a <a> violates HTML spec.");
});

test("rejects fragments that violate the destination HTML content model", async () => {
  const parent: Instance = {
    ...createParent(),
    tag: "a",
  };
  const root: Instance = {
    ...createParent(),
    id: "root",
    tag: "body",
    children: [{ type: "id", value: parent.id }],
  };
  const state = createState(root);
  state.instances.set(parent.id, parent);
  const fragment = await parseWebstudioJsxFragment(
    `<ws.element ws:tag="span"><ws.element ws:tag="button">Action</ws.element></ws.element>`
  );

  expect(() =>
    insertFragment(
      state,
      { parentInstanceId: parent.id, fragment },
      { createId: createIdFactory() }
    )
  ).toThrow("Placing <button> element inside a <a> violates HTML spec.");
});

test("allows legacy invalid fragments when warnings are explicitly enabled", async () => {
  const parent = createParent();
  const fragment = await parseWebstudioJsxFragment(
    `<ws.element ws:tag="button"><ws.element ws:tag="h3">Legacy heading</ws.element></ws.element>`
  );

  const mutation = insertFragment(
    createState(parent),
    {
      parentInstanceId: parent.id,
      fragment,
    },
    {
      createId: createIdFactory(),
      allowLegacyContentModelWarnings: true,
    }
  );

  expect(mutation.result.rootInstanceIds).toEqual(["generated-0"]);
});

test("rejects new placement violations while allowing legacy fragment warnings", async () => {
  const parent: Instance = {
    ...createParent(),
    tag: "a",
  };
  const root: Instance = {
    ...createParent(),
    id: "root",
    tag: "body",
    children: [{ type: "id", value: parent.id }],
  };
  const state = createState(root);
  state.instances.set(parent.id, parent);
  const fragment = await parseWebstudioJsxFragment(
    `<ws.element ws:tag="button"><ws.element ws:tag="h3">Legacy heading</ws.element></ws.element>`
  );

  expect(() =>
    insertFragment(
      state,
      { parentInstanceId: parent.id, fragment },
      {
        createId: createIdFactory(),
        allowLegacyContentModelWarnings: true,
      }
    )
  ).toThrow("Placing <button> element inside a <a> violates HTML spec.");
});

test("rejects tag when inserting non-element component", async () => {
  const parent = createParent();

  expect(() =>
    insertComponent(
      createState(parent),
      {
        parentInstanceId: parent.id,
        component: "custom:Widget",
        tag: "section",
      },
      {
        createId: createIdFactory(),
      }
    )
  ).toThrow('"tag" can only be used with component "ws:element"');
});

test("rejects unknown Webstudio core components", () => {
  const parent = createParent();

  expect(() =>
    insertComponent(
      createState(parent),
      {
        parentInstanceId: parent.id,
        component: "ws:div",
      },
      {
        createId: createIdFactory(),
      }
    )
  ).toThrow(
    'Component "ws:div" does not exist. The "ws:" namespace contains Webstudio core components, not HTML tag shorthands.'
  );
});

test("rejects unknown Webstudio core components in JSX fragments", async () => {
  await expect(parseWebstudioJsxFragment(`<ws.div />`)).rejects.toThrow(
    'Component "ws:div" does not exist. The "ws:" namespace contains Webstudio core components, not HTML tag shorthands. In JSX, use a lowercase HTML element such as <div>.'
  );
});

test("inserts registered component template", async () => {
  const parent = createParent();
  const mutation = await insertComponent(
    createState(parent),
    {
      parentInstanceId: parent.id,
      component: "@webstudio-is/sdk-components-react-radix:Switch",
    },
    {
      createId: createIdFactory(),
      projectId: "project-id",
    }
  );

  expect(mutation.result.rootInstanceIds).toEqual(["generated-0"]);
  expect(mutation.result.instanceIds).toEqual(["generated-0", "generated-1"]);
  const instancePatches =
    mutation.payload.find((change) => change.namespace === "instances")
      ?.patches ?? [];
  expect(instancePatches).toContainEqual({
    op: "add",
    path: ["parent", "children"],
    value: [{ type: "id", value: "generated-0" }],
  });
  expect(instancePatches).toContainEqual({
    op: "add",
    path: ["generated-0"],
    value: expect.objectContaining({
      id: "generated-0",
      component: "@webstudio-is/sdk-components-react-radix:Switch",
      children: [{ type: "id", value: "generated-1" }],
    }),
  });
  expect(instancePatches).toContainEqual({
    op: "add",
    path: ["generated-1"],
    value: expect.objectContaining({
      id: "generated-1",
      component: "@webstudio-is/sdk-components-react-radix:SwitchThumb",
    }),
  });
});

test("remaps action data source references when inserting registered component template", async () => {
  const parent = createParent();
  const mutation = await insertComponent(
    createState(parent),
    {
      parentInstanceId: parent.id,
      component: "WebhookForm",
    },
    {
      createId: createIdFactory(),
      projectId: "project-id",
    }
  );

  const [formDataSource] = getAddedValues<{ id: string; name: string }>(
    mutation,
    "dataSources"
  );
  expect(formDataSource).toMatchObject({
    id: "generated-9",
    name: "formState",
  });
  const formProps = getAddedValues<{
    id: string;
    instanceId: string;
    name: string;
    type: string;
    value: unknown;
  }>(mutation, "props").filter(
    (prop) => prop.name === "state" || prop.name === "onStateChange"
  );
  expect(formProps).toEqual([
    {
      id: "generated-10",
      instanceId: "generated-0",
      name: "state",
      type: "expression",
      value: "$ws$dataSource$generated__DASH__9",
      mode: "read",
    },
    {
      id: "generated-11",
      instanceId: "generated-0",
      name: "onStateChange",
      type: "action",
      value: [
        {
          type: "execute",
          args: ["state"],
          code: "$ws$dataSource$generated__DASH__9 = state",
        },
      ],
    },
  ]);
});

test("inserts webstudio jsx fragment with styles", async () => {
  const parent = createParent();
  const mutation = await insertFragment(
    createState(parent),
    {
      parentInstanceId: parent.id,
      fragment:
        await parseWebstudioJsxFragment(`<ws.element ws:tag="section" ws:style={css\`
        padding: 32px;
        @media (min-width: 768px) {
          padding: 48px;
        }
      \`}>
        <ws.element ws:tag="h2">Northstar Design System</ws.element>
        <Switch><SwitchThumb /></Switch>
      </ws.element>`),
    },
    {
      createId: createIdFactory(),
      projectId: "project-id",
    }
  );

  expect(mutation.result.rootInstanceIds).toEqual(["generated-0"]);
  const addedInstances = getAddedValues<Instance>(mutation, "instances");
  expect(addedInstances.map((instance) => instance.component)).toEqual([
    "ws:element",
    "ws:element",
    "@webstudio-is/sdk-components-react-radix:Switch",
    "@webstudio-is/sdk-components-react-radix:SwitchThumb",
  ]);
  expect(addedInstances[1]?.children).toEqual([
    { type: "text", value: "Northstar Design System" },
  ]);
  expect(
    getAddedValues<{ label: string }>(mutation, "breakpoints").map(
      (breakpoint) => breakpoint.label
    )
  ).toEqual(["", "768"]);
  expect(
    getAddedValues<{ property: string }>(mutation, "styles").map(
      (style) => style.property
    )
  ).toEqual([
    "paddingTop",
    "paddingRight",
    "paddingBottom",
    "paddingLeft",
    "paddingTop",
    "paddingRight",
    "paddingBottom",
    "paddingLeft",
  ]);
});

test("remaps fragment breakpoint ids that conflict with existing breakpoints", () => {
  const parent = createParent();
  const state = createState(parent);
  state.breakpoints.set("1", {
    id: "1",
    label: "Desktop",
    minWidth: 1280,
  });

  const mutation = insertFragment(
    state,
    {
      parentInstanceId: parent.id,
      fragment: {
        ...createEmptyWebstudioFragment(),
        children: [{ type: "id", value: "fragment-instance" }],
        instances: [
          {
            type: "instance",
            id: "fragment-instance",
            component: elementComponent,
            tag: "div",
            children: [],
          },
        ],
        styleSourceSelections: [
          { instanceId: "fragment-instance", values: ["local-style"] },
        ],
        styleSources: [{ type: "local", id: "local-style" }],
        breakpoints: [{ id: "1", label: "Tablet", maxWidth: 991 }],
        styles: [
          {
            styleSourceId: "local-style",
            breakpointId: "1",
            property: "display",
            value: { type: "keyword", value: "grid" },
          },
        ],
      },
    },
    {
      createId: createIdFactory(),
      projectId: "project-id",
    }
  );

  expect(getAddedValues<{ id: string }>(mutation, "breakpoints")).toEqual([
    expect.objectContaining({ id: "generated-0", maxWidth: 991 }),
  ]);
  expect(getAddedValues<StyleDecl>(mutation, "styles")).toContainEqual(
    expect.objectContaining({ breakpointId: "generated-0" })
  );
});

test("inserts fragment into legacy Slot content by normalizing shared Fragment", async () => {
  const state = createState({
    type: "instance",
    id: "body",
    component: "Body",
    children: [
      { type: "id", value: "slot1" },
      { type: "id", value: "slot2" },
    ],
  });
  state.instances = new Map([
    [
      "body",
      {
        type: "instance",
        id: "body",
        component: "Body",
        children: [
          { type: "id", value: "slot1" },
          { type: "id", value: "slot2" },
        ],
      },
    ],
    [
      "slot1",
      {
        type: "instance",
        id: "slot1",
        component: "Slot",
        children: [{ type: "id", value: "box" }],
      },
    ],
    [
      "slot2",
      {
        type: "instance",
        id: "slot2",
        component: "Slot",
        children: [{ type: "id", value: "box" }],
      },
    ],
    [
      "box",
      {
        type: "instance",
        id: "box",
        component: "Box",
        children: [],
      },
    ],
  ]);

  const mutation = await insertFragment(
    state,
    {
      parentInstanceId: "slot1",
      fragment: {
        ...createEmptyWebstudioFragment(),
        children: [{ type: "id", value: "heading" }],
        instances: [
          {
            type: "instance",
            id: "heading",
            component: elementComponent,
            tag: "h2",
            children: [],
          },
        ],
      },
    },
    {
      createId: createIdFactory(),
      projectId: "project-id",
    }
  );

  expect(mutation.result).toEqual({
    instanceIds: ["generated-1"],
    rootInstanceIds: ["generated-1"],
    removedInstanceIds: [],
    parentInstanceId: "generated-0",
  });
  expect(getAddedValues<Instance>(mutation, "instances")).toEqual([
    {
      type: "instance",
      id: "generated-0",
      component: "Fragment",
      children: [
        { type: "id", value: "box" },
        { type: "id", value: "generated-1" },
      ],
    },
    {
      type: "instance",
      id: "generated-1",
      component: elementComponent,
      tag: "h2",
      children: [],
    },
  ]);
  expect(getReplacedValues<Instance>(mutation, "instances")).toEqual([
    {
      type: "instance",
      id: "slot1",
      component: "Slot",
      children: [{ type: "id", value: "generated-0" }],
    },
    {
      type: "instance",
      id: "slot2",
      component: "Slot",
      children: [{ type: "id", value: "generated-0" }],
    },
  ]);
});

test("honors fragment token conflict resolution", async () => {
  const parent = createParent();
  const state = createState(parent);
  const existingFragment = await parseWebstudioJsxFragment(
    `<ws.element ws:tag="div" ws:tokens={[token("brand", css\`color: blue;\`)]} />`
  );
  addFragmentStyles(state, existingFragment);

  const mutation = await insertFragment(
    state,
    {
      parentInstanceId: parent.id,
      fragment: await parseWebstudioJsxFragment(
        `<ws.element ws:tag="div" ws:tokens={[token("brand", css\`color: red;\`)]} />`
      ),
      conflictResolution: "ours",
    },
    {
      createId: createIdFactory(),
      projectId: "project-id",
    }
  );

  const addedTokenSources = getAddedValues<{ type: string; name: string }>(
    mutation,
    "styleSources"
  ).filter((styleSource) => styleSource.type === "token");
  expect(addedTokenSources).toEqual([]);
  expect(
    getAddedValues<{ instanceId: string; values: string[] }>(
      mutation,
      "styleSourceSelections"
    )
  ).toEqual([
    {
      instanceId: "generated-1",
      values: [existingFragment.styleSources[0]?.id],
    },
  ]);
  expect(
    getAddedValues<{ property: string; value: unknown }>(mutation, "styles")
  ).not.toContainEqual(
    expect.objectContaining({
      property: "color",
      value: { type: "keyword", value: "red" },
    })
  );
});

test("requires an explicit fragment token conflict resolution", async () => {
  const parent = createParent();
  const state = createState(parent);
  const existingFragment = await parseWebstudioJsxFragment(
    `<ws.element ws:tag="div" ws:tokens={[token("brand", css\`color: blue;\`)]} />`
  );
  addFragmentStyles(state, existingFragment);
  const conflictingFragment = await parseWebstudioJsxFragment(
    `<ws.element ws:tag="div" ws:tokens={[token("brand", css\`color: red;\`)]} />`
  );

  expect(() =>
    insertFragment(
      state,
      {
        parentInstanceId: parent.id,
        fragment: conflictingFragment,
      },
      { createId: createIdFactory(), projectId: "project-id" }
    )
  ).toThrow(/explicit conflictResolution.*brand/);
});

test("attaches an existing design token by name in a JSX fragment", async () => {
  const parent = createParent();
  const state = createState(parent);
  const existingFragment = await parseWebstudioJsxFragment(
    `<ws.element ws:tag="div" ws:tokens={[token("brand", css\`color: blue;\`)]} />`
  );
  addFragmentStyles(state, existingFragment);

  const mutation = insertFragment(
    state,
    {
      parentInstanceId: parent.id,
      fragment: await parseWebstudioJsxFragment(
        `<ws.element ws:tag="div" ws:tokens={[token("brand")]} />`
      ),
    },
    { createId: createIdFactory(), projectId: "project-id" }
  );

  expect(getAddedValues(mutation, "styleSources")).toEqual([]);
  expect(getAddedValues(mutation, "styles")).toEqual([]);
  expect(
    getAddedValues<{ instanceId: string; values: string[] }>(
      mutation,
      "styleSourceSelections"
    )
  ).toEqual([
    {
      instanceId: "generated-0",
      values: [existingFragment.styleSources[0]?.id],
    },
  ]);
});

test("keeps an existing design token in content-mode fragment insertion", async () => {
  const parent = createParent();
  const state = createState(parent);
  const existingFragment = await parseWebstudioJsxFragment(
    `<ws.element ws:tag="div" ws:tokens={[token("brand", css\`color: blue;\`)]} />`
  );
  addFragmentStyles(state, existingFragment);

  const mutation = insertFragment(
    state,
    {
      parentInstanceId: parent.id,
      contentMode: true,
      fragment: await parseWebstudioJsxFragment(
        `<ws.element ws:tag="div" ws:tokens={[token("brand")]} />`
      ),
    },
    { createId: createIdFactory(), projectId: "project-id" }
  );

  expect(getAddedValues(mutation, "styleSources")).toEqual([]);
  expect(
    getAddedValues<{ instanceId: string; values: string[] }>(
      mutation,
      "styleSourceSelections"
    )
  ).toEqual([
    {
      instanceId: "generated-0",
      values: [existingFragment.styleSources[0]?.id],
    },
  ]);
});

test("reports an unknown design token reference in a JSX fragment", async () => {
  const parent = createParent();
  const fragment = await parseWebstudioJsxFragment(
    `<ws.element ws:tag="div" ws:tokens={[token("missing")]} />`
  );

  expect(() =>
    insertFragment(
      createState(parent),
      { parentInstanceId: parent.id, fragment },
      { createId: createIdFactory(), projectId: "project-id" }
    )
  ).toThrow('Design token "missing" was not found');
});

test("inserts an empty token definition from a portable fragment", async () => {
  const parent = createParent();
  const fragment = await parseWebstudioJsxFragment(
    `<ws.element ws:tag="div" ws:tokens={[token("brand", css\`color: red;\`)]} />`
  );
  fragment.styles = [];

  const mutation = insertFragment(
    createState(parent),
    { parentInstanceId: parent.id, fragment },
    { createId: createIdFactory(), projectId: "project-id" }
  );

  expect(getAddedValues(mutation, "styleSources")).toContainEqual(
    expect.objectContaining({ type: "token", name: "brand" })
  );
});

test("does not reuse a styled token for an empty token definition", async () => {
  const parent = createParent();
  const state = createState(parent);
  const existingFragment = await parseWebstudioJsxFragment(
    `<ws.element ws:tag="div" ws:tokens={[token("brand", css\`color: blue;\`)]} />`
  );
  addFragmentStyles(state, existingFragment);
  const fragment = await parseWebstudioJsxFragment(
    `<ws.element ws:tag="div" ws:tokens={[token("brand", css\`color: red;\`)]} />`
  );
  fragment.styles = [];

  expect(() =>
    insertFragment(
      state,
      { parentInstanceId: parent.id, fragment },
      { createId: createIdFactory(), projectId: "project-id" }
    )
  ).toThrow(/explicit conflictResolution.*brand/);
});

test("inserts token-only fragments without a parent instance", async () => {
  const parent = createParent();
  const state = createState(parent);
  const mutation = await insertFragment(
    state,
    {
      fragment: {
        ...createEmptyWebstudioFragment(),
        styleSources: [{ type: "token", id: "brand", name: "Brand" }],
        styles: [
          {
            styleSourceId: "brand",
            breakpointId: "base",
            property: "color",
            value: { type: "keyword", value: "red" },
          },
        ],
        breakpoints: [{ id: "base", label: "" }],
      },
    },
    {
      createId: createIdFactory(),
      projectId: "project-id",
    }
  );

  expect(mutation.result.rootInstanceIds).toEqual([]);
  expect(
    getAddedValues<{ type: string; name: string }>(mutation, "styleSources")
  ).toEqual([{ type: "token", id: "generated-0", name: "Brand" }]);
  expect(
    getAddedValues<{ property: string; value: unknown }>(mutation, "styles")
  ).toContainEqual(
    expect.objectContaining({
      property: "color",
      value: { type: "keyword", value: "red" },
    })
  );
});

test("merges fragment token conflicts by replacing existing token styles", async () => {
  const parent = createParent();
  const state = createState(parent);
  const existingFragment = await parseWebstudioJsxFragment(
    `<ws.element ws:tag="div" ws:tokens={[token("brand", css\`color: blue; font-size: 16px;\`)]} />`
  );
  addFragmentStyles(state, existingFragment);

  const mutation = await insertFragment(
    state,
    {
      parentInstanceId: parent.id,
      fragment: await parseWebstudioJsxFragment(
        `<ws.element ws:tag="div" ws:tokens={[token("brand", css\`color: red; font-weight: bold;\`)]} />`
      ),
      conflictResolution: "merge",
    },
    {
      createId: createIdFactory(),
      projectId: "project-id",
    }
  );

  expect(
    getAddedValues<{ type: string; name: string }>(mutation, "styleSources")
  ).toEqual([]);
  expect(
    getReplacedValues<{ property: string; value: unknown }>(mutation, "styles")
  ).toContainEqual(
    expect.objectContaining({
      property: "color",
      value: { type: "keyword", value: "red" },
    })
  );
  expect(
    getAddedValues<{ property: string; value: unknown }>(mutation, "styles")
  ).toContainEqual(
    expect.objectContaining({
      property: "fontWeight",
      value: { type: "keyword", value: "bold" },
    })
  );
});

test("inserts animation action props parsed from webstudio jsx fragments", async () => {
  const parent = createParent();
  const state = createState(parent);
  const fragment = await parseWebstudioJsxFragment(
    `<AnimateChildren action={{type:"view",animations:[{timing:{fill:"backwards",rangeStart:["entry",{type:"unit",value:0,unit:"%"}],rangeEnd:["entry",{type:"unit",value:100,unit:"%"}]},keyframes:[{styles:{opacity:{type:"unit",value:0,unit:"number"}}}]}]}}><ws.element ws:tag="h2">Reveal</ws.element></AnimateChildren>`
  );

  expect(fragment.props).toContainEqual(
    expect.objectContaining({
      name: "action",
      type: "animationAction",
      value: expect.objectContaining({ type: "view" }),
    })
  );

  const mutation = await insertFragment(
    state,
    {
      parentInstanceId: parent.id,
      fragment,
      conflictResolution: "merge",
    },
    {
      createId: createIdFactory(),
      projectId: "project-id",
    }
  );

  expect(
    getAddedValues<{ type: string; name: string }>(mutation, "props")
  ).toContainEqual(
    expect.objectContaining({
      name: "action",
      type: "animationAction",
      value: expect.objectContaining({ type: "view" }),
    })
  );
});

test("detects likely Webstudio JSX fragments", () => {
  expect(isLikelyWebstudioJsxFragment("<Box />")).toBe(true);
  expect(isLikelyWebstudioJsxFragment('<ws.element ws:tag="section" />')).toBe(
    true
  );
  expect(isLikelyWebstudioJsxFragment("<Switch />")).toBe(true);
  expect(isLikelyWebstudioJsxFragment("<VideoAnimation />")).toBe(true);
  expect(isLikelyWebstudioJsxFragment("</Box>")).toBe(false);
  expect(isLikelyWebstudioJsxFragment("<section>HTML</section>")).toBe(false);
  expect(isLikelyWebstudioJsxFragment("## Markdown")).toBe(false);
});

test("inspects webstudio jsx fragment syntax without evaluation", () => {
  expect(() =>
    inspectWebstudioJsxFragmentSyntax(`<Box data-safe={{ process: "text" }} />`)
  ).not.toThrow();
  expect(() =>
    inspectWebstudioJsxFragmentSyntax(`import { Box } from "x"; <Box />`)
  ).toThrow("Do not use import or export in JSX fragments");
  expect(() =>
    inspectWebstudioJsxFragmentSyntax(`<Box data-secret={process.env} />`)
  ).toThrow('Do not access "process" in JSX fragments');
  expect(() =>
    inspectWebstudioJsxFragmentSyntax(`<Box data-secret={import("node:fs")} />`)
  ).toThrow("Do not use dynamic import() in JSX fragments");
  expect(() =>
    inspectWebstudioJsxFragmentSyntax(`<div>Hello</div>`)
  ).not.toThrow();
});

test("rejects unsupported css rules after interpolation", async () => {
  await expect(
    parseWebstudioJsxFragment(
      '<ws.element ws:tag="div" ws:style={css`${"@supports (display: grid) { color: red; }"}`} />'
    )
  ).rejects.toThrow(
    "css templates do not support selectors or unsupported at-rules"
  );
  await expect(
    parseWebstudioJsxFragment(
      '<ws.element ws:tag="div" ws:style={css`${".child { color: red; }"}`} />'
    )
  ).rejects.toThrow(
    "css templates do not support selectors or unsupported at-rules"
  );
});

test("rejects authored @keyframes in insert-fragment css templates while allowing animation references", async () => {
  await expect(
    parseWebstudioJsxFragment(
      '<ws.element ws:tag="div" ws:style={css`@keyframes pulse { 0% { opacity: 0; } 100% { opacity: 1; } } animation: pulse 300ms ease-out;`} />'
    )
  ).rejects.toThrow("Global keyframes can only be defined on Global Root");

  await expect(
    parseWebstudioJsxFragment(
      '<ws.element ws:tag="div" ws:style={[{ property: "@keyframes pulse", value: { type: "keyframes", value: [] } }]} />'
    )
  ).rejects.toThrow("Global keyframes can only be defined on Global Root");

  const parent = createParent();
  const fragment = await parseWebstudioJsxFragment(
    '<ws.element ws:tag="div" ws:style={css`animation: pulse 300ms ease-out;`} />'
  );
  const mutation = insertFragment(
    createState(parent),
    { parentInstanceId: parent.id, fragment },
    { createId: createIdFactory(), projectId: "project-id" }
  );
  const addedStyles = getAddedValues<StyleDecl>(mutation, "styles");
  expect(
    addedStyles.find((decl) => decl.property === "animationName")?.value
  ).toEqual({
    type: "unparsed",
    value: "pulse",
  });
  expect(
    addedStyles.find((decl) => decl.property === "animationDuration")?.value
  ).toEqual({
    type: "unit",
    value: 300,
    unit: "ms",
  });
});

test("inserting a Radix component template hoists its @keyframes onto Global Root and preserves existing root definitions", async () => {
  const parent = createParent();
  const state = createState(parent);
  state.styleSources.set("root-local", { type: "local", id: "root-local" });
  state.styleSourceSelections.set(":root", {
    instanceId: ":root",
    values: ["root-local"],
  });
  const customFadeIn: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "base",
    property: "@keyframes fade-in",
    value: {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0.25 } },
        },
        {
          offset: 1,
          styles: { opacity: { type: "unit", unit: "number", value: 0.9 } },
        },
      ],
    },
  };
  const customFadeInKey = getStyleDeclKey(customFadeIn);
  state.styles.set(customFadeInKey, customFadeIn);

  // Omitting rootStyleConflictResolution when a template @keyframes conflicts throws CONFLICT
  expect(() =>
    insertComponent(
      state,
      {
        parentInstanceId: parent.id,
        component: "@webstudio-is/sdk-components-react-radix:Dialog",
      },
      {
        createId: createIdFactory(),
        projectId: "project-id",
      }
    )
  ).toThrow(
    /Global root @keyframes conflicts \(fade-in\) require an explicit rootStyleConflictResolution/
  );

  const mutation = await insertComponent(
    state,
    {
      parentInstanceId: parent.id,
      component: "@webstudio-is/sdk-components-react-radix:Dialog",
      rootStyleConflictResolution: "ours",
    },
    {
      createId: createIdFactory(),
      projectId: "project-id",
    }
  );
  const addedStyles = getAddedValues<StyleDecl>(mutation, "styles");
  const replacedStyles = getReplacedValues<StyleDecl>(mutation, "styles");
  const addedKeyframes = addedStyles.filter((decl) =>
    decl.property.startsWith("@keyframes ")
  );
  // Existing customized :root @keyframes fade-in is preserved ("ours"), while missing keyframes are added onto root-local.
  expect(
    addedKeyframes.some((decl) => decl.property === "@keyframes fade-in")
  ).toBe(false);
  expect(
    replacedStyles.some((decl) => decl.property === "@keyframes fade-in")
  ).toBe(false);
  expect(
    addedKeyframes.some(
      (decl) =>
        decl.styleSourceId === "root-local" &&
        decl.property === "@keyframes fade-out"
    )
  ).toBe(true);
  expect(
    addedKeyframes.every((decl) => decl.styleSourceId === "root-local")
  ).toBe(true);

  const next = applyBuilderPatchTransactions(state, [
    { id: "insert", payload: mutation.payload },
  ]).state;
  expect(next.styles?.get(customFadeInKey)).toEqual(customFadeIn);
  expect(
    next.styles?.get(
      getStyleDeclKey({
        styleSourceId: "root-local",
        breakpointId: "base",
        property: "@keyframes fade-out",
      })
    )
  ).toMatchObject({
    styleSourceId: "root-local",
    breakpointId: "base",
    property: "@keyframes fade-out",
    value: { type: "keyframes" },
  });
});

test("reuses identical Global Root keyframes automatically when inserting Radix components", () => {
  const createId = createIdFactory();
  const parent = createParent();
  const state = createState(parent);
  state.breakpoints.clear();
  state.breakpoints.set("bp-base", { id: "bp-base", label: "Base" });

  // First insert creates fade-in and fade-out on Global Root under bp-base.
  const firstMutation = insertComponent(
    state,
    {
      parentInstanceId: parent.id,
      component: "@webstudio-is/sdk-components-react-radix:Dialog",
    },
    { createId, projectId: "project-id" }
  );
  const afterDialog = applyBuilderPatchTransactions(state, [
    { id: "first", payload: firstMutation.payload },
  ]).state as ReturnType<typeof createState>;

  // Inserting Sheet afterwards sees identical fade-in / fade-out -> zero conflicts.
  expect(
    detectComponentInsertRootKeyframeConflicts(
      afterDialog,
      {
        parentInstanceId: parent.id,
        component: "@webstudio-is/sdk-components-react-radix:Sheet",
      },
      { createId, projectId: "project-id" }
    ).conflicts
  ).toEqual([]);

  const sheetMutation = insertComponent(
    afterDialog,
    {
      parentInstanceId: parent.id,
      component: "@webstudio-is/sdk-components-react-radix:Sheet",
    },
    { createId, projectId: "project-id" }
  );
  const afterSheet = applyBuilderPatchTransactions(afterDialog, [
    { id: "second", payload: sheetMutation.payload },
  ]).state as ReturnType<typeof createState>;

  const rootKeyframeNames = Array.from(afterSheet.styles.values())
    .filter((decl) => decl.property.startsWith("@keyframes "))
    .map((decl) => decl.property)
    .sort();
  expect(rootKeyframeNames).toEqual([
    "@keyframes fade-in",
    "@keyframes fade-out",
    "@keyframes slide-in-left",
    "@keyframes slide-out-left",
  ]);
});

test("resolves differing Global Root keyframe conflicts in insertComponent for theirs, keepBoth, and responsive variants", () => {
  const createConflictState = () => {
    const parent = createParent();
    const state = createState(parent);
    state.breakpoints.set("mobile", {
      id: "mobile",
      label: "Mobile",
      maxWidth: 767,
    });
    state.styleSources.set("root-local", { type: "local", id: "root-local" });
    state.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["root-local"],
    });
    const customFadeInBase: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes fade-in",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0.25 } },
          },
          {
            offset: 1,
            styles: { opacity: { type: "unit", unit: "number", value: 1 } },
          },
        ],
      },
    };
    const customFadeInMobile: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "mobile",
      property: "@keyframes fade-in",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0.5 } },
          },
          {
            offset: 1,
            styles: { opacity: { type: "unit", unit: "number", value: 1 } },
          },
        ],
      },
    };
    const existingFadeIn1: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes fade-in-1",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0.4 } },
          },
          {
            offset: 1,
            styles: { opacity: { type: "unit", unit: "number", value: 1 } },
          },
        ],
      },
    };
    const unrelatedKeyframe: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes keep-me",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0 } },
          },
          {
            offset: 1,
            styles: { opacity: { type: "unit", unit: "number", value: 1 } },
          },
        ],
      },
    };
    const unrelatedRootStyle: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "color",
      value: { type: "keyword", value: "rebeccapurple" },
    };
    state.styles.set(getStyleDeclKey(customFadeInBase), customFadeInBase);
    state.styles.set(getStyleDeclKey(customFadeInMobile), customFadeInMobile);
    state.styles.set(getStyleDeclKey(existingFadeIn1), existingFadeIn1);
    state.styles.set(getStyleDeclKey(unrelatedKeyframe), unrelatedKeyframe);
    state.styles.set(getStyleDeclKey(unrelatedRootStyle), unrelatedRootStyle);
    return {
      parent,
      state,
      customFadeInBase,
      customFadeInMobile,
      existingFadeIn1,
      unrelatedKeyframe,
      unrelatedRootStyle,
    };
  };

  // Detection reports only conflicting fade-in (not missing fade-out / slide-in-left / slide-out-left)
  {
    const { parent, state } = createConflictState();
    const detected = detectComponentInsertRootKeyframeConflicts(
      state,
      {
        parentInstanceId: parent.id,
        component: "@webstudio-is/sdk-components-react-radix:Sheet",
      },
      { createId: createIdFactory(), projectId: "project-id" }
    );
    expect(
      detected.conflicts.map((conflict) => ({
        property: conflict.incomingStyle.property,
        existingBreakpointId: conflict.existingStyle.breakpointId,
      }))
    ).toEqual([
      { property: "@keyframes fade-in", existingBreakpointId: "base" },
      { property: "@keyframes fade-in", existingBreakpointId: "mobile" },
    ]);
    expect(detected.incomingBreakpoints).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "base" })])
    );
  }

  // "theirs" replaces fade-in family across breakpoints and removes stale mobile variant while preserving unrelated styles
  {
    const {
      parent,
      state,
      customFadeInMobile,
      unrelatedKeyframe,
      unrelatedRootStyle,
    } = createConflictState();
    const mutation = insertComponent(
      state,
      {
        parentInstanceId: parent.id,
        component: "@webstudio-is/sdk-components-react-radix:Dialog",
        rootStyleConflictResolution: "theirs",
      },
      { createId: createIdFactory(), projectId: "project-id" }
    );
    const next = applyBuilderPatchTransactions(state, [
      { id: "theirs", payload: mutation.payload },
    ]).state as ReturnType<typeof createState>;

    expect(
      next.styles.get(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes fade-in",
        })
      )?.value
    ).toEqual({
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0 } },
        },
        {
          offset: 1,
          styles: { opacity: { type: "unit", unit: "number", value: 1 } },
        },
      ],
    });
    expect(next.styles.has(getStyleDeclKey(customFadeInMobile))).toBe(false);
    expect(next.styles.get(getStyleDeclKey(unrelatedKeyframe))).toEqual(
      unrelatedKeyframe
    );
    expect(next.styles.get(getStyleDeclKey(unrelatedRootStyle))).toEqual(
      unrelatedRootStyle
    );
  }

  // "keepBoth" preserves existing fade-in + fade-in-1 + unrelated styles, creates fade-in-2, and rewrites Sheet refs
  {
    const {
      parent,
      state,
      customFadeInBase,
      customFadeInMobile,
      existingFadeIn1,
      unrelatedKeyframe,
      unrelatedRootStyle,
    } = createConflictState();
    const mutation = insertComponent(
      state,
      {
        parentInstanceId: parent.id,
        component: "@webstudio-is/sdk-components-react-radix:Sheet",
        rootStyleConflictResolution: "keepBoth",
      },
      { createId: createIdFactory(), projectId: "project-id" }
    );
    const next = applyBuilderPatchTransactions(state, [
      { id: "keepBoth", payload: mutation.payload },
    ]).state as ReturnType<typeof createState>;

    expect(next.styles.get(getStyleDeclKey(customFadeInBase))).toEqual(
      customFadeInBase
    );
    expect(next.styles.get(getStyleDeclKey(customFadeInMobile))).toEqual(
      customFadeInMobile
    );
    expect(next.styles.get(getStyleDeclKey(existingFadeIn1))).toEqual(
      existingFadeIn1
    );
    expect(next.styles.get(getStyleDeclKey(unrelatedKeyframe))).toEqual(
      unrelatedKeyframe
    );
    expect(next.styles.get(getStyleDeclKey(unrelatedRootStyle))).toEqual(
      unrelatedRootStyle
    );
    expect(
      next.styles.get(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes fade-in-2",
        })
      )
    ).toMatchObject({
      property: "@keyframes fade-in-2",
      value: { type: "keyframes" },
    });

    const animationNameDecls = Array.from(next.styles.values()).filter(
      (decl) => decl.property === "animationName"
    );
    const openAnimationNameLists = animationNameDecls
      .filter((decl) => decl.state === '[data-state="open"]')
      .map((decl) =>
        Array.from(
          collectAnimationNamesInStyleValue("animation-name", decl.value)
        )
      );
    expect(openAnimationNameLists).toContainEqual(["fade-in-2"]);
    expect(openAnimationNameLists).toContainEqual([
      "fade-in-2",
      "slide-in-left",
    ]);
    expect(
      animationNameDecls.some((decl) =>
        collectAnimationNamesInStyleValue("animation-name", decl.value).has(
          "fade-in"
        )
      )
    ).toBe(false);
  }
});

test("keeps non-keyframe :root style conflicts from built-in templates silently ours even under theirs", () => {
  const templates = getComponentTemplates();
  const component = "custom:RootStyleTemplate";
  const previousTemplate = templates.get(component);
  templates.set(component, {
    category: "general",
    template: {
      ...createEmptyWebstudioFragment(),
      children: [{ type: "id", value: "root-box" }],
      instances: [
        { type: "instance", id: "root-box", component: "Box", children: [] },
      ],
      breakpoints: [{ id: "base", label: "" }],
      styleSources: [{ type: "local", id: ":root:ws:style" }],
      styleSourceSelections: [
        { instanceId: ROOT_INSTANCE_ID, values: [":root:ws:style"] },
      ],
      styles: [
        {
          styleSourceId: ":root:ws:style",
          breakpointId: "base",
          property: "color",
          value: { type: "keyword", value: "red" },
        },
        {
          styleSourceId: ":root:ws:style",
          breakpointId: "base",
          property: "@keyframes custom-fade",
          value: {
            type: "keyframes",
            value: [
              {
                offset: 0,
                styles: { opacity: { type: "unit", unit: "number", value: 0 } },
              },
              {
                offset: 1,
                styles: { opacity: { type: "unit", unit: "number", value: 1 } },
              },
            ],
          },
        },
      ],
    },
  });

  try {
    const parent = createParent();
    const state = createState(parent);
    state.styleSources.set("root-local", { type: "local", id: "root-local" });
    state.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["root-local"],
    });
    const existingColor: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "color",
      value: { type: "keyword", value: "blue" },
    };
    const existingKeyframe: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes custom-fade",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0.3 } },
          },
          {
            offset: 1,
            styles: { opacity: { type: "unit", unit: "number", value: 1 } },
          },
        ],
      },
    };
    state.styles.set(getStyleDeclKey(existingColor), existingColor);
    state.styles.set(getStyleDeclKey(existingKeyframe), existingKeyframe);

    // Only the keyframe conflict participates in component conflict detection
    const { conflicts } = detectComponentInsertRootKeyframeConflicts(
      state,
      { parentInstanceId: parent.id, component },
      { createId: createIdFactory(), projectId: "project-id" }
    );
    expect(
      conflicts.map((conflict) => conflict.incomingStyle.property)
    ).toEqual(["@keyframes custom-fade"]);

    // Applying "theirs" replaces @keyframes custom-fade while preserving existing :root color
    const mutation = insertComponent(
      state,
      {
        parentInstanceId: parent.id,
        component,
        rootStyleConflictResolution: "theirs",
      },
      { createId: createIdFactory(), projectId: "project-id" }
    );
    const next = applyBuilderPatchTransactions(state, [
      { id: "theirs-non-kf-ours", payload: mutation.payload },
    ]).state as ReturnType<typeof createState>;

    expect(next.styles.get(getStyleDeclKey(existingColor))).toEqual(
      existingColor
    );
    expect(next.styles.get(getStyleDeclKey(existingKeyframe))?.value).toEqual({
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0 } },
        },
        {
          offset: 1,
          styles: { opacity: { type: "unit", unit: "number", value: 1 } },
        },
      ],
    });
  } finally {
    if (previousTemplate === undefined) {
      templates.delete(component);
    } else {
      templates.set(component, previousTemplate);
    }
  }
});

test("explains unmatched jsx without implying session state", async () => {
  const validFragment = `<Box><Heading>Title</Heading></Box>`;
  await expect(parseWebstudioJsxFragment(validFragment)).resolves.toEqual(
    expect.objectContaining({ children: expect.any(Array) })
  );
  await expect(
    parseWebstudioJsxFragment(`<Box><Heading>Title</Box>`)
  ).rejects.toThrow(
    "Every opening element must use the same closing tag or end with />. Fragment parsing is stateless"
  );
  await expect(parseWebstudioJsxFragment(validFragment)).resolves.toEqual(
    expect.objectContaining({ children: expect.any(Array) })
  );
});

test("inserts font shorthand with separate line-height and variable family", async () => {
  const parent = createParent();
  const fragment = await parseWebstudioJsxFragment(
    '<ws.element ws:tag="p" ws:style={css`font: 600 16px/1.5 var(--font-body);`} />'
  );
  const mutation = insertFragment(
    createState(parent),
    { parentInstanceId: parent.id, fragment },
    { createId: createIdFactory(), projectId: "project-id" }
  );
  expect(getAddedValues<StyleDecl>(mutation, "styles")).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        property: "lineHeight",
        value: { type: "unit", unit: "number", value: 1.5 },
      }),
      expect.objectContaining({
        property: "fontFamily",
        value: { type: "var", value: "font-body" },
      }),
    ])
  );
});

test("inserts transition lists with unresolved variables without corrupting them", async () => {
  const parent = createParent();
  const fragment = await parseWebstudioJsxFragment(
    '<ws.element ws:tag="div" ws:style={css`transition: opacity 300ms var(--ease), transform var(--duration) ease;`} />'
  );
  const mutation = insertFragment(
    createState(parent),
    { parentInstanceId: parent.id, fragment },
    { createId: createIdFactory(), projectId: "project-id" }
  );

  expect(getAddedValues<StyleDecl>(mutation, "styles")).toEqual([
    expect.objectContaining({
      property: "transition",
      value: {
        type: "unparsed",
        value: "opacity 300ms var(--ease),transform var(--duration) ease",
      },
    }),
  ]);
});

test("inserts bare template-backed components from webstudio jsx fragments", async () => {
  const parent = createParent();
  const fragment = await parseWebstudioJsxFragment(`<Switch />`);

  const mutation = insertFragment(
    createState(parent),
    {
      parentInstanceId: parent.id,
      fragment,
    },
    {
      createId: createIdFactory(),
      projectId: "project-id",
    }
  );

  expect(getAddedValues<Instance>(mutation, "instances")).toEqual([
    expect.objectContaining({
      component: "@webstudio-is/sdk-components-react-radix:Switch",
    }),
  ]);
});

test("inserts authored template part structure from webstudio jsx fragments", async () => {
  const parent = createParent();
  const fragment = await parseWebstudioJsxFragment(
    `<Switch><ws.element ws:tag="div"><SwitchThumb /></ws.element></Switch>`
  );

  const mutation = insertFragment(
    createState(parent),
    {
      parentInstanceId: parent.id,
      fragment,
    },
    {
      createId: createIdFactory(),
      projectId: "project-id",
    }
  );

  expect(getAddedValues<Instance>(mutation, "instances")).toEqual([
    expect.objectContaining({
      component: "@webstudio-is/sdk-components-react-radix:Switch",
    }),
    expect.objectContaining({
      component: elementComponent,
      tag: "div",
    }),
    expect.objectContaining({
      component: "@webstudio-is/sdk-components-react-radix:SwitchThumb",
    }),
  ]);
});

test("inserts authored Content Block template structure from webstudio jsx fragments", async () => {
  const parent = createParent();
  const fragment = await parseWebstudioJsxFragment(
    `<ws.block><ws.blockTemplate><ws.element ws:tag="section"><ws.element ws:tag="h2">Title</ws.element></ws.element></ws.blockTemplate></ws.block>`
  );

  const mutation = insertFragment(
    createState(parent),
    {
      parentInstanceId: parent.id,
      fragment,
    },
    {
      createId: createIdFactory(),
      projectId: "project-id",
    }
  );

  const instances = getAddedValues<Instance>(mutation, "instances");
  expect(instances).toEqual([
    expect.objectContaining({ component: "ws:block" }),
    expect.objectContaining({ component: "ws:block-template" }),
    expect.objectContaining({ component: elementComponent, tag: "section" }),
    expect.objectContaining({ component: elementComponent, tag: "h2" }),
  ]);
  const [block, blockTemplate, section, heading] = instances;
  expect(block.children).toEqual([{ type: "id", value: blockTemplate.id }]);
  expect(blockTemplate.children).toEqual([{ type: "id", value: section.id }]);
  expect(section.children).toEqual([{ type: "id", value: heading.id }]);
  expect(heading.children).toEqual([{ type: "text", value: "Title" }]);
});

test("supports react style props in webstudio jsx fragments", async () => {
  const fragment = await parseWebstudioJsxFragment(
    `<Box style={{ padding: 24 }}>Hello</Box>`
  );
  expect(fragment.props.find((prop) => prop.name === "style")).toBeUndefined();
  expect(fragment.styleSources).toEqual([
    { id: expect.stringMatching(/:ws:style$/), type: "local" },
  ]);
  expect(fragment.styleSourceSelections).toEqual([
    {
      instanceId: fragment.instances[0]?.id,
      values: [fragment.styleSources[0]?.id],
    },
  ]);
  expect(fragment.styles).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        styleSourceId: fragment.styleSources[0]?.id,
        property: "paddingTop",
        value: { type: "unit", unit: "px", value: 24 },
      }),
    ])
  );
  await expect(
    parseWebstudioJsxFragment(`<Box ws:style="padding: 24px;">Hello</Box>`)
  ).rejects.toThrow(/^ws:style must come from css`...`/);
  await expect(
    parseWebstudioJsxFragment(`<Box ws:style={css\`\`}>Hello</Box>`)
  ).rejects.toThrow(
    /^ws:style must include at least one valid CSS declaration/
  );
});

test("rejects invalid token syntax in webstudio jsx fragments", async () => {
  await expect(
    parseWebstudioJsxFragment(`<Box ws:tokens="brand">Hello</Box>`)
  ).rejects.toThrow(/^ws:tokens must be an array of token\(\.\.\.\) values/);
  await expect(
    parseWebstudioJsxFragment(
      `<Box ws:tokens={[token("brand", "color: red;")]}>Hello</Box>`
    )
  ).rejects.toThrow(/^token\(\) styles must come from css`...`/);
  await expect(
    parseWebstudioJsxFragment(
      `<Box ws:tokens={[token("brand", css\`\`)]}>Hello</Box>`
    )
  ).rejects.toThrow(
    /^token\(\) styles must include at least one valid CSS declaration/
  );
});

test("rejects unsupported expressions in shared fragment inputs", async () => {
  const fragment = await parseWebstudioJsxFragment(
    `<Text>{expression\`items.map(item => item.title).join(", ")\`}</Text>`
  );
  const result = insertFragmentInput.safeParse({
    parentInstanceId: "parent",
    fragment,
  });
  if (result.success) {
    throw new Error("Expected fragment expression validation to fail");
  }
  const issues = getZodValidationIssues(result.error);
  expect(issues).toHaveLength(2);
  expect(issues).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        code: "invalid_expression",
        path: ["fragment", "instances", "0", "children", "0", "value"],
        detail: "Functions are not supported",
      }),
      expect.objectContaining({
        code: "invalid_expression",
        path: ["fragment", "instances", "0", "children", "0", "value"],
        detail: '"map" function is not supported',
      }),
    ])
  );
  expect(
    insertCollectionInput.safeParse({
      parentInstanceId: "parent",
      data: { type: "json", value: [] },
      itemFragment: fragment,
    }).success
  ).toBe(false);
});

test("uses component content models to require element children", async () => {
  const parent = createParent();
  const invalidFragment = await parseWebstudioJsxFragment(
    `<Collapsible><CollapsibleTrigger>Open</CollapsibleTrigger></Collapsible>`
  );
  expect(() =>
    insertFragment(
      createState(parent),
      { parentInstanceId: parent.id, fragment: invalidFragment },
      { createId: createIdFactory(), projectId: "project-id" }
    )
  ).toThrow('"CollapsibleTrigger" does not accept text content');

  const fragment = await parseWebstudioJsxFragment(
    `<Collapsible><CollapsibleTrigger><ws.element ws:tag="span">Open</ws.element></CollapsibleTrigger></Collapsible>`
  );
  expect(() =>
    insertFragment(
      createState(parent),
      { parentInstanceId: parent.id, fragment },
      { createId: createIdFactory(), projectId: "project-id" }
    )
  ).not.toThrow();
});

test("insertFragment enforces root-only keyframes including styleSourceId shared between root and non-root", () => {
  const parent = createParent();
  const baseKeyframes = {
    type: "keyframes" as const,
    value: [
      {
        offset: 0,
        styles: {
          opacity: { type: "unit" as const, unit: "number" as const, value: 0 },
        },
      },
      {
        offset: 1,
        styles: {
          opacity: { type: "unit" as const, unit: "number" as const, value: 1 },
        },
      },
    ],
  };

  const sharedSourceFragment = {
    children: [{ type: "id" as const, value: "box" }],
    instances: [
      { type: "instance" as const, id: "box", component: "Box", children: [] },
    ],
    props: [],
    dataSources: [],
    resources: [],
    breakpoints: [{ id: "base", label: "Base" }],
    assets: [],
    styleSources: [{ type: "local" as const, id: "shared-local" }],
    styleSourceSelections: [
      { instanceId: ROOT_INSTANCE_ID, values: ["shared-local"] },
      { instanceId: "box", values: ["shared-local"] },
    ],
    styles: [
      {
        styleSourceId: "shared-local",
        breakpointId: "base",
        property: "@keyframes fadeIn" as const,
        value: baseKeyframes,
      },
    ],
  };

  expect(
    insertFragmentInput.safeParse({
      parentInstanceId: parent.id,
      fragment: sharedSourceFragment,
    }).success
  ).toBe(false);

  expect(() =>
    insertFragment(
      createState(parent),
      { parentInstanceId: parent.id, fragment: sharedSourceFragment },
      { createId: createIdFactory(), projectId: "project-id" }
    )
  ).toThrow("Global keyframes can only be defined on Global Root");

  const nonRootFragment = {
    ...sharedSourceFragment,
    styleSources: [{ type: "local" as const, id: "box-local" }],
    styleSourceSelections: [{ instanceId: "box", values: ["box-local"] }],
    styles: [
      {
        styleSourceId: "box-local",
        breakpointId: "base",
        property: "@keyframes fadeIn" as const,
        value: baseKeyframes,
      },
    ],
  };

  expect(() =>
    insertFragment(
      createState(parent),
      { parentInstanceId: parent.id, fragment: nonRootFragment },
      { createId: createIdFactory(), projectId: "project-id" }
    )
  ).toThrow("Global keyframes can only be defined on Global Root");
});

test("insertFragment requires explicit rootStyleConflictResolution when incoming :root @keyframes conflict with target", () => {
  const parent: Instance = {
    type: "instance",
    id: "body",
    component: elementComponent,
    tag: "body",
    children: [],
  };
  const existingKeyframes = {
    type: "keyframes" as const,
    value: [
      {
        offset: 0,
        styles: {
          opacity: {
            type: "unit" as const,
            unit: "number" as const,
            value: 0.1,
          },
        },
      },
      {
        offset: 1,
        styles: {
          opacity: { type: "unit" as const, unit: "number" as const, value: 1 },
        },
      },
    ],
  };
  const incomingKeyframes = {
    type: "keyframes" as const,
    value: [
      {
        offset: 0,
        styles: {
          opacity: {
            type: "unit" as const,
            unit: "number" as const,
            value: 0.9,
          },
        },
      },
      {
        offset: 1,
        styles: {
          opacity: { type: "unit" as const, unit: "number" as const, value: 1 },
        },
      },
    ],
  };
  const makeTargetState = () => {
    const state = createState(parent);
    state.styleSources.set("target-root-local", {
      type: "local",
      id: "target-root-local",
    });
    state.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["target-root-local"],
    });
    state.styles.set("target-root-local:base:@keyframes fadeIn:", {
      styleSourceId: "target-root-local",
      breakpointId: "base",
      property: "@keyframes fadeIn",
      value: existingKeyframes,
    });
    return state;
  };
  const incomingFragment = {
    children: [{ type: "id" as const, value: "box" }],
    instances: [
      {
        type: "instance" as const,
        id: "box",
        component: elementComponent,
        tag: "div",
        children: [],
      },
    ],
    props: [],
    dataSources: [],
    resources: [],
    assets: [],
    breakpoints: [{ id: "base", label: "Base" }],
    styleSources: [
      { type: "local" as const, id: "incoming-root-local" },
      { type: "local" as const, id: "incoming-box-local" },
    ],
    styleSourceSelections: [
      { instanceId: ROOT_INSTANCE_ID, values: ["incoming-root-local"] },
      { instanceId: "box", values: ["incoming-box-local"] },
    ],
    styles: [
      {
        styleSourceId: "incoming-root-local",
        breakpointId: "base",
        property: "@keyframes fadeIn" as const,
        value: incomingKeyframes,
      },
      {
        styleSourceId: "incoming-box-local",
        breakpointId: "base",
        property: "animationName" as const,
        value: { type: "unparsed" as const, value: "fadeIn" },
      },
    ],
  };

  // Omitting rootStyleConflictResolution must throw CONFLICT
  expect(() =>
    insertFragment(
      makeTargetState(),
      { parentInstanceId: parent.id, fragment: incomingFragment },
      { createId: createIdFactory(), projectId: "project-id" }
    )
  ).toThrow(/rootStyleConflictResolution/);

  // "ours" preserves existing target keyframe
  const oursState = makeTargetState();
  const oursMutation = insertFragment(
    oursState,
    {
      parentInstanceId: parent.id,
      fragment: incomingFragment,
      rootStyleConflictResolution: "ours",
    },
    { createId: createIdFactory(), projectId: "project-id" }
  );
  const afterOurs = applyBuilderPatchTransactions(oursState, [
    { id: "ours", payload: oursMutation.payload },
  ]).state as typeof oursState;
  expect(
    afterOurs.styles.get("target-root-local:base:@keyframes fadeIn:")?.value
  ).toEqual(existingKeyframes);

  // "theirs" replaces existing target keyframe
  const theirsState = makeTargetState();
  const theirsMutation = insertFragment(
    theirsState,
    {
      parentInstanceId: parent.id,
      fragment: incomingFragment,
      rootStyleConflictResolution: "theirs",
    },
    { createId: createIdFactory(), projectId: "project-id" }
  );
  const afterTheirs = applyBuilderPatchTransactions(theirsState, [
    { id: "theirs", payload: theirsMutation.payload },
  ]).state as typeof theirsState;
  expect(
    afterTheirs.styles.get("target-root-local:base:@keyframes fadeIn:")?.value
  ).toEqual(incomingKeyframes);
});

test("reports unsupported existing resource references in jsx", async () => {
  await expect(
    parseWebstudioJsxFragment(
      `<ResourceForm action={new ResourceValue("resource-id")} />`
    )
  ).rejects.toThrow(
    "ResourceValue requires a resource definition. Existing resource ids are not supported in JSX"
  );
});

test("converts react prop aliases in webstudio jsx fragments", async () => {
  expect(
    (
      await parseWebstudioJsxFragment(
        `<Box className="panel" tabIndex={2} readOnly>Hello</Box>`
      )
    ).props
  ).toEqual([
    expect.objectContaining({
      name: "class",
      type: "string",
      value: "panel",
    }),
    expect.objectContaining({
      name: "tabindex",
      type: "number",
      value: 2,
    }),
    expect.objectContaining({
      name: "readonly",
      type: "boolean",
      value: true,
    }),
  ]);
  expect(
    (await parseWebstudioJsxFragment(`<Label htmlFor="email">Email</Label>`))
      .props
  ).toEqual([
    expect.objectContaining({
      name: "for",
      type: "string",
      value: "email",
    }),
  ]);
});

test("rejects javascript function props in webstudio jsx fragments", async () => {
  await expect(
    parseWebstudioJsxFragment(`<Button onClick={() => alert(1)}>Click</Button>`)
  ).rejects.toThrow(
    'Invalid JSX prop "onClick". Do not pass JavaScript functions. Use Webstudio actions instead'
  );
  await expect(
    parseWebstudioJsxFragment(
      `<Box data-config={{ onSave: () => alert(1) }}>Save</Box>`
    )
  ).rejects.toThrow(
    'Invalid JSX prop "data-config" at "onSave". Do not pass JavaScript functions. Use Webstudio actions instead'
  );

  expect(
    (
      await parseWebstudioJsxFragment(
        `<Button onClick={new ActionValue(["event"], expression\`console.log(event)\`)}>Click</Button>`
      )
    ).props
  ).toEqual([
    expect.objectContaining({
      name: "onClick",
      type: "action",
      value: [
        {
          type: "execute",
          args: ["event"],
          code: "console.log(event)",
        },
      ],
    }),
  ]);
});

test("rejects non-serializable prop values in webstudio jsx fragments", async () => {
  await expect(
    parseWebstudioJsxFragment(`<Box data-value={undefined}>Value</Box>`)
  ).rejects.toThrow(
    'Invalid JSX prop "data-value". Do not pass undefined. Omit the prop or use null instead.'
  );
  await expect(
    parseWebstudioJsxFragment(`<Box data-value={NaN}>Value</Box>`)
  ).rejects.toThrow(
    'Invalid JSX prop "data-value". Do not pass NaN or Infinity. Use a finite number instead.'
  );
  await expect(
    parseWebstudioJsxFragment(`<Box data-value={BigInt(1)}>Value</Box>`)
  ).rejects.toThrow(
    'Invalid JSX prop "data-value". Do not pass BigInt values. Use a string, finite number, or expression instead.'
  );
  await expect(
    parseWebstudioJsxFragment(
      `<Box data-config={{ values: [1, Symbol("bad")] }}>Value</Box>`
    )
  ).rejects.toThrow(
    'Invalid JSX prop "data-config" at "values.1". Do not pass Symbol values. Use a string, finite number, or expression instead.'
  );
  await expect(
    parseWebstudioJsxFragment(`<Box data-value={new Date(0)}>Value</Box>`)
  ).rejects.toThrow(
    'Invalid JSX prop "data-value". Do not pass Date objects. Use plain JSON-compatible values instead.'
  );
  await expect(
    parseWebstudioJsxFragment(
      `<Box data-value={new Map([["a", 1]])}>Value</Box>`
    )
  ).rejects.toThrow(
    'Invalid JSX prop "data-value". Do not pass Map objects. Use plain JSON-compatible values instead.'
  );
  await expect(
    parseWebstudioJsxFragment(
      `{(() => { class Config {}; return <Box data-value={new Config()}>Value</Box>; })()}`
    )
  ).rejects.toThrow(
    'Invalid JSX prop "data-value". Do not pass Config objects. Use plain JSON-compatible values instead.'
  );
  await expect(
    parseWebstudioJsxFragment(
      `{(() => { const data = {}; data.self = data; return <Box data-value={data}>Value</Box>; })()}`
    )
  ).rejects.toThrow(
    'Invalid JSX prop "data-value" at "self". Do not pass circular objects. Use plain JSON-compatible values instead.'
  );
});

test("rejects host runtime globals in webstudio jsx fragments", async () => {
  await expect(
    parseWebstudioJsxFragment(`<Box data-secret={process.env}>Secret</Box>`)
  ).rejects.toThrow('Do not access "process" in JSX fragments');
  await expect(
    parseWebstudioJsxFragment(
      `<Box data-version={globalThis.process?.versions?.node}>Version</Box>`
    )
  ).rejects.toThrow('Do not access "globalThis" in JSX fragments');
  await expect(
    parseWebstudioJsxFragment(
      `<Box data-secret={this.constructor.constructor("return process.env")()}>Secret</Box>`
    )
  ).rejects.toThrow('Do not access "constructor" in JSX fragments');
  await expect(
    parseWebstudioJsxFragment(
      `<Box data-secret={this["constructor"]["constructor"]("return process.env")()}>Secret</Box>`
    )
  ).rejects.toThrow('Do not access "constructor" in JSX fragments');
  await expect(
    parseWebstudioJsxFragment(
      `<Box data-secret={({})["con" + "structor"]["con" + "structor"]("return process.env")()}>Secret</Box>`
    )
  ).rejects.toThrow("Code generation from strings disallowed");
  await expect(
    parseWebstudioJsxFragment(`<Box data-secret={eval("1")}>Secret</Box>`)
  ).rejects.toThrow('Do not access "eval" in JSX fragments');
  await expect(
    parseWebstudioJsxFragment(
      `<Box data-secret={Function("return process.env")()}>Secret</Box>`
    )
  ).rejects.toThrow('Do not access "Function" in JSX fragments');
  await expect(
    parseWebstudioJsxFragment(`<Box data-secret={require("fs")}>Secret</Box>`)
  ).rejects.toThrow('Do not access "require" in JSX fragments');
  await expect(
    parseWebstudioJsxFragment(`<Box data-secret={module}>Secret</Box>`)
  ).rejects.toThrow('Do not access "module" in JSX fragments');
  await expect(
    parseWebstudioJsxFragment(`<Box data-secret={exports}>Secret</Box>`)
  ).rejects.toThrow('Do not access "exports" in JSX fragments');
  await expect(
    parseWebstudioJsxFragment(
      `<Box data-secret={import("node:fs")}>Secret</Box>`
    )
  ).rejects.toThrow("Do not use dynamic import() in JSX fragments");
});

test("allows restricted words in non-executed jsx values", async () => {
  expect(
    (
      await parseWebstudioJsxFragment(
        `<Paragraph>The constructor pattern is a JavaScript escape hatch.</Paragraph>`
      )
    ).instances[0]?.children
  ).toEqual([
    {
      type: "text",
      value: "The constructor pattern is a JavaScript escape hatch.",
    },
  ]);
  expect(
    (
      await parseWebstudioJsxFragment(
        `<Box data-config={{ constructor: "documentation", process: "docs", eval: "docs", Function: "docs", globalThis: "docs" }}>Value</Box>`
      )
    ).props
  ).toEqual([
    expect.objectContaining({
      name: "data-config",
      type: "json",
      value: {
        constructor: "documentation",
        process: "docs",
        eval: "docs",
        Function: "docs",
        globalThis: "docs",
      },
    }),
  ]);
  expect(
    (
      await parseWebstudioJsxFragment(
        `<Box data-config={{ exports: "docs", module: "docs", require: "docs" }}>Value</Box>`
      )
    ).props
  ).toEqual([
    expect.objectContaining({
      name: "data-config",
      type: "json",
      value: {
        exports: "docs",
        module: "docs",
        require: "docs",
      },
    }),
  ]);
  expect(
    (
      await parseWebstudioJsxFragment(
        `<Button onClick={new ActionValue([], expression\`console.log(process)\`)}>Click</Button>`
      )
    ).props
  ).toEqual([
    expect.objectContaining({
      name: "onClick",
      type: "action",
      value: [
        {
          type: "execute",
          args: [],
          code: "console.log(process)",
        },
      ],
    }),
  ]);
});

test("rejects host runtime globals inside jsx expression holes", async () => {
  await expect(
    parseWebstudioJsxFragment(
      `<Box data-secret={expression\`${"${process.env}"}\`}>Secret</Box>`
    )
  ).rejects.toThrow('Do not access "process" in JSX fragments');
});

test("rejects manual system ids in webstudio jsx fragments", async () => {
  await expect(
    parseWebstudioJsxFragment(`<Box ws:id="manual-id" />`)
  ).rejects.toThrow("Do not set ws:id in JSX fragments");
  await expect(parseWebstudioJsxFragment(`<Box ws:id="0" />`)).rejects.toThrow(
    "Do not set ws:id in JSX fragments"
  );
  await expect(
    parseWebstudioJsxFragment(`<Box {...{"ws:id": "0"}} />`)
  ).rejects.toThrow("Do not set ws:id in JSX fragments");
});

test("rejects module syntax in webstudio jsx fragments", async () => {
  await expect(
    parseWebstudioJsxFragment(`import { Box } from "x"; <Box />`)
  ).rejects.toThrow("Do not use import or export in JSX fragments");
  await expect(
    parseWebstudioJsxFragment(`export const view = <Box />`)
  ).rejects.toThrow("Do not use import or export in JSX fragments");
  await expect(
    parseWebstudioJsxFragment(`import { Box } from "x"; <Box />`)
  ).rejects.toMatchObject({
    code: "INVALID_INPUT",
    issues: [
      expect.objectContaining({
        code: "invalid_webstudio_jsx",
        path: ["fragment"],
        constraint: "declarative_jsx_without_modules",
        example: "<section><h2>Title</h2></section>",
      }),
    ],
  });
});

test("rejects react fragment shorthand in webstudio jsx fragments", async () => {
  await expect(parseWebstudioJsxFragment(`<><Box /></>`)).rejects.toThrow(
    "Do not use React fragment shorthand <>...</> inside Webstudio JSX"
  );
  await expect(parseWebstudioJsxFragment(`<>Text</>`)).rejects.toThrow(
    "Pass sibling Webstudio components directly"
  );
});

test("compiles lowercase html tags in webstudio jsx fragments", async () => {
  const fragment = await parseWebstudioJsxFragment(
    `<div>Hello</div><button>Open</button>`
  );
  expect(fragment.instances).toEqual([
    expect.objectContaining({ component: "ws:element", tag: "div" }),
    expect.objectContaining({ component: "ws:element", tag: "button" }),
  ]);
});

test("validates ws.element tag in fragment insertion", async () => {
  const parent = createParent();
  const fragment = await parseWebstudioJsxFragment(
    `<ws.element><Paragraph>Missing tag</Paragraph></ws.element>`
  );
  expect(() =>
    insertFragment(
      createState(parent),
      {
        parentInstanceId: parent.id,
        fragment,
      },
      {
        createId: createIdFactory(),
        projectId: "project-id",
      }
    )
  ).toThrow('Component "ws:element" requires a non-empty tag');
  await expect(
    parseWebstudioJsxFragment(
      `<ws.element ws:tag={""}><Paragraph>Empty tag</Paragraph></ws.element>`
    )
  ).rejects.toThrow("Tag cannot be empty");

  expect(
    (
      await parseWebstudioJsxFragment(
        `<ws.element ws:tag="section"><Heading>Semantic Section</Heading></ws.element>`
      )
    ).instances[0]
  ).toEqual(
    expect.objectContaining({
      component: "ws:element",
      tag: "section",
    })
  );
});

test("allows html and fragment syntax inside text values", async () => {
  expect(
    (await parseWebstudioJsxFragment(`<CodeText>{"<div>"}</CodeText>`))
      .instances[0]?.children
  ).toEqual([{ type: "text", value: "<div>" }]);
  expect(
    (await parseWebstudioJsxFragment(`<Paragraph>{"<>"}</Paragraph>`))
      .instances[0]?.children
  ).toEqual([{ type: "text", value: "<>" }]);
  expect(
    (await parseWebstudioJsxFragment(`<CodeText>{'ws:id="demo"'}</CodeText>`))
      .instances[0]?.children
  ).toEqual([{ type: "text", value: 'ws:id="demo"' }]);
  expect(
    (
      await parseWebstudioJsxFragment(
        `<CodeText>{'ws:style="demo"'}</CodeText>`
      )
    ).instances[0]?.children
  ).toEqual([{ type: "text", value: 'ws:style="demo"' }]);
  expect(
    (
      await parseWebstudioJsxFragment(
        `<CodeText>{\`\nimport { Box } from "x";\nexport default Box;\n\`}</CodeText>`
      )
    ).instances[0]?.children
  ).toEqual([
    {
      type: "text",
      value: '\nimport { Box } from "x";\nexport default Box;\n',
    },
  ]);
});

test("resolves direct registered component identifiers", async () => {
  expect((await parseWebstudioJsxFragment(`<Box />`)).instances).toEqual([
    expect.objectContaining({ component: "Box" }),
  ]);
});

test("rejects the removed animation helper", async () => {
  await expect(
    parseWebstudioJsxFragment(
      '<Box data-animation={animation("pulse", css`opacity: 1;`)} />'
    )
  ).rejects.toThrow("animation is not defined");
});

test("rejects empty webstudio jsx fragments", async () => {
  await expect(parseWebstudioJsxFragment("")).rejects.toThrow(
    "JSX fragment must contain at least one element or component"
  );
  await expect(parseWebstudioJsxFragment("{null}")).rejects.toThrow(
    "JSX fragment must contain at least one element or component"
  );
});

test("does not treat deprecated catalog status as fragment invalidity", async () => {
  const parent = createParent();
  const fragment = await parseWebstudioJsxFragment(`<Box />`);

  const mutation = insertFragment(
    createState(parent),
    {
      parentInstanceId: parent.id,
      fragment,
    },
    {
      createId: createIdFactory(),
    }
  );

  expect(getAddedValues<Instance>(mutation, "instances")).toEqual([
    expect.objectContaining({
      component: "Box",
    }),
  ]);
});

test("does not treat hidden catalog status as component invalidity", async () => {
  const component = "test:ConcealedWidget";
  const previousMeta = componentMetas.get(component);
  const templates = getComponentTemplates();
  const previousTemplate = templates.get(component);
  componentMetas.set(component, {
    category: "hidden",
    label: "Concealed Widget",
    contentModel: {
      category: "instance",
      children: ["instance"],
    },
    props: {},
  } satisfies WsComponentMeta);
  templates.set(component, {
    category: "general",
    template: {
      ...createEmptyWebstudioFragment(),
      children: [{ type: "id", value: "template-root" }],
      instances: [
        {
          type: "instance",
          id: "template-root",
          component,
          children: [],
        },
      ],
    },
  });

  try {
    const parent = createParent();
    const mutation = insertComponent(
      createState(parent),
      {
        parentInstanceId: parent.id,
        component,
      },
      {
        createId: createIdFactory(),
      }
    );

    expect(getAddedValues<Instance>(mutation, "instances")).toContainEqual(
      expect.objectContaining({
        component,
      })
    );
  } finally {
    if (previousMeta === undefined) {
      componentMetas.delete(component);
    } else {
      componentMetas.set(component, previousMeta);
    }
    if (previousTemplate === undefined) {
      templates.delete(component);
    } else {
      templates.set(component, previousTemplate);
    }
  }
});

test("rejects xml components in html webstudio jsx fragments", async () => {
  const parent = createParent();
  const fragment = await parseWebstudioJsxFragment(`<XmlNode />`);

  expect(() =>
    insertFragment(
      createState(parent),
      {
        parentInstanceId: parent.id,
        fragment,
      },
      {
        createId: createIdFactory(),
      }
    )
  ).toThrow(
    'XML component "XmlNode" can only be inserted on pages with document type "xml"'
  );
});

test("inserts svg icon embeds with explicit icon layout styles", async () => {
  const parent = createParent();
  const mutation = await insertComponent(
    createState(parent),
    {
      parentInstanceId: parent.id,
      component: "YouTube",
    },
    {
      createId: createIdFactory(),
    }
  );

  const addedInstances = getAddedValues<Instance>(mutation, "instances");
  const htmlEmbedIds = new Set(
    addedInstances
      .filter((instance) => instance.component === "HtmlEmbed")
      .map((instance) => instance.id)
  );
  expect(htmlEmbedIds.size).toBe(2);

  const iconCodeProps = getAddedValues<{
    instanceId: string;
    name: string;
    type: string;
    value: string;
  }>(mutation, "props").filter(
    (prop) =>
      htmlEmbedIds.has(prop.instanceId) &&
      prop.name === "code" &&
      prop.type === "string"
  );
  expect(iconCodeProps.map((prop) => prop.value)).toEqual([
    expect.stringMatching(/^<svg\b/),
    expect.stringMatching(/^<svg\b/),
  ]);

  const iconStyleSourceIds = new Set(
    getAddedValues<{ instanceId: string; values: string[] }>(
      mutation,
      "styleSourceSelections"
    )
      .filter((selection) => htmlEmbedIds.has(selection.instanceId))
      .flatMap((selection) => selection.values)
  );
  expect(iconStyleSourceIds.size).toBe(2);

  const iconStyles = getAddedValues<{
    styleSourceId: string;
    property: string;
    value: unknown;
  }>(mutation, "styles").filter((style) =>
    iconStyleSourceIds.has(style.styleSourceId)
  );
  expect(iconStyles).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        property: "display",
        value: { type: "keyword", value: "block" },
      }),
      expect.objectContaining({ property: "width" }),
      expect.objectContaining({ property: "height" }),
      expect.objectContaining({ property: "lineHeight" }),
    ])
  );
});

test("inserts core component templates with text content", async () => {
  const parent = createParent();
  const mutation = await insertComponent(
    createState(parent),
    {
      parentInstanceId: parent.id,
      component: "button",
    },
    {
      createId: createIdFactory(),
    }
  );

  const [insertedInstance] = getAddedValues<Instance>(
    mutation,
    "instances"
  ).filter((instance) => instance.component === elementComponent);
  expect(insertedInstance).toEqual(
    expect.objectContaining({
      component: elementComponent,
      tag: "button",
      children: [{ type: "text", value: "Button", placeholder: true }],
    })
  );
});

test("inserts component templates with hidden internal descendants", async () => {
  const parent = createParent();
  const mutation = await insertComponent(
    createState(parent),
    {
      parentInstanceId: parent.id,
      component: "@webstudio-is/sdk-components-react-radix:Accordion",
    },
    {
      createId: createIdFactory(),
    }
  );

  const addedComponents = getAddedValues<Instance>(mutation, "instances").map(
    (instance) => instance.component
  );

  expect(addedComponents).toContain(
    "@webstudio-is/sdk-components-react-radix:Accordion"
  );
  expect(addedComponents).toContain("Text");
});

test("inserts single instance for components without templates", async () => {
  const parent = createParent();
  const mutation = await insertComponent(
    createState(parent),
    {
      parentInstanceId: parent.id,
      component: "custom:Widget",
    },
    {
      createId: createIdFactory(),
    }
  );

  expect(mutation.result.rootInstanceIds).toEqual(["generated-1"]);
  expect(mutation.result.instanceIds).toEqual(["generated-1"]);
  const instancePatches =
    mutation.payload.find((change) => change.namespace === "instances")
      ?.patches ?? [];
  expect(instancePatches).toContainEqual({
    op: "add",
    path: ["generated-1"],
    value: {
      type: "instance",
      id: "generated-1",
      component: "custom:Widget",
      children: [],
    },
  });
});

test("rejects known provider child components without standalone templates", async () => {
  const parent = createParent();

  expect(() =>
    insertComponent(
      createState(parent),
      {
        parentInstanceId: parent.id,
        component: "@webstudio-is/sdk-components-react-radix:CheckboxIndicator",
      },
      {
        createId: createIdFactory(),
      }
    )
  ).toThrow(
    'Insert one of these template/root components instead: "@webstudio-is/sdk-components-react-radix:Checkbox"'
  );
});

test.each(["AnimateText", "StaggerAnimation"])(
  "inserts animation part %s into an Animation Group",
  (name) => {
    const parent: Instance = {
      type: "instance",
      id: "animation-group",
      component: "@webstudio-is/sdk-components-animation:AnimateChildren",
      children: [],
    };
    const component = `@webstudio-is/sdk-components-animation:${name}`;

    const mutation = insertComponent(
      createState(parent),
      {
        parentInstanceId: parent.id,
        component,
      },
      {
        createId: createIdFactory(),
      }
    );

    expect(getAddedValues<Instance>(mutation, "instances")).toContainEqual(
      expect.objectContaining({ component })
    );
  }
);

test("inserts a component part allowed by an ancestor content model", () => {
  const parent = createParent();
  const ancestor: Instance = {
    type: "instance",
    id: "checkbox",
    component: "@webstudio-is/sdk-components-react-radix:Checkbox",
    children: [{ type: "id", value: parent.id }],
  };
  const component =
    "@webstudio-is/sdk-components-react-radix:CheckboxIndicator";
  const state = createState(ancestor);
  state.instances.set(parent.id, parent);

  const mutation = insertComponent(
    state,
    {
      parentInstanceId: parent.id,
      component,
    },
    {
      createId: createIdFactory(),
    }
  );

  expect(getAddedValues<Instance>(mutation, "instances")).toContainEqual(
    expect.objectContaining({ component })
  );
});

test("rejects native option outside select and suggests select", async () => {
  const parent = createParent();

  expect(() =>
    insertComponent(
      createState(parent),
      {
        parentInstanceId: parent.id,
        component: "Option",
      },
      {
        createId: createIdFactory(),
      }
    )
  ).toThrow('Insert one of these template/root components instead: "Select"');
});

test("inserts native select as a single instance without story templates", async () => {
  const parent = createParent();
  const mutation = await insertComponent(
    createState(parent),
    {
      parentInstanceId: parent.id,
      component: "Select",
    },
    {
      createId: createIdFactory(),
    }
  );

  const addedInstances = (
    mutation.payload.find((change) => change.namespace === "instances")
      ?.patches ?? []
  ).flatMap((patch) =>
    patch.op === "add" && patch.path.length === 1
      ? [patch.value as Instance]
      : []
  );

  expect(addedInstances.map((instance) => instance.component)).toEqual([
    "Select",
  ]);
  expect(mutation.result.rootInstanceIds).toEqual(["generated-1"]);
  expect(mutation.result.instanceIds).toEqual(["generated-1"]);
});

test("suggests root templates for nested provider child components", async () => {
  const parent = createParent();

  expect(() =>
    insertComponent(
      createState(parent),
      {
        parentInstanceId: parent.id,
        component:
          "@webstudio-is/sdk-components-react-radix:SelectItemIndicator",
      },
      {
        createId: createIdFactory(),
      }
    )
  ).toThrow(
    'Insert one of these template/root components instead: "@webstudio-is/sdk-components-react-radix:Select"'
  );
});

test("inserts fallback instance for unknown custom components", async () => {
  const parent = createParent();
  const mutation = await insertComponent(
    createState(parent),
    {
      parentInstanceId: parent.id,
      component: "custom:Widget",
    },
    {
      createId: createIdFactory(),
    }
  );

  expect(mutation.result.rootInstanceIds).toEqual(["generated-1"]);
  const instancePatches =
    mutation.payload.find((change) => change.namespace === "instances")
      ?.patches ?? [];
  expect(instancePatches).toContainEqual({
    op: "add",
    path: ["generated-1"],
    value: {
      type: "instance",
      id: "generated-1",
      component: "custom:Widget",
      children: [],
    },
  });
});

test("does not treat known hidden components as invalidity", async () => {
  const parent = createParent();

  const mutation = insertComponent(
    createState(parent),
    {
      parentInstanceId: parent.id,
      component: "Body",
    },
    {
      createId: createIdFactory(),
    }
  );

  expect(getAddedValues<Instance>(mutation, "instances")).toContainEqual(
    expect.objectContaining({
      component: "Body",
    })
  );
});

test("does not treat known deprecated components as invalidity", async () => {
  const parent = createParent();

  const mutation = insertComponent(
    createState(parent),
    {
      parentInstanceId: parent.id,
      component: "Box",
    },
    {
      createId: createIdFactory(),
    }
  );

  expect(getAddedValues<Instance>(mutation, "instances")).toContainEqual(
    expect.objectContaining({
      component: "Box",
    })
  );
});

test("rejects xml components outside xml documents", async () => {
  const parent = createParent();

  expect(() =>
    insertComponent(
      createState(parent),
      {
        parentInstanceId: parent.id,
        component: "XmlNode",
      },
      {
        createId: createIdFactory(),
      }
    )
  ).toThrow(
    'XML component "XmlNode" can only be inserted on pages with document type "xml"'
  );

  expect(() =>
    insertComponent(
      createState(parent, "text"),
      {
        parentInstanceId: parent.id,
        component: "XmlTime",
      },
      {
        createId: createIdFactory(),
      }
    )
  ).toThrow(
    'XML component "XmlTime" can only be inserted on pages with document type "xml"'
  );
});

test("inserts xml components into xml documents", async () => {
  const parent = createParent();
  const mutation = await insertComponent(
    createState(parent, "xml"),
    {
      parentInstanceId: parent.id,
      component: "XmlNode",
    },
    {
      createId: createIdFactory(),
    }
  );

  expect(mutation.result.rootInstanceIds).toEqual(["generated-1"]);
});

test("inserts into instances without children field", async () => {
  const parent = {
    type: "instance",
    id: "parent",
    component: elementComponent,
  } as Instance;
  const mutation = await insertComponent(
    createState(parent),
    {
      parentInstanceId: parent.id,
      component: "custom:Widget",
    },
    {
      createId: createIdFactory(),
    }
  );

  expect(mutation.result.rootInstanceIds).toEqual(["generated-1"]);
  const instancePatches =
    mutation.payload.find((change) => change.namespace === "instances")
      ?.patches ?? [];
  expect(instancePatches).toContainEqual({
    op: "add",
    path: ["parent", "children"],
    value: [{ type: "id", value: "generated-1" }],
  });
});

test("reports the namespace and stage of generated id collisions", async () => {
  const parent = createParent();
  const state = createState(parent);
  state.instances.set("generated-1", {
    type: "instance",
    id: "generated-1",
    component: "custom:Existing",
    children: [],
  });

  try {
    insertComponent(
      state,
      {
        parentInstanceId: parent.id,
        component: "custom:Widget",
      },
      {
        createId: createIdFactory(),
      }
    );
    throw new Error("Expected insertion to reject the generated ID collision");
  } catch (error) {
    expect(error).toMatchObject({
      code: "CONFLICT",
      message: "Generated record ID already exists in instances.",
      issues: [
        {
          code: "generated_id_conflict",
          path: [],
          constraint: "unique_generated_id:instances",
          detail: "stage:fragment-instance-insertion",
        },
      ],
    });
    expect(JSON.stringify(error)).not.toContain("generated-1");
  }
});

test("reports generated record collision context without exposing the id", async () => {
  const parent = createParent();
  const state = createState(parent);
  state.props.set("generated-1", {
    id: "generated-1",
    instanceId: parent.id,
    name: "existing",
    type: "string",
    value: "existing",
  });
  const fragment = await parseWebstudioJsxFragment(
    '<HtmlEmbed code="<p>New</p>" />'
  );

  try {
    insertFragment(
      state,
      { parentInstanceId: parent.id, fragment },
      { createId: createIdFactory() }
    );
    throw new Error("Expected insertion to reject the generated ID collision");
  } catch (error) {
    expect(error).toMatchObject({
      code: "CONFLICT",
      message: "Generated record ID already exists in props.",
      issues: [
        {
          code: "generated_id_conflict",
          path: [],
          constraint: "unique_generated_id:props",
          detail: "stage:fragment-record-insertion",
        },
      ],
    });
    expect(JSON.stringify(error)).not.toContain("generated-1");
  }
});

test("insertFragment checks token conflicts after keepBoth rewrites keyframe references", () => {
  const parent = createParent();
  const state = createState(parent);
  state.styleSources.set("root-local", { type: "local", id: "root-local" });
  state.styleSources.set("existing-card", {
    type: "token",
    id: "existing-card",
    name: "Card",
  });
  state.styleSourceSelections.set(ROOT_INSTANCE_ID, {
    instanceId: ROOT_INSTANCE_ID,
    values: ["root-local"],
  });
  const existingKeyframe: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "base",
    property: "@keyframes fade",
    value: {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0 } },
        },
        {
          offset: 1,
          styles: { opacity: { type: "unit", unit: "number", value: 1 } },
        },
      ],
    },
  };
  const existingCardStyle: StyleDecl = {
    styleSourceId: "existing-card",
    breakpointId: "base",
    property: "animationName",
    value: { type: "keyword", value: "fade" },
  };
  state.styles.set(getStyleDeclKey(existingKeyframe), existingKeyframe);
  state.styles.set(getStyleDeclKey(existingCardStyle), existingCardStyle);

  const incomingFragment: WebstudioFragment = {
    children: [{ type: "id", value: "incoming-box" }],
    instances: [
      {
        type: "instance",
        id: "incoming-box",
        component: elementComponent,
        tag: "div",
        children: [],
      },
    ],
    props: [],
    assets: [],
    dataSources: [],
    resources: [],
    breakpoints: [{ id: "base", label: "Base" }],
    styleSources: [
      { type: "local", id: "incoming-root" },
      { type: "token", id: "incoming-card", name: "Card" },
    ],
    styleSourceSelections: [
      { instanceId: ROOT_INSTANCE_ID, values: ["incoming-root"] },
      { instanceId: "incoming-box", values: ["incoming-card"] },
    ],
    styles: [
      {
        styleSourceId: "incoming-root",
        breakpointId: "base",
        property: "@keyframes fade",
        value: {
          type: "keyframes",
          value: [
            {
              offset: 0,
              styles: { opacity: { type: "unit", unit: "number", value: 0.5 } },
            },
            {
              offset: 1,
              styles: { opacity: { type: "unit", unit: "number", value: 1 } },
            },
          ],
        },
      },
      {
        styleSourceId: "incoming-card",
        breakpointId: "base",
        property: "animationName",
        value: { type: "keyword", value: "fade" },
      },
    ],
  };

  // Before keepBoth rewrites incoming-card from fade -> fade-1, incoming-card
  // matches existing-card ("fade"). After rewrite, it conflicts and must
  // require conflictResolution.
  expect(() =>
    insertFragment(
      state,
      {
        parentInstanceId: parent.id,
        fragment: incomingFragment,
        rootStyleConflictResolution: "keepBoth",
      },
      { createId: createIdFactory(), projectId: "project-id" }
    )
  ).toThrow(/conflictResolution/);

  // Conversely, when existing-card already uses fade-1, keepBoth makes the
  // rewritten incoming token match existing-card with no conflict.
  const matchingState = createState(parent);
  matchingState.styleSources.set("root-local", {
    type: "local",
    id: "root-local",
  });
  matchingState.styleSources.set("existing-card", {
    type: "token",
    id: "existing-card",
    name: "Card",
  });
  matchingState.styleSourceSelections.set(ROOT_INSTANCE_ID, {
    instanceId: ROOT_INSTANCE_ID,
    values: ["root-local"],
  });
  matchingState.styles.set(getStyleDeclKey(existingKeyframe), existingKeyframe);
  const existingCardFade1: StyleDecl = {
    styleSourceId: "existing-card",
    breakpointId: "base",
    property: "animationName",
    value: { type: "keyword", value: "fade-1" },
  };
  matchingState.styles.set(
    getStyleDeclKey(existingCardFade1),
    existingCardFade1
  );

  expect(() =>
    insertFragment(
      matchingState,
      {
        parentInstanceId: parent.id,
        fragment: incomingFragment,
        rootStyleConflictResolution: "keepBoth",
      },
      { createId: createIdFactory(), projectId: "project-id" }
    )
  ).not.toThrow();
});

test("insertCollection requires rootStyleConflictResolution on conflicting :root @keyframes and honors ours/theirs/keepBoth", () => {
  const parent: Instance = {
    type: "instance",
    id: "body",
    component: "Body",
    children: [],
  };
  const makeKf = (fromOpacity: number) => ({
    type: "keyframes" as const,
    value: [
      {
        offset: 0,
        styles: {
          opacity: {
            type: "unit" as const,
            unit: "number" as const,
            value: fromOpacity,
          },
        },
      },
      {
        offset: 1,
        styles: {
          opacity: { type: "unit" as const, unit: "number" as const, value: 1 },
        },
      },
    ],
  });
  const makeState = () => {
    const existingKf: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes fade-in",
      value: makeKf(0.1),
    };
    const state = createState(parent);
    state.styleSources.set("root-local", { type: "local", id: "root-local" });
    state.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["root-local"],
    });
    state.styles.set(getStyleDeclKey(existingKf), existingKf);
    return state;
  };
  const itemFragment: WebstudioFragment = {
    children: [{ type: "id", value: "item" }],
    instances: [
      {
        type: "instance",
        id: "item",
        component: "ws:element",
        tag: "div",
        children: [],
      },
    ],
    props: [],
    dataSources: [],
    resources: [],
    breakpoints: [{ id: "base", label: "Base" }],
    styleSources: [
      { type: "local", id: "in-root" },
      { type: "local", id: "in-item" },
    ],
    styleSourceSelections: [
      { instanceId: ROOT_INSTANCE_ID, values: ["in-root"] },
      { instanceId: "item", values: ["in-item"] },
    ],
    styles: [
      {
        styleSourceId: "in-root",
        breakpointId: "base",
        property: "@keyframes fade-in",
        value: makeKf(0.5),
      },
      {
        styleSourceId: "in-item",
        breakpointId: "base",
        property: "animationName",
        value: { type: "unparsed", value: "fade-in" },
      },
    ],
    assets: [],
  };

  expect(() =>
    insertCollection(
      makeState(),
      {
        parentInstanceId: parent.id,
        data: { type: "json", value: [{ title: "A" }] },
        itemFragment,
      },
      { createId: createIdFactory(), projectId: "project-id" }
    )
  ).toThrow(/rootStyleConflictResolution/);

  const keepBothState = makeState();
  const keepBothMutation = insertCollection(
    keepBothState,
    {
      parentInstanceId: parent.id,
      data: { type: "json", value: [{ title: "A" }] },
      itemFragment,
      rootStyleConflictResolution: "keepBoth",
    },
    { createId: createIdFactory(), projectId: "project-id" }
  );
  const afterKeepBoth = applyBuilderPatchTransactions(keepBothState, [
    { id: "col-keep-both", payload: keepBothMutation.payload },
  ]).state;
  expect(
    afterKeepBoth.styles?.get("root-local:base:@keyframes fade-in:")?.value
  ).toEqual(makeKf(0.1));
  expect(
    afterKeepBoth.styles?.get("root-local:base:@keyframes fade-in-1:")?.value
  ).toEqual(makeKf(0.5));

  const oursState = makeState();
  const oursMutation = insertCollection(
    oursState,
    {
      parentInstanceId: parent.id,
      data: { type: "json", value: [{ title: "A" }] },
      itemFragment,
      rootStyleConflictResolution: "ours",
    },
    { createId: createIdFactory(), projectId: "project-id" }
  );
  const afterOurs = applyBuilderPatchTransactions(oursState, [
    { id: "col-ours", payload: oursMutation.payload },
  ]).state;
  expect(
    afterOurs.styles?.get("root-local:base:@keyframes fade-in:")?.value
  ).toEqual(makeKf(0.1));
  expect(afterOurs.styles?.has("root-local:base:@keyframes fade-in-1:")).toBe(
    false
  );

  const theirsState = makeState();
  const theirsMutation = insertCollection(
    theirsState,
    {
      parentInstanceId: parent.id,
      data: { type: "json", value: [{ title: "A" }] },
      itemFragment,
      rootStyleConflictResolution: "theirs",
    },
    { createId: createIdFactory(), projectId: "project-id" }
  );
  const afterTheirs = applyBuilderPatchTransactions(theirsState, [
    { id: "col-theirs", payload: theirsMutation.payload },
  ]).state;
  expect(
    afterTheirs.styles?.get("root-local:base:@keyframes fade-in:")?.value
  ).toEqual(makeKf(0.5));
});

test("insertHtml parses pasted HTML with <style> @keyframes and @media breakpoints and enforces rootStyleConflictResolution", () => {
  const parent: Instance = {
    type: "instance",
    id: "body",
    component: "Body",
    children: [],
  };
  const makeState = () => ({
    pages: createPages(parent.id),
    instances: new Map([[parent.id, parent]]),
    props: new Map(),
    dataSources: new Map(),
    resources: new Map(),
    breakpoints: new Map<
      string,
      { id: string; label: string; maxWidth?: number }
    >([
      ["base", { id: "base", label: "Base" }],
      ["mobile", { id: "mobile", label: "Mobile", maxWidth: 767 }],
    ]),
    styleSources: new Map([
      ["root-local", { type: "local" as const, id: "root-local" }],
    ]),
    styleSourceSelections: new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
      ],
    ]),
    styles: new Map<string, StyleDecl>([
      [
        "root-local:base:@keyframes pop:",
        {
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes pop",
          value: {
            type: "keyframes",
            value: [
              {
                offset: 0,
                styles: {
                  opacity: { type: "unit", unit: "number", value: 0.2 },
                },
              },
              {
                offset: 1,
                styles: { opacity: { type: "unit", unit: "number", value: 1 } },
              },
            ],
          },
        },
      ],
    ]),
    assets: new Map(),
  });
  const html = `
    <style>
      @keyframes pop {
        from { opacity: 0; }
        to { opacity: 1; }
      }
      @media (max-width: 767px) {
        @keyframes pop {
          from { opacity: 0.5; }
          to { opacity: 1; }
        }
      }
      .card { animation: pop 300ms ease-out; }
    </style>
    <div class="card">Hello</div>
  `;

  // Omitting rootStyleConflictResolution throws CONFLICT
  expect(() =>
    insertHtml(
      makeState(),
      { parentInstanceId: parent.id, html },
      { createId: createIdFactory(), projectId: "project-id" }
    )
  ).toThrow(/rootStyleConflictResolution/);

  // keepBoth preserves existing pop and renames incoming pop -> pop-1 across base & mobile
  const keepBothState = makeState();
  const keepBothMutation = insertHtml(
    keepBothState,
    {
      parentInstanceId: parent.id,
      html,
      rootStyleConflictResolution: "keepBoth",
    },
    { createId: createIdFactory(), projectId: "project-id" }
  );
  const afterKeepBoth = applyBuilderPatchTransactions(keepBothState, [
    { id: "html-keep-both", payload: keepBothMutation.payload },
  ]).state;
  expect(
    afterKeepBoth.styles?.get("root-local:base:@keyframes pop:")?.value
  ).toEqual(makeState().styles.get("root-local:base:@keyframes pop:")?.value);
  expect(
    afterKeepBoth.styles?.get("root-local:base:@keyframes pop-1:")?.value.type
  ).toBe("keyframes");
  expect(
    afterKeepBoth.styles?.get("root-local:mobile:@keyframes pop-1:")?.value.type
  ).toBe("keyframes");
  const cardAnimNames = Array.from(afterKeepBoth.styles?.values() ?? [])
    .filter((decl) => decl.property === "animationName")
    .flatMap((decl) =>
      Array.from(collectAnimationNamesInStyleValue(decl.property, decl.value))
    );
  expect(cardAnimNames).toEqual(["pop-1"]);

  // theirs replaces existing pop across breakpoints
  const theirsState = makeState();
  const theirsMutation = insertHtml(
    theirsState,
    {
      parentInstanceId: parent.id,
      html,
      rootStyleConflictResolution: "theirs",
    },
    { createId: createIdFactory(), projectId: "project-id" }
  );
  const afterTheirs = applyBuilderPatchTransactions(theirsState, [
    { id: "html-theirs", payload: theirsMutation.payload },
  ]).state;
  expect(
    afterTheirs.styles?.get("root-local:base:@keyframes pop:")?.value
  ).toMatchObject({
    type: "keyframes",
    value: [{ offset: 0, styles: { opacity: { value: 0 } } }, { offset: 1 }],
  });
  expect(
    afterTheirs.styles?.get("root-local:mobile:@keyframes pop:")?.value.type
  ).toBe("keyframes");

  // ours preserves existing pop across breakpoints without adding incoming mobile variant
  const oursState = makeState();
  const oursMutation = insertHtml(
    oursState,
    {
      parentInstanceId: parent.id,
      html,
      rootStyleConflictResolution: "ours",
    },
    { createId: createIdFactory(), projectId: "project-id" }
  );
  const afterOurs = applyBuilderPatchTransactions(oursState, [
    { id: "html-ours", payload: oursMutation.payload },
  ]).state;
  expect(
    afterOurs.styles?.get("root-local:base:@keyframes pop:")?.value
  ).toEqual(makeState().styles.get("root-local:base:@keyframes pop:")?.value);
  expect(afterOurs.styles?.has("root-local:mobile:@keyframes pop:")).toBe(
    false
  );
  expect(afterOurs.styles?.has("root-local:base:@keyframes pop-1:")).toBe(
    false
  );

  // Empty, whitespace, or plain-text-only HTML throws BAD_REQUEST
  for (const emptyHtml of ["   ", "plain text only"]) {
    expect(() =>
      insertHtml(
        makeState(),
        { parentInstanceId: parent.id, html: emptyHtml },
        { createId: createIdFactory(), projectId: "project-id" }
      )
    ).toThrow(/did not produce any Webstudio elements or styles/);
  }

  // Invalid parentInstanceId throws NOT_FOUND on both element and style-only HTML
  expect(() =>
    insertHtml(
      makeState(),
      { parentInstanceId: "missing-parent", html: "<div>Hello</div>" },
      { createId: createIdFactory(), projectId: "project-id" }
    )
  ).toThrow(/Instance not found/);
  expect(() =>
    insertHtml(
      makeState(),
      {
        parentInstanceId: "missing-parent",
        html: "<style>@keyframes fresh { from { opacity: 0; } to { opacity: 1; } }</style>",
      },
      { createId: createIdFactory(), projectId: "project-id" }
    )
  ).toThrow(/Instance not found/);

  // Missing parentInstanceId when HTML produces element children throws BAD_REQUEST
  expect(() =>
    insertHtml(
      makeState(),
      { html: "<div>Hello</div>" },
      { createId: createIdFactory(), projectId: "project-id" }
    )
  ).toThrow(/Parent instance is required/);

  // Unmatched nested selectors are returned in result.skippedSelectors
  const skippedMutation = insertHtml(
    makeState(),
    {
      parentInstanceId: parent.id,
      html: '<style>.parent > .child { color: red; }</style><div class="other">Hi</div>',
    },
    { createId: createIdFactory(), projectId: "project-id" }
  );
  expect(skippedMutation.result.skippedSelectors).toEqual([".parent > .child"]);
});

test("insertFragment preserves exact payload order, token-only omissions, styles-only sync removals, parent append, and Slot upsert", () => {
  const makeFadeKeyframe = (
    styleSourceId: string,
    breakpointId: string,
    startOpacity: number
  ): StyleDecl => ({
    styleSourceId,
    breakpointId,
    property: "@keyframes fade",
    value: {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: {
            opacity: { type: "unit", unit: "number", value: startOpacity },
          },
        },
        {
          offset: 1,
          styles: { opacity: { type: "unit", unit: "number", value: 1 } },
        },
      ],
    },
  });
  const makeAsset = (id: string, name: string) => ({
    id,
    name,
    projectId: "other-project",
    size: 10,
    type: "image" as const,
    format: "png",
    meta: { width: 10, height: 10 },
    createdAt: "2025-01-01T00:00:00.000Z",
  });

  const existingFadeBase = makeFadeKeyframe("root-local", "base", 0.1);
  const existingFadeMobile = makeFadeKeyframe("root-local", "mobile", 0.2);
  const incomingFadeBase = makeFadeKeyframe("in-root", "base", 0);

  const makeBaseState = (root: Instance, extraInstances: Instance[] = []) => {
    const state = createState(root);
    for (const instance of extraInstances) {
      state.instances.set(instance.id, instance);
    }
    state.breakpoints.set("mobile", {
      id: "mobile",
      label: "Mobile",
      maxWidth: 767,
    });
    state.styleSources.set("root-local", { type: "local", id: "root-local" });
    state.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["root-local"],
    });
    state.styles.set(getStyleDeclKey(existingFadeBase), existingFadeBase);
    state.styles.set(getStyleDeclKey(existingFadeMobile), existingFadeMobile);
    return state;
  };

  // 1) Token-only insert omits dataSources/resources/instances/props even when fragment includes them,
  //    emits removals only on styles (strictly before replace/add), and upserts styleSourceSelections.
  const tokenState = makeBaseState(createParent());
  const tokenFragment: WebstudioFragment = {
    ...createEmptyWebstudioFragment(),
    breakpoints: [
      { id: "base", label: "Base" },
      { id: "desktop", label: "Desktop", minWidth: 1280 },
    ],
    assets: [makeAsset("asset-1", "hero.png")],
    dataSources: [
      {
        id: "root-ds",
        scopeInstanceId: ROOT_INSTANCE_ID,
        type: "variable",
        name: "globalVar",
        value: { type: "string", value: "v" },
      },
    ],
    resources: [
      {
        id: "root-res",
        name: "api",
        url: '"https://example.com"',
        method: "get",
        headers: [],
      },
    ],
    props: [
      {
        id: "root-prop",
        instanceId: ROOT_INSTANCE_ID,
        name: "data-root",
        type: "string",
        value: "ignored",
      },
    ],
    styleSources: [
      { type: "local", id: "in-root" },
      { type: "token", id: "tok", name: "Card" },
    ],
    styleSourceSelections: [
      { instanceId: ROOT_INSTANCE_ID, values: ["in-root", "tok"] },
    ],
    styles: [
      incomingFadeBase,
      {
        styleSourceId: "tok",
        breakpointId: "base",
        property: "color",
        value: { type: "keyword", value: "blue" },
      },
    ],
  };
  const contentOnly = insertFragment(
    tokenState,
    { contentMode: true, fragment: tokenFragment },
    { createId: createIdFactory(), projectId: "project-id" }
  );
  expect(contentOnly.payload).toEqual([]);
  expect(contentOnly.noop).toBe(true);
  const tokenMutation = insertFragment(
    tokenState,
    { fragment: tokenFragment, rootStyleConflictResolution: "theirs" },
    { createId: createIdFactory(), projectId: "project-id" }
  );
  expect(tokenMutation.payload.map((change) => change.namespace)).toEqual([
    "assets",
    "breakpoints",
    "styleSources",
    "styleSourceSelections",
    "styles",
  ]);
  for (const change of tokenMutation.payload) {
    if (change.namespace !== "styles") {
      expect(change.patches.some((patch) => patch.op === "remove")).toBe(false);
    }
  }
  const tokenStylePatches =
    tokenMutation.payload.find((c) => c.namespace === "styles")?.patches ?? [];
  expect(tokenStylePatches.map((patch) => patch.op)).toEqual([
    "remove",
    "add",
    "replace",
  ]);
  expect(tokenStylePatches[0]).toEqual({
    op: "remove",
    path: [getStyleDeclKey(existingFadeMobile)],
  });
  expect(
    tokenMutation.payload
      .find((c) => c.namespace === "styleSourceSelections")
      ?.patches.map((patch) => [patch.op, patch.path])
  ).toEqual([["replace", [ROOT_INSTANCE_ID]]]);

  // 2) Parent append emits exact full 9-namespace order, upserts styleSourceSelections (replace + add),
  //    and skips parent record replacement (handles children separately).
  const existingChild: Instance = {
    type: "instance",
    id: "existing-child",
    component: "Box",
    children: [],
  };
  const parentWithChild: Instance = {
    type: "instance",
    id: "parent",
    component: "Body",
    children: [{ type: "id", value: existingChild.id }],
  };
  const appendState = makeBaseState(parentWithChild, [existingChild]);
  const appendMutation = insertFragment(
    appendState,
    {
      parentInstanceId: parentWithChild.id,
      fragment: {
        children: [{ type: "id", value: "box-1" }],
        instances: [
          {
            type: "instance",
            id: "box-1",
            component: elementComponent,
            tag: "div",
            children: [],
          },
        ],
        props: [
          {
            id: "p-1",
            instanceId: "box-1",
            name: "title",
            type: "string",
            value: "hello",
          },
        ],
        dataSources: [
          {
            id: "ds-1",
            scopeInstanceId: "box-1",
            type: "resource",
            name: "resData",
            resourceId: "res-1",
          },
        ],
        resources: [
          {
            id: "res-1",
            name: "api",
            url: '"https://example.com"',
            method: "get",
            headers: [],
          },
        ],
        assets: [makeAsset("asset-2", "pic.png")],
        breakpoints: [
          { id: "base", label: "Base" },
          { id: "desktop", label: "Desktop", minWidth: 1280 },
        ],
        styleSources: [
          { type: "local", id: "in-root" },
          { type: "token", id: "tok-append", name: "RootToken" },
          { type: "local", id: "box-local" },
        ],
        styleSourceSelections: [
          { instanceId: ROOT_INSTANCE_ID, values: ["in-root", "tok-append"] },
          { instanceId: "box-1", values: ["box-local"] },
        ],
        styles: [
          incomingFadeBase,
          {
            styleSourceId: "box-local",
            breakpointId: "base",
            property: "color",
            value: { type: "keyword", value: "green" },
          },
        ],
      },
      rootStyleConflictResolution: "theirs",
    },
    { createId: createIdFactory(), projectId: "project-id" }
  );
  expect(appendMutation.payload.map((change) => change.namespace)).toEqual([
    "assets",
    "breakpoints",
    "dataSources",
    "resources",
    "styleSources",
    "styleSourceSelections",
    "styles",
    "instances",
    "props",
  ]);
  for (const change of appendMutation.payload) {
    if (change.namespace !== "styles") {
      expect(change.patches.some((patch) => patch.op === "remove")).toBe(false);
    }
  }
  expect(
    appendMutation.payload
      .find((c) => c.namespace === "styleSourceSelections")
      ?.patches.map((patch) => [patch.op, patch.path])
  ).toEqual([
    ["replace", [ROOT_INSTANCE_ID]],
    ["add", [appendMutation.result.rootInstanceIds[0]]],
  ]);
  const appendInstancePatches =
    appendMutation.payload.find((c) => c.namespace === "instances")?.patches ??
    [];
  expect(appendInstancePatches).toEqual([
    {
      op: "add",
      path: [appendMutation.result.rootInstanceIds[0]],
      value: {
        type: "instance",
        id: appendMutation.result.rootInstanceIds[0],
        component: elementComponent,
        tag: "div",
        children: [],
      },
    },
    {
      op: "add",
      path: [parentWithChild.id, "children", 1],
      value: { type: "id", value: appendMutation.result.rootInstanceIds[0] },
    },
  ]);

  // 3) Slot path upserts instances (adds new Fragment + inserted child, replaces updated Slot,
  //    skips unchanged body/box, and compacts out unchanged namespaces).
  const slotState = makeBaseState(
    {
      type: "instance",
      id: "body",
      component: "Body",
      children: [{ type: "id", value: "slot1" }],
    },
    [
      {
        type: "instance",
        id: "slot1",
        component: "Slot",
        children: [{ type: "id", value: "existing-box" }],
      },
      {
        type: "instance",
        id: "existing-box",
        component: "Box",
        children: [],
      },
    ]
  );
  const slotMutation = insertFragment(
    slotState,
    {
      parentInstanceId: "slot1",
      fragment: {
        ...createEmptyWebstudioFragment(),
        children: [{ type: "id", value: "item" }],
        instances: [
          {
            type: "instance",
            id: "item",
            component: elementComponent,
            tag: "span",
            children: [],
          },
        ],
        props: [
          {
            id: "p-slot",
            instanceId: "item",
            name: "title",
            type: "string",
            value: "in-slot",
          },
        ],
      },
    },
    { createId: createIdFactory(), projectId: "project-id" }
  );
  expect(slotMutation.payload.map((change) => change.namespace)).toEqual([
    "instances",
    "props",
  ]);
  expect(
    slotMutation.payload
      .find((c) => c.namespace === "instances")
      ?.patches.map((patch) => [patch.op, patch.path])
  ).toEqual([
    ["replace", ["slot1"]],
    ["add", [slotMutation.result.parentInstanceId]],
    ["add", [slotMutation.result.rootInstanceIds[0]]],
  ]);
});

test("generated ID conflicts preserve preflight deep-equal rejection, ROOT_INSTANCE_ID exclusion, stage precedence, and redaction", () => {
  // 1) Preflight rejects even a deep-equal existing instance, takes precedence over later record conflicts, and redacts IDs
  const parent = createParent();
  const state = createState(parent);
  state.instances.set("generated-0", {
    type: "instance",
    id: "generated-0",
    component: elementComponent,
    tag: "div",
    children: [],
  });
  state.props.set("generated-1", {
    id: "generated-1",
    instanceId: parent.id,
    name: "title",
    type: "string",
    value: "different-existing",
  });
  const fragment: WebstudioFragment = {
    ...createEmptyWebstudioFragment(),
    children: [{ type: "id", value: "box" }],
    instances: [
      {
        type: "instance",
        id: "box",
        component: elementComponent,
        tag: "div",
        children: [],
      },
    ],
    props: [
      {
        id: "p1",
        instanceId: "box",
        name: "title",
        type: "string",
        value: "incoming",
      },
    ],
  };

  try {
    insertFragment(
      state,
      { parentInstanceId: parent.id, fragment },
      { createId: createIdFactory(), projectId: "project-id" }
    );
    throw new Error("Expected preflight instance conflict");
  } catch (error) {
    expect(error).toMatchObject({
      code: "CONFLICT",
      message: "Generated record ID already exists in instances.",
      issues: [
        {
          code: "generated_id_conflict",
          path: [],
          message:
            "Generated record ID conflicts with an existing instances record.",
          constraint: "unique_generated_id:instances",
          detail: "stage:fragment-instance-insertion",
        },
      ],
    });
    expect(JSON.stringify(error)).not.toContain("generated-0");
    expect(JSON.stringify(error)).not.toContain("generated-1");
  }

  // 2) ROOT_INSTANCE_ID in state.instances is excluded from preflight conflict
  const rootParent = createParent();
  const rootState = createState(rootParent);
  rootState.instances.set(ROOT_INSTANCE_ID, {
    type: "instance",
    id: ROOT_INSTANCE_ID,
    component: "Body",
    children: [],
  });
  expect(() =>
    insertFragment(
      rootState,
      { parentInstanceId: rootParent.id, fragment },
      { createId: createIdFactory(), projectId: "project-id" }
    )
  ).not.toThrow();

  // 3) Record-stage conflict in add mode rejects a changed colliding record and redacts its ID,
  //    while a colliding deep-equal existing record is skipped without error.
  const recordConflictState = createState(createParent());
  recordConflictState.styleSources.set("secret-source-id", {
    type: "token",
    id: "secret-source-id",
    name: "A",
  });
  try {
    insertFragment(
      recordConflictState,
      {
        fragment: {
          ...createEmptyWebstudioFragment(),
          styleSources: [{ type: "token", id: "incoming-tok", name: "B" }],
        },
      },
      { createId: () => "secret-source-id", projectId: "project-id" }
    );
    throw new Error("Expected record-stage conflict");
  } catch (error) {
    expect(error).toMatchObject({
      code: "CONFLICT",
      message: "Generated record ID already exists in styleSources.",
      issues: [
        {
          code: "generated_id_conflict",
          path: [],
          message:
            "Generated record ID conflicts with an existing styleSources record.",
          constraint: "unique_generated_id:styleSources",
          detail: "stage:fragment-record-insertion",
        },
      ],
    });
    expect(JSON.stringify(error)).not.toContain("secret-source-id");
  }

  const deepEqualState = createState(createParent());
  deepEqualState.styleSources.set("equal-source-id", {
    type: "local",
    id: "equal-source-id",
  });
  const deepEqualMutation = insertFragment(
    deepEqualState,
    {
      fragment: {
        ...createEmptyWebstudioFragment(),
        styleSources: [{ type: "local", id: "in-root" }],
        styleSourceSelections: [
          { instanceId: ROOT_INSTANCE_ID, values: ["in-root"] },
        ],
      },
    },
    { createId: () => "equal-source-id", projectId: "project-id" }
  );
  expect(deepEqualMutation.payload.map((change) => change.namespace)).toEqual([
    "styleSourceSelections",
  ]);
});

test("fragment insertion allows a player in the target Group and rejects links across Slots", async () => {
  const parent = {
    ...createParent(),
    component: "@webstudio-is/sdk-components-animation:AnimateChildren",
  };
  const state = createState(parent);
  const insert = async (jsx: string) =>
    insertFragment(
      state,
      {
        parentInstanceId: parent.id,
        fragment: await parseWebstudioJsxFragment(jsx),
      },
      { createId: createIdFactory() }
    );
  const valid = await insert('<div><Lottie group="parent" /></div>');
  expect(getAddedValues<Prop>(valid, "props")).toContainEqual(
    expect.objectContaining({ name: "group", value: parent.id })
  );
  await expect(
    insert('<Slot><Lottie group="parent" /></Slot>')
  ).rejects.toThrow(
    "Choose an Animation Group above the player without crossing a Slot."
  );
});

test.each([
  ["parent", "Intro"],
  ["nearest", ""],
])(
  "fragment players keep their default selection after reordering %s",
  async (group, first) => {
    const parent = {
      ...createParent(),
      component: "@webstudio-is/sdk-components-animation:AnimateChildren",
    };
    const state = createState(parent);
    const action = (names: string[]) => ({
      type: "view" as const,
      animations: names.map((name) => ({ name, timing: {}, keyframes: [] })),
    });
    state.props.set("action", {
      type: "animationAction",
      name: "action",
      id: "action",
      instanceId: parent.id,
      value: action([first, "Outro"]),
    });
    const createId = createIdFactory();
    const inserted = insertFragment(
      state,
      {
        parentInstanceId: parent.id,
        fragment: await parseWebstudioJsxFragment(
          `<div><Lottie group="${group}" /><Video group="${group}" animation="Outro" /></div>`
        ),
      },
      { createId }
    );
    const next = applyBuilderPatchTransactions(state, [
      { id: "insert", payload: inserted.payload },
    ]).state;
    const selected = first || "1";
    expect(next.props?.get("action")?.value).toEqual(
      action([selected, "Outro"])
    );
    expect(state.props.get("action")?.value).toEqual(action([first, "Outro"]));
    const reorder = updateProps(
      next,
      {
        updates: [
          {
            type: "animationAction",
            name: "action",
            instanceId: parent.id,
            value: action(["Outro", selected]),
          },
        ],
      },
      { createId }
    );
    const final = applyBuilderPatchTransactions(next, [
      { id: "reorder", payload: reorder.payload },
    ]).state;
    expect(
      [...final.props!.values()]
        .filter((prop) => prop.name === "animation")
        .map((prop) => [
          final.instances!.get(prop.instanceId)?.component,
          prop.value,
        ])
        .sort()
    ).toEqual([
      ["Lottie", selected],
      ["Video", "Outro"],
    ]);
  }
);

test("names the selected entry when its Group and players arrive in the same fragment", async () => {
  const parent = createParent();
  const state = createState(parent);
  const fragment =
    await parseWebstudioJsxFragment(`<AnimateChildren action={{type:"view",animations:[{timing:{},keyframes:[]},{name:"Outro",timing:{},keyframes:[]}]}}>
 <div><Lottie group="nearest"/><Video group="nearest" animation="Outro"/></div>
 </AnimateChildren>`);
  const inserted = insertFragment(
    state,
    { parentInstanceId: parent.id, fragment },
    { createId: createIdFactory() }
  );
  const next = applyBuilderPatchTransactions(state, [
    { id: "insert", payload: inserted.payload },
  ]).state;
  const props = [...next.props!.values()];
  const action = props.find((prop) => prop.type === "animationAction");
  expect(
    action?.type === "animationAction" &&
      action.value.animations.map((entry) => entry.name)
  ).toEqual(["1", "Outro"]);
  expect(
    props
      .filter((prop) => prop.name === "animation")
      .map((prop) => [
        next.instances!.get(prop.instanceId)?.component,
        prop.value,
      ])
      .sort()
  ).toEqual([
    ["Lottie", "1"],
    ["Video", "Outro"],
  ]);
  const source = fragment.props.find((prop) => prop.type === "animationAction");
  expect(
    source?.type === "animationAction" && source.value.animations[0].name
  ).toBeUndefined();
});
