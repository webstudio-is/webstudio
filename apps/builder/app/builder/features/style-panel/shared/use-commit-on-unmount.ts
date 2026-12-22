import { useEffect, useLayoutEffect, useRef } from "react";
import { computed } from "nanostores";
import { useStore } from "@nanostores/react";
import {
  $selectedBreakpoint,
  $selectedInstance,
  $selectedOrLastStyleSourceSelector,
} from "~/shared/nano-states";

const $selectedStyleTargetKey = computed(
  [$selectedInstance, $selectedOrLastStyleSourceSelector, $selectedBreakpoint],
  (instance, selector, breakpoint) => {
    if (
      instance === undefined ||
      selector === undefined ||
      breakpoint === undefined
    ) {
      return undefined;
    }
    return `${instance.id}\0${selector.styleSourceId}\0${breakpoint.id}\0${selector.state ?? ""}`;
  }
);

export const useCommitOnUnmount = (commit: (() => void) | undefined) => {
  const targetKey = useStore($selectedStyleTargetKey);
  const commitRef = useRef<(() => void) | undefined>(undefined);

  useLayoutEffect(() => {
    commitRef.current =
      commit === undefined || targetKey === undefined
        ? undefined
        : () => {
            if ($selectedStyleTargetKey.get() === targetKey) {
              commit();
            }
          };
  });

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
