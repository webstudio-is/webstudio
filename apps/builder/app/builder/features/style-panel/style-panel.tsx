import { useStore } from "@nanostores/react";
import {
  PanelContent,
  theme,
  Box,
  Card,
  Text,
  Separator,
  ScrollAreaNative,
  DropdownMenu,
  DropdownMenuTrigger,
  IconButton,
  DropdownMenuContent,
  DropdownMenuRadioItem,
  MenuCheckedIcon,
  DropdownMenuRadioGroup,
  rawTheme,
  Kbd,
  Flex,
} from "@webstudio-is/design-system";
import { EllipsesIcon } from "@webstudio-is/icons";
import {
  $selectedInstanceRenderState,
  $selectedStyleSource,
} from "~/shared/nano-states";
import { isStyleSourceLocked } from "@webstudio-is/project-build/runtime";
import { ReadonlyProvider } from "./shared/readonly";
import { CollapsibleProvider } from "~/builder/shared/collapsible-section";
import {
  $settings,
  setSetting,
  type Settings,
} from "~/builder/shared/client-settings";
import { sections } from "./sections";
import { StyleSourcesSection } from "./style-source-section";

export const ModeMenu = () => {
  const { stylePanelMode } = useStore($settings);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton>
          <EllipsesIcon />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        sideOffset={Number.parseFloat(rawTheme.spacing[5])}
        css={{ width: theme.spacing[26] }}
      >
        <DropdownMenuRadioGroup
          value={stylePanelMode}
          onValueChange={(value) => {
            setSetting("stylePanelMode", value as Settings["stylePanelMode"]);
          }}
        >
          <DropdownMenuRadioItem value="default" icon={<MenuCheckedIcon />}>
            Default mode
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="focus" icon={<MenuCheckedIcon />}>
            <Flex justify="between" grow>
              <Text variant="labels">Focus mode</Text>
              <Kbd value={["alt", "shift", "s"]} />
            </Flex>
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="advanced" icon={<MenuCheckedIcon />}>
            <Flex justify="between" grow>
              <Text variant="labels">Advanced mode</Text>
              <Kbd value={["alt", "shift", "a"]} />
            </Flex>
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export const StylePanel = () => {
  const { stylePanelMode } = useStore($settings);
  const selectedInstanceRenderState = useStore($selectedInstanceRenderState);
  const readonly = isStyleSourceLocked(useStore($selectedStyleSource));

  // If selected instance is not rendered on the canvas,
  // style panel will not work, because it needs the element in DOM in order to work.
  // See <SelectedInstanceConnector> for more details.
  if (selectedInstanceRenderState === "notMounted") {
    return (
      <Box css={{ p: theme.spacing[5] }}>
        <Card css={{ p: theme.spacing[9], width: "100%" }}>
          <Text>Select an instance on the canvas</Text>
        </Card>
      </Box>
    );
  }

  const all = [];

  for (const [category, { Section }] of sections.entries()) {
    // In advanced mode we only need to show advanced panel
    if (stylePanelMode === "advanced" && category !== "advanced") {
      continue;
    }
    all.push(<Section key={category} />);
  }

  return (
    <ReadonlyProvider value={readonly}>
      <PanelContent as={Box}>
        <Text variant="titles" css={{ paddingBlock: theme.panel.paddingBlock }}>
          Style sources
        </Text>
        <StyleSourcesSection />
      </PanelContent>
      <Separator />
      <ScrollAreaNative css={{ flex: 1, minHeight: 0 }}>
        <CollapsibleProvider
          accordion={stylePanelMode === "focus"}
          initialOpen={stylePanelMode === "focus" ? "Layout" : "*"}
          collapsible={stylePanelMode !== "default"}
          sectionBackground
          stickyHeaders
        >
          {all}
        </CollapsibleProvider>
      </ScrollAreaNative>
    </ReadonlyProvider>
  );
};
