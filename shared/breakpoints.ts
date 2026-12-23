import { useEffect, useMemo, useState } from "react";
import { shallowEqual } from "shallow-equal";

export type RuntimeBreakpoint = {
  id: string;
  minWidth?: number;
  maxWidth?: number;
  condition?: string;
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
  const mediaLists = useMemo(() => {
    const mediaListMap = new Map<string, MediaQueryList>();

    for (const breakpoint of breakpoints) {
      const query = getBreakpointMediaQuery(breakpoint) ?? "(min-width: 0px)";
      mediaListMap.set(breakpoint.id, window.matchMedia(query));
    }
    return mediaListMap;
  }, [breakpoints]);

  const [matchingBreakpoints, setMatchingBreakpoints] = useState(() =>
    getMatchingBreakpointIds(mediaLists)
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
    };

    for (const [_, mediaList] of mediaLists) {
      mediaList.addEventListener(
        "change",
        () => {
          cancelAnimationFrame(frameId);
          frameId = requestAnimationFrame(handleChange);
        },
        {
          signal: abortController.signal,
        }
      );
    }

    // In case matches has changed since render
    handleChange();

    return () => {
      cancelAnimationFrame(frameId);
      abortController.abort();
    };
  }, [mediaLists]);

  return matchingBreakpoints;
};
