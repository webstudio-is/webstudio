import { expect, test } from "vitest";
import { pageTransferItemInput, parsePageTransferData } from "./page-transfer";

const fragment = {
  children: [],
  instances: [],
  assets: [],
  dataSources: [],
  resources: [],
  props: [],
  breakpoints: [],
  styleSourceSelections: [],
  styleSources: [],
  styles: [],
};

const pageTransferItem = {
  type: "page" as const,
  page: {
    id: "page",
    name: "Page",
    path: "/page",
    title: `"Page"`,
    meta: {},
    rootInstanceId: "body",
  },
  rootFragment: fragment,
  bodyFragment: fragment,
};

test("validates page transfer data", () => {
  const valid = parsePageTransferData(
    JSON.stringify({
      "@webstudio/page/v0.1": {
        type: "page",
        page: {
          id: "page",
          name: "Page",
          path: "/page",
          title: `"Page"`,
          meta: {},
          rootInstanceId: "body",
        },
        rootFragment: fragment,
        bodyFragment: fragment,
      },
    })
  );

  expect(valid).toMatchObject({
    owned: true,
    valid: true,
    data: { type: "page" },
  });

  expect(
    parsePageTransferData(`{  "@webstudio/page/v0.1":{"type":"page"`)
  ).toEqual({ owned: true, valid: false });

  expect(parsePageTransferData("plain text")).toEqual({
    owned: false,
    valid: false,
  });
});

test("accepts optional source Asset metadata", () => {
  const result = parsePageTransferData(
    JSON.stringify({
      "@webstudio/page/v0.1": {
        ...pageTransferItem,
        sourceOrigin: "https://source.example.com",
        assetPaths: { image: "media/hero.png" },
      },
    })
  );

  expect(result).toMatchObject({
    owned: true,
    valid: true,
    data: {
      type: "page",
      sourceOrigin: "https://source.example.com",
      assetPaths: { image: "media/hero.png" },
    },
  });
});

test("keeps clipboard source metadata out of the runtime input", () => {
  expect(
    pageTransferItemInput.parse({
      ...pageTransferItem,
      sourceOrigin: "https://source.example.com",
    })
  ).toEqual(pageTransferItem);
});

test("rejects ambiguous Form in a nested folder page before paste", () => {
  const bodyFragment = {
    ...fragment,
    instances: [
      { type: "instance", id: "form", component: "Form", children: [] },
    ],
  };
  const folder = {
    type: "folder",
    folder: { id: "folder", name: "Folder", slug: "folder", children: [] },
    children: [
      {
        type: "folder",
        folder: { id: "nested", name: "Nested", slug: "nested", children: [] },
        children: [{ ...pageTransferItem, bodyFragment }],
      },
    ],
  };
  expect(
    parsePageTransferData(JSON.stringify({ "@webstudio/page/v0.1": folder }))
  ).toMatchObject({
    owned: true,
    valid: false,
    error: expect.stringMatching(/Copy it again/),
  });
});

test.each(["ResourceForm", "WebhookForm", "NativeForm"])(
  "accepts unambiguous %s page clipboard data",
  (component) => {
    expect(
      parsePageTransferData(
        JSON.stringify({
          "@webstudio/page/v0.1": {
            ...pageTransferItem,
            bodyFragment: {
              ...fragment,
              instances: [
                { type: "instance", id: "form", component, children: [] },
              ],
            },
          },
        })
      )
    ).toMatchObject({ owned: true, valid: true });
  }
);

test("parses sourceRevision with or without version and carries hasRenderedScope", () => {
  expect(
    parsePageTransferData(
      JSON.stringify({
        "@webstudio/page/v0.1": {
          ...pageTransferItem,
          hasRenderedScope: true,
          sourceRevision: { buildId: "build-1", version: 3 },
        },
      })
    )
  ).toMatchObject({
    owned: true,
    valid: true,
    data: {
      hasRenderedScope: true,
      sourceRevision: { buildId: "build-1", version: 3 },
    },
  });

  expect(
    parsePageTransferData(
      JSON.stringify({
        "@webstudio/page/v0.1": {
          ...pageTransferItem,
          hasRenderedScope: false,
          sourceRevision: { buildId: "build-1" },
        },
      })
    )
  ).toMatchObject({
    owned: true,
    valid: true,
    data: {
      hasRenderedScope: false,
      sourceRevision: { buildId: "build-1" },
    },
  });
});

test("enforces root-only keyframes in page transfer schemas including shared root/non-root styleSourceId", () => {
  const kfValue = {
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

  // Exclusive :root local keyframes are accepted
  expect(
    pageTransferItemInput.safeParse({
      ...pageTransferItem,
      rootFragment: {
        ...fragment,
        breakpoints: [{ id: "base", label: "Base" }],
        styleSources: [{ type: "local", id: "root-local" }],
        styleSourceSelections: [
          { instanceId: ":root", values: ["root-local"] },
        ],
        styles: [
          {
            styleSourceId: "root-local",
            breakpointId: "base",
            property: "@keyframes fadeIn",
            value: kfValue,
          },
        ],
      },
    }).success
  ).toBe(true);

  // Non-root keyframes in bodyFragment are rejected
  expect(
    pageTransferItemInput.safeParse({
      ...pageTransferItem,
      bodyFragment: {
        ...fragment,
        breakpoints: [{ id: "base", label: "Base" }],
        styleSources: [{ type: "local", id: "box-local" }],
        styleSourceSelections: [{ instanceId: "box", values: ["box-local"] }],
        styles: [
          {
            styleSourceId: "box-local",
            breakpointId: "base",
            property: "@keyframes fadeIn",
            value: kfValue,
          },
        ],
      },
    }).success
  ).toBe(false);

  // Shared styleSourceId between :root and a non-root instance is rejected
  const sharedBodyFragment = {
    ...fragment,
    breakpoints: [{ id: "base", label: "Base" }],
    styleSources: [{ type: "local", id: "shared-local" }],
    styleSourceSelections: [
      { instanceId: ":root", values: ["shared-local"] },
      { instanceId: "box", values: ["shared-local"] },
    ],
    styles: [
      {
        styleSourceId: "shared-local",
        breakpointId: "base",
        property: "@keyframes fadeIn",
        value: kfValue,
      },
    ],
  };
  expect(
    pageTransferItemInput.safeParse({
      ...pageTransferItem,
      bodyFragment: sharedBodyFragment,
    }).success
  ).toBe(false);
  expect(
    parsePageTransferData(
      JSON.stringify({
        "@webstudio/page/v0.1": {
          ...pageTransferItem,
          bodyFragment: sharedBodyFragment,
        },
      })
    )
  ).toMatchObject({ owned: true, valid: false });
});
