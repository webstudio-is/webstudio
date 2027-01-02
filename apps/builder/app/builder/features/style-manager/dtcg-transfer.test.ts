import { afterAll, afterEach, describe, expect, test, vi } from "vitest";
import { toValue } from "@webstudio-is/css-engine";
import { createDefaultPages } from "@webstudio-is/project-build";
import type { Project } from "@webstudio-is/project";
import {
  ROOT_INSTANCE_ID,
  generateCss,
  getStyleDeclKey,
  type Instance,
  type StyleDecl,
  type StyleManagerData,
  type StyleSource,
  type StyleSourceSelection,
} from "@webstudio-is/sdk";
import { __testing__ as builderApiTesting } from "~/shared/builder-api";
import {
  $breakpoints,
  $instances,
  $pages,
  $project,
  $props,
  $styleManager,
  $styleSourceSelections,
  $styleSources,
  $styles,
} from "~/shared/sync/data-stores";
import {
  $authPermit,
  $builderMode,
  $selectedBreakpointId,
  $selectedPageId,
} from "~/shared/nano-states";
import { registerContainers } from "~/shared/sync/sync-stores";
import {
  createDefaultDtcgImportSelection,
  exportStyleManagerToDtcg,
  getDtcgStyleManagerImportConflicts,
  importDtcgStyleManager,
  inspectDtcgImportSource,
  planDtcgStyleManagerImport,
} from "./dtcg-transfer";

registerContainers();
afterAll(builderApiTesting.useLocalApi());

const resolverFixture = {
  $schema: "https://www.designtokens.org/schemas/2025.10/resolver.json",
  name: "Brand",
  version: "2025.10",
  sets: {
    base: { sources: [{ $ref: "#/$defs/base.tokens.json" }] },
  },
  modifiers: {
    density: {
      default: "comfortable",
      contexts: {
        comfortable: [{ $ref: "#/$defs/density~1comfortable.tokens.json" }],
        compact: [{ $ref: "#/$defs/density~1compact.tokens.json" }],
      },
    },
    theme: {
      default: "light",
      contexts: {
        light: [{ $ref: "#/$defs/theme~1light.tokens.json" }],
        dark: [{ $ref: "#/$defs/theme~1dark.tokens.json" }],
        sunset: [{ $ref: "#/$defs/theme~1sunset.tokens.json" }],
      },
    },
  },
  resolutionOrder: [
    { $ref: "#/sets/base" },
    { $ref: "#/modifiers/density" },
    { $ref: "#/modifiers/theme" },
  ],
  $defs: {
    "base.tokens.json": {
      color: {
        accent: {
          $type: "color",
          $value: { colorSpace: "srgb", components: [0.1, 0.3, 0.9] },
        },
      },
      space: {
        md: { $type: "dimension", $value: { value: 16, unit: "px" } },
      },
    },
    "density/comfortable.tokens.json": {
      space: {
        pad: { $type: "dimension", $value: { value: 12, unit: "px" } },
      },
    },
    "density/compact.tokens.json": {
      space: {
        pad: { $type: "dimension", $value: { value: 8, unit: "px" } },
      },
    },
    "theme/light.tokens.json": {
      color: {
        surface: {
          $type: "color",
          $value: { colorSpace: "srgb", components: [1, 1, 1] },
        },
      },
    },
    "theme/dark.tokens.json": {
      color: {
        surface: {
          $type: "color",
          $value: { colorSpace: "srgb", components: [0.05, 0.06, 0.09] },
        },
      },
    },
    "theme/sunset.tokens.json": {
      color: {
        accent: {
          $type: "color",
          $value: { colorSpace: "srgb", components: [0.95, 0.4, 0.2] },
        },
      },
    },
  },
};

const seedStores = () => {
  const pages = createDefaultPages({ rootInstanceId: "body" });
  const instances: Instance[] = [
    { type: "instance", id: "body", component: "Body", children: [] },
  ];
  const styleSources: StyleSource[] = [
    { id: "root-local", type: "local" },
    { id: "tok-existing-dark", type: "token", name: "Existing Dark" },
  ];
  const selections: StyleSourceSelection[] = [
    { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
  ];
  const decls: StyleDecl[] = [
    {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "--color-accent",
      type: "color",
      value: { type: "rgb", r: 0, g: 0, b: 0, alpha: 1 },
    },
    {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "--untyped-var",
      value: { type: "unparsed", value: "1px solid red" },
    },
    {
      styleSourceId: "tok-existing-dark",
      breakpointId: "base",
      property: "--color-surface",
      type: "color",
      value: { type: "rgb", r: 10, g: 10, b: 10, alpha: 1 },
    },
    {
      styleSourceId: "tok-existing-dark",
      breakpointId: "base",
      property: "paddingLeft",
      value: { type: "unit", value: 12, unit: "px" },
    },
  ];
  const styleManager: StyleManagerData = {
    groups: [
      { id: "grp-dark", name: "Dark Group", tokenIds: ["tok-existing-dark"] },
    ],
    themes: [
      { id: "theme-dark", name: "dark", tokenIds: ["tok-existing-dark"] },
    ],
    activeThemeId: "theme-dark",
  };

  $project.set({ id: "p1", title: "Test" } as Project);
  $authPermit.set("own");
  $builderMode.set("design");
  $pages.set(pages);
  $selectedPageId.set(pages.homePageId);
  $instances.set(new Map(instances.map((i) => [i.id, i])));
  $breakpoints.set(new Map([["base", { id: "base", label: "Base" }]]));
  $selectedBreakpointId.set("base");
  $styleSources.set(new Map(styleSources.map((s) => [s.id, s])));
  $styleSourceSelections.set(new Map(selections.map((s) => [s.instanceId, s])));
  $styles.set(new Map(decls.map((d) => [getStyleDeclKey(d), d])));
  $props.set(new Map());
  $styleManager.set(styleManager);
};

const withGeneratedThemeCss = (
  themeNames: ReadonlyArray<string>,
  run: (sections: Record<string, HTMLElement>) => void
) => {
  const { cssText } = generateCss({
    assets: new Map(),
    instances: $instances.get(),
    props: $props.get(),
    breakpoints: $breakpoints.get(),
    styles: $styles.get(),
    styleSources: $styleSources.get(),
    styleSourceSelections: $styleSourceSelections.get(),
    styleManager: $styleManager.get(),
    componentMetas: new Map(),
    assetBaseUrl: "",
    atomic: false,
  });
  const styleEl = document.createElement("style");
  styleEl.textContent = cssText;
  document.head.appendChild(styleEl);
  const sections: Record<string, HTMLElement> = {};
  for (const themeName of themeNames) {
    const section = document.createElement("section");
    section.setAttribute("data-theme", themeName);
    document.body.appendChild(section);
    sections[themeName] = section;
  }
  const previousRootTheme = document.documentElement.getAttribute("data-theme");
  try {
    run(sections);
  } finally {
    if (previousRootTheme === null) {
      document.documentElement.removeAttribute("data-theme");
    } else {
      document.documentElement.setAttribute("data-theme", previousRootTheme);
    }
    for (const section of Object.values(sections)) {
      section.remove();
    }
    styleEl.remove();
  }
};

afterEach(() => {
  vi.restoreAllMocks();
  $styleSources.set(new Map());
  $styleSourceSelections.set(new Map());
  $styles.set(new Map());
  $props.set(new Map());
  $styleManager.set({ groups: [], themes: [] });
});

describe("DTCG 2025.10 Style Manager import and export", () => {
  test("selects theme modifier by default and detects conflicts for shared TokenConflictDialog", () => {
    seedStores();
    const inspection = inspectDtcgImportSource({ document: resolverFixture });
    expect(inspection.kind).toBe("resolver");
    if (inspection.kind !== "resolver") {
      return;
    }

    const selection = createDefaultDtcgImportSelection(inspection);
    expect(selection.themeModifierName).toBe("theme");
    expect(selection.fixedContexts).toEqual({ density: "comfortable" });

    const previewPlan = planDtcgStyleManagerImport({
      document: resolverFixture,
      selection,
      styles: $styles.get(),
      styleSources: $styleSources.get(),
      styleSourceSelections: $styleSourceSelections.get(),
      styleManager: $styleManager.get(),
      breakpointId: "base",
      conflictResolution: "ours",
    });
    expect(previewPlan.errors).toEqual([]);
    expect(previewPlan.counts.baseConflicts).toBe(1);
    expect(previewPlan.counts.themeConflicts).toBe(1);
    expect(previewPlan.counts.themeCreate).toBe(2);
    expect(getDtcgStyleManagerImportConflicts(previewPlan)).toEqual([
      { tokenName: "--color-accent" },
      { tokenName: "dark" },
    ]);

    // "theirs" uses the established -1 suffix convention from getUniqueNameWithSuffix
    const theirsPlan = planDtcgStyleManagerImport({
      document: resolverFixture,
      selection,
      styles: $styles.get(),
      styleSources: $styleSources.get(),
      styleSourceSelections: $styleSourceSelections.get(),
      styleManager: $styleManager.get(),
      breakpointId: "base",
      conflictResolution: "theirs",
    });
    expect(
      theirsPlan.baseVariables.find(
        (item) => item.sourceProperty === "--color-accent"
      )?.property
    ).toBe("--color-accent-1");
    expect(
      theirsPlan.themes.find((theme) => theme.contextName === "dark")
        ?.targetThemeName
    ).toBe("dark-1");
    expect(getDtcgStyleManagerImportConflicts(theirsPlan)).toEqual([
      { tokenName: "--color-accent" },
      { tokenName: "dark" },
    ]);
  });

  test.each(["ours", "theirs", "merge"] as const)(
    "resolves DTCG import conflicts through TokenConflictDialog with %s",
    async (resolution) => {
      seedStores();
      const inspection = inspectDtcgImportSource({ document: resolverFixture });
      expect(inspection.kind).toBe("resolver");
      if (inspection.kind !== "resolver") {
        return;
      }
      const selection = createDefaultDtcgImportSelection(inspection);
      const conflictDialog = vi
        .spyOn(builderApiTesting.api, "showTokenConflictDialog")
        .mockResolvedValue(resolution);

      const result = await importDtcgStyleManager({
        document: resolverFixture,
        selection,
        breakpointId: "base",
      });

      expect(conflictDialog).toHaveBeenCalledWith([
        { tokenName: "--color-accent" },
        { tokenName: "dark" },
      ]);
      expect(result.cancelled).toBe(false);
      if (result.cancelled) {
        return;
      }
      expect(result.resolution).toBe(resolution);

      const accent = $styles.get().get("root-local:base:--color-accent:");
      const suffixedAccent = $styles
        .get()
        .get("root-local:base:--color-accent-1:");
      const existingDarkSurface = $styles
        .get()
        .get("tok-existing-dark:base:--color-surface:");
      const existingDarkPadding = $styles
        .get()
        .get("tok-existing-dark:base:paddingLeft:");
      const themeNames = $styleManager.get().themes.map((theme) => theme.name);

      // Imported root CSS variable preserves StyleDecl.type metadata across all resolutions
      const spaceMd = Array.from($styles.get().values()).find(
        (decl) => decl.property === "--space-md"
      );
      expect(spaceMd?.type).toBe("dimension");

      // Default context "light" (non-conflicting) is set as active theme
      const activeTheme = $styleManager
        .get()
        .themes.find((theme) => theme.id === $styleManager.get().activeThemeId);
      expect(activeTheme?.name).toBe("light");

      if (resolution === "ours") {
        expect(toValue(accent!.value)).toBe("rgb(0 0 0 / 1)");
        expect(suffixedAccent).toBeUndefined();
        expect(themeNames).toEqual(["dark", "light", "sunset"]);
        expect(toValue(existingDarkSurface!.value)).toBe("rgb(10 10 10 / 1)");
        expect(toValue(existingDarkPadding!.value)).toBe("12px");
      } else if (resolution === "theirs") {
        expect(toValue(accent!.value)).toBe("rgb(0 0 0 / 1)");
        expect(suffixedAccent).toBeDefined();
        expect(suffixedAccent?.type).toBe("color");
        expect(themeNames).toEqual(["dark", "light", "dark-1", "sunset"]);
        expect(toValue(existingDarkSurface!.value)).toBe("rgb(10 10 10 / 1)");
      } else {
        // "merge": updates conflicting root variable and merges into existing theme token
        // while preserving unrelated existing declarations on that token
        expect(toValue(accent!.value)).not.toBe("rgb(0 0 0 / 1)");
        expect(suffixedAccent).toBeUndefined();
        expect(themeNames).toEqual(["dark", "light", "sunset"]);
        expect(toValue(existingDarkSurface!.value)).not.toBe(
          "rgb(10 10 10 / 1)"
        );
        expect(toValue(existingDarkPadding!.value)).toBe("12px");
      }
    }
  );

  test("cancels DTCG import without mutating stores when TokenConflictDialog is cancelled", async () => {
    seedStores();
    const inspection = inspectDtcgImportSource({ document: resolverFixture });
    expect(inspection.kind).toBe("resolver");
    if (inspection.kind !== "resolver") {
      return;
    }
    const selection = createDefaultDtcgImportSelection(inspection);
    const conflictDialog = vi
      .spyOn(builderApiTesting.api, "showTokenConflictDialog")
      .mockResolvedValue("cancel");

    const stylesBefore = $styles.get().size;
    const themesBefore = $styleManager.get().themes.map((theme) => theme.name);

    const result = await importDtcgStyleManager({
      document: resolverFixture,
      selection,
      breakpointId: "base",
    });

    expect(conflictDialog).toHaveBeenCalledOnce();
    expect(result).toEqual({
      cancelled: true,
      appliedBaseVars: 0,
      appliedThemes: 0,
    });
    expect($styles.get().size).toBe(stylesBefore);
    expect($styleManager.get().themes.map((theme) => theme.name)).toEqual(
      themesBefore
    );
  });

  test("skips TokenConflictDialog when importing non-conflicting or identical DTCG tokens", async () => {
    seedStores();
    const conflictDialog = vi.spyOn(
      builderApiTesting.api,
      "showTokenConflictDialog"
    );
    const nonConflictingDoc = {
      color: {
        brand: {
          $type: "color",
          $value: { colorSpace: "srgb", components: [0.2, 0.4, 0.8] },
        },
      },
    };
    const selection = createDefaultDtcgImportSelection(
      inspectDtcgImportSource({ document: nonConflictingDoc })
    );

    const first = await importDtcgStyleManager({
      document: nonConflictingDoc,
      selection,
      breakpointId: "base",
    });
    expect(first.cancelled).toBe(false);
    expect(conflictDialog).not.toHaveBeenCalled();

    // Importing the exact same document a second time is identical -> no conflict dialog
    const second = await importDtcgStyleManager({
      document: nonConflictingDoc,
      selection,
      breakpointId: "base",
    });
    expect(second.cancelled).toBe(false);
    expect(second.appliedBaseVars).toBe(0);
    expect(conflictDialog).not.toHaveBeenCalled();
  });

  test("exports project Resolver with standard inline sources (no $defs), omits unset types and non-variable declarations, and validates", () => {
    seedStores();

    // Single theme project -> emits named set with inline source object (no $defs)
    const singleThemeExport = exportStyleManagerToDtcg({
      scope: "project",
      styles: $styles.get(),
      styleSources: $styleSources.get(),
      styleSourceSelections: $styleSourceSelections.get(),
      styleManager: $styleManager.get(),
      breakpointId: "base",
    });
    expect(singleThemeExport.format).toBe("resolver");
    // Exact emitted-document validation flags untyped `--untyped-var` (policy pending B1)
    expect(singleThemeExport.validated).toBe(false);
    expect(singleThemeExport.validationError).toContain("untyped-var");
    expect(singleThemeExport.validationError).toContain("$type");
    expect(singleThemeExport.skippedNonVariableCount).toBe(1);
    expect(singleThemeExport.document.modifiers).toBeUndefined();
    expect("$defs" in singleThemeExport.document).toBe(false);
    const sets = singleThemeExport.document.sets as Record<
      string,
      { sources: Array<Record<string, Record<string, unknown>>> }
    >;
    const baseSource = sets.base?.sources[0];
    // Typed variable has $type, untyped variable omits $type
    expect(baseSource?.["color-accent"]?.$type).toBe("color");
    expect("$type" in (baseSource?.["untyped-var"] ?? {})).toBe(false);
    expect(sets.dark?.sources[0]?.["color-surface"]?.$type).toBe("color");

    // Group export -> scoped Format .tokens.json with non-variable omitted
    const groupExport = exportStyleManagerToDtcg({
      scope: "groups",
      groupIds: ["grp-dark"],
      styles: $styles.get(),
      styleSources: $styleSources.get(),
      styleSourceSelections: $styleSourceSelections.get(),
      styleManager: $styleManager.get(),
      breakpointId: "base",
    });
    expect(groupExport.format).toBe("format");
    expect(groupExport.validated).toBe(true);
    expect(groupExport.exportedVariableCount).toBe(1);
    expect(groupExport.skippedNonVariableCount).toBe(1);
  });

  test("preserves DTCG aliases as var(--...) and redeclares sibling-varying values and dependent aliases across themes", async () => {
    seedStores();
    const aliasResolver = {
      version: "2025.10",
      sets: {
        base: {
          sources: [
            {
              color: {
                $type: "color",
                brand: {
                  $value: { colorSpace: "srgb", components: [0.2, 0.4, 0.9] },
                },
                button: {
                  $value: "{color.brand}",
                },
              },
            },
          ],
        },
      },
      modifiers: {
        theme: {
          default: "light",
          contexts: {
            light: [{}],
            midnight: [
              {
                color: {
                  $type: "color",
                  brand: {
                    $value: { colorSpace: "srgb", components: [0.4, 0.6, 1] },
                  },
                },
              },
            ],
          },
        },
      },
      resolutionOrder: [{ $ref: "#/sets/base" }, { $ref: "#/modifiers/theme" }],
    };

    const inspection = inspectDtcgImportSource({ document: aliasResolver });
    expect(inspection.kind).toBe("resolver");
    const selection = createDefaultDtcgImportSelection(inspection);
    const plan = planDtcgStyleManagerImport({
      document: aliasResolver,
      selection,
      styles: $styles.get(),
      styleSources: $styleSources.get(),
      styleSourceSelections: $styleSourceSelections.get(),
      styleManager: $styleManager.get(),
      breakpointId: "base",
      conflictResolution: "theirs",
    });

    expect(plan.errors).toEqual([]);
    expect(
      plan.baseVariables.find((v) => v.sourceProperty === "--color-button")
        ?.cssValue
    ).toBe("var(--color-brand)");
    // Both light and midnight declare sibling-varying --color-brand and dependent --color-button
    // so scoped sections reset overrides in either nesting direction.
    const lightTheme = plan.themes.find((t) => t.contextName === "light");
    expect(lightTheme?.variables).toEqual([
      {
        property: "--color-brand",
        cssValue: "rgb(51 102 230 / 1)",
        type: "color",
      },
      {
        property: "--color-button",
        cssValue: "var(--color-brand)",
        type: "color",
      },
    ]);
    const midnightTheme = plan.themes.find((t) => t.contextName === "midnight");
    expect(midnightTheme?.variables.map((v) => v.property)).toEqual([
      "--color-brand",
      "--color-button",
    ]);
    expect(
      midnightTheme?.variables.find((v) => v.property === "--color-button")
        ?.cssValue
    ).toBe("var(--color-brand)");

    const result = await importDtcgStyleManager({
      document: aliasResolver,
      selection,
      breakpointId: "base",
    });
    expect(result.cancelled).toBe(false);
    const importedButton = $styles.get().get("root-local:base:--color-button:");
    expect(importedButton?.value).toEqual({
      type: "var",
      value: "color-brand",
    });
  });

  test("imports post-modifier resolutionOrder sets, relative ./ refs, $ref sibling overrides, and decomposed composite primitive types", () => {
    seedStores();
    const postModifierResolver = {
      version: "2025.10",
      sets: {
        semantic: {
          sources: [
            {
              $ref: "./tokens/semantic.json",
              typography: {
                body: {
                  $type: "typography",
                  $value: {
                    fontFamily: ["Inter", "sans-serif"],
                    fontSize: { value: 16, unit: "px" },
                    fontWeight: 500,
                    letterSpacing: { value: 0, unit: "px" },
                    lineHeight: 1.5,
                  },
                },
              },
            },
          ],
        },
      },
      modifiers: {
        theme: {
          default: "day",
          contexts: {
            day: [{ $ref: "./day.json" }],
            night: [{ $ref: "./night.json" }],
          },
        },
      },
      resolutionOrder: [
        { $ref: "#/modifiers/theme" },
        { $ref: "#/sets/semantic" },
      ],
    };
    const documents = {
      "semantic.json": {
        color: {
          $type: "color",
          text: { $value: "{color.ink}" },
        },
      },
      "day.json": {
        color: {
          $type: "color",
          ink: { $value: { colorSpace: "srgb", components: [0.1, 0.1, 0.1] } },
        },
      },
      "night.json": {
        color: {
          $type: "color",
          ink: {
            $value: { colorSpace: "srgb", components: [0.95, 0.95, 0.95] },
          },
        },
      },
    };

    const inspection = inspectDtcgImportSource({
      document: postModifierResolver,
      documents,
    });
    expect(inspection.kind).toBe("resolver");
    if (inspection.kind !== "resolver") {
      return;
    }
    expect(inspection.missingReferences).toEqual([]);

    const selection = createDefaultDtcgImportSelection(inspection);
    const plan = planDtcgStyleManagerImport({
      document: postModifierResolver,
      documents,
      selection,
      styles: $styles.get(),
      styleSources: $styleSources.get(),
      styleSourceSelections: $styleSourceSelections.get(),
      styleManager: $styleManager.get(),
      breakpointId: "base",
      conflictResolution: "theirs",
    });

    expect(plan.errors).toEqual([]);
    // Post-modifier semantic token aliasing theme token lands in :root base
    expect(
      plan.baseVariables.find((v) => v.sourceProperty === "--color-text")
        ?.cssValue
    ).toBe("var(--color-ink)");
    // Decomposed typography variables receive accurate primitive StyleDecl.type values
    expect(
      plan.baseVariables.find(
        (v) => v.sourceProperty === "--typography-body-font-size"
      )?.type
    ).toBe("dimension");
    expect(
      plan.baseVariables.find(
        (v) => v.sourceProperty === "--typography-body-line-height"
      )?.type
    ).toBe("number");
    expect(
      plan.baseVariables.find(
        (v) => v.sourceProperty === "--typography-body-font-weight"
      )?.type
    ).toBe("fontWeight");
    expect(
      plan.baseVariables.find(
        (v) => v.sourceProperty === "--typography-body-font-family"
      )?.type
    ).toBe("fontFamily");
    // Context-varying --color-ink and its dependent alias --color-text land in each theme; unrelated typography vars stay on :root only
    expect(
      plan.themes
        .find((t) => t.contextName === "day")
        ?.variables.map((v) => v.property)
    ).toEqual(["--color-ink", "--color-text"]);
    expect(
      plan.themes
        .find((t) => t.contextName === "night")
        ?.variables.map((v) => v.property)
    ).toEqual(["--color-ink", "--color-text"]);
  });

  test("serializes lossless composites, deduplicates key collisions, resolves cross-set aliases, and skips non-representable typed values", () => {
    seedStores();
    const styles = new Map($styles.get());
    // Remove untyped seed var so this test verifies exact emitted-document validation on typed vars
    styles.delete("root-local:base:--untyped-var:");
    const addRoot = (
      decl: Omit<StyleDecl, "styleSourceId" | "breakpointId">
    ) => {
      const full: StyleDecl = {
        styleSourceId: "root-local",
        breakpointId: "base",
        ...decl,
      };
      styles.set(getStyleDeclKey(full), full);
    };
    addRoot({
      property: "--card-shadow",
      type: "shadow",
      value: { type: "unparsed", value: "0 4px 12px rgb(0 0 0 / 0.12)" },
    });
    addRoot({
      property: "--card-border",
      type: "border",
      value: { type: "unparsed", value: "1px solid rgb(0 0 0 / 0.2)" },
    });
    addRoot({
      property: "--motion-fade",
      type: "transition",
      value: {
        type: "unparsed",
        value: "200ms cubic-bezier(0.2, 0, 0.4, 1) 50ms",
      },
    });
    addRoot({
      property: "--hero-gradient",
      type: "gradient",
      value: {
        type: "unparsed",
        value:
          "linear-gradient(90deg, rgb(0 0 0 / 1) 0%, rgb(255 255 255 / 1) 100%)",
      },
    });
    // Non-representable typed value (em unit not allowed by DTCG 2025.10 dimension)
    addRoot({
      property: "--fluid-gap",
      type: "dimension",
      value: { type: "unit", value: 2, unit: "em" },
    });
    // Colliding flattened keys (--foo.bar and --foo-bar both flatten to "foo-bar")
    addRoot({
      property: "--foo.bar" as `--${string}`,
      type: "number",
      value: { type: "unit", value: 1, unit: "number" },
    });
    addRoot({
      property: "--foo-bar",
      type: "number",
      value: { type: "unit", value: 2, unit: "number" },
    });
    // Theme variable aliasing a base :root variable
    const themeAlias: StyleDecl = {
      styleSourceId: "tok-existing-dark",
      breakpointId: "base",
      property: "--accent-alias",
      type: "color",
      value: { type: "var", value: "color-accent" },
    };
    styles.set(getStyleDeclKey(themeAlias), themeAlias);

    const exported = exportStyleManagerToDtcg({
      scope: "project",
      styles,
      styleSources: $styleSources.get(),
      styleSourceSelections: $styleSourceSelections.get(),
      styleManager: $styleManager.get(),
      breakpointId: "base",
    });

    expect(exported.validated).toBe(true);
    expect(exported.validationError).toBeUndefined();
    expect(exported.skippedNonRepresentableCount).toBe(1);
    const sets = exported.document.sets as Record<
      string,
      { sources: Array<Record<string, Record<string, unknown>>> }
    >;
    const base = sets.base!.sources[0]!;
    expect(base["card-shadow"]).toMatchObject({
      $type: "shadow",
      $value: {
        offsetX: { value: 0, unit: "px" },
        offsetY: { value: 4, unit: "px" },
        blur: { value: 12, unit: "px" },
        spread: { value: 0, unit: "px" },
      },
    });
    expect(base["card-border"]).toMatchObject({
      $type: "border",
      $value: { width: { value: 1, unit: "px" }, style: "solid" },
    });
    expect(base["motion-fade"]).toMatchObject({
      $type: "transition",
      $value: {
        duration: { value: 200, unit: "ms" },
        delay: { value: 50, unit: "ms" },
        timingFunction: [0.2, 0, 0.4, 1],
      },
    });
    expect(base["hero-gradient"]).toMatchObject({
      $type: "gradient",
    });
    // Non-representable em dimension is NOT silently emitted as invalid DTCG
    expect(base["fluid-gap"]).toBeUndefined();
    // Flattened key collision is deduplicated instead of overwritten
    expect(base["foo-bar"]?.$value).toBe(1);
    expect(base["foo-bar-2"]?.$value).toBe(2);
    // Cross-set alias from theme -> base resolves to "{color-accent}"
    expect(sets.dark!.sources[0]!["accent-alias"]).toEqual({
      $type: "color",
      $value: "{color-accent}",
    });
  });

  test("prevents dangling aliases, avoids single-theme 'base' collision, validates every theme context, and enforces type-correct composite export", () => {
    seedStores();
    const styles = new Map($styles.get());
    styles.delete("root-local:base:--untyped-var:");
    const addRoot = (
      decl: Omit<StyleDecl, "styleSourceId" | "breakpointId">
    ) => {
      const full: StyleDecl = {
        styleSourceId: "root-local",
        breakpointId: "base",
        ...decl,
      };
      styles.set(getStyleDeclKey(full), full);
    };

    // Non-representable dimension + variable aliasing it -> both must be skipped (no dangling alias)
    addRoot({
      property: "--fluid-gap",
      type: "dimension",
      value: { type: "unit", value: 2, unit: "em" },
    });
    addRoot({
      property: "--card-pad",
      type: "dimension",
      value: { type: "var", value: "fluid-gap" },
    });
    // Type-correct border aliases even when color precedes width in CSS order
    addRoot({
      property: "--border-color",
      type: "color",
      value: { type: "rgb", r: 20, g: 30, b: 40, alpha: 1 },
    });
    addRoot({
      property: "--border-width",
      type: "dimension",
      value: { type: "unit", value: 2, unit: "px" },
    });
    addRoot({
      property: "--card-border-reversed",
      type: "border",
      value: {
        type: "unparsed",
        value: "var(--border-color) solid var(--border-width)",
      },
    });
    addRoot({
      property: "--card-border-mixed",
      type: "border",
      value: { type: "unparsed", value: "var(--border-color) solid 1px" },
    });
    // Transition with cubicBezier alias
    addRoot({
      property: "--ease-standard",
      type: "cubicBezier",
      value: { type: "unparsed", value: "cubic-bezier(0.2, 0, 0.4, 1)" },
    });
    addRoot({
      property: "--motion-aliased",
      type: "transition",
      value: { type: "unparsed", value: "150ms var(--ease-standard) 25ms" },
    });
    // Non-90deg / omitted-angle / omitted-position gradients must be rejected as non-representable
    addRoot({
      property: "--grad-vertical",
      type: "gradient",
      value: {
        type: "unparsed",
        value:
          "linear-gradient(180deg, rgb(0 0 0 / 1) 0%, rgb(255 255 255 / 1) 100%)",
      },
    });
    addRoot({
      property: "--grad-default-angle",
      type: "gradient",
      value: {
        type: "unparsed",
        value: "linear-gradient(rgb(0 0 0 / 1) 0%, rgb(255 255 255 / 1) 100%)",
      },
    });
    addRoot({
      property: "--grad-to-right",
      type: "gradient",
      value: {
        type: "unparsed",
        value:
          "linear-gradient(to right, rgb(0 0 0 / 1) 0%, rgb(255 255 255 / 1) 100%)",
      },
    });

    // Single theme literally named "base" must NOT overwrite sets.base (:root)
    const baseNamedThemeManager: StyleManagerData = {
      groups: [],
      themes: [
        { id: "theme-base", name: "base", tokenIds: ["tok-existing-dark"] },
      ],
      activeThemeId: "theme-base",
    };

    const singleBaseExport = exportStyleManagerToDtcg({
      scope: "project",
      styles,
      styleSources: $styleSources.get(),
      styleSourceSelections: $styleSourceSelections.get(),
      styleManager: baseNamedThemeManager,
      breakpointId: "base",
    });

    expect(singleBaseExport.validated).toBe(true);
    expect(singleBaseExport.validationError).toBeUndefined();
    const singleSets = singleBaseExport.document.sets as Record<
      string,
      { sources: Array<Record<string, Record<string, unknown>>> }
    >;
    expect(singleSets.base?.sources[0]?.["color-accent"]).toBeDefined();
    expect(
      singleSets["theme-base"]?.sources[0]?.["color-surface"]
    ).toBeDefined();
    expect(singleBaseExport.document.resolutionOrder).toEqual([
      { $ref: "#/sets/base" },
      { $ref: "#/sets/theme-base" },
    ]);

    const baseTokens = singleSets.base!.sources[0]!;
    // Both --fluid-gap and --card-pad (aliasing --fluid-gap) are omitted -> no dangling alias
    expect(baseTokens["fluid-gap"]).toBeUndefined();
    expect(baseTokens["card-pad"]).toBeUndefined();
    // Border aliases stay type-correct (color vs width never swapped)
    expect(baseTokens["card-border-reversed"]).toEqual({
      $type: "border",
      $value: {
        color: "{border-color}",
        width: "{border-width}",
        style: "solid",
      },
    });
    expect(baseTokens["card-border-mixed"]).toEqual({
      $type: "border",
      $value: {
        color: "{border-color}",
        width: { value: 1, unit: "px" },
        style: "solid",
      },
    });
    // Transition timingFunction alias resolves
    expect(baseTokens["motion-aliased"]).toEqual({
      $type: "transition",
      $value: {
        duration: { value: 150, unit: "ms" },
        delay: { value: 25, unit: "ms" },
        timingFunction: "{ease-standard}",
      },
    });
    // Non-90deg gradients rejected; "to right" (90deg) accepted
    expect(baseTokens["grad-vertical"]).toBeUndefined();
    expect(baseTokens["grad-default-angle"]).toBeUndefined();
    expect(baseTokens["grad-to-right"]?.$type).toBe("gradient");

    // Multi-theme export validates EVERY theme context (catches alias cycle in 2nd theme)
    const cyclicStyles = new Map(styles);
    const addThemeDecl = (
      styleSourceId: string,
      property: `--${string}`,
      value: StyleDecl["value"]
    ) => {
      const full: StyleDecl = {
        styleSourceId,
        breakpointId: "base",
        property,
        type: "color",
        value,
      };
      cyclicStyles.set(getStyleDeclKey(full), full);
    };
    addThemeDecl("tok-broken", "--cycle-a", { type: "var", value: "cycle-b" });
    addThemeDecl("tok-broken", "--cycle-b", { type: "var", value: "cycle-a" });

    const multiSources = new Map($styleSources.get());
    multiSources.set("tok-broken", {
      id: "tok-broken",
      type: "token",
      name: "Broken Theme Token",
    });
    const multiManager: StyleManagerData = {
      groups: [],
      themes: [
        { id: "theme-ok", name: "ok", tokenIds: ["tok-existing-dark"] },
        { id: "theme-broken", name: "broken", tokenIds: ["tok-broken"] },
      ],
      activeThemeId: "theme-ok",
    };

    const cyclicExport = exportStyleManagerToDtcg({
      scope: "project",
      styles: cyclicStyles,
      styleSources: multiSources,
      styleSourceSelections: $styleSourceSelections.get(),
      styleManager: multiManager,
      breakpointId: "base",
    });
    expect(cyclicExport.validated).toBe(false);
    expect(cyclicExport.validationError).toContain("cycle");
  });

  test("preserves post-modifier source origin for 1 or 2 contexts, honors resolutionOrder $ref overrides, activates identical default theme, and preserves composite sub-property aliases", async () => {
    seedStores();
    const resolver = {
      version: "2025.10",
      sets: {
        semantic: {
          sources: [
            {
              color: {
                $type: "color",
                brand: {
                  $value: { colorSpace: "srgb", components: [0.2, 0.4, 0.9] },
                },
                text: { $value: "{color.ink}" },
              },
              space: {
                md: { $type: "dimension", $value: { value: 16, unit: "px" } },
                px: { $type: "dimension", $value: { value: 1, unit: "px" } },
              },
              ease: {
                standard: { $type: "cubicBezier", $value: [0.2, 0, 0.4, 1] },
              },
              typography: {
                body: {
                  $type: "typography",
                  $value: {
                    fontFamily: "Inter",
                    fontSize: "{space.md}",
                    fontWeight: 500,
                    letterSpacing: { value: 0, unit: "px" },
                    lineHeight: 1.5,
                  },
                },
              },
              border: {
                card: {
                  $type: "border",
                  $value: {
                    width: "{space.px}",
                    style: "solid",
                    color: "{color.brand}",
                  },
                },
              },
              motion: {
                fast: {
                  $type: "transition",
                  $value: {
                    duration: { value: 200, unit: "ms" },
                    delay: { value: 0, unit: "ms" },
                    timingFunction: "{ease.standard}",
                  },
                },
              },
            },
          ],
        },
      },
      modifiers: {
        theme: {
          default: "day",
          contexts: {
            day: [
              {
                color: {
                  $type: "color",
                  ink: {
                    $value: { colorSpace: "srgb", components: [0.1, 0.1, 0.1] },
                  },
                  themeOnlySame: {
                    $value: { colorSpace: "srgb", components: [0.5, 0.5, 0.5] },
                  },
                },
              },
            ],
            night: [
              {
                color: {
                  $type: "color",
                  ink: {
                    $value: {
                      colorSpace: "srgb",
                      components: [0.95, 0.95, 0.95],
                    },
                  },
                  themeOnlySame: {
                    $value: { colorSpace: "srgb", components: [0.5, 0.5, 0.5] },
                  },
                },
              },
            ],
          },
        },
      },
      resolutionOrder: [
        { $ref: "#/modifiers/theme", default: "night" },
        { $ref: "#/sets/semantic" },
      ],
    };

    // 1. Inspection honors resolutionOrder $ref sibling override default="night"
    const inspection = inspectDtcgImportSource({ document: resolver });
    expect(inspection.kind).toBe("resolver");
    if (inspection.kind !== "resolver") {
      return;
    }
    expect(inspection.modifiers[0]?.defaultContext).toBe("night");

    // 2. Single selected context ("day"): post-modifier tokens stay in :root, theme-only tokens stay in theme
    const singleContextSelection = {
      ...createDefaultDtcgImportSelection(inspection),
      selectedContexts: ["day"],
    };
    const singlePlan = planDtcgStyleManagerImport({
      document: resolver,
      selection: singleContextSelection,
      styles: $styles.get(),
      styleSources: $styleSources.get(),
      styleSourceSelections: $styleSourceSelections.get(),
      styleManager: $styleManager.get(),
      breakpointId: "base",
      conflictResolution: "theirs",
    });
    expect(singlePlan.errors).toEqual([]);
    expect(
      singlePlan.baseVariables.find((v) => v.sourceProperty === "--color-text")
        ?.cssValue
    ).toBe("var(--color-ink)");
    expect(
      singlePlan.baseVariables.find(
        (v) => v.sourceProperty === "--typography-body-font-size"
      )?.cssValue
    ).toBe("var(--space-md)");
    expect(
      singlePlan.baseVariables.find((v) => v.sourceProperty === "--border-card")
        ?.cssValue
    ).toBe("var(--space-px) solid var(--color-brand)");
    expect(
      singlePlan.baseVariables.find((v) => v.sourceProperty === "--motion-fast")
        ?.cssValue
    ).toBe("200ms var(--ease-standard) 0ms");
    expect(
      singlePlan.baseVariables.find((v) => v.sourceProperty === "--color-ink")
    ).toBeUndefined();
    expect(
      singlePlan.themes
        .find((t) => t.contextName === "day")
        ?.variables.map((v) => v.property)
    ).toEqual(["--color-ink", "--color-themeonlysame", "--color-text"]);

    // 3. Two selected contexts: theme-only token with identical values across day & night
    // is NOT promoted to :root because its origin is the theme modifier
    const bothContextsSelection = createDefaultDtcgImportSelection(inspection);
    const bothPlan = planDtcgStyleManagerImport({
      document: resolver,
      selection: bothContextsSelection,
      styles: $styles.get(),
      styleSources: $styleSources.get(),
      styleSourceSelections: $styleSourceSelections.get(),
      styleManager: $styleManager.get(),
      breakpointId: "base",
      conflictResolution: "theirs",
    });
    expect(
      bothPlan.baseVariables.find(
        (v) => v.sourceProperty === "--color-themeonlysame"
      )
    ).toBeUndefined();
    expect(
      bothPlan.themes
        .find((t) => t.contextName === "day")
        ?.variables.map((v) => v.property)
    ).toContain("--color-themeonlysame");
    expect(
      bothPlan.themes
        .find((t) => t.contextName === "night")
        ?.variables.map((v) => v.property)
    ).toContain("--color-themeonlysame");

    // 4. First import creates "day" and "night" and sets default "night" active;
    // then switch site theme back to "dark", re-import identical resolver ->
    // "night" matches identically (action: "skip", conflict: false), no conflict dialog,
    // and Set default context as site theme still activates "night"!
    const conflictSpy = vi
      .spyOn(builderApiTesting.api, "showTokenConflictDialog")
      .mockResolvedValue("ours");
    const firstResult = await importDtcgStyleManager({
      document: resolver,
      selection: bothContextsSelection,
      breakpointId: "base",
    });
    expect(firstResult.cancelled).toBe(false);
    expect(conflictSpy).not.toHaveBeenCalled();
    const nightTheme = $styleManager
      .get()
      .themes.find((t) => t.name === "night");
    expect($styleManager.get().activeThemeId).toBe(nightTheme?.id);

    // Switch active theme away from "night" back to "dark"
    $styleManager.set({
      ...$styleManager.get(),
      activeThemeId: "theme-dark",
    });
    const secondPlan = planDtcgStyleManagerImport({
      document: resolver,
      selection: bothContextsSelection,
      styles: $styles.get(),
      styleSources: $styleSources.get(),
      styleSourceSelections: $styleSourceSelections.get(),
      styleManager: $styleManager.get(),
      breakpointId: "base",
      conflictResolution: "ours",
    });
    expect(secondPlan.activeThemeName).toBe("night");
    expect(secondPlan.counts.themeConflicts).toBe(0);

    const secondResult = await importDtcgStyleManager({
      document: resolver,
      selection: bothContextsSelection,
      breakpointId: "base",
    });
    expect(secondResult.cancelled).toBe(false);
    expect(conflictSpy).not.toHaveBeenCalled();
    expect($styleManager.get().activeThemeId).toBe(nightTheme?.id);

    // 5. If the default context conflicts and user chooses "ours" (skip conflict),
    // it must NOT activate the skipped conflicting default theme.
    const conflictingDefaultResolver = {
      version: "2025.10",
      modifiers: {
        theme: {
          default: "dark",
          contexts: {
            dark: [
              {
                color: {
                  $type: "color",
                  surface: {
                    $value: { colorSpace: "srgb", components: [0.9, 0.1, 0.1] },
                  },
                },
              },
            ],
            night: [
              {
                color: {
                  $type: "color",
                  surface: {
                    $value: { colorSpace: "srgb", components: [0.2, 0.2, 0.2] },
                  },
                },
              },
            ],
          },
        },
      },
      resolutionOrder: [{ $ref: "#/modifiers/theme" }],
    };
    const conflictInspection = inspectDtcgImportSource({
      document: conflictingDefaultResolver,
    });
    const conflictSelection = {
      ...createDefaultDtcgImportSelection(conflictInspection),
      selectedContexts: ["dark"],
      setDefaultAsActiveTheme: true,
    };
    const oursConflictPlan = planDtcgStyleManagerImport({
      document: conflictingDefaultResolver,
      selection: conflictSelection,
      styles: $styles.get(),
      styleSources: $styleSources.get(),
      styleSourceSelections: $styleSourceSelections.get(),
      styleManager: $styleManager.get(),
      breakpointId: "base",
      conflictResolution: "ours",
    });
    expect(oursConflictPlan.counts.themeConflicts).toBe(1);
    expect(oursConflictPlan.activeThemeName).toBeUndefined();
  });

  test("imports schema-less DTCG variables with absent or unsupported $type without skipping, preserves type undefined, and clears stale type on merge", async () => {
    seedStores();
    const untypedDoc = {
      customBorder: { $value: "1px solid red" },
      customAlias: { $value: "{customBorder}" },
      customSpacing: { $type: "spacing", $value: "12px" },
      color: {
        // Conflicts with existing typed `--color-accent` (`type: "color"`)
        accent: { $value: "oklch(0.6 0.2 250)" },
        typed: {
          $type: "color",
          $value: { colorSpace: "srgb", components: [0.2, 0.5, 0.8] },
        },
      },
    };

    const inspection = inspectDtcgImportSource({ document: untypedDoc });
    expect(inspection).toEqual({ kind: "format", tokenCount: 5 });

    const selection = createDefaultDtcgImportSelection(inspection);
    const conflictDialog = vi
      .spyOn(builderApiTesting.api, "showTokenConflictDialog")
      .mockResolvedValue("merge");

    const result = await importDtcgStyleManager({
      document: untypedDoc,
      selection,
      breakpointId: "base",
    });

    expect(conflictDialog).toHaveBeenCalledWith([
      { tokenName: "--color-accent" },
    ]);
    expect(result.cancelled).toBe(false);
    expect(result.appliedBaseVars).toBe(5);

    const customBorder = $styles.get().get("root-local:base:--customborder:");
    expect(customBorder?.type).toBeUndefined();
    expect(toValue(customBorder!.value)).toBe("1px solid red");

    const customAlias = $styles.get().get("root-local:base:--customalias:");
    expect(customAlias?.type).toBeUndefined();
    expect(customAlias?.value).toEqual({ type: "var", value: "customborder" });

    const customSpacing = $styles.get().get("root-local:base:--customspacing:");
    expect(customSpacing?.type).toBeUndefined();
    expect(toValue(customSpacing!.value)).toBe("12px");

    // Merging untyped token over previously typed `--color-accent` clears stale type to undefined
    const mergedAccent = $styles.get().get("root-local:base:--color-accent:");
    expect(mergedAccent?.type).toBeUndefined();
    expect(toValue(mergedAccent!.value)).toBe("oklch(0.6 0.2 250)");

    // Typed token in the same document still preserves its StyleDecl.type
    const typedColor = $styles.get().get("root-local:base:--color-typed:");
    expect(typedColor?.type).toBe("color");

    // Schema-less Resolver document with absent/unsupported $type tokens in base set and theme context also imports without skipping
    const untypedResolver = {
      version: "2025.10",
      sets: {
        base: {
          sources: [
            {
              rawSurface: { $value: "linear-gradient(red, blue)" },
              customRadius: { $type: "borderRadius", $value: "6px" },
            },
          ],
        },
      },
      modifiers: {
        theme: {
          default: "light",
          contexts: {
            light: [{ rawSurface: { $value: "linear-gradient(white, gray)" } }],
            night: [
              {
                rawSurface: { $value: "linear-gradient(black, navy)" },
                customRadius: { $type: "borderRadius", $value: "12px" },
              },
            ],
          },
        },
      },
      resolutionOrder: [{ $ref: "#/sets/base" }, { $ref: "#/modifiers/theme" }],
    };
    const resolverInspection = inspectDtcgImportSource({
      document: untypedResolver,
    });
    expect(resolverInspection.kind).toBe("resolver");
    const resolverResult = await importDtcgStyleManager({
      document: untypedResolver,
      selection: createDefaultDtcgImportSelection(resolverInspection),
      breakpointId: "base",
    });
    expect(resolverResult.cancelled).toBe(false);
    const rootRawSurface = $styles.get().get("root-local:base:--rawsurface:");
    expect(rootRawSurface?.type).toBeUndefined();
    expect(toValue(rootRawSurface!.value)).toBe("linear-gradient(red, blue)");
    const rootCustomRadius = $styles
      .get()
      .get("root-local:base:--customradius:");
    expect(rootCustomRadius?.type).toBeUndefined();
    expect(toValue(rootCustomRadius!.value)).toBe("6px");
    const nightTheme = $styleManager
      .get()
      .themes.find((theme) => theme.name === "night");
    const nightTokenId = nightTheme?.tokenIds[0];
    const nightRawSurface =
      nightTokenId === undefined
        ? undefined
        : $styles.get().get(`${nightTokenId}:base:--rawsurface:`);
    expect(nightRawSurface?.type).toBeUndefined();
    expect(toValue(nightRawSurface!.value)).toBe(
      "linear-gradient(black, navy)"
    );
    const nightCustomRadius =
      nightTokenId === undefined
        ? undefined
        : $styles.get().get(`${nightTokenId}:base:--customradius:`);
    expect(nightCustomRadius?.type).toBeUndefined();
    expect(toValue(nightCustomRadius!.value)).toBe("12px");
  });

  test("rejects colliding normalized DTCG CSS variable names atomically before conflict dialog or store mutation", async () => {
    seedStores();
    const collidingFormatDoc = {
      brand: { accent: { $type: "color", $value: "#111111" } },
      "brand-accent": { $type: "color", $value: "#222222" },
    };

    const formatInspection = inspectDtcgImportSource({
      document: collidingFormatDoc,
    });
    expect(formatInspection.kind).toBe("invalid");
    if (formatInspection.kind === "invalid") {
      expect(formatInspection.error).toContain(
        "Multiple source tokens map to --brand-accent"
      );
    }

    const stylesBefore = $styles.get().size;
    const conflictDialog = vi.spyOn(
      builderApiTesting.api,
      "showTokenConflictDialog"
    );
    const formatPlan = planDtcgStyleManagerImport({
      document: collidingFormatDoc,
      selection: createDefaultDtcgImportSelection(formatInspection),
      styles: $styles.get(),
      styleSources: $styleSources.get(),
      styleSourceSelections: $styleSourceSelections.get(),
      styleManager: $styleManager.get(),
      breakpointId: "base",
      conflictResolution: "merge",
    });
    expect(formatPlan.errors).toEqual([
      expect.stringContaining("Multiple source tokens map to --brand-accent"),
    ]);

    const formatResult = await importDtcgStyleManager({
      document: collidingFormatDoc,
      selection: createDefaultDtcgImportSelection(formatInspection),
      breakpointId: "base",
    });
    expect(formatResult).toEqual({
      cancelled: true,
      appliedBaseVars: 0,
      appliedThemes: 0,
    });
    expect(conflictDialog).not.toHaveBeenCalled();
    expect($styles.get().size).toBe(stylesBefore);

    // Cross-set collision in Resolver (base defines brand.accent, theme defines brand-accent)
    const collidingResolver = {
      version: "2025.10",
      sets: {
        base: {
          sources: [
            { brand: { accent: { $type: "color", $value: "#111111" } } },
          ],
        },
      },
      modifiers: {
        theme: {
          default: "dark",
          contexts: {
            light: [{}],
            dark: [{ "brand-accent": { $type: "color", $value: "#222222" } }],
          },
        },
      },
      resolutionOrder: [{ $ref: "#/sets/base" }, { $ref: "#/modifiers/theme" }],
    };
    const resolverInspection = inspectDtcgImportSource({
      document: collidingResolver,
    });
    const resolverResult = await importDtcgStyleManager({
      document: collidingResolver,
      selection: createDefaultDtcgImportSelection(resolverInspection),
      breakpointId: "base",
    });
    expect(resolverResult).toEqual({
      cancelled: true,
      appliedBaseVars: 0,
      appliedThemes: 0,
    });
    expect($styles.get().size).toBe(stylesBefore);
  });

  test("theme merge updates final token in multi-token themes and isolates shared tokens without mutating other themes", async () => {
    seedStores();
    const sources = new Map($styleSources.get());
    sources.set("tok-first", {
      id: "tok-first",
      type: "token",
      name: "Multi First",
    });
    sources.set("tok-last", {
      id: "tok-last",
      type: "token",
      name: "Multi Last",
    });
    sources.set("tok-shared", {
      id: "tok-shared",
      type: "token",
      name: "Shared Theme Token",
    });
    $styleSources.set(sources);

    const styles = new Map($styles.get());
    const setDecl = (
      styleSourceId: string,
      property: `--${string}`,
      value: string
    ) => {
      const decl: StyleDecl = {
        styleSourceId,
        breakpointId: "base",
        property,
        type: "color",
        value: { type: "unparsed", value },
      };
      styles.set(getStyleDeclKey(decl), decl);
    };
    setDecl("tok-first", "--surface", "rgb(1 1 1 / 1)");
    setDecl("tok-last", "--surface", "rgb(2 2 2 / 1)");
    setDecl("tok-shared", "--surface", "rgb(3 3 3 / 1)");
    $styles.set(styles);

    $styleManager.set({
      groups: [],
      themes: [
        {
          id: "theme-multi",
          name: "multi",
          tokenIds: ["tok-first", "tok-last"],
        },
        { id: "theme-shared-a", name: "shared-a", tokenIds: ["tok-shared"] },
        { id: "theme-shared-b", name: "shared-b", tokenIds: ["tok-shared"] },
      ],
      activeThemeId: "theme-multi",
    });

    const mergeResolver = {
      version: "2025.10",
      modifiers: {
        theme: {
          default: "multi",
          contexts: {
            multi: [
              {
                surface: {
                  $type: "color",
                  $value: { colorSpace: "srgb", components: [0.5, 0.5, 0.5] },
                },
              },
            ],
            "shared-a": [
              {
                surface: {
                  $type: "color",
                  $value: { colorSpace: "srgb", components: [0.9, 0.1, 0.1] },
                },
              },
            ],
          },
        },
      },
      resolutionOrder: [{ $ref: "#/modifiers/theme" }],
    };

    vi.spyOn(
      builderApiTesting.api,
      "showTokenConflictDialog"
    ).mockResolvedValue("merge");

    const inspection = inspectDtcgImportSource({ document: mergeResolver });
    const result = await importDtcgStyleManager({
      document: mergeResolver,
      selection: createDefaultDtcgImportSelection(inspection),
      breakpointId: "base",
    });
    expect(result.cancelled).toBe(false);

    // 1. Multi-token theme updated its final unshared token ("tok-last"), leaving "tok-first" untouched
    expect(toValue($styles.get().get("tok-first:base:--surface:")!.value)).toBe(
      "rgb(1 1 1 / 1)"
    );
    expect(toValue($styles.get().get("tok-last:base:--surface:")!.value)).toBe(
      "rgb(128 128 128 / 1)"
    );

    // 2. Shared token ("tok-shared") was NOT mutated; "shared-b" keeps its original value
    expect(
      toValue($styles.get().get("tok-shared:base:--surface:")!.value)
    ).toBe("rgb(3 3 3 / 1)");
    const sharedATheme = $styleManager
      .get()
      .themes.find((theme) => theme.name === "shared-a");
    const sharedBTheme = $styleManager
      .get()
      .themes.find((theme) => theme.name === "shared-b");
    expect(sharedBTheme?.tokenIds).toEqual(["tok-shared"]);
    expect(sharedATheme?.tokenIds.length).toBe(2);
    expect(sharedATheme?.tokenIds[0]).toBe("tok-shared");
    const overrideTokenId = sharedATheme!.tokenIds[1]!;
    expect(
      toValue($styles.get().get(`${overrideTokenId}:base:--surface:`)!.value)
    ).toBe("rgb(230 26 26 / 1)");
  });

  test("preserves direct, transitive, and composite dependent aliases in themes so scoped [data-theme] sections and site-wide themes both resolve overridden dependencies without duplicating unrelated aliases", async () => {
    seedStores();
    const scopedAliasResolver = {
      version: "2025.10",
      sets: {
        base: {
          sources: [
            {
              color: {
                $type: "color",
                palette: {
                  $value: { colorSpace: "srgb", components: [0.1, 0.3, 0.9] },
                },
                action: { $value: "{color.palette}" },
                button: { $value: "{color.action}" },
              },
              space: {
                $type: "dimension",
                px: { $value: { value: 1, unit: "px" } },
                hairline: { $value: "{space.px}" },
                md: { $value: { value: 16, unit: "px" } },
                card: { $value: "{space.md}" },
              },
              border: {
                card: {
                  $type: "border",
                  $value: {
                    width: "{space.px}",
                    style: "solid",
                    color: "{color.action}",
                  },
                },
              },
              shadow: {
                card: {
                  $type: "shadow",
                  $value: {
                    color: "{color.button}",
                    offsetX: { value: 0, unit: "px" },
                    offsetY: { value: 4, unit: "px" },
                    blur: { value: 12, unit: "px" },
                    spread: { value: 0, unit: "px" },
                  },
                },
              },
              gradient: {
                hero: {
                  $type: "gradient",
                  $value: [
                    { color: "{color.palette}", position: 0 },
                    {
                      color: { colorSpace: "srgb", components: [1, 1, 1] },
                      position: 1,
                    },
                  ],
                },
              },
              typography: {
                body: {
                  $type: "typography",
                  $value: {
                    fontFamily: "Inter",
                    fontSize: "{space.md}",
                    fontWeight: 500,
                    letterSpacing: { value: 0, unit: "px" },
                    lineHeight: 1.5,
                  },
                },
              },
              rawFallback: {
                $value: "var(--missing-var, var(--color-action))",
              },
            },
          ],
        },
      },
      modifiers: {
        theme: {
          default: "light",
          contexts: {
            light: [{}],
            midnight: [
              {
                color: {
                  $type: "color",
                  palette: {
                    $value: { colorSpace: "srgb", components: [0.4, 0.6, 1] },
                  },
                },
              },
            ],
            compact: [
              {
                space: {
                  $type: "dimension",
                  md: { $value: { value: 12, unit: "px" } },
                },
              },
            ],
          },
        },
      },
      resolutionOrder: [{ $ref: "#/sets/base" }, { $ref: "#/modifiers/theme" }],
    };

    const inspection = inspectDtcgImportSource({
      document: scopedAliasResolver,
    });
    expect(inspection.kind).toBe("resolver");
    const selection = createDefaultDtcgImportSelection(inspection);
    const plan = planDtcgStyleManagerImport({
      document: scopedAliasResolver,
      selection,
      styles: $styles.get(),
      styleSources: $styleSources.get(),
      styleSourceSelections: $styleSourceSelections.get(),
      styleManager: $styleManager.get(),
      breakpointId: "base",
      conflictResolution: "theirs",
    });

    expect(plan.errors).toEqual([]);
    const expectedThemeProperties = [
      "--color-palette",
      "--color-action",
      "--color-button",
      "--space-md",
      "--space-card",
      "--border-card",
      "--shadow-card",
      "--gradient-hero",
      "--typography-body-font-size",
      "--rawfallback",
    ];
    // Every sibling theme redeclares values varying in any sibling context plus dependent aliases,
    // while omitting invariant values/aliases (--space-px, --space-hairline, other typography fields).
    for (const contextName of ["light", "midnight", "compact"]) {
      const vars =
        plan.themes.find((theme) => theme.contextName === contextName)
          ?.variables ?? [];
      expect(vars.map((item) => item.property)).toEqual(
        expectedThemeProperties
      );
      expect(
        vars.find((item) => item.property === "--color-action")?.cssValue
      ).toBe("var(--color-palette)");
      expect(
        vars.find((item) => item.property === "--color-button")?.cssValue
      ).toBe("var(--color-action)");
      expect(
        vars.find((item) => item.property === "--border-card")?.cssValue
      ).toBe("var(--space-px) solid var(--color-action)");
      expect(
        vars.find((item) => item.property === "--shadow-card")?.cssValue
      ).toBe("0px 4px 12px 0px var(--color-button)");
      expect(
        vars.find((item) => item.property === "--gradient-hero")?.cssValue
      ).toBe(
        "linear-gradient(90deg, var(--color-palette) 0%, rgb(255 255 255 / 1) 100%)"
      );
      expect(
        vars.find((item) => item.property === "--rawfallback")?.cssValue
      ).toBe("var(--missing-var, var(--color-action))");
      expect(
        vars.find((item) => item.property === "--space-card")?.cssValue
      ).toBe("var(--space-md)");
      expect(
        vars.find((item) => item.property === "--typography-body-font-size")
          ?.cssValue
      ).toBe("var(--space-md)");
    }

    const result = await importDtcgStyleManager({
      document: scopedAliasResolver,
      selection,
      breakpointId: "base",
    });
    expect(result.cancelled).toBe(false);

    // Verify real Chromium CSS resolution for both scoped [data-theme] sections and site-wide root theme
    withGeneratedThemeCss(
      ["light", "midnight", "compact"],
      ({ light, midnight, compact }) => {
        document.documentElement.removeAttribute("data-theme");
        // Base :root resolves to base palette color and invariant alias
        const rootStyles = getComputedStyle(document.documentElement);
        expect(rootStyles.getPropertyValue("--color-button").trim()).toBe(
          "rgb(26 77 230 / 1)"
        );
        expect(rootStyles.getPropertyValue("--space-card").trim()).toBe("16px");
        expect(rootStyles.getPropertyValue("--space-hairline").trim()).toBe(
          "1px"
        );

        // Scoped midnight section resolves direct, transitive, composite, and fallback aliases to midnight's palette (NOT base!)
        const midnightStyles = getComputedStyle(midnight!);
        expect(midnightStyles.getPropertyValue("--color-action").trim()).toBe(
          "rgb(102 153 255 / 1)"
        );
        expect(midnightStyles.getPropertyValue("--color-button").trim()).toBe(
          "rgb(102 153 255 / 1)"
        );
        expect(midnightStyles.getPropertyValue("--border-card").trim()).toBe(
          "1px solid rgb(102 153 255 / 1)"
        );
        expect(midnightStyles.getPropertyValue("--shadow-card").trim()).toBe(
          "0px 4px 12px 0px rgb(102 153 255 / 1)"
        );
        expect(midnightStyles.getPropertyValue("--gradient-hero").trim()).toBe(
          "linear-gradient(90deg, rgb(102 153 255 / 1) 0%, rgb(255 255 255 / 1) 100%)"
        );
        expect(midnightStyles.getPropertyValue("--rawfallback").trim()).toBe(
          "rgb(102 153 255 / 1)"
        );
        expect(midnightStyles.getPropertyValue("--space-card").trim()).toBe(
          "16px"
        );
        // Invariant alias inherits cleanly from :root without duplication
        expect(midnightStyles.getPropertyValue("--space-hairline").trim()).toBe(
          "1px"
        );

        // Scoped compact section resolves dependent space + decomposed typography aliases while keeping base color
        const compactStyles = getComputedStyle(compact!);
        expect(compactStyles.getPropertyValue("--space-card").trim()).toBe(
          "12px"
        );
        expect(
          compactStyles.getPropertyValue("--typography-body-font-size").trim()
        ).toBe("12px");
        expect(compactStyles.getPropertyValue("--color-button").trim()).toBe(
          "rgb(26 77 230 / 1)"
        );

        // Reversed root/section: midnight site-wide on <html> + light on <section>
        // light must reset overridden palette + dependent aliases back to base instead of inheriting midnight!
        document.documentElement.setAttribute("data-theme", "midnight");
        const siteMidnightStyles = getComputedStyle(document.documentElement);
        expect(
          siteMidnightStyles.getPropertyValue("--color-button").trim()
        ).toBe("rgb(102 153 255 / 1)");
        expect(
          siteMidnightStyles.getPropertyValue("--border-card").trim()
        ).toBe("1px solid rgb(102 153 255 / 1)");
        const lightInsideMidnight = getComputedStyle(light!);
        expect(
          lightInsideMidnight.getPropertyValue("--color-palette").trim()
        ).toBe("rgb(26 77 230 / 1)");
        expect(
          lightInsideMidnight.getPropertyValue("--color-action").trim()
        ).toBe("rgb(26 77 230 / 1)");
        expect(
          lightInsideMidnight.getPropertyValue("--color-button").trim()
        ).toBe("rgb(26 77 230 / 1)");
        expect(
          lightInsideMidnight.getPropertyValue("--border-card").trim()
        ).toBe("1px solid rgb(26 77 230 / 1)");
        expect(
          lightInsideMidnight.getPropertyValue("--shadow-card").trim()
        ).toBe("0px 4px 12px 0px rgb(26 77 230 / 1)");
        expect(
          lightInsideMidnight.getPropertyValue("--gradient-hero").trim()
        ).toBe(
          "linear-gradient(90deg, rgb(26 77 230 / 1) 0%, rgb(255 255 255 / 1) 100%)"
        );
        expect(
          lightInsideMidnight.getPropertyValue("--rawfallback").trim()
        ).toBe("rgb(26 77 230 / 1)");

        // Cross-sibling reversal: compact site-wide on <html> + midnight on <section>
        // midnight must reset compact's --space-md and dependent space/typography aliases back to 16px!
        document.documentElement.setAttribute("data-theme", "compact");
        const midnightInsideCompact = getComputedStyle(midnight!);
        expect(
          midnightInsideCompact.getPropertyValue("--space-md").trim()
        ).toBe("16px");
        expect(
          midnightInsideCompact.getPropertyValue("--space-card").trim()
        ).toBe("16px");
        expect(
          midnightInsideCompact
            .getPropertyValue("--typography-body-font-size")
            .trim()
        ).toBe("16px");
        expect(
          midnightInsideCompact.getPropertyValue("--color-button").trim()
        ).toBe("rgb(102 153 255 / 1)");
      }
    );
  });

  test("preserves dependent aliases in post-modifier scoped themes and rewrites them across renamed base-variable conflicts", async () => {
    seedStores();
    const postModifierScopedResolver = {
      version: "2025.10",
      sets: {
        semantic: {
          sources: [
            {
              color: {
                $type: "color",
                text: { $value: "{color.ink}" },
              },
              border: {
                panel: {
                  $type: "border",
                  $value: {
                    width: { value: 1, unit: "px" },
                    style: "solid",
                    color: "{color.text}",
                  },
                },
              },
              space: {
                $type: "dimension",
                gap: { $value: { value: 8, unit: "px" } },
                section: { $value: "{space.gap}" },
              },
            },
          ],
        },
      },
      modifiers: {
        theme: {
          default: "day",
          contexts: {
            day: [
              {
                color: {
                  $type: "color",
                  ink: {
                    $value: { colorSpace: "srgb", components: [0.1, 0.1, 0.1] },
                  },
                },
              },
            ],
            night: [
              {
                color: {
                  $type: "color",
                  ink: {
                    $value: {
                      colorSpace: "srgb",
                      components: [0.95, 0.95, 0.95],
                    },
                  },
                },
              },
            ],
          },
        },
      },
      resolutionOrder: [
        { $ref: "#/modifiers/theme" },
        { $ref: "#/sets/semantic" },
      ],
    };

    const inspection = inspectDtcgImportSource({
      document: postModifierScopedResolver,
    });
    expect(inspection.kind).toBe("resolver");
    const selection = createDefaultDtcgImportSelection(inspection);
    const plan = planDtcgStyleManagerImport({
      document: postModifierScopedResolver,
      selection,
      styles: $styles.get(),
      styleSources: $styleSources.get(),
      styleSourceSelections: $styleSourceSelections.get(),
      styleManager: $styleManager.get(),
      breakpointId: "base",
      conflictResolution: "theirs",
    });

    expect(plan.errors).toEqual([]);
    for (const contextName of ["day", "night"]) {
      expect(
        plan.themes
          .find((theme) => theme.contextName === contextName)
          ?.variables.map((item) => item.property)
      ).toEqual(["--color-ink", "--color-text", "--border-panel"]);
    }

    const importResult = await importDtcgStyleManager({
      document: postModifierScopedResolver,
      selection,
      breakpointId: "base",
    });
    expect(importResult.cancelled).toBe(false);

    withGeneratedThemeCss(["day", "night"], ({ day, night }) => {
      // Unthemed root + scoped day section resolves post-modifier aliases (instead of guaranteed-invalid)
      document.documentElement.removeAttribute("data-theme");
      expect(
        getComputedStyle(day!).getPropertyValue("--color-text").trim()
      ).toBe("rgb(26 26 26 / 1)");
      expect(
        getComputedStyle(day!).getPropertyValue("--border-panel").trim()
      ).toBe("1px solid rgb(26 26 26 / 1)");

      // Site-wide day root + scoped night section resolves night's values (instead of inheriting day!)
      document.documentElement.setAttribute("data-theme", "day");
      expect(
        getComputedStyle(night!).getPropertyValue("--color-text").trim()
      ).toBe("rgb(242 242 242 / 1)");
      expect(
        getComputedStyle(night!).getPropertyValue("--border-panel").trim()
      ).toBe("1px solid rgb(242 242 242 / 1)");
    });

    // Renamed base variable conflict ("theirs") preserves and rewrites dependent theme alias references
    const renamedConflictResolver = {
      version: "2025.10",
      sets: {
        base: {
          sources: [
            {
              color: {
                $type: "color",
                // Collides with seeded :root --color-accent (rgb(0 0 0 / 1))
                accent: {
                  $value: { colorSpace: "srgb", components: [0.1, 0.3, 0.9] },
                },
                link: { $value: "{color.accent}" },
              },
            },
          ],
        },
      },
      modifiers: {
        theme: {
          default: "light",
          contexts: {
            light: [{}],
            sunset: [
              {
                color: {
                  $type: "color",
                  accent: {
                    $value: {
                      colorSpace: "srgb",
                      components: [0.95, 0.4, 0.2],
                    },
                  },
                },
              },
            ],
          },
        },
      },
      resolutionOrder: [{ $ref: "#/sets/base" }, { $ref: "#/modifiers/theme" }],
    };
    const conflictInspection = inspectDtcgImportSource({
      document: renamedConflictResolver,
    });
    const conflictPlan = planDtcgStyleManagerImport({
      document: renamedConflictResolver,
      selection: createDefaultDtcgImportSelection(conflictInspection),
      styles: $styles.get(),
      styleSources: $styleSources.get(),
      styleSourceSelections: $styleSourceSelections.get(),
      styleManager: $styleManager.get(),
      breakpointId: "base",
      conflictResolution: "theirs",
    });
    expect(conflictPlan.errors).toEqual([]);
    expect(
      conflictPlan.themes.find((theme) => theme.contextName === "light")
        ?.variables
    ).toEqual([
      {
        property: "--color-accent-1",
        cssValue: "rgb(26 77 230 / 1)",
        type: "color",
      },
      {
        property: "--color-link",
        cssValue: "var(--color-accent-1)",
        type: "color",
      },
    ]);
    expect(
      conflictPlan.themes.find((theme) => theme.contextName === "sunset")
        ?.variables
    ).toEqual([
      {
        property: "--color-accent-1",
        cssValue: "rgb(242 102 51 / 1)",
        type: "color",
      },
      {
        property: "--color-link",
        cssValue: "var(--color-accent-1)",
        type: "color",
      },
    ]);

    // Under "ours", skipped base --color-accent retains local black rgb(0 0 0 / 1):
    // base-equal light theme must reset to the retained local black (not rejected imported blue),
    // while sunset preserves its deliberate orange delta.
    const oursConflictPlan = planDtcgStyleManagerImport({
      document: renamedConflictResolver,
      selection: createDefaultDtcgImportSelection(conflictInspection),
      styles: $styles.get(),
      styleSources: $styleSources.get(),
      styleSourceSelections: $styleSourceSelections.get(),
      styleManager: $styleManager.get(),
      breakpointId: "base",
      conflictResolution: "ours",
    });
    expect(oursConflictPlan.errors).toEqual([]);
    expect(
      oursConflictPlan.baseVariables.find(
        (item) => item.sourceProperty === "--color-accent"
      )
    ).toMatchObject({ action: "skip", conflict: true });
    expect(
      oursConflictPlan.themes.find((theme) => theme.contextName === "light")
        ?.variables
    ).toEqual([
      {
        property: "--color-accent",
        cssValue: "rgb(0 0 0 / 1)",
        type: "color",
      },
      {
        property: "--color-link",
        cssValue: "var(--color-accent)",
        type: "color",
      },
    ]);
    expect(
      oursConflictPlan.themes.find((theme) => theme.contextName === "sunset")
        ?.variables
    ).toEqual([
      {
        property: "--color-accent",
        cssValue: "rgb(242 102 51 / 1)",
        type: "color",
      },
      {
        property: "--color-link",
        cssValue: "var(--color-accent)",
        type: "color",
      },
    ]);

    vi.spyOn(
      builderApiTesting.api,
      "showTokenConflictDialog"
    ).mockResolvedValue("ours");
    const oursImportResult = await importDtcgStyleManager({
      document: renamedConflictResolver,
      selection: createDefaultDtcgImportSelection(conflictInspection),
      breakpointId: "base",
    });
    expect(oursImportResult.cancelled).toBe(false);

    withGeneratedThemeCss(["light", "sunset"], ({ light, sunset }) => {
      // Site-wide light keeps retained local black instead of clobbering it with rejected blue
      document.documentElement.setAttribute("data-theme", "light");
      expect(
        getComputedStyle(document.documentElement)
          .getPropertyValue("--color-accent")
          .trim()
      ).toBe("rgb(0 0 0 / 1)");
      expect(
        getComputedStyle(document.documentElement)
          .getPropertyValue("--color-link")
          .trim()
      ).toBe("rgb(0 0 0 / 1)");

      // Scoped sunset inside light resolves deliberate orange delta
      expect(
        getComputedStyle(sunset!).getPropertyValue("--color-accent").trim()
      ).toBe("rgb(242 102 51 / 1)");
      expect(
        getComputedStyle(sunset!).getPropertyValue("--color-link").trim()
      ).toBe("rgb(242 102 51 / 1)");

      // Reversed: site-wide sunset + scoped light resets back to retained local black
      document.documentElement.setAttribute("data-theme", "sunset");
      expect(
        getComputedStyle(light!).getPropertyValue("--color-accent").trim()
      ).toBe("rgb(0 0 0 / 1)");
      expect(
        getComputedStyle(light!).getPropertyValue("--color-link").trim()
      ).toBe("rgb(0 0 0 / 1)");
    });
  });
});
