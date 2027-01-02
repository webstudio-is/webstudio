import { useEffect, useState } from "react";
import type { WritableAtom } from "nanostores";
import { createDefaultPages } from "@webstudio-is/project-build";
import type { Project } from "@webstudio-is/project";
import {
  ROOT_INSTANCE_ID,
  THEME_ATTRIBUTE_NAME,
  getStyleDeclKey,
  type Instance,
  type Prop,
  type StyleDecl,
  type StyleManagerData,
  type StyleSource,
  type StyleSourceSelection,
} from "@webstudio-is/sdk";
import { Box, cssVar } from "@webstudio-is/design-system";
import { __testing__ as builderApiTesting } from "~/shared/builder-api";
import {
  TokenConflictDialog,
  showTokenConflictDialog,
} from "~/shared/token-conflict-dialog";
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
  $allSelectedInstanceSelectors,
  $authPermit,
  $builderMode,
  $selectedBreakpointId,
  $selectedPageId,
  selectInstance,
} from "~/shared/nano-states";
import { $instanceSelectionUpdate } from "~/shared/nano-states/instance-selection";
import { registerContainers } from "~/shared/sync/sync-stores";
import {
  createDefaultDtcgImportSelection,
  importDtcgStyleManager,
  inspectDtcgImportSource,
} from "./dtcg-transfer";
import {
  StyleManagerPanel,
  type StyleManagerPanelProps,
} from "./style-manager-panel";

registerContainers();

export default {
  title: "Style Manager",
  component: StyleManagerPanel,
};

const preserve = <T,>(store: WritableAtom<T>) => {
  const previous = store.get();
  return () => store.set(previous);
};

const sampleResolverDocument = {
  $schema: "https://www.designtokens.org/schemas/2025.10/resolver.json",
  name: "Brand System",
  version: "2025.10",
  sets: {
    base: {
      sources: [{ $ref: "#/$defs/base.tokens.json" }],
    },
  },
  modifiers: {
    theme: {
      default: "light",
      contexts: {
        light: [{ $ref: "#/$defs/theme~1light.tokens.json" }],
        dark: [{ $ref: "#/$defs/theme~1dark.tokens.json" }],
        sunset: [{ $ref: "#/$defs/theme~1sunset.tokens.json" }],
      },
    },
    density: {
      default: "comfortable",
      contexts: {
        comfortable: [{ $ref: "#/$defs/density~1comfortable.tokens.json" }],
        compact: [{ $ref: "#/$defs/density~1compact.tokens.json" }],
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
        brand: {
          accent: {
            $type: "color",
            $value: { colorSpace: "srgb", components: [0.15, 0.39, 0.92] },
          },
          canvas: {
            $type: "color",
            $value: { colorSpace: "srgb", components: [0.98, 0.98, 0.99] },
          },
        },
      },
      space: {
        md: {
          $type: "dimension",
          $value: { value: 16, unit: "px" },
        },
      },
    },
    "density/comfortable.tokens.json": {
      space: {
        control: {
          $type: "dimension",
          $value: { value: 12, unit: "px" },
        },
      },
    },
    "density/compact.tokens.json": {
      space: {
        control: {
          $type: "dimension",
          $value: { value: 8, unit: "px" },
        },
      },
    },
    "theme/light.tokens.json": {
      color: {
        brand: {
          canvas: {
            $type: "color",
            $value: { colorSpace: "srgb", components: [1, 1, 1] },
          },
        },
      },
    },
    "theme/dark.tokens.json": {
      color: {
        brand: {
          canvas: {
            $type: "color",
            $value: { colorSpace: "srgb", components: [0.07, 0.08, 0.11] },
          },
        },
      },
    },
    "theme/sunset.tokens.json": {
      color: {
        brand: {
          accent: {
            $type: "color",
            $value: { colorSpace: "srgb", components: [0.94, 0.38, 0.18] },
          },
        },
      },
    },
  },
};

const defaultStorySelector = ["section-hero", "body"];
const nestedButtonStorySelector = ["cta-button", "section-hero", "body"];

const seedStyleManagerStores = (
  empty: boolean,
  selectedInstanceSelector: string[] | null = defaultStorySelector,
  typedOnlyVariables = false
) => {
  const pages = createDefaultPages({ rootInstanceId: "body" });
  const instances: Instance[] = [
    {
      type: "instance",
      id: "body",
      component: "Body",
      children: [{ type: "id", value: "section-hero" }],
    },
    {
      type: "instance",
      id: "section-hero",
      component: "Box",
      children: [{ type: "id", value: "cta-button" }],
    },
    {
      type: "instance",
      id: "cta-button",
      component: "Button",
      children: [{ type: "text", value: "Get started" }],
    },
  ];

  $project.set({
    id: "story-project",
    title: "Style Manager Demo",
  } as Project);
  $authPermit.set("own");
  $builderMode.set("design");
  $pages.set(pages);
  $selectedPageId.set(pages.homePageId);
  $instances.set(new Map(instances.map((instance) => [instance.id, instance])));
  $breakpoints.set(new Map([["base", { id: "base", label: "Base" }]]));
  $selectedBreakpointId.set("base");

  if (empty) {
    $styleSources.set(new Map());
    $styleSourceSelections.set(new Map());
    $styles.set(new Map());
    $props.set(new Map());
    $styleManager.set({ groups: [], themes: [] });
    selectInstance(undefined);
    return;
  }

  const styleSources: StyleSource[] = [
    { id: "root-local", type: "local" },
    {
      id: "tok-btn-primary",
      type: "token",
      name: "Button Primary",
      locked: true,
    },
    { id: "tok-surface-card", type: "token", name: "Surface Card" },
    { id: "tok-dark-palette", type: "token", name: "Dark Palette" },
    { id: "tok-hc-palette", type: "token", name: "High Contrast Palette" },
    { id: "tok-spacing-util", type: "token", name: "Spacing Utility" },
  ];

  const selections: StyleSourceSelection[] = [
    { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
    { instanceId: "section-hero", values: ["tok-surface-card"] },
    {
      instanceId: "cta-button",
      values: ["tok-btn-primary", "tok-spacing-util"],
    },
  ];

  const styleDecls: StyleDecl[] = [
    {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "--brand-accent",
      type: "color",
      value: { type: "rgb", r: 59, g: 130, b: 246, alpha: 1 },
    },
    {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "--surface-bg",
      ...(typedOnlyVariables ? { type: "color" as const } : {}),
      value: { type: "rgb", r: 255, g: 255, b: 255, alpha: 1 },
    },
    {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "--space-md",
      type: "dimension",
      value: { type: "unit", value: 16, unit: "px" },
    },
    {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "--heading-weight",
      type: "fontWeight",
      value: { type: "keyword", value: "600" },
    },
    {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "--motion-fast",
      type: "duration",
      value: { type: "unit", value: 150, unit: "ms" },
    },
    {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "--card-shadow",
      type: "shadow",
      value: { type: "unparsed", value: "0 4px 12px rgb(0 0 0 / 0.12)" },
    },
    {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "--unused-radius",
      ...(typedOnlyVariables ? { type: "dimension" as const } : {}),
      value: { type: "unit", value: 8, unit: "px" },
    },
    {
      styleSourceId: "tok-btn-primary",
      breakpointId: "base",
      property: "backgroundColor",
      value: { type: "var", value: "brand-accent" },
    },
    {
      styleSourceId: "tok-btn-primary",
      breakpointId: "base",
      property: "paddingLeft",
      value: { type: "var", value: "space-md" },
    },
    {
      styleSourceId: "tok-btn-primary",
      breakpointId: "base",
      property: "fontWeight",
      value: { type: "var", value: "heading-weight" },
    },
    {
      styleSourceId: "tok-surface-card",
      breakpointId: "base",
      property: "backgroundColor",
      value: { type: "var", value: "surface-bg" },
    },
    {
      styleSourceId: "tok-surface-card",
      breakpointId: "base",
      property: "transitionDuration",
      value: { type: "var", value: "motion-fast" },
    },
    {
      styleSourceId: "tok-dark-palette",
      breakpointId: "base",
      property: "--brand-accent",
      type: "color",
      value: { type: "rgb", r: 96, g: 165, b: 250, alpha: 1 },
    },
    {
      styleSourceId: "tok-dark-palette",
      breakpointId: "base",
      property: "--surface-bg",
      type: "color",
      value: { type: "rgb", r: 17, g: 24, b: 39, alpha: 1 },
    },
    {
      styleSourceId: "tok-hc-palette",
      breakpointId: "base",
      property: "--brand-accent",
      type: "color",
      value: { type: "rgb", r: 250, g: 204, b: 21, alpha: 1 },
    },
    {
      styleSourceId: "tok-spacing-util",
      breakpointId: "base",
      property: "rowGap",
      value: { type: "var", value: "space-md" },
    },
  ];

  const props: Prop[] = [
    {
      id: "prop-section-theme",
      instanceId: "section-hero",
      name: THEME_ATTRIBUTE_NAME,
      type: "string",
      value: "dark",
    },
  ];

  const styleManager: StyleManagerData = {
    groups: [
      {
        id: "grp-brand",
        name: "Brand",
        tokenIds: ["tok-btn-primary", "tok-dark-palette"],
      },
      { id: "grp-actions", name: "Actions", tokenIds: ["tok-btn-primary"] },
      { id: "grp-surfaces", name: "Surfaces", tokenIds: ["tok-surface-card"] },
    ],
    themes: [
      { id: "theme-light", name: "light", tokenIds: [] },
      {
        id: "theme-dark",
        name: "dark",
        tokenIds: ["tok-dark-palette", "tok-surface-card"],
      },
      {
        id: "theme-hc",
        name: "high-contrast",
        tokenIds: ["tok-hc-palette", "tok-surface-card"],
      },
    ],
    activeThemeId: "theme-light",
  };

  $styleSources.set(new Map(styleSources.map((source) => [source.id, source])));
  $styleSourceSelections.set(
    new Map(selections.map((selection) => [selection.instanceId, selection]))
  );
  $styles.set(new Map(styleDecls.map((decl) => [getStyleDeclKey(decl), decl])));
  $props.set(new Map(props.map((prop) => [prop.id, prop])));
  $styleManager.set(styleManager);
  selectInstance(selectedInstanceSelector ?? undefined);
};

const StyleManagerStoryFrame = ({
  width,
  height = 760,
  empty = false,
  selectedInstanceSelector = defaultStorySelector,
  autoTriggerImportConflict = false,
  typedOnlyVariables = false,
  ...panelProps
}: StyleManagerPanelProps & {
  width: number;
  height?: number;
  empty?: boolean;
  selectedInstanceSelector?: string[] | null;
  autoTriggerImportConflict?: boolean;
  typedOnlyVariables?: boolean;
}) => {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const restoreApi = builderApiTesting.useLocalApi();
    const restore = [
      preserve($project),
      preserve($authPermit),
      preserve($builderMode),
      preserve($pages),
      preserve($selectedPageId),
      preserve($instances),
      preserve($breakpoints),
      preserve($selectedBreakpointId),
      preserve($styleSources),
      preserve($styleSourceSelections),
      preserve($styles),
      preserve($props),
      preserve($styleManager),
      preserve($allSelectedInstanceSelectors),
      preserve($instanceSelectionUpdate),
    ];

    seedStyleManagerStores(empty, selectedInstanceSelector, typedOnlyVariables);
    setReady(true);

    if (autoTriggerImportConflict) {
      const inspection = inspectDtcgImportSource({
        document: sampleResolverDocument,
      });
      const selection = createDefaultDtcgImportSelection(inspection);
      void importDtcgStyleManager({
        document: sampleResolverDocument,
        selection,
        breakpointId: "base",
      });
    }

    return () => {
      void showTokenConflictDialog([]);
      restoreApi();
      for (const fn of restore) {
        fn();
      }
    };
  }, [
    autoTriggerImportConflict,
    empty,
    selectedInstanceSelector,
    typedOnlyVariables,
  ]);

  if (ready === false) {
    return null;
  }

  return (
    <Box
      css={{
        width,
        height,
        backgroundColor: cssVar("--background-primary"),
        border: `1px solid ${cssVar("--border-default")}`,
        overflow: "hidden",
      }}
    >
      <StyleManagerPanel {...panelProps} />
      <TokenConflictDialog />
    </Box>
  );
};

export const Desktop = () => (
  <StyleManagerStoryFrame width={700} defaultView={{ type: "allTokens" }} />
);

export const DesktopHeaderMenuOpen = () => (
  <StyleManagerStoryFrame
    width={700}
    defaultView={{ type: "allTokens" }}
    initialMoreMenuOpen
  />
);

export const DesktopGroupSelected = () => (
  <StyleManagerStoryFrame
    width={700}
    defaultView={{ type: "group", groupId: "grp-brand" }}
  />
);

export const DesktopThemeSelected = () => (
  <StyleManagerStoryFrame
    width={700}
    defaultView={{ type: "theme", themeId: "theme-dark" }}
  />
);

export const DesktopThemeEmptyLight = () => (
  <StyleManagerStoryFrame
    width={700}
    defaultView={{ type: "theme", themeId: "theme-light" }}
  />
);

export const DesktopThemeSiteRoot = () => (
  <StyleManagerStoryFrame
    width={700}
    defaultView={{ type: "allTokens" }}
    selectedInstanceSelector={null}
  />
);

export const DesktopThemeSelectedElement = () => (
  <StyleManagerStoryFrame
    width={700}
    defaultView={{ type: "allTokens" }}
    selectedInstanceSelector={defaultStorySelector}
  />
);

export const DesktopThemeNestedInheritance = () => (
  <StyleManagerStoryFrame
    width={700}
    defaultView={{ type: "allTokens" }}
    selectedInstanceSelector={nestedButtonStorySelector}
  />
);

export const DesktopSearchMultiCategory = () => (
  <StyleManagerStoryFrame
    width={700}
    defaultView={{ type: "allTokens" }}
    initialSearchQuery="surface"
  />
);

export const DesktopSearchThemeAndVariables = () => (
  <StyleManagerStoryFrame
    width={700}
    defaultView={{ type: "allTokens" }}
    initialSearchQuery="dark"
  />
);

export const NarrowSidebar = () => (
  <StyleManagerStoryFrame width={240} defaultView={{ type: "allTokens" }} />
);

export const NarrowHeaderMenuOpen = () => (
  <StyleManagerStoryFrame
    width={240}
    defaultView={{ type: "allTokens" }}
    initialMoreMenuOpen
  />
);

export const NarrowSidebarExpanded = () => (
  <StyleManagerStoryFrame
    width={240}
    defaultView={{ type: "allTokens" }}
    initialCompactSidebarOpen
  />
);

export const NarrowThemeNestedInheritance = () => (
  <StyleManagerStoryFrame
    width={240}
    defaultView={{ type: "allTokens" }}
    selectedInstanceSelector={nestedButtonStorySelector}
    initialCompactSidebarOpen
  />
);

export const NarrowSearchActive = () => (
  <StyleManagerStoryFrame
    width={240}
    defaultView={{ type: "allTokens" }}
    initialSearchQuery="dark"
  />
);

export const NarrowSearchSidebarOpen = () => (
  <StyleManagerStoryFrame
    width={240}
    defaultView={{ type: "allTokens" }}
    initialSearchQuery="dark"
    initialCompactSidebarOpen
  />
);

export const EmptyStates = () => (
  <StyleManagerStoryFrame
    width={640}
    height={600}
    empty
    defaultView={{ type: "allTokens" }}
  />
);

export const CssVariablesAndTypes = () => (
  <StyleManagerStoryFrame width={700} defaultView={{ type: "cssVariables" }} />
);

export const ThemesAndSharedDeleteDialog = () => (
  <StyleManagerStoryFrame
    width={700}
    defaultView={{ type: "theme", themeId: "theme-dark" }}
    initialDeleteThemeId="theme-dark"
    initialDeleteMode="delete"
  />
);

export const DtcgResolverImport = () => (
  <StyleManagerStoryFrame
    width={700}
    defaultView={{ type: "theme", themeId: "theme-dark" }}
    initialDialog="import"
    initialImportDocument={sampleResolverDocument}
  />
);

export const DtcgResolverImportConflict = () => (
  <StyleManagerStoryFrame
    width={700}
    defaultView={{ type: "theme", themeId: "theme-dark" }}
    autoTriggerImportConflict
  />
);

export const DtcgExport = () => (
  <StyleManagerStoryFrame
    width={700}
    defaultView={{ type: "theme", themeId: "theme-dark" }}
    initialDialog="export"
  />
);

export const DtcgExportTypedOnly = () => (
  <StyleManagerStoryFrame
    width={700}
    defaultView={{ type: "theme", themeId: "theme-dark" }}
    initialDialog="export"
    typedOnlyVariables
  />
);
