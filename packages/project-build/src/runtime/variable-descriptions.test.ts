import { expect, test } from "vitest";
import {
  animationVariableId,
  collectionComponent,
  coreMetas,
  createDefaultStructuredAssetQueryResourceConfiguration,
  createStructuredAssetQueryResourceBody,
  getHomePage,
  systemParameter,
  type DataSource,
  type Prop,
  type Resource,
} from "@webstudio-is/sdk";
import { createDefaultPages } from "@webstudio-is/project-build";
import { getVariableDescription } from "./variable-descriptions";

test("built-in descriptions follow system IDs, including renamed page parameters", () => {
  const pages = createDefaultPages({ rootInstanceId: "body" });
  const variable = {
    ...systemParameter,
    id: "page-system",
    scopeInstanceId: "body",
  };
  const root = getVariableDescription({ variable: systemParameter });
  expect(root).toBeTruthy();
  expect(getVariableDescription({ variable, pages })).toBeUndefined();
  getHomePage(pages).systemDataSourceId = variable.id;
  expect(
    getVariableDescription({ variable: { ...variable, name: "url" }, pages })
  ).toBe(root);
  for (const field of ["origin", "pathname", "params", "search"]) {
    const description = getVariableDescription({
      variable,
      pages,
      segments: [field],
    });
    expect(description).toBeTruthy();
    expect(root).toContain(description);
  }
});

test("built-in descriptions distinguish group, named animation and timing properties", () => {
  const variable: DataSource = {
    id: animationVariableId("group"),
    name: "hero",
    type: "parameter",
    scopeInstanceId: "group",
  };
  const action: Prop = {
    id: "action",
    name: "action",
    instanceId: "group",
    type: "animationAction",
    value: {
      type: "view",
      animations: [
        { name: "Fade", description: "Intro", keyframes: [], timing: {} },
        { name: "Zoom", keyframes: [], timing: {} },
      ],
    },
  };
  const props = new Map([[action.id, action]]);
  const describe = (...segments: string[]) =>
    getVariableDescription({ variable, props, segments });
  expect(describe("Fade")).toBe("Intro");
  expect(describe("Zoom")).toBeTruthy();
  for (const field of [
    "progress",
    "currentIteration",
    "overallProgress",
    "playState",
  ]) {
    const description = describe("Fade", field);
    expect(description).toBeTruthy();
    expect(describe()).toContain(description);
    expect(describe("Zoom")).toContain(description);
  }
  expect(describe("Fade", "constructor")).toBeUndefined();
});

test.each([
  ["browserInfo", ["pageUrl"]],
  ["formProgress", ["files", 1, "size"]],
  ["results", [0, "body"]],
  ["errors", [2, "message"]],
] as const)(
  "built-in descriptions distinguish %s fields from their parent",
  (name, segments) => {
    const variable: DataSource = {
      id: name,
      name,
      scopeInstanceId: "form",
      ...(name === "browserInfo"
        ? { type: "parameter" }
        : { type: "variable", value: { type: "json", value: [] } }),
    };
    const instances = new Map([
      [
        "form",
        {
          id: "form",
          component: "ResourceForm",
          type: "instance" as const,
          children: [],
        },
      ],
    ]);
    const field = getVariableDescription({ variable, instances, segments });
    expect(field).toBeTruthy();
    expect(field).not.toBe(getVariableDescription({ variable, instances }));
  }
);

test.each([
  ["current-date", ["timestamp"], undefined],
  ["sitemap.xml", [0, "path"], undefined],
  ["assets", ["meta", "totalCount"], "many"],
  ["assets", ["data", "asset-id", "content", "range", "length"], "many"],
  ["assets", ["data", "metadataError", "line"], "one"],
] as const)(
  "built-in descriptions follow %s resource output paths",
  (url, segments, result) => {
    const variable: DataSource = {
      id: "posts",
      name: "posts",
      type: "resource",
      resourceId: "resource",
      description: "Custom",
    };
    const resource: Resource = {
      id: "resource",
      name: "posts",
      control: "system",
      method: url === "assets" ? "post" : "get",
      url: JSON.stringify("/$resources/" + url),
      headers: [],
      body:
        url === "assets"
          ? createStructuredAssetQueryResourceBody({
              ...createDefaultStructuredAssetQueryResourceConfiguration(),
              result,
            })
          : undefined,
    };
    const resources = new Map([[resource.id, resource]]);
    const field = getVariableDescription({ variable, resources, segments });
    expect(field).toBeTruthy();
    expect(field).not.toBe("Custom");
    expect(getVariableDescription({ variable, resources })).toBe("Custom");
  }
);

test("renaming a Content Block parameter keeps its built-in description", () => {
  const variable: DataSource = {
    id: "doc",
    name: "article",
    type: "parameter",
    scopeInstanceId: "block",
  };
  const prop: Prop = {
    id: "document",
    name: "document",
    type: "parameter",
    value: variable.id,
    instanceId: "block",
  };
  const props = new Map([[prop.id, prop]]);
  const instances = new Map([
    [
      "block",
      {
        id: "block",
        component: "ws:block",
        type: "instance" as const,
        children: [],
      },
    ],
  ]);
  const root = getVariableDescription({ variable, props, instances });
  expect(root).toBeTruthy();
  const frontmatter = getVariableDescription({
    variable,
    props,
    instances,
    segments: ["frontmatter"],
  });
  expect(frontmatter).toBeTruthy();
  expect(frontmatter).not.toBe(root);
  expect(
    getVariableDescription({
      variable: { ...variable, id: "unrelated", name: "document" },
      props,
      instances,
      segments: ["frontmatter"],
    })
  ).toBeUndefined();
});

test.each(["item", "itemKey"])(
  "renamed Collection %s uses the matching prop description",
  (name) => {
    const variable: DataSource = {
      id: "param",
      name: "renamed",
      type: "parameter",
      scopeInstanceId: "list",
    };
    const prop: Prop = {
      id: "prop",
      name,
      type: "parameter",
      value: variable.id,
      instanceId: "list",
    };
    const props = new Map([[prop.id, prop]]);
    const instances = new Map([
      [
        "list",
        {
          id: "list",
          component: collectionComponent,
          type: "instance" as const,
          children: [],
        },
      ],
    ]);
    expect(getVariableDescription({ variable, props, instances })).toBe(
      coreMetas[collectionComponent].props?.[name].description
    );
  }
);
