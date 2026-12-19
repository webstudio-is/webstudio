import { useEffect, useRef } from "react";
import { useStore } from "@nanostores/react";
import {
  $selectedBreakpoint,
  $selectedInstance,
  $selectedOrLastStyleSourceSelector,
} from "~/shared/nano-states";

const getStyleTargetKey = (
  instance: ReturnType<typeof $selectedInstance.get>,
  selector: ReturnType<typeof $selectedOrLastStyleSourceSelector.get>,
  breakpoint: ReturnType<typeof $selectedBreakpoint.get>
): string | undefined => {
  if (
    instance === undefined ||
    selector === undefined ||
    breakpoint === undefined
  ) {
    return undefined;
  }
  return `${instance.id}\0${selector.styleSourceId}\0${breakpoint.id}\0${selector.state ?? ""}`;
};

export const useCommitOnUnmount = (commit: (() => void) | undefined) => {
  const instance = useStore($selectedInstance);
  const selector = useStore($selectedOrLastStyleSourceSelector);
  const breakpoint = useStore($selectedBreakpoint);
  const targetKey = getStyleTargetKey(instance, selector, breakpoint);
  const commitRef = useRef<(() => void) | undefined>(undefined);
  const previousTargetKeyRef = useRef<string | undefined>(targetKey);
  const blockedAfterTargetChangeRef = useRef(false);

  const targetChanged = previousTargetKeyRef.current !== targetKey;
  if (targetChanged) {
    previousTargetKeyRef.current = targetKey;
    commitRef.current = undefined;
    blockedAfterTargetChangeRef.current = commit !== undefined;
  } else if (commit === undefined) {
    blockedAfterTargetChangeRef.current = false;
  }

  commitRef.current =
    targetChanged ||
    blockedAfterTargetChangeRef.current ||
    commit === undefined ||
    targetKey === undefined
      ? undefined
      : () => {
          if (
            getStyleTargetKey(
              $selectedInstance.get(),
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

  return { commitNow, cancel, targetKey };
};
