import { useEffect, useRef } from "react";
import { useStore } from "@nanostores/react";
import {
  $selectedBreakpoint,
  $selectedOrLastStyleSourceSelector,
} from "~/shared/nano-states";

const getStyleTargetKey = (
  selector: ReturnType<typeof $selectedOrLastStyleSourceSelector.get>,
  breakpoint: ReturnType<typeof $selectedBreakpoint.get>
): string | undefined => {
  if (selector === undefined || breakpoint === undefined) {
    return undefined;
  }
  return `${selector.styleSourceId}\0${breakpoint.id}\0${selector.state ?? ""}`;
};

export const useCommitOnUnmount = (commit: (() => void) | undefined) => {
  const selector = useStore($selectedOrLastStyleSourceSelector);
  const breakpoint = useStore($selectedBreakpoint);
  const targetKey = getStyleTargetKey(selector, breakpoint);
  const commitRef = useRef<(() => void) | undefined>(undefined);

  commitRef.current =
    commit === undefined || targetKey === undefined
      ? undefined
      : () => {
          if (
            getStyleTargetKey(
              $selectedOrLastStyleSourceSelector.get(),
              $selectedBreakpoint.get()
            ) === targetKey
          ) {
            commit();
          }
        };

  const commitNow = () => {
    const pending = commitRef.current;
    commitRef.current = undefined;
    pending?.();
  };

  const cancel = () => {
    commitRef.current = undefined;
  };

  useEffect(() => () => commitNow(), []);

  return { commitNow, cancel };
};
