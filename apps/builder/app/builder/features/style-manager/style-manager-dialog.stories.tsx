import type { StoryObj } from "@storybook/react";
import { useEffect } from "react";
import type { WritableAtom } from "nanostores";
import { TooltipProvider } from "@webstudio-is/design-system";
import { createDefaultPages } from "@webstudio-is/project-build";
import {
  ROOT_INSTANCE_ID,
  coreMetas,
  getStyleDeclKey,
  type StyleDecl,
  type StyleSource,
} from "@webstudio-is/sdk";
import {
  $isStyleManagerOpen,
  $registeredComponentMetas,
  $selectedBreakpointId,
  $selectedPageId,
} from "~/shared/nano-states";
import {
  $breakpoints,
  $instances,
  $pages,
  $projectSettings,
  $styleSourceSelections,
  $styleSources,
  $styles,
} from "~/shared/sync/data-stores";
import { registerContainers } from "~/shared/sync/sync-stores";
import { sections as styleSections } from "~/builder/features/style-panel/sections";
import { StyleManagerDialog } from "./style-manager-dialog";

export default { title: "Style Manager", component: StyleManagerDialog };

const setForStory = <T,>(store: WritableAtom<T>, value: T) => {
  const initial = store.get();
  store.set(value);
  return () => store.set(initial);
};

export const Sidebar = ({
  extraVariables = 0,
}: {
  extraVariables?: number;
}) => {
  useEffect(() => {
    registerContainers();
    const declarations: StyleDecl[] = [
      {
        styleSourceId: "ink",
        breakpointId: "base",
        property: "color",
        value: { type: "keyword", value: "black" },
      },
      {
        styleSourceId: "root-style",
        breakpointId: "base",
        property: "--space",
        value: { type: "unit", value: 16, unit: "px" },
      },
      {
        styleSourceId: "root-style",
        breakpointId: "base",
        property: "fontSize",
        value: { type: "unit", value: 16, unit: "px" },
      },
      {
        styleSourceId: "root-style",
        breakpointId: "base",
        property: "borderBottomRightRadius",
        value: { type: "unparsed", value: "calc(var(--space) * 2 + 1px)" },
      },
      {
        styleSourceId: "root-style",
        breakpointId: "base",
        property: "--corner",
        value: { type: "unit", value: 8, unit: "px" },
      },
      {
        styleSourceId: "hero-style",
        breakpointId: "base",
        property: "display",
        value: { type: "keyword", value: "grid" },
      },
    ];
    for (let index = 0; index < extraVariables; index += 1) {
      declarations.push({
        styleSourceId: "root-style",
        breakpointId: "base",
        property: `--space-${index}`,
        value: { type: "unit", value: index, unit: "px" },
      });
    }
    const restore = [
      setForStory(
        $pages,
        createDefaultPages({ rootInstanceId: "body", homePageId: "home" })
      ),
      setForStory($selectedPageId, "home"),
      setForStory(
        $registeredComponentMetas,
        new Map(Object.entries(coreMetas))
      ),
      setForStory(
        $instances,
        new Map([
          [
            "body",
            {
              id: "body",
              type: "instance",
              component: "Body",
              children: [{ type: "id", value: "hero" }],
            },
          ],
          [
            "hero",
            {
              id: "hero",
              type: "instance",
              component: "Box",
              label: "Hero",
              children: [],
            },
          ],
        ])
      ),
      setForStory(
        $breakpoints,
        new Map([
          ["base", { id: "base", label: "Base" }],
          ["tablet", { id: "tablet", label: "Tablet", maxWidth: 991 }],
          ["landscape", { id: "landscape", label: "Landscape", maxWidth: 767 }],
          ["mobile", { id: "mobile", label: "Mobile", maxWidth: 479 }],
        ])
      ),
      setForStory($selectedBreakpointId, "base"),
      setForStory(
        $styleSources,
        new Map<string, StyleSource>([
          ["root-style", { id: "root-style", type: "local" }],
          ["hero-style", { id: "hero-style", type: "local" }],
          [
            "surface",
            { id: "surface", type: "token", name: "Surface", locked: true },
          ],
          ["ink", { id: "ink", type: "token", name: "Ink" }],
        ])
      ),
      setForStory(
        $styleSourceSelections,
        new Map([
          [
            ROOT_INSTANCE_ID,
            { instanceId: ROOT_INSTANCE_ID, values: ["root-style"] },
          ],
          ["hero", { instanceId: "hero", values: ["hero-style"] }],
        ])
      ),
      setForStory(
        $styles,
        new Map(
          declarations.map((declaration) => [
            getStyleDeclKey(declaration),
            declaration,
          ])
        )
      ),
      setForStory($projectSettings, {
        meta: {},
        compiler: {},
        styleManager: {
          collections: [{ id: "brand", name: "Brand", tokenIds: ["ink"] }],
          groups: [
            {
              id: "shape",
              name: "Shape",
              styleSourceId: ROOT_INSTANCE_ID,
              properties: ["border-bottom-right-radius", "--corner"],
            },
          ],
          modes: [],
          siteModeIds: [],
        },
      }),
      setForStory($isStyleManagerOpen, true),
    ];
    return () => restore.reverse().forEach((reset) => reset());
  }, [extraVariables]);
  return (
    <TooltipProvider>
      <StyleManagerDialog styleSections={styleSections} />
    </TooltipProvider>
  );
};

export const SidebarDark: StoryObj = {
  render: Sidebar,
  globals: { colorScheme: "dark" },
};

export const LongDeclarations: StoryObj = {
  render: () => <Sidebar extraVariables={350} />,
};
