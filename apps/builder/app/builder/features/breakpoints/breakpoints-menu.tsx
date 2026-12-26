import type { Breakpoint, Breakpoints } from "@webstudio-is/sdk";
import {
  PanelContent,
  Flex,
  Button,
  Text,
  theme,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuCheckboxItem,
  DropdownMenuSeparator,
} from "@webstudio-is/design-system";
import { EllipsesIcon } from "@webstudio-is/icons";
import { groupBreakpoints } from "@webstudio-is/project-build/runtime";
import { $selectedBreakpointId } from "~/shared/nano-states";
import { setCanvasWidth } from "../../shared/calc-canvas-width";

type BreakpointsMenuProps = {
  breakpoints: Breakpoints;
  selectedBreakpoint: Breakpoint;
  open: boolean;
  triggerOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onEditClick: () => void;
};

export const BreakpointsMenu = ({
  breakpoints,
  selectedBreakpoint,
  open,
  triggerOpen,
  onOpenChange,
  onEditClick,
}: BreakpointsMenuProps) => {
  const grouped = groupBreakpoints(Array.from(breakpoints.values()));
  const selectedCustom = grouped.custom.find(
    (bp) => bp.id === selectedBreakpoint.id
  );

  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          color="ghost"
          aria-label="Breakpoints with custom conditions"
          state={
            triggerOpen || selectedCustom !== undefined ? "pressed" : "auto"
          }
          prefix={selectedCustom ? undefined : <EllipsesIcon />}
        >
          {selectedCustom?.label}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent css={{ width: theme.spacing[30] }}>
        {grouped.widthBased.map((breakpoint) => {
          let description = "All sizes";
          const { minWidth, maxWidth } = breakpoint;
          if (minWidth !== undefined && maxWidth !== undefined) {
            description = `${minWidth}–${maxWidth} PX`;
          } else if (minWidth !== undefined) {
            description = `≥ ${minWidth} PX`;
          } else if (maxWidth !== undefined) {
            description = `≤ ${maxWidth} PX`;
          }
          return (
            <DropdownMenuCheckboxItem
              key={breakpoint.id}
              checked={breakpoint.id === selectedBreakpoint.id}
              onSelect={() => {
                $selectedBreakpointId.set(breakpoint.id);
                setCanvasWidth(breakpoint.id);
              }}
            >
              <Flex justify="between" grow gap="2">
                <Text truncate css={{ flexBasis: "50%" }}>
                  {breakpoint.label}
                </Text>
                <Text color="subtle" css={{ flexShrink: 0 }}>
                  {description}
                </Text>
              </Flex>
            </DropdownMenuCheckboxItem>
          );
        })}
        {grouped.widthBased.length > 0 && grouped.custom.length > 0 && (
          <DropdownMenuSeparator />
        )}
        {grouped.custom.map((breakpoint) => (
          <DropdownMenuCheckboxItem
            key={breakpoint.id}
            checked={breakpoint.id === selectedBreakpoint.id}
            onSelect={() => {
              $selectedBreakpointId.set(breakpoint.id);
              setCanvasWidth(breakpoint.id);
            }}
          >
            <Flex justify="between" grow gap="2">
              <Text truncate css={{ flexBasis: "50%" }}>
                {breakpoint.label}
              </Text>
              <Text color="subtle" truncate>
                {breakpoint.condition}
              </Text>
            </Flex>
          </DropdownMenuCheckboxItem>
        ))}
        {(grouped.widthBased.length > 0 || grouped.custom.length > 0) && (
          <DropdownMenuSeparator />
        )}

        <PanelContent as={Flex} align="center" justify="center">
          <Button
            onClick={() => {
              onEditClick();
            }}
            css={{ width: "100%" }}
          >
            Edit breakpoints
          </Button>
        </PanelContent>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

undefined;
