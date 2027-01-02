import { useRef, useState } from "react";
import { useStore } from "@nanostores/react";
import { Flex, rawTheme, theme } from "@webstudio-is/design-system";
import { $breakpoints } from "~/shared/sync/data-stores";
import {
  $selectedBreakpoint,
  $selectedBreakpointId,
} from "~/shared/nano-states";
import { CanvasSettingsPopover } from "./canvas-settings-popover";
import { BreakpointsSelector } from "./breakpoints-selector";
import { BreakpointsMenu, compactBreakpoints } from "./breakpoints-menu";
import { BreakpointsEditor } from "./breakpoints-editor";
import { ConfirmationDialog } from "./confirmation-dialog";
import { atom } from "nanostores";
import { $breakpointsMenuView } from "~/shared/breakpoints";
import { setCanvasWidth } from "../../shared/calc-canvas-width";
import type { Breakpoint } from "@webstudio-is/sdk";
import { executeRuntimeMutation } from "~/shared/instance-utils/data";

export const BreakpointsContainer = ({
  showCanvasControls = true,
}: {
  showCanvasControls?: boolean;
}) => {
  const compact = showCanvasControls
    ? compactBreakpoints.canvas
    : compactBreakpoints.dialog;
  const hideWhenCompact = { [compact]: { display: "none" } } as const;
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const breakpoints = useStore($breakpoints);
  const selectedBreakpoint = useStore($selectedBreakpoint);
  // Only the canvas toolbar responds to the global breakpoint command.
  const [$menuView] = useState(() =>
    showCanvasControls
      ? $breakpointsMenuView
      : atom<ReturnType<typeof $breakpointsMenuView.get>>()
  );
  const breakpointsMenuView = useStore($menuView);
  const [breakpointToDelete, setBreakpointToDelete] = useState<
    Breakpoint | undefined
  >();

  const handleDelete = () => {
    if (breakpointToDelete === undefined) {
      return;
    }
    executeRuntimeMutation({
      id: "breakpoints.delete",
      input: {
        breakpointId: breakpointToDelete.id,
      },
    });

    if (
      breakpointToDelete.id === selectedBreakpoint?.id &&
      selectedBreakpoint
    ) {
      const fallback = $selectedBreakpoint.get();
      $selectedBreakpointId.set(fallback?.id);
      if (fallback) {
        setCanvasWidth(fallback.id);
      }
    }
    setBreakpointToDelete(undefined);
    $menuView.set(undefined);
  };

  return (
    <Flex align="center">
      <Flex align="center" css={{ gap: theme.spacing[5] }}>
        {showCanvasControls && (
          <Flex justify="end" css={hideWhenCompact}>
            <CanvasSettingsPopover />
          </Flex>
        )}
        <Flex align="center" justify="center" css={hideWhenCompact}>
          <BreakpointsSelector />
        </Flex>
        {selectedBreakpoint && (
          <BreakpointsMenu
            triggerRef={menuTrigger}
            showCanvasControls={showCanvasControls}
            breakpoints={breakpoints}
            selectedBreakpoint={selectedBreakpoint}
            open={breakpointsMenuView === "initial"}
            triggerOpen={breakpointsMenuView !== undefined}
            onOpenChange={(open) => {
              if (open) {
                $menuView.set("initial");
                return;
              }
              if ($menuView.get() === "initial") {
                $menuView.set(undefined);
              }
            }}
            onEditClick={() => $menuView.set("editor")}
          />
        )}
      </Flex>
      <BreakpointsEditor
        onCloseAutoFocus={(event) => {
          if ($menuView.get() === undefined) {
            event.preventDefault();
            menuTrigger.current?.focus();
          }
        }}
        open={breakpointsMenuView === "editor"}
        onOpenChange={(open) => {
          $menuView.set(open ? "editor" : undefined);
        }}
        onDelete={(breakpoint) => {
          setBreakpointToDelete(breakpoint);
          $menuView.set("confirmation");
        }}
      >
        <div style={{ height: rawTheme.sizes.controlHeight, width: 0 }} />
      </BreakpointsEditor>
      {breakpointToDelete && (
        <ConfirmationDialog
          open={breakpointsMenuView === "confirmation"}
          breakpoint={breakpointToDelete}
          onAbort={() => {
            setBreakpointToDelete(undefined);
            $menuView.set("editor");
          }}
          onConfirm={handleDelete}
        />
      )}
    </Flex>
  );
};
