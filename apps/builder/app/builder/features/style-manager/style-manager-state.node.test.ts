import { describe, expect, test } from "vitest";
import {
  ROOT_INSTANCE_ID,
  type Breakpoint,
  type StyleDecl,
} from "@webstudio-is/sdk";
import { toValue } from "@webstudio-is/css-engine";
import {
  createDeclarationSearchMatcher,
  createBooleanDeclarationMatcher,
  parseStyleManagerQuery,
  matchesStyleManagerQuery,
  allSearchScopes,
  getSelectionState,
  getDeclarationSections,
  resolveDeclarationDraft,
  resolveStyleSourceEntries,
  resolveVariablePreviewValue,
} from "./style-manager-state";

const baseBp: Breakpoint = { id: "base", label: "Base" };
const mobileBp: Breakpoint = { id: "mobile", label: "Mobile", maxWidth: 479 };
const breakpoints = new Map<string, Breakpoint>([
  [baseBp.id, baseBp],
  [mobileBp.id, mobileBp],
]);

test("boolean style searches respect scope and grouped free text", () => {
  const { query } = parseStyleManagerQuery(
    "in:property AND (color OR padding)"
  );
  expect(matchesStyleManagerQuery(query, "property", "background-color")).toBe(
    true
  );
  expect(matchesStyleManagerQuery(query, "property", "padding-left")).toBe(
    true
  );
  expect(matchesStyleManagerQuery(query, "value", "color")).toBe(false);
  expect(matchesStyleManagerQuery(query, "property", "margin")).toBe(false);
  const matches = createBooleanDeclarationMatcher(query);
  const entry = {
    property: "background-color",
    styleSourceId: "card",
    value: { type: "keyword", value: "red" },
    sourceColor: "local",
    originLabel: "Base",
  } as const;
  expect(matches(entry)).toBe(true);
  expect(matches({ ...entry, property: "margin-top" })).toBe(false);
  expect(matches({ ...entry, property: "--color" })).toBe(false);
});

describe("Style Manager condition cascade and source cues", () => {
  test("keeps an untyped override untyped and excludes inactive conditions", () => {
    const base: StyleDecl = {
      styleSourceId: "card",
      breakpointId: "base",
      property: "--gap",
      type: "dimension",
      value: { type: "unit", value: 10, unit: "px" },
    };
    const declarations: StyleDecl[] = [
      base,
      { ...base, breakpointId: "mobile", type: undefined },
      { ...base, property: "--dark", modes: ["legacy"] },
      { ...base, property: "--hover", state: ":hover" },
    ];
    const entries = resolveStyleSourceEntries({
      styleSourceId: "card",
      stylesBySource: new Map([["card", declarations]]),
      styleSources: new Map(),
      styleSourceSelections: new Map(),
      breakpoints,
      selectedBreakpointId: "mobile",
      selectedState: undefined,
    });
    expect(
      Array.from(entries.values(), ({ property, type }) => [property, type])
    ).toEqual([["--gap", undefined]]);
  });

  test("shows local and inherited values at the selected breakpoint and state", () => {
    const decls: StyleDecl[] = [
      {
        styleSourceId: "tok-card",
        breakpointId: "base",
        property: "color",
        value: { type: "keyword", value: "blue" },
      },
      {
        styleSourceId: "tok-card",
        breakpointId: "mobile",
        state: ":hover",
        property: "color",
        value: { type: "keyword", value: "yellow" },
      },
    ];
    const resolveColor = (
      selectedBreakpointId: string,
      selectedState?: string
    ) =>
      resolveStyleSourceEntries({
        styleSourceId: "tok-card",
        stylesBySource: new Map([["tok-card", decls]]),
        styleSources: new Map(),
        styleSourceSelections: new Map(),
        breakpoints,
        selectedBreakpointId,
        selectedState,
      }).get("color")!;

    const hoverView = resolveColor("mobile", ":hover");
    expect(hoverView.sourceColor).toBe("local");
    expect(toValue(hoverView.value)).toBe("yellow");

    const mobileView = resolveColor("mobile");
    expect(mobileView.sourceColor).toBe("remote");
    expect(toValue(mobileView.value)).toBe("blue");
  });

  test("Global root breaks ties by source order even when the style index is reversed", () => {
    const local: StyleDecl = {
      styleSourceId: "local",
      breakpointId: "base",
      property: "color",
      value: { type: "keyword", value: "red" },
    };
    const token: StyleDecl = {
      ...local,
      styleSourceId: "token",
      value: { type: "keyword", value: "blue" },
    };
    const entries = resolveStyleSourceEntries({
      styleSourceId: ROOT_INSTANCE_ID,
      stylesBySource: new Map([
        ["token", [token]],
        ["local", [local]],
      ]),
      styleSources: new Map([["local", { type: "local", id: "local" }]]),
      styleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["local", "token"] },
        ],
      ]),
      breakpoints,
      selectedBreakpointId: "base",
      selectedState: undefined,
    });
    expect(entries.get("color")).toMatchObject({
      sourceColor: "overwritten",
      exactDecl: local,
      value: local.value,
    });
  });

  test("resolves var() preview values safely including cycles", () => {
    const vars = new Map([
      ["--a", { type: "var" as const, value: "b" }],
      ["--b", { type: "keyword" as const, value: "red" }],
      [
        "--cycle",
        {
          type: "var" as const,
          value: "cycle",
          fallback: { type: "keyword" as const, value: "blue" },
        },
      ],
    ]);
    expect(
      toValue(resolveVariablePreviewValue({ type: "var", value: "a" }, vars)!)
    ).toBe("red");
    expect(
      toValue(
        resolveVariablePreviewValue({ type: "var", value: "cycle" }, vars)!
      )
    ).toBe("blue");
  });
});

test("scoped queries keep the search text separate from the selected filters", () => {
  for (const value of ["", "in:", "in:all ", "in:va"]) {
    const { query, scopes } = parseStyleManagerQuery(value);
    expect(query.text).toBe("");
    expect(scopes).toBe(allSearchScopes);
  }
  expect(parseStyleManagerQuery("in:all in:token Cards").scopes).toEqual(
    new Set(["token"])
  );
  const { query, scopes } = parseStyleManagerQuery(
    "in:variable,value --brand in:local-styles"
  );
  expect(query.text).toBe("--brand");
  expect(scopes).toEqual(new Set(["variable", "value", "local-styles"]));
  expect(parseStyleManagerQuery("in:property display").scopes).toEqual(
    new Set(["property"])
  );
  expect(parseStyleManagerQuery("1s, 2s").query.text).toBe("1s, 2s");
});

test("scope lists keep pasted CSS functions and commas intact", () => {
  const css = "var(--name, fn(1, in:token blue)), 2s";
  const { query, scopes } = parseStyleManagerQuery("in:variable, value " + css);
  expect(scopes).toEqual(new Set(["variable", "value"]));
  expect(query.text).toBe(css);
});

test("declaration search combines only checked name and value scopes", () => {
  const matches = createDeclarationSearchMatcher(
    " Color ",
    new Set(["variable", "value"])
  );
  const entry = {
    property: "color",
    styleSourceId: "card",
    value: { type: "keyword", value: "red" },
    sourceColor: "local",
    originLabel: "Base",
  } as const;
  expect(matches(entry)).toBe(false);
  expect(matches({ ...entry, property: "--color" })).toBe(true);
  expect(
    matches({
      ...entry,
      property: "background-color",
      value: { type: "var", value: "color" },
    })
  ).toBe(true);
  expect(matches({ ...entry, property: "--space" })).toBe(false);
});

test("select all reflects only the current results, including partial selections", () => {
  const selected = new Set(["a", "hidden"]);
  expect(getSelectionState([], selected)).toBe(false);
  expect(getSelectionState(["b"], selected)).toBe(false);
  expect(getSelectionState(["a", "b"], selected)).toBe("indeterminate");
  expect(getSelectionState(["a"], selected)).toBe(true);
});

test("creating a declaration checks the full source but permits inherited overrides", () => {
  const declarations: StyleDecl[] = [
    {
      styleSourceId: "card",
      breakpointId: "base",
      property: "backgroundColor",
      value: { type: "keyword", value: "red" },
    },
    {
      styleSourceId: "card",
      breakpointId: "base",
      property: "--Brand",
      value: { type: "unparsed", value: "red" },
    },
  ];
  const entries = (selectedBreakpointId: string) =>
    resolveStyleSourceEntries({
      styleSourceId: "card",
      stylesBySource: new Map([["card", declarations]]),
      styleSources: new Map(),
      styleSourceSelections: new Map(),
      breakpoints,
      selectedBreakpointId,
      selectedState: undefined,
    });
  for (const [name, property] of [
    [" backgroundColor ", "background-color"],
    ["background-color", "background-color"],
    [" --Brand ", "--Brand"],
  ]) {
    expect(resolveDeclarationDraft(name, entries("base"))).toEqual({
      property,
      duplicate: true,
    });
    expect(resolveDeclarationDraft(name, entries("mobile"))).toEqual({
      property,
      duplicate: false,
    });
  }
  expect(resolveDeclarationDraft("--brand", entries("base"))).toEqual({
    property: "--brand",
    duplicate: false,
  });
});

test("select all follows expanded sections, mixed groups and search results", () => {
  const declarations: StyleDecl[] = [
    "--gap",
    "--brand",
    "display",
    "color",
  ].map((property) => ({
    styleSourceId: "card",
    breakpointId: "base",
    property: property as StyleDecl["property"],
    value: { type: "keyword", value: property === "display" ? "grid" : "red" },
  }));
  const entries = resolveStyleSourceEntries({
    styleSourceId: "card",
    stylesBySource: new Map([["card", declarations]]),
    styleSources: new Map(),
    styleSourceSelections: new Map(),
    breakpoints,
    selectedBreakpointId: "base",
    selectedState: undefined,
  });
  const sections = ({ groupOpen = false, query = "" } = {}) =>
    getDeclarationSections({
      entries,
      groups: [
        {
          id: "g",
          name: "Brand",
          styleSourceId: "card",
          properties: ["--brand", "color"],
        },
      ],
      collapsedGroups: new Set(groupOpen ? [] : ["g"]),
      query,
    });
  const names = sections().visibleEntries.map((entry) => entry.property);
  expect(names).toEqual(["--gap", "display"]);
  expect(getSelectionState(names, new Set(["display"]))).toBe("indeterminate");
  expect(
    sections({ groupOpen: true }).visibleEntries.map((entry) => entry.property)
  ).toEqual(["--gap", "display", "--brand", "color"]);
  expect(
    sections({ query: " GRID " }).visibleEntries.map((entry) => entry.property)
  ).toEqual(["display"]);
  expect(
    sections({ query: "brand" }).visibleEntries.map((entry) => entry.property)
  ).toEqual(["--brand"]);
  expect(sections({ query: "brand" }).sections[0]?.isGroupOpen).toBe(true);
  expect(
    sections({ query: "red" }).visibleEntries.map((entry) => entry.property)
  ).toEqual(["--gap", "--brand", "color"]);
  expect(sections({ query: "  " }).visibleEntries).toEqual(
    sections().visibleEntries
  );
  expect(sections({ query: "  " }).sections[0]?.isGroupOpen).toBe(false);
  expect(sections({ query: "brand" }).noResults).toBe(false);
  expect(sections({ query: "missing" }).noResults).toBe(true);
  const { query } = parseStyleManagerQuery(
    "in:property AND (color OR display)"
  );
  expect(
    getDeclarationSections({
      entries,
      groups: [],
      collapsedGroups: new Set(),
      query: query.text,
      matchEntry: createBooleanDeclarationMatcher(query),
    }).visibleEntries.map((entry) => entry.property)
  ).toEqual(["color", "display"]);
});
