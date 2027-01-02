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
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@webstudio-is/design-system";
import { EllipsesIcon } from "@webstudio-is/icons";
import { groupBreakpoints } from "@webstudio-is/project-build/runtime";
import { $selectedBreakpointId } from "~/shared/nano-states";
import { setCanvasWidth } from "../../shared/calc-canvas-width";

export const compactBreakpoints = {
  canvas: "@media (max-width: 800px)",
  // Leave room for search and State on either side of the centered buttons.
  dialog: "@container (max-width: 900px)",
} as const;

type BreakpointsMenuProps = {
  triggerRef?: React.Ref<HTMLButtonElement>;
  breakpoints: Breakpoints;
  selectedBreakpoint: Breakpoint;
  showCanvasControls?: boolean;
  open: boolean;
  triggerOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onEditClick: () => void;
};

export const BreakpointsMenu = ({
  triggerRef,
  breakpoints,
  selectedBreakpoint,
  open,
  triggerOpen,
  showCanvasControls,
  onOpenChange,
  onEditClick,
}: BreakpointsMenuProps) => {
  const grouped = groupBreakpoints(Array.from(breakpoints.values()));
  const selectedCustom = grouped.custom.find(
    (bp) => bp.id === selectedBreakpoint.id
  );

  const compact = showCanvasControls
    ? compactBreakpoints.canvas
    : compactBreakpoints.dialog;

  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button
          ref={triggerRef}
          type="button"
          color="ghost"
          aria-label="Breakpoints with custom conditions"
          aria-description={selectedBreakpoint.label}
          state={triggerOpen || selectedCustom ? "pressed" : "auto"}
          prefix={
            selectedCustom && showCanvasControls ? undefined : <EllipsesIcon />
          }
          suffix={
            <>
              {selectedCustom && (
                <Text
                  truncate
                  css={{
                    maxWidth: theme.spacing[25],
                    [compact]: { display: "none" },
                  }}
                >
                  {selectedCustom.label}
                </Text>
              )}
              <Text
                truncate
                css={{
                  display: "none",
                  [compact]: { display: "block", maxWidth: theme.spacing[21] },
                  "@container (max-width: 340px)": {
                    maxWidth: theme.spacing[17],
                  },
                }}
              >
                {selectedBreakpoint.label}
              </Text>
            </>
          }
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        css={{
          width: theme.spacing[33],
          maxHeight: "var(--radix-dropdown-menu-content-available-height)",
          overflowY: "auto",
        }}
      >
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
              <Text truncate css={{ flexShrink: 0, maxWidth: "50%" }}>
                {breakpoint.label}
              </Text>
              <Text color="subtle" truncate>
                {breakpoint.condition}
              </Text>
            </Flex>
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <PanelContent as={Flex} justify="center">
          <DropdownMenuItem asChild onSelect={onEditClick}>
            <Button css={{ width: "100%" }}>Edit breakpoints</Button>
          </DropdownMenuItem>
        </PanelContent>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
