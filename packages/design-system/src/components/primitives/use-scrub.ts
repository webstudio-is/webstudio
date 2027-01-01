import { useEffect, useRef } from "react";
import {
  numericScrubControl,
  type NumericScrubOptions,
  type NumericScrubValue,
} from "./numeric-gesture-control";
import { unstable_batchedUpdates as unstableBatchedUpdates } from "react-dom";

export const useScrub = (options: {
  value: NumericScrubValue;
  distanceThreshold?: number;
  onChange: (value: NumericScrubValue) => void;
  onChangeComplete?: (value: NumericScrubValue) => void;
  shouldHandleEvent?: (node: EventTarget) => boolean;
  getValue?: NumericScrubOptions["getValue"];
  onStart?: () => void;
  onAbort?: () => void;
  disabled?: boolean;
}) => {
  const scrubRef = useRef<HTMLDivElement | null>(null);
  const scrubbing = useRef(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Keep the gesture alive across controlled value and callback updates.
  const latest = useRef(options);
  latest.current = options;
  const { disabled, distanceThreshold } = options;
  useEffect(() => {
    const inputRefCurrent = inputRef.current;
    const scrubRefCurrent = scrubRef.current;
    if (disabled || inputRefCurrent === null || scrubRefCurrent === null) {
      return;
    }

    let changed = false;
    const restoreFocus = () => {
      changed = false;
      scrubRefCurrent.removeAttribute("tabindex");
      inputRefCurrent.focus();
      inputRefCurrent.select();
    };
    return numericScrubControl(scrubRefCurrent, {
      adaptive: true,
      distanceThreshold: { pixels: distanceThreshold ?? 0 },
      get getValue() {
        return latest.current.getValue;
      },
      onStart: () => latest.current.onStart?.(),
      onStatusChange(status) {
        scrubbing.current = status === "scrubbing";
      },
      onAbort() {
        if (changed) {
          latest.current.onAbort?.();
        }
        restoreFocus();
      },
      getInitialValue: () => {
        return latest.current.value;
      },
      onValueInput(event) {
        // The threshold sample echoes the starting value, including the fallback for an empty field.
        if (!changed && event.value === latest.current.value) {
          return;
        }
        changed = true;
        // Moving focus to container of the input to hide the caret
        // (it makes text harder to read and may jump around as you scrub)
        scrubRefCurrent.setAttribute("tabindex", "-1");
        scrubRefCurrent.focus();

        latest.current.onChange(event.value);
      },
      onValueChange(event) {
        if (changed) {
          unstableBatchedUpdates(() => {
            latest.current.onChangeComplete?.(event.value);
          });
        }
        // Returning focus that we've moved above
        restoreFocus();
      },
      shouldHandleEvent: (node) =>
        latest.current.shouldHandleEvent?.(node) ?? true,
    });
  }, [disabled, distanceThreshold]);

  return { scrubRef, inputRef, scrubbing };
};
