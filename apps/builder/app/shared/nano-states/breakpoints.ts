import { atom, computed } from "nanostores";
import type { Breakpoint } from "@webstudio-is/sdk";
import { $breakpoints } from "../sync/data-stores";
import { isBaseWidthBreakpoint } from "@webstudio-is/project-build/runtime";

export const $selectedBreakpointId = atom<undefined | Breakpoint["id"]>(
  undefined
);

export const $selectedBreakpoint = computed(
  [$breakpoints, $selectedBreakpointId],
  (breakpoints, selectedBreakpointId) => {
    const selectedBreakpoint =
      selectedBreakpointId === undefined
        ? undefined
        : breakpoints.get(selectedBreakpointId);

    if (breakpoints.size === 0) {
      return;
    }
    const breakpointsArray = Array.from(breakpoints.values());
    return (
      selectedBreakpoint ??
      breakpointsArray.find(isBaseWidthBreakpoint) ??
      breakpointsArray[0] ??
      undefined
    );
  }
);
