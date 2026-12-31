import { expect, test } from "vitest";
import { parseCssValue } from "@webstudio-is/css-data";
import {
  getStyleDeclKey,
  getTagStyleId,
  ROOT_INSTANCE_ID,
  type Asset,
  type Breakpoint,
  type StyleDecl,
} from "@webstudio-is/sdk";
import {
  copyDesignToken,
  copyStyleSourceTransfer,
  pasteDesignToken,
  pasteStyleSourceTransfer,
} from "./token-transfer";
import {
  parseLocalStyleTransferData,
  parseTagStyleTransferData,
  parseTokenTransferData,
} from "./data-formats/token-css";
import { remapFragmentAssets } from "./fragment";
import { maxBreakpoints } from "./breakpoints";
import { applyBuilderPatchTransactions } from "../state/patch";

const style = (
  styleSourceId: string,
  breakpointId: string,
  property: StyleDecl["property"],
  value: string
): StyleDecl => ({
  styleSourceId,
  breakpointId,
  property,
  value: { type: "unparsed", value },
});

const styleMap = (declarations: StyleDecl[]) =>
  new Map(
    declarations.map((declaration) => [
      getStyleDeclKey(declaration),
      declaration,
    ])
  );

test("pastes Tag styles into the matching tag and overwrites only matching declarations", () => {
  const id = getTagStyleId("button");
  const hover = { ...style(id, "base", "color", "red"), state: ":hover" };
  const copied = copyStyleSourceTransfer(
    {
      assets: new Map(),
      breakpoints: new Map([
        ["base", { id: "base", label: "Base" }],
        ["mobile", { id: "mobile", label: "Mobile", maxWidth: 600 }],
      ]),
      styleSources: new Map([[id, { type: "tag", id, tag: "button" }]]),
      styleSourceSelections: new Map(),
      styles: styleMap([
        hover,
        style(id, "base", "paddingTop", "8px"),
        style(id, "mobile", "color", "orange"),
      ]),
    },
    { styleSourceId: id, sourceType: "tag" }
  );
  const parsed = parseTagStyleTransferData(copied.data);
  expect(parsed.valid).toBe(true);
  const target = {
    assets: new Map(),
    breakpoints: new Map([
      ["target-base", { id: "target-base", label: "Base" }],
      [
        "target-mobile",
        { id: "target-mobile", label: "Mobile", maxWidth: 600 },
      ],
    ]),
    styleSources: new Map([[id, { type: "tag" as const, id, tag: "button" }]]),
    styleSourceSelections: new Map(),
    styles: styleMap([
      { ...style(id, "target-base", "color", "blue"), state: ":hover" },
      style(id, "target-base", "marginTop", "4px"),
      style(id, "target-mobile", "color", "blue"),
      style(getTagStyleId("h1"), "target-base", "color", "green"),
    ]),
  };
  const mutation = pasteStyleSourceTransfer(target, { data: copied.data });
  expect(mutation.result).toEqual({ styleSourceId: id });
  const pasted = applyBuilderPatchTransactions(target, [
    { id: "paste", payload: mutation.payload },
  ]).state;
  expect(
    pasted.styles!.get(`${id}:target-base:color::hover`)?.value
  ).toMatchObject({ value: "red" });
  expect(
    pasted.styles!.get(`${id}:target-base:paddingTop:`)?.value
  ).toMatchObject({ type: "unit", unit: "px", value: 8 });
  expect(pasted.styles!.get(`${id}:target-mobile:color:`)?.value).toMatchObject(
    {
      value: "orange",
    }
  );
  expect(
    pasted.styles!.get(`${id}:target-base:marginTop:`)?.value
  ).toMatchObject({ value: "4px" });
  expect(
    pasted.styles!.get(`${getTagStyleId("h1")}:target-base:color:`)?.value
  ).toMatchObject({ value: "green" });
});

test("copies a Tag style before it has any saved declarations", () => {
  const copied = copyStyleSourceTransfer(
    {
      assets: new Map(),
      breakpoints: new Map(),
      styleSources: new Map(),
      styleSourceSelections: new Map(),
      styles: new Map(),
    },
    { styleSourceId: getTagStyleId("div"), sourceType: "tag" }
  );
  const parsed = parseTagStyleTransferData(copied.data);
  expect(parsed.valid).toBe(true);
  if (parsed.valid) {
    expect(parsed.data.fragment.styleSources).toEqual([
      { type: "tag", id: getTagStyleId("div"), tag: "div" },
    ]);
  }
});

test("creates the matching Tag style on paste without attaching it to an instance", () => {
  const id = getTagStyleId("h1");
  const copied = copyStyleSourceTransfer(
    {
      assets: new Map(),
      breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
      styleSources: new Map([[id, { type: "tag", id, tag: "h1" }]]),
      styleSourceSelections: new Map(),
      styles: styleMap([style(id, "base", "color", "red")]),
    },
    { styleSourceId: id, sourceType: "tag" }
  );
  const target = {
    assets: new Map(),
    breakpoints: new Map([
      ["target-base", { id: "target-base", label: "Base" }],
    ]),
    styleSources: new Map(),
    styleSourceSelections: new Map(),
    styles: new Map(),
  };
  const mutation = pasteStyleSourceTransfer(target, { data: copied.data });
  const pasted = applyBuilderPatchTransactions(target, [
    { id: "paste", payload: mutation.payload },
  ]).state;
  expect(pasted.styleSources?.get(id)).toEqual({
    type: "tag",
    id,
    tag: "h1",
  });
  expect(pasted.styles?.get(`${id}:target-base:color:`)?.value).toMatchObject({
    value: "red",
  });
  expect(pasted.styleSourceSelections?.size).toBe(0);
});

test("pastes Local styles into the selected instance and overwrites matching declarations", () => {
  const copied = copyStyleSourceTransfer(
    {
      assets: new Map(),
      breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
      styleSources: new Map([
        ["source-local", { type: "local", id: "source-local" }],
      ]),
      styleSourceSelections: new Map(),
      styles: styleMap([
        { ...style("source-local", "base", "color", "red"), state: ":hover" },
        style("source-local", "base", "paddingTop", "8px"),
      ]),
    },
    { styleSourceId: "source-local", sourceType: "local" }
  );
  const target = {
    assets: new Map(),
    instances: new Map([
      [
        "box",
        {
          type: "instance" as const,
          id: "box",
          component: "Box",
          children: [],
        },
      ],
    ]),
    breakpoints: new Map([
      ["target-base", { id: "target-base", label: "Base" }],
    ]),
    styleSources: new Map([
      ["target-local", { type: "local" as const, id: "target-local" }],
    ]),
    styleSourceSelections: new Map([
      ["box", { instanceId: "box", values: ["target-local"] }],
    ]),
    styles: styleMap([
      {
        ...style("target-local", "target-base", "color", "blue"),
        state: ":hover",
      },
      style("target-local", "target-base", "marginTop", "4px"),
    ]),
  };
  const mutation = pasteStyleSourceTransfer(target, {
    data: copied.data,
    instanceId: "box",
  });
  expect(mutation.result).toEqual({ styleSourceId: "target-local" });
  const pasted = applyBuilderPatchTransactions(target, [
    { id: "paste", payload: mutation.payload },
  ]).state;
  expect(
    pasted.styles?.get("target-local:target-base:color::hover")?.value
  ).toMatchObject({ value: "red" });
  expect(
    pasted.styles?.get("target-local:target-base:paddingTop:")?.value
  ).toMatchObject({ type: "unit", unit: "px", value: 8 });
  expect(
    pasted.styles?.get("target-local:target-base:marginTop:")?.value
  ).toMatchObject({ value: "4px" });
  expect(pasted.styleSourceSelections?.get("box")?.values).toEqual([
    "target-local",
  ]);
});

test("excludes @keyframes when copying Global Root Local styles so transfer stays valid and non-root targets do not receive keyframes", () => {
  const copied = copyStyleSourceTransfer(
    {
      assets: new Map(),
      breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
      styleSources: new Map([
        ["root-local", { type: "local", id: "root-local" }],
      ]),
      styleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
        ],
      ]),
      styles: styleMap([
        style("root-local", "base", "color", "red"),
        {
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes fadeIn",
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
      ]),
    },
    { styleSourceId: "root-local", sourceType: "local" }
  );

  expect(copied.data).not.toContain("@keyframes");
  const parsed = parseLocalStyleTransferData(copied.data);
  expect(parsed.valid).toBe(true);
  if (parsed.valid) {
    expect(
      parsed.data.fragment.styles.some((item) =>
        item.property.startsWith("@keyframes ")
      )
    ).toBe(false);
  }

  const target = {
    assets: new Map(),
    instances: new Map([
      [
        "box",
        {
          type: "instance" as const,
          id: "box",
          component: "Box",
          children: [],
        },
      ],
    ]),
    breakpoints: new Map([
      ["target-base", { id: "target-base", label: "Base" }],
    ]),
    styleSources: new Map([
      ["target-local", { type: "local" as const, id: "target-local" }],
    ]),
    styleSourceSelections: new Map([
      ["box", { instanceId: "box", values: ["target-local"] }],
    ]),
    styles: new Map<string, StyleDecl>(),
  };
  const mutation = pasteStyleSourceTransfer(target, {
    data: copied.data,
    instanceId: "box",
  });
  const pasted = applyBuilderPatchTransactions(target, [
    { id: "paste", payload: mutation.payload },
  ]).state;
  expect(pasted.styles?.get("target-local:target-base:color:")?.value).toEqual({
    type: "keyword",
    value: "red",
  });
  expect(
    Array.from(pasted.styles?.values() ?? []).some((item) =>
      item.property.startsWith("@keyframes ")
    )
  ).toBe(false);

  // Legacy token styles containing @keyframes also exclude @keyframes so transfer remains valid.
  const copiedToken = copyStyleSourceTransfer(
    {
      assets: new Map(),
      breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
      styleSources: new Map([
        ["legacy-token", { type: "token", id: "legacy-token", name: "Card" }],
      ]),
      styleSourceSelections: new Map(),
      styles: styleMap([
        style("legacy-token", "base", "color", "blue"),
        {
          styleSourceId: "legacy-token",
          breakpointId: "base",
          property: "@keyframes legacyFade",
          value: {
            type: "keyframes",
            value: [
              {
                offset: 0,
                styles: { opacity: { type: "unit", unit: "number", value: 0 } },
              },
            ],
          },
        },
      ]),
    },
    { styleSourceId: "legacy-token", sourceType: "token" }
  );
  expect(copiedToken.data).not.toContain("@keyframes");
});

test("creates one Local source when pasting into an instance without one", () => {
  const copied = copyStyleSourceTransfer(
    {
      assets: new Map(),
      breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
      styleSources: new Map(),
      styleSourceSelections: new Map(),
      styles: new Map(),
    },
    { styleSourceId: "temporary-local", sourceType: "local" }
  );
  const target = {
    assets: new Map(),
    instances: new Map([
      [
        "box",
        {
          type: "instance" as const,
          id: "box",
          component: "Box",
          children: [],
        },
      ],
    ]),
    breakpoints: new Map([
      ["target-base", { id: "target-base", label: "Base" }],
    ]),
    styleSources: new Map(),
    styleSourceSelections: new Map(),
    styles: new Map(),
  };
  const mutation = pasteStyleSourceTransfer(
    target,
    { data: copied.data, instanceId: "box" },
    { createId: () => "new-local" }
  );
  expect(mutation.result).toEqual({ styleSourceId: "new-local" });
  const pasted = applyBuilderPatchTransactions(target, [
    { id: "paste", payload: mutation.payload },
  ]).state;
  expect(pasted.styleSources?.get("new-local")).toEqual({
    type: "local",
    id: "new-local",
  });
  expect(pasted.styleSourceSelections?.get("box")?.values).toEqual([
    "new-local",
  ]);
});

test("pastes Local styles into Global root without creating two Local sources", () => {
  const copied = copyStyleSourceTransfer(
    {
      assets: new Map(),
      breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
      styleSources: new Map([
        ["source-local", { type: "local", id: "source-local" }],
      ]),
      styleSourceSelections: new Map(),
      styles: styleMap([style("source-local", "base", "color", "red")]),
    },
    { styleSourceId: "source-local", sourceType: "local" }
  );
  const target = {
    assets: new Map(),
    instances: new Map(),
    breakpoints: new Map([
      ["target-base", { id: "target-base", label: "Base" }],
    ]),
    styleSources: new Map(),
    styleSourceSelections: new Map(),
    styles: new Map(),
  };
  const mutation = pasteStyleSourceTransfer(
    target,
    { data: copied.data, instanceId: ROOT_INSTANCE_ID },
    { createId: () => "root-local" }
  );
  const pasted = applyBuilderPatchTransactions(target, [
    { id: "paste", payload: mutation.payload },
  ]).state;
  expect(pasted.styleSourceSelections?.get(ROOT_INSTANCE_ID)?.values).toEqual([
    "root-local",
  ]);
  expect(pasted.styleSources?.get("root-local")).toEqual({
    type: "local",
    id: "root-local",
  });
  expect(
    pasted.styles?.get("root-local:target-base:color:")?.value
  ).toMatchObject({ value: "red" });
});

test("copies a token with breakpoint styles and transitive root CSS variables", () => {
  const source = {
    assets: new Map(),
    breakpoints: new Map([
      ["base", { id: "base", label: "Base" }],
      ["mobile", { id: "mobile", label: "Mobile", maxWidth: 600 }],
    ]),
    styleSources: new Map([
      ["token", { type: "token" as const, id: "token", name: "Button" }],
      ["root", { type: "local" as const, id: "root" }],
    ]),
    styleSourceSelections: new Map([
      [ROOT_INSTANCE_ID, { instanceId: ROOT_INSTANCE_ID, values: ["root"] }],
    ]),
    styles: styleMap([
      style("token", "base", "color", "var(--brand)"),
      style("token", "mobile", "paddingTop", "20px"),
      style("root", "base", "--brand", "var(--tone)"),
      style("root", "mobile", "--brand", "blue"),
      style("root", "base", "--tone", "red"),
      style("root", "base", "--unrelated", "black"),
    ]),
  };
  const copied = copyStyleSourceTransfer(source, {
    styleSourceId: "token",
    sourceType: "token",
  });
  expect(copied.data.startsWith('/* @webstudio/token-css/v1 "Button" */')).toBe(
    true
  );
  const parsed = parseTokenTransferData(copied.data);
  expect(parsed.valid).toBe(true);
  if (parsed.valid === false) {
    return;
  }
  expect(
    parsed.data.fragment.styles.map((item) => item.property).sort()
  ).toEqual(["color", "paddingTop", "--brand", "--brand", "--tone"].sort());
  expect(parsed.data.fragment.breakpoints).toEqual(
    expect.arrayContaining([expect.objectContaining({ maxWidth: 600 })])
  );

  const target = {
    assets: new Map(),
    instances: new Map([
      [
        "box",
        {
          type: "instance" as const,
          id: "box",
          component: "Box",
          children: [],
        },
      ],
    ]),
    breakpoints: new Map([
      ["target-base", { id: "target-base", label: "Base" }],
    ]),
    styleSources: new Map([
      ["target-root", { type: "local" as const, id: "target-root" }],
    ]),
    styleSourceSelections: new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["target-root"] },
      ],
    ]),
    styles: styleMap([style("target-root", "target-base", "--brand", "green")]),
  };
  const ids = ["target-mobile", "new-token"];
  const mutation = pasteDesignToken(
    target,
    { data: copied.data, instanceId: "box" },
    {
      createId: () => ids.shift()!,
    }
  );
  expect(mutation.result.tokenId).toBe("new-token");
  expect(
    mutation.payload.find((change) => change.namespace === "styleSources")
      ?.patches
  ).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        value: expect.objectContaining({ name: "Button copy 1" }),
      }),
    ])
  );
  expect(mutation.payload).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        namespace: "styleSourceSelections",
        patches: expect.arrayContaining([
          expect.objectContaining({
            value: { instanceId: "box", values: ["new-token"] },
          }),
        ]),
      }),
    ])
  );
  expect(mutation.payload).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ namespace: "breakpoints" }),
      expect.objectContaining({ namespace: "styleSources" }),
      expect.objectContaining({ namespace: "styles" }),
    ])
  );
  const styles = mutation.payload.find(
    (change) => change.namespace === "styles"
  );
  expect(styles?.patches).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        path: ["new-token:target-base:color:"],
        value: expect.objectContaining({
          value: { type: "unparsed", value: "var(--brand-1)" },
        }),
      }),
      expect.objectContaining({
        path: ["target-root:target-mobile:--brand-1:"],
      }),
      expect.objectContaining({ path: ["target-root:target-base:--tone:"] }),
    ])
  );
  expect(target.styles.has("target-root:target-base:--brand-1:")).toBe(false);
  const pastedState = applyBuilderPatchTransactions(target, [
    { id: "paste", payload: mutation.payload },
  ]).state;
  const repeated = pasteDesignToken(
    pastedState,
    { data: copied.data, instanceId: "box" },
    { createId: () => "another-token" }
  );
  expect(repeated.result.tokenId).toBe("another-token");
  expect(repeated.noop).toBe(false);
  expect(
    repeated.payload.find((change) => change.namespace === "styleSources")
      ?.patches
  ).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        value: expect.objectContaining({ name: "Button copy 2" }),
      }),
    ])
  );
});

test("copies html Tag variables below attached Global root variables", () => {
  const htmlTagStyleId = getTagStyleId("html");
  const source = {
    assets: new Map(),
    breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
    styleSources: new Map([
      ["token", { type: "token" as const, id: "token", name: "Card" }],
      [
        htmlTagStyleId,
        { type: "tag" as const, id: htmlTagStyleId, tag: "html" },
      ],
      ["root", { type: "local" as const, id: "root" }],
    ]),
    styleSourceSelections: new Map([
      [ROOT_INSTANCE_ID, { instanceId: ROOT_INSTANCE_ID, values: ["root"] }],
    ]),
    styles: styleMap([
      style("token", "base", "color", "var(--brand)"),
      style("token", "base", "paddingTop", "var(--space)"),
      style(htmlTagStyleId, "base", "--brand", "red"),
      style(htmlTagStyleId, "base", "--space", "8px"),
      style("root", "base", "--brand", "blue"),
    ]),
  };

  const copied = copyStyleSourceTransfer(source, {
    styleSourceId: "token",
    sourceType: "token",
  });
  const parsed = parseTokenTransferData(copied.data);

  expect(parsed.valid).toBe(true);
  if (parsed.valid) {
    expect(
      parsed.data.fragment.styles.map((item) => [item.property, item.value])
    ).toEqual(
      expect.arrayContaining([
        ["--brand", expect.objectContaining({ value: "blue" })],
        ["--space", expect.objectContaining({ value: 8 })],
      ])
    );
    expect(
      parsed.data.fragment.styles
        .filter((item) => item.property === "--brand")
        .map((item) => item.value)
    ).toEqual([expect.objectContaining({ value: "blue" })]);
  }
});

test("copies html Tag variables referenced by another Tag style", () => {
  const htmlTagStyleId = getTagStyleId("html");
  const tagStyleId = getTagStyleId("h1");
  const copied = copyStyleSourceTransfer(
    {
      assets: new Map(),
      breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
      styleSources: new Map([
        [
          htmlTagStyleId,
          { type: "tag" as const, id: htmlTagStyleId, tag: "html" },
        ],
        [tagStyleId, { type: "tag" as const, id: tagStyleId, tag: "h1" }],
      ]),
      styleSourceSelections: new Map(),
      styles: styleMap([
        style(tagStyleId, "base", "color", "var(--brand)"),
        style(htmlTagStyleId, "base", "--brand", "red"),
      ]),
    },
    { styleSourceId: tagStyleId, sourceType: "tag" }
  );
  const parsed = parseTagStyleTransferData(copied.data);

  expect(parsed.valid).toBe(true);
  if (parsed.valid) {
    expect(parsed.data.fragment.styles).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          property: "--brand",
          value: expect.objectContaining({ value: "red" }),
        }),
      ])
    );
  }
});

test("does not copy html Tag variables a second time as root dependencies", () => {
  const htmlTagStyleId = getTagStyleId("html");
  const copied = copyStyleSourceTransfer(
    {
      assets: new Map(),
      breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
      styleSources: new Map([
        [
          htmlTagStyleId,
          { type: "tag" as const, id: htmlTagStyleId, tag: "html" },
        ],
      ]),
      styleSourceSelections: new Map(),
      styles: styleMap([
        style(htmlTagStyleId, "base", "--brand", "red"),
        style(htmlTagStyleId, "base", "color", "var(--brand)"),
      ]),
    },
    { styleSourceId: htmlTagStyleId, sourceType: "tag" }
  );
  const parsed = parseTagStyleTransferData(copied.data);

  expect(parsed.valid).toBe(true);
  if (parsed.valid) {
    expect(
      parsed.data.fragment.styles.filter((item) => item.property === "--brand")
    ).toHaveLength(1);
    expect(
      parsed.data.fragment.styles.map((item) => [
        item.styleSourceId,
        item.property,
      ])
    ).toEqual(
      expect.arrayContaining([
        [htmlTagStyleId, "--brand"],
        [htmlTagStyleId, "color"],
      ])
    );
  }
});

test("copies the winning root variable when root sources overlap", () => {
  const copied = copyDesignToken(
    {
      assets: new Map(),
      breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
      styleSources: new Map([
        ["token", { type: "token", id: "token", name: "Button" }],
        ["local", { type: "local", id: "local" }],
        ["theme", { type: "token", id: "theme", name: "Theme" }],
      ]),
      styleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["theme", "local"] },
        ],
      ]),
      styles: styleMap([
        style("token", "base", "color", "var(--brand)"),
        style("local", "base", "--brand", "red"),
        style("theme", "base", "--brand", "blue"),
      ]),
    },
    { tokenId: "token" }
  );
  const parsed = parseTokenTransferData(copied.data);
  expect(parsed.valid).toBe(true);
  if (parsed.valid === false) {
    return;
  }
  expect(
    parsed.data.fragment.styles.filter((item) => item.property === "--brand")
  ).toEqual([
    expect.objectContaining({
      property: "--brand",
      value: { type: "unparsed", value: "red" },
    }),
  ]);
});

test("keeps project breakpoint order when equal media rules overlap", () => {
  const copied = copyDesignToken(
    {
      assets: new Map(),
      breakpoints: new Map([
        ["base", { id: "base", label: "Base" }],
        ["first", { id: "first", label: "First", maxWidth: 600 }],
        ["second", { id: "second", label: "Second", maxWidth: 600 }],
      ]),
      styleSources: new Map([
        ["token", { type: "token", id: "token", name: "Button" }],
      ]),
      styleSourceSelections: new Map(),
      styles: styleMap([
        style("token", "second", "color", "blue"),
        style("token", "first", "color", "red"),
      ]),
    },
    { tokenId: "token" }
  );
  const parsed = parseTokenTransferData(copied.data);
  expect(parsed.valid).toBe(true);
  if (parsed.valid) {
    expect(
      parsed.data.fragment.styles
        .filter((item) => item.property === "color")
        .at(-1)?.value
    ).toEqual({ type: "keyword", value: "blue" });
  }
});

test("maps duplicate source breakpoints to the created target breakpoint", () => {
  const copied = copyDesignToken(
    {
      assets: new Map(),
      breakpoints: new Map([
        ["base", { id: "base", label: "Base" }],
        ["small-a", { id: "small-a", label: "Small", maxWidth: 600 }],
        ["small-b", { id: "small-b", label: "Small", maxWidth: 600 }],
      ]),
      styleSources: new Map([
        ["token", { type: "token", id: "token", name: "Button" }],
      ]),
      styleSourceSelections: new Map(),
      styles: styleMap([
        style("token", "small-a", "color", "red"),
        style("token", "small-b", "paddingTop", "12px"),
      ]),
    },
    { tokenId: "token" }
  );
  const target = {
    assets: new Map(),
    breakpoints: new Map([
      ["target-base", { id: "target-base", label: "Base" }],
    ]),
    styleSources: new Map(),
    styleSourceSelections: new Map(),
    styles: new Map(),
  };
  const ids = ["target-small", "new-token"];
  const mutation = pasteDesignToken(
    target,
    { data: copied.data },
    {
      createId: () => ids.shift()!,
    }
  );
  const pasted = applyBuilderPatchTransactions(target, [
    { id: "paste", payload: mutation.payload },
  ]).state;
  expect(pasted.breakpoints?.has("target-small")).toBe(true);
  expect(
    Array.from(pasted.styles?.values() ?? [], (item) => item.breakpointId)
  ).toEqual(["target-small", "target-small"]);
});

test("keeps root variables supplied by a root-attached token", () => {
  const copied = copyDesignToken(
    {
      assets: new Map(),
      breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
      styleSources: new Map([
        ["token", { type: "token", id: "token", name: "Button" }],
        ["source-root", { type: "local", id: "source-root" }],
      ]),
      styleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["token", "source-root"] },
        ],
      ]),
      styles: styleMap([
        style("token", "base", "--base", "red"),
        style("token", "base", "color", "var(--alias)"),
        style("token", "base", "backgroundColor", "var(--base)"),
        style("source-root", "base", "--alias", "var(--base)"),
      ]),
    },
    { tokenId: "token" }
  );
  const target = {
    assets: new Map(),
    instances: new Map([
      [
        "box",
        {
          type: "instance" as const,
          id: "box",
          component: "Box",
          children: [],
        },
      ],
    ]),
    breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
    styleSources: new Map([
      ["target-root", { type: "local" as const, id: "target-root" }],
    ]),
    styleSourceSelections: new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["target-root"] },
      ],
    ]),
    styles: styleMap([style("target-root", "base", "--base", "blue")]),
  };
  const mutation = pasteDesignToken(
    target,
    { data: copied.data, instanceId: "box" },
    { createId: () => "new-token" }
  );
  const pasted = applyBuilderPatchTransactions(target, [
    { id: "paste", payload: mutation.payload },
  ]).state;
  expect(pasted.styles?.get("target-root:base:--base-1:")?.value).toEqual({
    type: "unparsed",
    value: "red",
  });
  expect(pasted.styles?.get("target-root:base:--alias:")?.value).toEqual({
    type: "unparsed",
    value: "var(--base-1)",
  });
  expect(pasted.styles?.get("new-token:base:--base-1:")?.value).toEqual({
    type: "unparsed",
    value: "red",
  });
  expect(pasted.styles?.get("new-token:base:backgroundColor:")?.value).toEqual({
    type: "unparsed",
    value: "var(--base-1)",
  });
});

test("reserves token-local variables when renaming imported root variables", () => {
  const copied = copyDesignToken(
    {
      assets: new Map(),
      breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
      styleSources: new Map([
        ["token", { type: "token", id: "token", name: "Button" }],
        ["source-root", { type: "local", id: "source-root" }],
      ]),
      styleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["source-root"] },
        ],
      ]),
      styles: styleMap([
        style("token", "base", "color", "var(--brand)"),
        style("token", "base", "--brand-1", "green"),
        style("source-root", "base", "--brand", "red"),
      ]),
    },
    { tokenId: "token" }
  );
  const target = {
    assets: new Map(),
    breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
    styleSources: new Map([
      ["target-root", { type: "local" as const, id: "target-root" }],
    ]),
    styleSourceSelections: new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["target-root"] },
      ],
    ]),
    styles: styleMap([
      style("target-root", "base", "--brand", "blue"),
      style("target-root", "base", "--brand-1", "red"),
    ]),
  };
  const mutation = pasteDesignToken(
    target,
    { data: copied.data },
    {
      createId: () => "new-token",
    }
  );
  const pasted = applyBuilderPatchTransactions(target, [
    { id: "paste", payload: mutation.payload },
  ]).state;
  expect(pasted.styles?.get("target-root:base:--brand-2:")?.value).toEqual({
    type: "unparsed",
    value: "red",
  });
  expect(pasted.styles?.get("new-token:base:color:")?.value).toEqual({
    type: "unparsed",
    value: "var(--brand-2)",
  });
  expect(pasted.styles?.get("new-token:base:--brand-1:")?.value).toEqual({
    type: "unparsed",
    value: "green",
  });
});

test.each([
  ["declaration", style("target-local", "base", "--brand-1", "green")],
  [
    "fallback reference",
    style("target-local", "base", "color", "var(--brand-1, green)"),
  ],
])("reserves destination variable names (%s)", (_scenario, localStyle) => {
  const copied = copyDesignToken(
    {
      assets: new Map(),
      breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
      styleSources: new Map([
        ["token", { type: "token", id: "token", name: "Button" }],
        ["source-root", { type: "local", id: "source-root" }],
      ]),
      styleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["source-root"] },
        ],
      ]),
      styles: styleMap([
        style("token", "base", "color", "var(--brand)"),
        style("source-root", "base", "--brand", "red"),
      ]),
    },
    { tokenId: "token" }
  );
  const target = {
    assets: new Map(),
    instances: new Map([
      [
        "box",
        {
          type: "instance" as const,
          id: "box",
          component: "Box",
          children: [],
        },
      ],
    ]),
    breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
    styleSources: new Map([
      ["target-root", { type: "local" as const, id: "target-root" }],
      ["target-local", { type: "local" as const, id: "target-local" }],
    ]),
    styleSourceSelections: new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["target-root"] },
      ],
      ["box", { instanceId: "box", values: ["target-local"] }],
    ]),
    styles: styleMap([
      style("target-root", "base", "--brand", "blue"),
      localStyle,
    ]),
  };
  const mutation = pasteDesignToken(
    target,
    { data: copied.data, instanceId: "box" },
    { createId: () => "new-token" }
  );
  const pasted = applyBuilderPatchTransactions(target, [
    { id: "paste", payload: mutation.payload },
  ]).state;
  expect(pasted.styles?.get("target-root:base:--brand-2:")?.value).toEqual({
    type: "unparsed",
    value: "red",
  });
  expect(pasted.styles?.get("new-token:base:color:")?.value).toEqual({
    type: "unparsed",
    value: "var(--brand-2)",
  });
});

test("renames imported variables inside nested fallbacks", () => {
  const copied = copyDesignToken(
    {
      assets: new Map(),
      breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
      styleSources: new Map([
        ["token", { type: "token", id: "token", name: "Button" }],
        ["source-root", { type: "local", id: "source-root" }],
      ]),
      styleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["source-root"] },
        ],
      ]),
      styles: styleMap([
        style("token", "base", "color", "var(--missing, var(--brand))"),
        style("source-root", "base", "--brand", "red"),
      ]),
    },
    { tokenId: "token" }
  );
  const target = {
    assets: new Map(),
    breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
    styleSources: new Map([
      ["target-root", { type: "local" as const, id: "target-root" }],
    ]),
    styleSourceSelections: new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["target-root"] },
      ],
    ]),
    styles: styleMap([style("target-root", "base", "--brand", "blue")]),
  };
  const mutation = pasteDesignToken(
    target,
    { data: copied.data },
    { createId: () => "new-token" }
  );
  const pasted = applyBuilderPatchTransactions(target, [
    { id: "paste", payload: mutation.payload },
  ]).state;
  expect(pasted.styles?.get("new-token:base:color:")?.value).toEqual({
    type: "unparsed",
    value: "var(--missing,var(--brand-1))",
  });
});

test("keeps conditional token overrides of an imported root variable", () => {
  const copied = copyDesignToken(
    {
      assets: new Map(),
      breakpoints: new Map([
        ["base", { id: "base", label: "Base" }],
        ["mobile", { id: "mobile", label: "Mobile", maxWidth: 600 }],
      ]),
      styleSources: new Map([
        ["token", { type: "token", id: "token", name: "Button" }],
        ["source-root", { type: "local", id: "source-root" }],
      ]),
      styleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["source-root"] },
        ],
      ]),
      styles: styleMap([
        style("token", "base", "color", "var(--brand)"),
        style("token", "mobile", "--brand", "green"),
        style("source-root", "base", "--brand", "red"),
      ]),
    },
    { tokenId: "token" }
  );
  const target = {
    assets: new Map(),
    breakpoints: new Map([
      ["base", { id: "base", label: "Base" }],
      ["mobile", { id: "mobile", label: "Mobile", maxWidth: 600 }],
    ]),
    styleSources: new Map([
      ["target-root", { type: "local" as const, id: "target-root" }],
    ]),
    styleSourceSelections: new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["target-root"] },
      ],
    ]),
    styles: styleMap([style("target-root", "base", "--brand", "blue")]),
  };
  const mutation = pasteDesignToken(
    target,
    { data: copied.data },
    { createId: () => "new-token" }
  );
  const pasted = applyBuilderPatchTransactions(target, [
    { id: "paste", payload: mutation.payload },
  ]).state;
  expect(pasted.styles?.get("target-root:base:--brand-1:")?.value).toEqual({
    type: "unparsed",
    value: "red",
  });
  expect(pasted.styles?.get("new-token:base:color:")?.value).toEqual({
    type: "unparsed",
    value: "var(--brand-1)",
  });
  expect(pasted.styles?.get("new-token:mobile:--brand-1:")?.value).toEqual({
    type: "unparsed",
    value: "green",
  });
});

test("keeps distinct root variables separate from token overrides", () => {
  const copied = copyDesignToken(
    {
      assets: new Map(),
      breakpoints: new Map([
        ["base", { id: "base", label: "Base" }],
        ["mobile", { id: "mobile", label: "Mobile", maxWidth: 600 }],
      ]),
      styleSources: new Map([
        ["token", { type: "token", id: "token", name: "Button" }],
        ["source-root", { type: "local", id: "source-root" }],
      ]),
      styleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["source-root"] },
        ],
      ]),
      styles: styleMap([
        style("token", "base", "color", "var(--brand)"),
        style("token", "base", "backgroundColor", "var(--brand-1)"),
        style("token", "mobile", "--brand", "green"),
        style("source-root", "base", "--brand", "red"),
        style("source-root", "base", "--brand-1", "red"),
      ]),
    },
    { tokenId: "token" }
  );
  const target = {
    assets: new Map(),
    breakpoints: new Map([
      ["base", { id: "base", label: "Base" }],
      ["mobile", { id: "mobile", label: "Mobile", maxWidth: 600 }],
    ]),
    styleSources: new Map([
      ["target-root", { type: "local" as const, id: "target-root" }],
    ]),
    styleSourceSelections: new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["target-root"] },
      ],
    ]),
    styles: styleMap([
      style("target-root", "base", "--brand", "blue"),
      style("target-root", "base", "--brand-1", "red"),
    ]),
  };
  const mutation = pasteDesignToken(
    target,
    { data: copied.data },
    { createId: () => "new-token" }
  );
  const pasted = applyBuilderPatchTransactions(target, [
    { id: "paste", payload: mutation.payload },
  ]).state;
  expect(pasted.styles?.get("new-token:base:color:")?.value).toEqual({
    type: "unparsed",
    value: "var(--brand-2)",
  });
  expect(pasted.styles?.get("new-token:base:backgroundColor:")?.value).toEqual({
    type: "unparsed",
    value: "var(--brand-1-1)",
  });
  expect(pasted.styles?.get("target-root:base:--brand-1-1:")?.value).toEqual({
    type: "unparsed",
    value: "red",
  });
  expect(pasted.styles?.get("new-token:mobile:--brand-2:")?.value).toEqual({
    type: "unparsed",
    value: "green",
  });
});

test("preserves variables that depend on each other across breakpoints", () => {
  const copied = copyDesignToken(
    {
      assets: new Map(),
      breakpoints: new Map([
        ["base", { id: "base", label: "Base" }],
        ["mobile", { id: "mobile", label: "Mobile", maxWidth: 600 }],
      ]),
      styleSources: new Map([
        ["token", { type: "token", id: "token", name: "Button" }],
        ["source-root", { type: "local", id: "source-root" }],
      ]),
      styleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["source-root"] },
        ],
      ]),
      styles: styleMap([
        style("token", "base", "color", "var(--b)"),
        style("source-root", "base", "--a", "red"),
        style("source-root", "base", "--b", "var(--a)"),
        style("source-root", "mobile", "--a", "var(--b)"),
        style("source-root", "mobile", "--b", "green"),
      ]),
    },
    { tokenId: "token" }
  );
  const target = {
    assets: new Map(),
    breakpoints: new Map([
      ["base", { id: "base", label: "Base" }],
      ["mobile", { id: "mobile", label: "Mobile", maxWidth: 600 }],
    ]),
    styleSources: new Map([
      ["target-root", { type: "local" as const, id: "target-root" }],
    ]),
    styleSourceSelections: new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["target-root"] },
      ],
    ]),
    styles: styleMap([
      style("target-root", "base", "--a", "blue"),
      style("target-root", "base", "--b", "var(--a)"),
      style("target-root", "mobile", "--a", "var(--b)"),
      style("target-root", "mobile", "--b", "green"),
    ]),
  };
  const mutation = pasteDesignToken(
    target,
    { data: copied.data },
    { createId: () => "new-token" }
  );
  const pasted = applyBuilderPatchTransactions(target, [
    { id: "paste", payload: mutation.payload },
  ]).state;
  expect(pasted.styles?.get("new-token:base:color:")?.value).toEqual({
    type: "unparsed",
    value: "var(--b-1)",
  });
  expect(pasted.styles?.get("target-root:base:--b-1:")?.value).toEqual({
    type: "unparsed",
    value: "var(--a-1)",
  });
  expect(pasted.styles?.get("target-root:mobile:--a-1:")?.value).toEqual({
    type: "unparsed",
    value: "var(--b-1)",
  });
});

test("reserves undefined variable references in the incoming token", () => {
  const copied = copyDesignToken(
    {
      assets: new Map(),
      breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
      styleSources: new Map([
        ["token", { type: "token", id: "token", name: "Button" }],
        ["source-root", { type: "local", id: "source-root" }],
      ]),
      styleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["source-root"] },
        ],
      ]),
      styles: styleMap([
        style("token", "base", "color", "var(--brand)"),
        style("token", "base", "backgroundColor", "var(--brand-1, green)"),
        style("source-root", "base", "--brand", "red"),
      ]),
    },
    { tokenId: "token" }
  );
  const target = {
    assets: new Map(),
    breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
    styleSources: new Map([
      ["target-root", { type: "local" as const, id: "target-root" }],
    ]),
    styleSourceSelections: new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["target-root"] },
      ],
    ]),
    styles: styleMap([style("target-root", "base", "--brand", "blue")]),
  };
  const mutation = pasteDesignToken(
    target,
    { data: copied.data },
    { createId: () => "new-token" }
  );
  const pasted = applyBuilderPatchTransactions(target, [
    { id: "paste", payload: mutation.payload },
  ]).state;
  expect(pasted.styles?.get("target-root:base:--brand-2:")?.value).toEqual({
    type: "unparsed",
    value: "red",
  });
  expect(pasted.styles?.get("new-token:base:color:")?.value).toEqual({
    type: "unparsed",
    value: "var(--brand-2)",
  });
  expect(pasted.styles?.get("new-token:base:backgroundColor:")?.value).toEqual({
    type: "unparsed",
    value: "var(--brand-1, green)",
  });
});

test("rejects token paste into an over-limit project even if all media already exist", () => {
  const target = {
    assets: new Map(),
    breakpoints: new Map<string, Breakpoint>([
      ["base", { id: "base", label: "Base" }],
    ]),
    styleSources: new Map(),
    styleSourceSelections: new Map(),
    styles: new Map(),
  };
  const copied = copyDesignToken(
    {
      ...target,
      styleSources: new Map([
        ["token", { id: "token", type: "token", name: "Button" }],
      ]),
      styles: styleMap([style("token", "base", "color", "red")]),
    },
    { tokenId: "token" }
  );
  for (let width = 1; width <= maxBreakpoints + 1; width++) {
    const id = String(width);
    target.breakpoints.set(id, { id, label: id, maxWidth: width });
  }
  expect(() => pasteDesignToken(target, { data: copied.data })).toThrow(
    expect.objectContaining({ code: "CONFLICT" })
  );
});

test("rejects incomplete token data", () => {
  expect(() =>
    pasteDesignToken(
      {
        assets: new Map(),
        breakpoints: new Map(),
        styleSources: new Map(),
        styleSourceSelections: new Map(),
        styles: new Map(),
      },
      { data: "{}" }
    )
  ).toThrow();
});

test("attaches a pasted token to the virtual root alongside its CSS variables", () => {
  const copied = copyDesignToken(
    {
      assets: new Map(),
      breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
      styleSources: new Map([
        ["token", { type: "token", id: "token", name: "Body" }],
        ["source-root", { type: "local", id: "source-root" }],
      ]),
      styleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["source-root"] },
        ],
      ]),
      styles: styleMap([
        style("token", "base", "color", "var(--accent)"),
        style("source-root", "base", "--accent", "red"),
      ]),
    },
    { tokenId: "token" }
  );
  const target = {
    assets: new Map(),
    instances: new Map(),
    breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
    styleSources: new Map(),
    styleSourceSelections: new Map(),
    styles: new Map(),
  };
  const ids = ["local", "new-token"];
  const mutation = pasteDesignToken(
    target,
    { data: copied.data, instanceId: ROOT_INSTANCE_ID },
    { createId: () => ids.shift()! }
  );
  const pasted = applyBuilderPatchTransactions(target, [
    { id: "paste", payload: mutation.payload },
  ]).state;
  expect(pasted.styleSourceSelections?.get(ROOT_INSTANCE_ID)?.values).toEqual([
    "local",
    "new-token",
  ]);
});

test("remaps image and font dependencies after transfer", () => {
  const image: Asset = {
    id: "source-image",
    projectId: "source",
    name: "image.png",
    type: "image",
    format: "png",
    meta: { width: 100, height: 100 },
    size: 100,
    description: null,
    createdAt: "2026-01-01",
  };
  const font: Asset = {
    id: "source-font",
    projectId: "source",
    name: "font.woff2",
    type: "font",
    format: "woff2",
    meta: { family: "Source Font", style: "normal", weight: 400 },
    size: 100,
    description: null,
    createdAt: "2026-01-01",
  };
  const copied = copyDesignToken(
    {
      assets: new Map<string, Asset>([
        [image.id, image],
        [font.id, font],
      ]),
      breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
      styleSources: new Map([
        ["token", { type: "token", id: "token", name: "Card" }],
      ]),
      styleSourceSelections: new Map(),
      styles: styleMap([
        {
          styleSourceId: "token",
          breakpointId: "base",
          property: "backgroundImage",
          value: { type: "image", value: { type: "asset", value: image.id } },
        },
        {
          styleSourceId: "token",
          breakpointId: "base",
          property: "fontFamily",
          value: { type: "fontFamily", value: ["Source Font"] },
        },
      ]),
    },
    { tokenId: "token" }
  );
  const copiedParsed = parseTokenTransferData(copied.data);
  expect(copiedParsed.valid).toBe(true);
  if (copiedParsed.valid === false) {
    return;
  }
  const importedAssets = new Map(
    copiedParsed.data.fragment.assets.map(
      (asset) =>
        [
          asset.id,
          asset.type === "font"
            ? {
                ...font,
                id: "target-font",
                projectId: "target",
                meta: { ...font.meta, family: "Target Font" },
              }
            : { ...image, id: "target-image", projectId: "target" },
        ] as const
    )
  );
  const remapped = remapFragmentAssets(
    copiedParsed.data.fragment,
    importedAssets
  );
  expect(remapped.assets).toEqual([]);
  expect(remapped.styles.map((item) => item.value)).toEqual([
    {
      type: "layers",
      value: [
        { type: "image", value: { type: "asset", value: "target-image" } },
      ],
    },
    { type: "fontFamily", value: ["Target Font", "sans-serif"] },
  ]);
  const target = {
    assets: new Map(
      [...importedAssets.values()].map((asset) => [asset.id, asset])
    ),
    breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
    styleSources: new Map(),
    styleSourceSelections: new Map(),
    styles: new Map(),
  };
  const mutation = pasteDesignToken(
    target,
    {
      data: copied.data,
      assetIds: [...importedAssets].map(([sourceId, asset]) => [
        sourceId,
        asset.id,
      ]),
    },
    { createId: () => "pasted-token" }
  );
  const pasted = applyBuilderPatchTransactions(target, [
    { id: "paste", payload: mutation.payload },
  ]).state;
  expect(
    [...(pasted.styles?.values() ?? [])].map((style) => style.value)
  ).toEqual(remapped.styles.map((style) => style.value));
});

test("remaps an image asset referenced through a root variable", () => {
  const image: Asset = {
    id: "source-image",
    projectId: "source",
    name: "hero.svg",
    type: "image",
    format: "svg",
    meta: { width: 100, height: 100 },
    size: 100,
    description: null,
    createdAt: "2026-01-01",
  };
  const copied = copyDesignToken(
    {
      assets: new Map([[image.id, image]]),
      breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
      styleSources: new Map([
        ["token", { type: "token", id: "token", name: "Hero" }],
        ["root", { type: "local", id: "root" }],
      ]),
      styleSourceSelections: new Map([
        [ROOT_INSTANCE_ID, { instanceId: ROOT_INSTANCE_ID, values: ["root"] }],
      ]),
      styles: styleMap([
        style("token", "base", "backgroundImage", "var(--hero)"),
        {
          styleSourceId: "root",
          breakpointId: "base",
          property: "--hero",
          value: { type: "image", value: { type: "asset", value: image.id } },
        },
      ]),
    },
    { tokenId: "token", sourceOrigin: "https://builder.example.com" }
  );
  const parsed = parseTokenTransferData(copied.data);
  expect(parsed.valid).toBe(true);
  if (parsed.valid === false) {
    return;
  }
  expect(parsed.data.fragment.assets).toEqual([
    expect.objectContaining({ name: "hero.svg", type: "image" }),
  ]);
  const importedImage = { ...image, id: "target-image", name: "target.svg" };
  const remapped = remapFragmentAssets(
    parsed.data.fragment,
    new Map([[parsed.data.fragment.assets[0].id, importedImage]])
  );
  expect(
    remapped.styles.find((item) => item.property === "--hero")?.value
  ).toEqual({
    type: "unparsed",
    value: "url(/cgi/image/target.svg?format=raw)",
  });
});

test("rejects a copied token with a missing image asset", () => {
  expect(() =>
    copyDesignToken(
      {
        assets: new Map(),
        breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
        styleSources: new Map([
          ["token", { type: "token", id: "token", name: "Hero" }],
        ]),
        styleSourceSelections: new Map(),
        styles: styleMap([
          {
            styleSourceId: "token",
            breakpointId: "base",
            property: "backgroundImage",
            value: {
              type: "image",
              value: { type: "asset", value: "missing" },
            },
          },
        ]),
      },
      { tokenId: "token" }
    )
  ).toThrow("Token asset is missing");
});

test("copies font assets used by a root CSS variable", () => {
  const font: Asset = {
    id: "heading-font",
    projectId: "source",
    name: "heading.woff2",
    type: "font",
    format: "woff2",
    meta: { family: "Playfair Display", style: "normal", weight: 400 },
    size: 100,
    description: null,
    createdAt: "2026-01-01",
  };
  const copied = copyDesignToken(
    {
      assets: new Map([[font.id, font]]),
      breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
      styleSources: new Map([
        ["token", { type: "token", id: "token", name: "Heading" }],
        ["root", { type: "local", id: "root" }],
      ]),
      styleSourceSelections: new Map([
        [ROOT_INSTANCE_ID, { instanceId: ROOT_INSTANCE_ID, values: ["root"] }],
      ]),
      styles: styleMap([
        style("token", "base", "fontFamily", "var(--heading-font)"),
        style("root", "base", "--heading-font", "'Playfair Display', serif"),
      ]),
    },
    { tokenId: "token" }
  );
  const parsed = parseTokenTransferData(copied.data);
  expect(parsed.valid).toBe(true);
  if (parsed.valid === false) {
    return;
  }
  expect(parsed.data.fragment.assets).toEqual([
    expect.objectContaining({ name: font.name, type: "font", meta: font.meta }),
  ]);
  const remapped = remapFragmentAssets(
    parsed.data.fragment,
    new Map([
      [
        parsed.data.fragment.assets[0].id,
        {
          ...font,
          id: "target-font",
          projectId: "target",
          meta: { ...font.meta, family: "Target Font" },
        },
      ],
    ])
  );
  const variable = remapped.styles.find(
    (item) => item.property === "--heading-font"
  );
  expect(variable?.value.type).toBe("unparsed");
  if (variable?.value.type === "unparsed") {
    expect(parseCssValue("font-family", variable.value.value)).toEqual({
      type: "fontFamily",
      value: ["Target Font", "serif"],
    });
  }
});

test("copies referenced Global Root @keyframes with Design Tokens and reuses or renames on cross-project paste", () => {
  const pulseKf = (fromOpacity: number) => ({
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
  const copied = copyDesignToken(
    {
      assets: new Map(),
      breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
      styleSources: new Map([
        ["token", { type: "token", id: "token", name: "Pulse" }],
        ["root", { type: "local", id: "root" }],
      ]),
      styleSourceSelections: new Map([
        [ROOT_INSTANCE_ID, { instanceId: ROOT_INSTANCE_ID, values: ["root"] }],
      ]),
      styles: styleMap([
        style("token", "base", "animationName", "pulse"),
        {
          styleSourceId: "root",
          breakpointId: "base",
          property: "@keyframes pulse",
          value: pulseKf(0.2),
        },
      ]),
    },
    { tokenId: "token" }
  );

  expect(copied.data).toContain("@keyframes pulse");
  const parsed = parseTokenTransferData(copied.data);
  expect(parsed.valid).toBe(true);

  // Paste into empty target creates :root local source with @keyframes pulse
  const emptyTarget = {
    assets: new Map(),
    breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
    styleSources: new Map(),
    styleSourceSelections: new Map(),
    styles: new Map<string, StyleDecl>(),
  };
  let nextId = 0;
  const freshMutation = pasteDesignToken(
    emptyTarget,
    { data: copied.data },
    { createId: () => `id-${nextId++}` }
  );
  const afterFresh = applyBuilderPatchTransactions(emptyTarget, [
    { id: "paste-fresh", payload: freshMutation.payload },
  ]).state;
  const freshRootId =
    afterFresh.styleSourceSelections?.get(ROOT_INSTANCE_ID)?.values[0];
  expect(freshRootId).toBeDefined();
  expect(
    afterFresh.styles?.get(`${freshRootId}:base:@keyframes pulse:`)?.value
  ).toEqual(pulseKf(0.2));

  // Paste into target with conflicting @keyframes pulse renames incoming definition & token reference
  const conflictTarget = {
    assets: new Map(),
    breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
    styleSources: new Map([
      ["target-root", { type: "local" as const, id: "target-root" }],
    ]),
    styleSourceSelections: new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["target-root"] },
      ],
    ]),
    styles: styleMap([
      {
        styleSourceId: "target-root",
        breakpointId: "base",
        property: "@keyframes pulse",
        value: pulseKf(0.8),
      },
    ]),
  };
  const conflictMutation = pasteDesignToken(
    conflictTarget,
    { data: copied.data },
    { createId: () => "pasted-token" }
  );
  const afterConflict = applyBuilderPatchTransactions(conflictTarget, [
    { id: "paste-conflict", payload: conflictMutation.payload },
  ]).state;
  expect(
    afterConflict.styles?.get("target-root:base:@keyframes pulse:")?.value
  ).toEqual(pulseKf(0.8));
  expect(
    afterConflict.styles?.get("target-root:base:@keyframes pulse-1:")?.value
  ).toEqual(pulseKf(0.2));
  expect(
    afterConflict.styles?.get("pasted-token:base:animationName:")?.value
  ).toEqual({ type: "unparsed", value: "pulse-1" });
});

test("round-trips Design Token and Local styles referencing keyframes on compound, negated, and range-syntax media conditions", () => {
  const pulseKf = {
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

  for (const { condition, expectedCondition } of [
    {
      condition: "(min-width: 600px) and (orientation: landscape)",
      expectedCondition: "(min-width:600px) and (orientation:landscape)",
    },
    {
      condition: "(min-width: 40em) and (prefers-reduced-motion: reduce)",
      expectedCondition: "(min-width:40em) and (prefers-reduced-motion:reduce)",
    },
    {
      condition: "(min-width: 600px) or (max-width: 400px)",
      expectedCondition: "(min-width:600px) or (max-width:400px)",
    },
    {
      condition: "(min-width: 600px), (orientation: landscape)",
      expectedCondition: "(min-width:600px),(orientation:landscape)",
    },
    {
      condition: "not (prefers-reduced-motion: reduce)",
      expectedCondition: "not (prefers-reduced-motion:reduce)",
    },
    {
      condition: "width >= 600px",
      expectedCondition: "width>=600px",
    },
    {
      condition: "(width >= 40em) and (prefers-reduced-motion: reduce)",
      expectedCondition: "(width>=40em) and (prefers-reduced-motion:reduce)",
    },
    {
      condition: "(min-width: 40em) and (aspect-ratio: 16 / 9)",
      expectedCondition: "(min-width:40em) and (aspect-ratio:16/9)",
    },
    {
      condition: "(MIN-WIDTH: 40EM) and (PREFERS-REDUCED-MOTION: REDUCE)",
      expectedCondition: "(min-width:40em) and (prefers-reduced-motion:reduce)",
    },
    {
      condition: "all and (min-width: 600px) and (orientation: landscape)",
      expectedCondition: "(min-width:600px) and (orientation:landscape)",
    },
    {
      condition: "((min-width: 600px) or (max-width: 400px))",
      expectedCondition: "((min-width:600px) or (max-width:400px))",
    },
    {
      condition: "(min-width: 800px) and (min-width: 600px)",
      expectedCondition: "(min-width:800px) and (min-width:600px)",
    },
  ]) {
    const source = {
      assets: new Map(),
      breakpoints: new Map([
        ["base", { id: "base", label: "Base" }],
        ["cond", { id: "cond", label: "Conditional", condition }],
      ]),
      styleSources: new Map([
        ["token", { type: "token" as const, id: "token", name: "Animated" }],
        ["local", { type: "local" as const, id: "local" }],
        ["root", { type: "local" as const, id: "root" }],
      ]),
      styleSourceSelections: new Map([
        [ROOT_INSTANCE_ID, { instanceId: ROOT_INSTANCE_ID, values: ["root"] }],
      ]),
      styles: styleMap([
        style("token", "cond", "animationName", "pulse"),
        style("local", "cond", "animationName", "pulse"),
        {
          styleSourceId: "root",
          breakpointId: "cond",
          property: "@keyframes pulse",
          value: pulseKf,
        },
      ]),
    };

    // Token round-trip
    const copiedToken = copyDesignToken(source, { tokenId: "token" });
    const tokenTarget = {
      assets: new Map(),
      breakpoints: new Map([
        ["target-base", { id: "target-base", label: "Base" }],
      ]),
      styleSources: new Map(),
      styleSourceSelections: new Map(),
      styles: new Map<string, StyleDecl>(),
    };
    let nextId = 0;
    const tokenMutation = pasteDesignToken(
      tokenTarget,
      { data: copiedToken.data },
      { createId: () => `tok-${nextId++}` }
    );
    const pastedTokenState = applyBuilderPatchTransactions(tokenTarget, [
      { id: "paste-token", payload: tokenMutation.payload },
    ]).state;
    const pastedCondBp = Array.from(
      pastedTokenState.breakpoints?.values() ?? []
    ).find((bp) => bp.condition === expectedCondition);
    expect(pastedCondBp, condition).toBeDefined();
    const pastedRootId =
      pastedTokenState.styleSourceSelections?.get(ROOT_INSTANCE_ID)?.values[0];
    expect(pastedRootId, condition).toBeDefined();
    expect(
      pastedTokenState.styles?.get(
        `${pastedRootId}:${pastedCondBp?.id}:@keyframes pulse:`
      )?.value,
      condition
    ).toEqual(pulseKf);
    expect(
      pastedTokenState.styles?.get(
        `${tokenMutation.result.tokenId}:${pastedCondBp?.id}:animationName:`
      )?.value,
      condition
    ).toEqual({ type: "unparsed", value: "pulse" });

    // Local style round-trip
    const copiedLocal = copyStyleSourceTransfer(source, {
      styleSourceId: "local",
      sourceType: "local",
    });
    const localTarget = {
      assets: new Map(),
      instances: new Map([
        [
          "box",
          {
            type: "instance" as const,
            id: "box",
            component: "Box",
            children: [],
          },
        ],
      ]),
      breakpoints: new Map([
        ["target-base", { id: "target-base", label: "Base" }],
      ]),
      styleSources: new Map(),
      styleSourceSelections: new Map(),
      styles: new Map<string, StyleDecl>(),
    };
    let localNextId = 0;
    const localMutation = pasteStyleSourceTransfer(
      localTarget,
      { data: copiedLocal.data, instanceId: "box" },
      { createId: () => `loc-${localNextId++}` }
    );
    const pastedLocalState = applyBuilderPatchTransactions(localTarget, [
      { id: "paste-local", payload: localMutation.payload },
    ]).state;
    const pastedLocalCondBp = Array.from(
      pastedLocalState.breakpoints?.values() ?? []
    ).find((bp) => bp.condition === expectedCondition);
    expect(pastedLocalCondBp, condition).toBeDefined();
    const pastedLocalRootId =
      pastedLocalState.styleSourceSelections?.get(ROOT_INSTANCE_ID)?.values[0];
    const pastedLocalSourceId =
      "styleSourceId" in localMutation.result
        ? localMutation.result.styleSourceId
        : undefined;
    expect(pastedLocalSourceId, condition).toBeDefined();
    expect(
      pastedLocalState.styles?.get(
        `${pastedLocalRootId}:${pastedLocalCondBp?.id}:@keyframes pulse:`
      )?.value,
      condition
    ).toEqual(pulseKf);
    expect(
      pastedLocalState.styles?.get(
        `${pastedLocalSourceId}:${pastedLocalCondBp?.id}:animationName:`
      )?.value,
      condition
    ).toEqual({ type: "unparsed", value: "pulse" });

    // Same-project paste reuses the existing conditional breakpoint and
    // identical @keyframes without duplicating breakpoints or forking names.
    let sameProjectNextId = 0;
    const sameProjectMutation = pasteDesignToken(
      source,
      { data: copiedToken.data },
      { createId: () => `same-${sameProjectNextId++}` }
    );
    const sameProjectState = applyBuilderPatchTransactions(source, [
      { id: "paste-same-project", payload: sameProjectMutation.payload },
    ]).state;
    expect(sameProjectState.breakpoints?.size, condition).toBe(
      source.breakpoints.size
    );
    expect(
      Array.from(sameProjectState.styles?.values() ?? [])
        .filter((decl) => decl.property.startsWith("@keyframes "))
        .map((decl) => decl.property),
      condition
    ).toEqual(["@keyframes pulse"]);
    expect(
      sameProjectState.styles?.get(
        `${sameProjectMutation.result.tokenId}:cond:animationName:`
      )?.value,
      condition
    ).toEqual({ type: "unparsed", value: "pulse" });
  }
});

test("keeps an existing base ID when it matches an incoming breakpoint ID", () => {
  const copied = copyDesignToken(
    {
      assets: new Map(),
      breakpoints: new Map([
        ["base", { id: "base", label: "Base" }],
        ["small", { id: "small", label: "Small", maxWidth: 600 }],
      ]),
      styleSources: new Map([
        ["token", { id: "token", type: "token", name: "Button" }],
      ]),
      styleSourceSelections: new Map(),
      styles: styleMap([
        style("token", "base", "color", "red"),
        style("token", "small", "paddingTop", "12px"),
      ]),
    },
    { tokenId: "token" }
  );
  const parsed = parseTokenTransferData(copied.data);
  if (!parsed.valid) {
    throw new Error("Missing token");
  }
  const baseId = parsed.data.fragment.breakpoints.find(
    (bp) => bp.maxWidth === 600
  )!.id;
  const target = {
    assets: new Map(),
    breakpoints: new Map([[baseId, { id: baseId, label: "Base" }]]),
    styleSources: new Map(),
    styleSourceSelections: new Map(),
    styles: new Map(),
  };
  let index = 0;
  const mutation = pasteDesignToken(
    target,
    { data: copied.data },
    { createId: () => "id" + index++ }
  );
  const pasted = applyBuilderPatchTransactions(target, [
    { id: "paste", payload: mutation.payload },
  ]).state;
  expect(
    [...pasted.styles!.values()].find((s) => s.property === "color")
      ?.breakpointId
  ).toBe(baseId);
});

test("copying a token retains the visible keyframe when a later definition is hidden", () => {
  const keyframes = (hidden: boolean) => ({
    type: "keyframes" as const,
    ...(hidden ? { hidden: true } : {}),
    value: [
      {
        offset: 0,
        styles: {
          opacity: {
            type: "unit" as const,
            unit: "number" as const,
            value: hidden ? 0.9 : 0.2,
          },
        },
      },
    ],
  });
  const copied = copyDesignToken(
    {
      assets: new Map(),
      breakpoints: new Map([["base", { id: "base", label: "Base" }]]),
      styleSources: new Map([
        ["token", { type: "token", id: "token", name: "Pulse" }],
        ["first", { type: "local", id: "first" }],
        ["second", { type: "local", id: "second" }],
      ]),
      styleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["first", "second"] },
        ],
      ]),
      styles: styleMap([
        style("token", "base", "animationName", "pulse"),
        {
          styleSourceId: "first",
          breakpointId: "base",
          property: "@keyframes pulse",
          value: keyframes(false),
        },
        {
          styleSourceId: "second",
          breakpointId: "base",
          property: "@keyframes pulse",
          value: keyframes(true),
        },
      ]),
    },
    { tokenId: "token" }
  );
  expect(copied.data).toContain("@keyframes pulse");
  expect(copied.data).toContain("opacity: 0.2");
  expect(copied.data).not.toContain("opacity: 0.9");
});
