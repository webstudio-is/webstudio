import { useEffect, useState } from "react";
import { shallowEqual } from "shallow-equal";

export const useMatchingBreakpoints = (
  breakpoints: { id: string; minWidth?: number; maxWidth?: number }[]
) => {
  // Animate is client only, it's ok to use matchMedia
  const [mediaLists] = useState<Map<string, MediaQueryList>>(() => {
    const mediaListMap = new Map<string, MediaQueryList>();

    for (const breakpoint of breakpoints) {
      if (breakpoint.minWidth !== undefined) {
        mediaListMap.set(
          breakpoint.id,
          window.matchMedia(`(min-width: ${breakpoint.minWidth}px)`)
        );
        continue;
      }
      if (breakpoint.maxWidth !== undefined) {
        mediaListMap.set(
          breakpoint.id,
          window.matchMedia(`(max-width: ${breakpoint.maxWidth}px)`)
        );
        continue;
      }
      mediaListMap.set(breakpoint.id, window.matchMedia(`(min-width: 0px)`));
    }
    return mediaListMap;
  });

  const [matchingBreakpoints, setMatchingBreakpoints] = useState(() =>
    [...mediaLists]
      .map(([id, mediaList]) => (mediaList.matches ? id : undefined))
      .filter((id) => id !== undefined)
  );

  useEffect(() => {
    const abortController = new AbortController();
    let frameId: number;
    const handleChange = () => {
      setMatchingBreakpoints((prevBreakpoints) => {
        const nextBreakpoints = [...mediaLists]
          .map(([id, mediaList]) => (mediaList.matches ? id : undefined))
          .filter((id) => id !== undefined);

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

/**
 * Given an array of [breakpointId, value] tuples and an ordered list of breakpoint IDs,
 * returns the value associated with the last matching breakpoint found.
 * If none of the breakpoint IDs are present, returns undefined.
 * */
export const matchMediaBreakpoints =
  (matchingBreakpointIds: string[]) =>
  <T extends [breakpointId: string, value: unknown]>(
    values: T[] | undefined
  ): T[1] | undefined => {
    let lastValue: T[1] | undefined = undefined;

    if (values === undefined) {
      return lastValue;
    }

    const valuesMap = new Map<string, T[1]>(values);

    for (const matchingBreakpointId of matchingBreakpointIds) {
      lastValue = valuesMap.get(matchingBreakpointId) ?? lastValue;
    }

    return lastValue;
  };
