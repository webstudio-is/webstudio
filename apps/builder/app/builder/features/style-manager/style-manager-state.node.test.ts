import { describe, expect, test } from "vitest";
import {
  ROOT_INSTANCE_ID,
  getStyleDeclKey,
  type Breakpoint,
  type StyleDecl,
  type StyleManagerMode,
  type StyleSourceSelection,
} from "@webstudio-is/sdk";
import { toValue } from "@webstudio-is/css-engine";
import {
  getComputedStyleDecl,
  type StyleObjectModel,
} from "~/shared/style-object-model";
import {
  $selectedModeIds,
  $validSelectedModeIds,
  clearSelectedModes,
  toggleSelectedMode,
} from "~/shared/nano-states/modes";
import { $projectSettings } from "~/shared/sync/data-stores";
import {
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

const darkMode: StyleManagerMode = {
  id: "m-dark",
  name: "theme",
  value: "dark",
};
const lightMode: StyleManagerMode = {
  id: "m-light",
  name: "theme",
  value: "light",
};
const compactMode: StyleManagerMode = {
  id: "m-compact",
  name: "density",
  value: "compact",
};
const modes = [lightMode, darkMode, compactMode];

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
      { ...base, property: "--dark", modes: [darkMode.id] },
      { ...base, property: "--hover", state: ":hover" },
    ];
    const entries = resolveStyleSourceEntries({
      styleSourceId: "card",
      styles: new Map(
        declarations.map((decl) => [getStyleDeclKey(decl), decl])
      ),
      styleSources: new Map(),
      styleSourceSelections: new Map(),
      breakpoints,
      selectedBreakpointId: "mobile",
      selectedState: undefined,
      selectedModeIds: [],
      modes,
    });
    expect(
      entries.variables.map(({ property, type }) => [property, type])
    ).toEqual([["--gap", undefined]]);
  });

  test("resolves breakpoint + independent modes + combined mode + state with accurate local/remote/overwritten cues", () => {
    const decls: StyleDecl[] = [
      {
        styleSourceId: "tok-card",
        breakpointId: "base",
        property: "color",
        value: { type: "keyword", value: "blue" },
      },
      {
        styleSourceId: "tok-card",
        breakpointId: "base",
        modes: [darkMode.id],
        property: "color",
        value: { type: "keyword", value: "navy" },
      },
      {
        styleSourceId: "tok-card",
        breakpointId: "base",
        modes: [compactMode.id],
        property: "color",
        value: { type: "keyword", value: "green" },
      },
      {
        styleSourceId: "tok-card",
        breakpointId: "base",
        modes: [darkMode.id, compactMode.id],
        property: "color",
        value: { type: "keyword", value: "purple" },
      },
      {
        styleSourceId: "tok-card",
        breakpointId: "mobile",
        state: ":hover",
        modes: [darkMode.id],
        property: "color",
        value: { type: "keyword", value: "yellow" },
      },
    ];
    const styles = new Map(decls.map((d) => [getStyleDeclKey(d), d]));
    const selections = new Map<string, StyleSourceSelection>();

    // Base + dark -> exact match -> local
    const darkView = resolveStyleSourceEntries({
      styleSourceId: "tok-card",
      styles,
      styleSources: new Map(),
      styleSourceSelections: selections,
      breakpoints,
      selectedBreakpointId: "base",
      selectedState: undefined,
      selectedModeIds: [darkMode.id],
      modes,
    });
    expect(darkView.properties[0].sourceColor).toBe("local");
    expect(toValue(darkView.properties[0].value)).toBe("navy");
    expect(darkView.properties[0].originLabel).toBe("Base · theme=dark");

    // Base + dark + compact -> combined beats both singles -> local purple
    const combinedView = resolveStyleSourceEntries({
      styleSourceId: "tok-card",
      styles,
      styleSources: new Map(),
      styleSourceSelections: selections,
      breakpoints,
      selectedBreakpointId: "base",
      selectedState: undefined,
      selectedModeIds: [darkMode.id, compactMode.id],
      modes,
    });
    expect(combinedView.properties[0].sourceColor).toBe("local");
    expect(toValue(combinedView.properties[0].value)).toBe("purple");

    // Mobile + dark + :hover -> exact match -> local yellow
    const hoverView = resolveStyleSourceEntries({
      styleSourceId: "tok-card",
      styles,
      styleSources: new Map(),
      styleSourceSelections: selections,
      breakpoints,
      selectedBreakpointId: "mobile",
      selectedState: ":hover",
      selectedModeIds: [darkMode.id],
      modes,
    });
    expect(hoverView.properties[0].sourceColor).toBe("local");
    expect(toValue(hoverView.properties[0].value)).toBe("yellow");

    // Mobile + dark (no :hover) -> cascades from Base dark -> remote navy
    const mobileDarkView = resolveStyleSourceEntries({
      styleSourceId: "tok-card",
      styles,
      styleSources: new Map(),
      styleSourceSelections: selections,
      breakpoints,
      selectedBreakpointId: "mobile",
      selectedState: undefined,
      selectedModeIds: [darkMode.id],
      modes,
    });
    expect(mobileDarkView.properties[0].sourceColor).toBe("remote");
    expect(toValue(mobileDarkView.properties[0].value)).toBe("navy");
  });

  test("StyleObjectModel respects nested section mode overrides, equal-arity order, and combined precedence", () => {
    const decls: StyleDecl[] = [
      {
        styleSourceId: "tok-card",
        breakpointId: "base",
        property: "color",
        value: { type: "keyword", value: "black" },
      },
      {
        styleSourceId: "tok-card",
        breakpointId: "base",
        modes: [lightMode.id],
        property: "color",
        value: { type: "keyword", value: "gray" },
      },
      {
        styleSourceId: "tok-card",
        breakpointId: "base",
        modes: [darkMode.id],
        property: "color",
        value: { type: "keyword", value: "white" },
      },
      {
        styleSourceId: "tok-card",
        breakpointId: "base",
        modes: [compactMode.id],
        property: "color",
        value: { type: "keyword", value: "silver" },
      },
    ];
    const baseModel: StyleObjectModel = {
      styles: new Map(decls.map((d) => [getStyleDeclKey(d), d])),
      nestedTagStyles: new Map(),
      styleSourceSelections: new Map([
        ["card", { instanceId: "card", values: ["tok-card"] }],
      ]),
      styleSourceSelectionOrder: new Map([["card", 0]]),
      tagStyleIds: new Map(),
      presetStyles: new Map(),
      instanceTags: new Map([["card", "div"]]),
      instanceComponents: new Map([["card", "Box"]]),
      matchingBreakpoints: ["base"],
      matchingStates: new Set(),
      modes,
      selectedModeIds: [darkMode.id, compactMode.id],
      // Card is inside a section overriding theme=light while inheriting density=compact
      activeModeIdsByInstanceId: new Map([
        ["card", [lightMode.id, compactMode.id]],
      ]),
    };

    // compactMode (index 2) is defined after lightMode (index 0) -> later defined mode wins
    const resolved = getComputedStyleDecl({
      model: baseModel,
      instanceSelector: ["card", "section", ROOT_INSTANCE_ID],
      styleSourceId: "tok-card",
      property: "color",
    });
    expect(toValue(resolved.computedValue)).toBe("silver");
    expect(resolved.source.modes).toEqual([compactMode.id]);

    // Section overriding only theme=light (no compact) resolves lightMode over dark editing context
    const lightSectionModel: StyleObjectModel = {
      ...baseModel,
      selectedModeIds: [darkMode.id],
      activeModeIdsByInstanceId: new Map([["card", [lightMode.id]]]),
    };
    const resolvedLight = getComputedStyleDecl({
      model: lightSectionModel,
      instanceSelector: ["card", "section", ROOT_INSTANCE_ID],
      styleSourceId: "tok-card",
      property: "color",
    });
    expect(toValue(resolvedLight.computedValue)).toBe("gray");
    expect(resolvedLight.source.modes).toEqual([lightMode.id]);
  });

  test("toggles independent modes together while switching mutually exclusive values on the same attribute", () => {
    $projectSettings.set({
      meta: {},
      compiler: {},
      styleManager: {
        collections: [],
        variableGroups: [],
        modes,
        siteModeIds: [],
      },
    });
    clearSelectedModes();

    toggleSelectedMode(darkMode.id);
    expect($validSelectedModeIds.get()).toEqual([darkMode.id]);

    // Independent attribute adds alongside dark
    toggleSelectedMode(compactMode.id);
    expect($validSelectedModeIds.get()).toEqual([compactMode.id, darkMode.id]);

    // Same attribute (theme=light) replaces theme=dark while keeping density=compact
    toggleSelectedMode(lightMode.id);
    expect($validSelectedModeIds.get()).toEqual([compactMode.id, lightMode.id]);

    // Clicking active mode toggles it off
    toggleSelectedMode(lightMode.id);
    expect($validSelectedModeIds.get()).toEqual([compactMode.id]);

    // Stale/deleted mode IDs are automatically filtered out
    $selectedModeIds.set(["deleted-id", compactMode.id]);
    expect($validSelectedModeIds.get()).toEqual([compactMode.id]);
    clearSelectedModes();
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
      styles: new Map(
        declarations.map((decl) => [getStyleDeclKey(decl), decl])
      ),
      styleSources: new Map(),
      styleSourceSelections: new Map(),
      breakpoints,
      selectedBreakpointId,
      selectedState: undefined,
      selectedModeIds: [],
      modes,
    });
  for (const [name, variable, property] of [
    [" backgroundColor ", false, "background-color"],
    ["background-color", false, "background-color"],
    [" Brand ", true, "--Brand"],
    ["--Brand", true, "--Brand"],
  ] as const) {
    expect(
      resolveDeclarationDraft({ name, variable }, entries("base"))
    ).toEqual({ property, duplicate: true });
    expect(
      resolveDeclarationDraft({ name, variable }, entries("mobile"))
    ).toEqual({ property, duplicate: false });
  }
  expect(
    resolveDeclarationDraft({ name: "brand", variable: true }, entries("base"))
  ).toEqual({ property: "--brand", duplicate: false });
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
    styles: new Map(declarations.map((decl) => [getStyleDeclKey(decl), decl])),
    styleSources: new Map(),
    styleSourceSelections: new Map(),
    breakpoints,
    selectedBreakpointId: "base",
    selectedState: undefined,
    selectedModeIds: [],
    modes,
  });
  const sections = ({
    variablesOpen = false,
    propertiesOpen = false,
    groupOpen = false,
    query = "",
  } = {}) =>
    getDeclarationSections({
      entries,
      groups: [
        {
          id: "g",
          name: "Brand",
          styleSourceId: "card",
          variables: ["--brand", "color"],
        },
      ],
      variablesOpen,
      propertiesOpen,
      collapsedGroups: new Set(groupOpen ? [] : ["g"]),
      query,
    });
  expect(sections().visibleEntries).toEqual([]);
  const properties = sections({ propertiesOpen: true }).visibleEntries.map(
    (entry) => entry.property
  );
  expect(properties).toEqual(["display"]);
  expect(getSelectionState(properties, new Set(["display"]))).toBe(true);
  expect(
    sections({ variablesOpen: true }).visibleEntries.map(
      (entry) => entry.property
    )
  ).toEqual(["--gap"]);
  expect(
    sections({ groupOpen: true }).visibleEntries.map((entry) => entry.property)
  ).toEqual(["--brand", "color"]);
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
  expect(sections({ query: "  " }).visibleEntries).toEqual([]);
  expect(sections({ query: "  " }).sections[0]?.isGroupOpen).toBe(false);
  expect(sections({ query: "brand" }).noResults).toBe(false);
  expect(sections({ query: "missing" }).noResults).toBe(true);
});
