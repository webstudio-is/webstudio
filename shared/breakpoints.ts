import { useEffect, useMemo, useState } from "react";
import { shallowEqual } from "shallow-equal";
import {
  evaluateReducedMotionMediaCondition,
  isReducedMotionMediaCondition,
} from "@webstudio-is/css-engine/runtime";

export type RuntimeBreakpoint = {
  id: string;
  minWidth?: number;
  maxWidth?: number;
  condition?: string;
};

export const isReducedMotionBreakpoint = (
  breakpoint: RuntimeBreakpoint
): boolean => isReducedMotionMediaCondition(breakpoint.condition);

export const isUnconditionalReducedMotionBreakpoint = (
  breakpoint: RuntimeBreakpoint
): boolean =>
  evaluateReducedMotionMediaCondition(breakpoint.condition).kind ===
  "reduce-unconditional";

export const orderBreakpointsForCascade = (
  breakpoints: readonly RuntimeBreakpoint[]
): RuntimeBreakpoint[] => {
  const nonReducedMotion: RuntimeBreakpoint[] = [];
  const unconditionalReducedMotion: RuntimeBreakpoint[] = [];
  const conditionalReducedMotion: RuntimeBreakpoint[] = [];
  for (const breakpoint of breakpoints) {
    const { kind } = evaluateReducedMotionMediaCondition(breakpoint.condition);
    if (kind === "reduce-unconditional") {
      unconditionalReducedMotion.push(breakpoint);
    } else if (kind === "reduce-conditional") {
      conditionalReducedMotion.push(breakpoint);
    } else {
      nonReducedMotion.push(breakpoint);
    }
  }
  return [
    ...nonReducedMotion,
    ...unconditionalReducedMotion,
    ...conditionalReducedMotion,
  ];
};

export const getBreakpointMediaQuery = (
  breakpoint: RuntimeBreakpoint
): string | undefined => {
  if (breakpoint.condition !== undefined) {
    return breakpoint.condition;
  }
  if (breakpoint.minWidth !== undefined && breakpoint.maxWidth !== undefined) {
    return `(min-width: ${breakpoint.minWidth}px) and (max-width: ${breakpoint.maxWidth}px)`;
  }
  if (breakpoint.minWidth !== undefined) {
    return `(min-width: ${breakpoint.minWidth}px)`;
  }
  if (breakpoint.maxWidth !== undefined) {
    return `(max-width: ${breakpoint.maxWidth}px)`;
  }
  return undefined;
};

const getMatchingBreakpointIds = (mediaLists: Map<string, MediaQueryList>) =>
  [...mediaLists]
    .map(([id, mediaList]) => (mediaList.matches ? id : undefined))
    .filter((id): id is string => id !== undefined);

export const useMatchingBreakpoints = (
  breakpoints: readonly RuntimeBreakpoint[]
) => {
  // Animate is client only, it's ok to use matchMedia
  const { mediaLists, noPreferenceMediaList } = useMemo(() => {
    const mediaListMap = new Map<string, MediaQueryList>();

    for (const breakpoint of breakpoints) {
      const query = getBreakpointMediaQuery(breakpoint) ?? "(min-width: 0px)";
      mediaListMap.set(breakpoint.id, window.matchMedia(query));
    }
    return {
      mediaLists: mediaListMap,
      noPreferenceMediaList: window.matchMedia(
        "(prefers-reduced-motion: no-preference)"
      ),
    };
  }, [breakpoints]);

  const [matchingBreakpoints, setMatchingBreakpoints] = useState(() =>
    getMatchingBreakpointIds(mediaLists)
  );
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(
    () => !noPreferenceMediaList.matches
  );

  useEffect(() => {
    const abortController = new AbortController();
    let frameId: number;
    const handleChange = () => {
      setMatchingBreakpoints((prevBreakpoints) => {
        const nextBreakpoints = getMatchingBreakpointIds(mediaLists);

        if (shallowEqual(prevBreakpoints, nextBreakpoints)) {
          return prevBreakpoints;
        }
        return nextBreakpoints;
      });
      setPrefersReducedMotion(!noPreferenceMediaList.matches);
    };

    const scheduleChange = () => {
      cancelAnimationFrame(frameId);
      frameId = requestAnimationFrame(handleChange);
    };

    for (const mediaList of mediaLists.values()) {
      mediaList.addEventListener("change", scheduleChange, {
        signal: abortController.signal,
      });
    }
    noPreferenceMediaList.addEventListener("change", scheduleChange, {
      signal: abortController.signal,
    });

    // In case matches has changed since render
    handleChange();

    return () => {
      cancelAnimationFrame(frameId);
      abortController.abort();
    };
  }, [mediaLists, noPreferenceMediaList]);

  return { matchingBreakpoints, prefersReducedMotion };
};
