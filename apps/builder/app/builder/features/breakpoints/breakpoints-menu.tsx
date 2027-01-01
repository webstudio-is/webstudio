import type { Breakpoint, Breakpoints } from "@webstudio-is/sdk";
import {
  PanelContent,
  Flex,
  Grid,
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
import { useStore } from "@nanostores/react";
import { ManageModes, ModesControl } from "./modes-control";
import {
  $selectedBreakpointId,
  $styleManagerModes,
  $validSelectedModeIds,
} from "~/shared/nano-states";
import { setCanvasWidth } from "../../shared/calc-canvas-width";

export const compactBreakpoints = {
  canvas: "@media (max-width: 800px)",
  dialog: "@container (max-width: 700px)",
} as const;

type BreakpointsMenuProps = {
  triggerRef?: React.Ref<HTMLButtonElement>;
  breakpoints: Breakpoints;
  selectedBreakpoint: Breakpoint;
  showElementScope?: boolean;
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
  showElementScope,
  onOpenChange,
  onEditClick,
}: BreakpointsMenuProps) => {
  const selectedModeIds = useStore($validSelectedModeIds);
  const modes = useStore($styleManagerModes);
  const grouped = groupBreakpoints(Array.from(breakpoints.values()));
  const selectedCustom = grouped.custom.find(
    (bp) => bp.id === selectedBreakpoint.id
  );

  const activeModes = modes.filter((mode) => selectedModeIds.includes(mode.id));
  const modeSummary = activeModes.map((mode) => `${mode.name}:${mode.value}`);
  const summary = [selectedCustom?.label, ...modeSummary]
    .filter(Boolean)
    .join(" + ");
  const compactSummary = [
    selectedBreakpoint.label,
    ...activeModes.map((mode) => mode.value),
  ].join(" + ");
  const context = [selectedBreakpoint.label, ...modeSummary].join(" + ");
  const compact = showElementScope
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
          aria-description={context}
          state={triggerOpen || summary ? "pressed" : "auto"}
          prefix={
            selectedCustom && showElementScope ? undefined : <EllipsesIcon />
          }
          suffix={
            <>
              {summary && (
                <Text
                  truncate
                  css={{
                    maxWidth: theme.spacing[25],
                    [compact]: { display: "none" },
                  }}
                >
                  {summary}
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
                {compactSummary}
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
        {modes.length > 0 && <DropdownMenuSeparator />}

        <ModesControl showElementScope={showElementScope} />
        <DropdownMenuSeparator />
        <PanelContent as={Grid} columns={2} gap="2">
          <ManageModes />
          <DropdownMenuItem asChild onSelect={onEditClick}>
            <Button>Edit breakpoints</Button>
          </DropdownMenuItem>
        </PanelContent>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
