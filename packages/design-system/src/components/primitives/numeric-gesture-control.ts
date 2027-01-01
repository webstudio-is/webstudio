/**
 * @description
 * - detects pointer movements in the specified direction
 * - avails an appropriate cursor
 * - dispatches {onValueChange} method while pointermove and pointerdown are active
 * - dispatched {onValueChange} recieves a new value: old value + accumulation of the pointer move axis
 * @example
 * numericScrubControl(document.querySelector('input'), {
 *   onValueChange: (event) => {
 *     event.preventDefault();
 *     event.target.value = event.value;
 *     event.target.select();
 *   }
 * });
 */

import { clamp } from "@react-aria/utils";
import { css, globalCss } from "../../stitches.config";

const scrubCursor = (caret: string, arrows: string, fallback: string) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 32 32" fill="#fff" stroke="#111"><path paint-order="stroke" stroke-width="2" d="${caret}"/><path d="${arrows}"/></svg>`;
  const src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  const cursor = `url("${src}") 10 10, ${fallback}!important`;

  return {
    src,
    // The active root cursor must win over the handle’s native hover cursor.
    style: css({ cursor, "& *, &:root *": { cursor } }),
    fallback,
    hoverStyle: globalCss({
      [`[data-scrub-cursor="${fallback}"]`]: { cursor },
      [`[data-scrub-cursor="native-${fallback}"]`]: {
        cursor: `${fallback}!important`,
      },
    }),
  };
};

const cursors = {
  horizontal: scrubCursor(
    "M12 3.25h8v1.5h-3.25v22.5H20v1.5h-8v-1.5h3.25V4.75H12z",
    "M2 16l7-6v12zm28 0-7-6v12z",
    "ew-resize"
  ),
  vertical: scrubCursor(
    "M12 8.25h8v1.5h-3.25v12.5H20v1.5h-8v-1.5h3.25V9.75H12z",
    "M16 1l-6 6h12zm0 30-6-6h12z",
    "ns-resize"
  ),
};

const scrubUI = css({
  "*": {
    userSelect: "none!important",
    touchAction: "none!important",
  },
});

export type NumericScrubDirection = "horizontal" | "vertical";

export type NumericScrubValue = number;

export type NumericScrubEvent = {
  type: "scrubend" | "scrubbing";
  target: HTMLElement | SVGElement;
  value: NumericScrubValue;
  preventDefault: () => void;
};

type NumericScrubCallback = (event: NumericScrubEvent) => void;

export type NumericScrubOptions = {
  inverse?: boolean;
  adaptive?: boolean;
  getAcceleration?: (event: PointerEvent) => number | undefined;
  minValue?: NumericScrubValue;
  maxValue?: NumericScrubValue;
  distanceThreshold?: number | { pixels: number };
  getInitialValue: () => number;
  onStart?: () => void;
  getValue?: (
    state: NumericScrubState,
    movement: number,
    options: NumericScrubOptions
  ) => number;
  direction?: NumericScrubDirection;
  nativeHoverCursor?: boolean;
  onValueInput?: NumericScrubCallback;
  onValueChange?: NumericScrubCallback;
  onAbort?: () => void;
  onStatusChange?: (status: "idle" | "scrubbing") => void;
  shouldHandleEvent?: (node: Node) => boolean;
};

type NumericScrubState = {
  value: number;
  cursor?: HTMLImageElement;
  direction: NumericScrubDirection;
  status: "idle" | "scrubbing";
  /**
   * On Windows, requestPointerLock might already be called,
   * but document.pointerLockElement may not have been updated yet.
   */
  pointerCaptureRequested: boolean;
};

const getValueDefault = (
  state: NumericScrubState,
  movement: number,
  {
    minValue = Number.MIN_SAFE_INTEGER,
    maxValue = Number.MAX_SAFE_INTEGER,
    getAcceleration = () => 1,
  }: NumericScrubOptions,
  event: PointerEvent
) => {
  // toFixed is needed to fix `1.3 - 1 = 0.30000000000000004`
  const acceleration = getAcceleration(event) ?? 1;
  const value = Number((state.value + movement * acceleration).toFixed(6));
  return clamp(value, minValue, maxValue);
};

const preventContextMenu = () => {
  const handler = (event: MouseEvent) => {
    event.preventDefault();
  };
  window.addEventListener("contextmenu", handler);
  return () => {
    window.removeEventListener("contextmenu", handler);
  };
};

const scrubTimeout = 150;

const addScrubUi = () => {
  const className = scrubUI();
  const timerId = setTimeout(() => {
    // Fixes Safari hovers during scrubbing
    window.document.documentElement.setAttribute("inert", "true");
  }, scrubTimeout);

  window.document.documentElement.classList.add(className);

  return () => {
    clearTimeout(timerId);
    window.document.documentElement.classList.remove(className);
    window.document.documentElement.removeAttribute("inert");
  };
};

const isWindows = () => {
  if (typeof window !== "undefined") {
    return navigator.platform.toLowerCase().includes("win");
  }

  return false;
};

// Smooth signed velocity over roughly two frames. Keep partial steps so slow
// drags work even when the browser reports one pixel at a time.
const createAdaptiveMovement = (lastTime: number, remainder: number) => {
  let velocity = 0;
  return (pixels: number, time: number) => {
    const elapsed = Math.max(0, time - lastTime);
    lastTime = time;
    if ((velocity || remainder) * pixels < 0) {
      velocity = 0;
      remainder = 0;
    }
    const history = elapsed > 120 ? 0 : 32;
    velocity = clamp(
      (velocity * history + pixels) / (history + elapsed),
      -2,
      2
    );
    // From one step per 12 pixels up to two steps per pixel.
    const twelfths = remainder + pixels * clamp(6 * velocity ** 2, 1, 24);
    remainder = twelfths % 12;
    return Math.trunc(twelfths / 12);
  };
};

export const numericScrubControl = (
  targetNode: HTMLElement | SVGElement,
  options: NumericScrubOptions
) => {
  const {
    getInitialValue,
    onStart,
    direction = "horizontal",
    distanceThreshold = 0,
    onValueInput,
    onValueChange,
    onAbort,
    onStatusChange,
    shouldHandleEvent,
  } = options;

  let adaptiveMovement: ReturnType<typeof createAdaptiveMovement> | undefined;
  const cleanupTasks: Array<() => void> = [];
  const disposeOnCleanup = (fn: () => () => void) => cleanupTasks.push(fn());

  const state: NumericScrubState = {
    // We will read value lazyly in a moment it will be used to avoid having outdated value
    value: -1,
    cursor: undefined,
    direction,
    status: "idle",
    pointerCaptureRequested: false,
  };

  // The appearance of the custom cursor is delayed, so we need to track the mouse position
  // for its initial placement.
  const mouseState = {
    x: 0,
    y: 0,
  };

  const cleanup = () => {
    for (const task of [...cleanupTasks.reverse()]) {
      task();
    }

    cleanupTasks.length = 0;

    if (state.status === "scrubbing") {
      state.status = "idle";
      onStatusChange?.("idle");
    }
  };

  const cancel = () => {
    const scrubbing = state.status === "scrubbing";
    cleanup();
    if (scrubbing) {
      onAbort?.();
    }
  };

  const cursor = cursors[direction];
  const cursorClass = cursor.style().toString();
  cursor.hoverStyle();
  const hoverCursor = options.nativeHoverCursor
    ? "native-" + cursor.fallback
    : cursor.fallback;
  const canScrub = (node: EventTarget | null): node is Element =>
    node instanceof Element &&
    !node.matches(":disabled") &&
    shouldHandleEvent?.(node) !== false;

  const removeCursor = () =>
    document.documentElement.classList.remove(cursorClass);

  // Called on ESC key press or in cases of third-party pointer lock exit.
  const handlePointerLockChange = () => {
    if (document.pointerLockElement !== targetNode) {
      // Reset the value to the initial value
      cleanup();
      onAbort?.();
      return;
    }

    removeCursor();
    if (!state.cursor) {
      const image = document.createElement("img");
      image.src = cursor.src;
      image.alt = "";
      Object.assign(image.style, {
        position: "fixed",
        pointerEvents: "none",
        zIndex: Number.MAX_SAFE_INTEGER.toString(),
        left: `${mouseState.x}px`,
        top: `${mouseState.y}px`,
        transform: "translate(-50%, -50%)",
      });
      document.documentElement.appendChild(image);
      state.cursor = image;
    }
  };

  // Cannot define `event:` as PointerEvent,
  // because (HTMLElement | SVGElement).addEventListener("pointermove", ...)
  // takes (Event => void) as a callback
  const handleEvent = (event: Event) => {
    // For TypeScript
    if (!(event instanceof PointerEvent)) {
      return;
    }

    const { type } = event;

    switch (type) {
      case "pointerup": {
        const shouldComponentUpdate = state.status === "scrubbing";

        cleanup();

        if (shouldComponentUpdate) {
          onValueChange?.({
            type: "scrubend",
            target: targetNode,
            value: state.value,
            preventDefault: () => event.preventDefault(),
          });
        }

        break;
      }
      case "pointerdown": {
        cleanup();

        if (!canScrub(event.target)) {
          return;
        }
        // light touches don't register corresponding pointerup
        if (event.pressure === 0 || event.button !== 0) {
          break;
        }

        mouseState.x = event.clientX;
        mouseState.y = event.clientY;

        onStart?.();
        state.value =
          typeof distanceThreshold === "number" ? getInitialValue() : 0;

        disposeOnCleanup(() => requestPointerLock(state, event, targetNode));
        disposeOnCleanup(() => addScrubUi());

        document.documentElement.classList.add(cursorClass);
        disposeOnCleanup(() => removeCursor);

        disposeOnCleanup(() => {
          const abortController = new AbortController();
          const eventOptions = {
            signal: abortController.signal,
          };

          targetNode.addEventListener("pointermove", handleEvent, eventOptions);

          document.addEventListener(
            "pointerlockchange",
            handlePointerLockChange,
            eventOptions
          );

          targetNode.addEventListener(
            "click",
            (event) => {
              // Prevent the click event from firing during scrubbing
              // Resolves issues with margin scrubbing and opening inputs after scrubbing
              // Fixes unintended click events triggered during canvas resizing
              if (state.status === "scrubbing") {
                event.preventDefault();
                event.stopImmediatePropagation();
              }
            },
            eventOptions
          );

          return () => {
            abortController.abort();
          };
        });

        // Pointer event will stop firing on touch after ~300ms because browser starts scrolling the page.
        // restoreUserSelect = setRootStyle(targetNode, "user-select", "none");
        // In chrome mobile touch simulation, you will get the context menu because tapping and holding
        // results in a right click.
        disposeOnCleanup(preventContextMenu);
        break;
      }
      case "pointermove": {
        const { movementY, movementX } = event;

        let movement = direction === "horizontal" ? movementX : -movementY;

        // A locked pointer moves freely on both axes, even when the value is clamped.
        if (state.cursor) {
          mouseState.x = wrapAround(
            mouseState.x + movementX,
            0,
            globalThis.innerWidth
          );
          mouseState.y = wrapAround(
            mouseState.y + movementY,
            0,
            globalThis.innerHeight
          );
          state.cursor.style.left = `${mouseState.x}px`;
          state.cursor.style.top = `${mouseState.y}px`;
        } else {
          mouseState.x = event.clientX;
          mouseState.y = event.clientY;
        }

        // Accumulate pointer distance separately from the value's scale and precision.
        const pixels =
          state.status === "idle" && typeof distanceThreshold !== "number";
        if (state.status === "scrubbing" && adaptiveMovement) {
          movement = adaptiveMovement(movement, event.timeStamp);
          if (movement === 0) {
            break;
          }
        }
        const getValue = options.getValue ?? getValueDefault;
        const nextValue = pixels
          ? state.value + movement
          : getValue(state, movement, options, event);
        if (nextValue === state.value) {
          break;
        }
        state.value = nextValue;

        if (state.status !== "scrubbing") {
          const initialValue = getInitialValue();
          // If the value is not changing enough, we don't want to start scrubbing.
          if (
            typeof distanceThreshold === "number"
              ? Math.abs(initialValue - nextValue) < distanceThreshold
              : Math.abs(nextValue) < distanceThreshold.pixels
          ) {
            return;
          }
          // We need to reset the value to the initial so that the actual value starts from the initial value
          // when we start calling onValueInput.
          state.value = initialValue;
          if (options.adaptive) {
            // Count the activation distance toward the first step, without
            // turning a large threshold into multiple steps.
            const initialPixels = pixels
              ? Math.sign(nextValue) * Math.min(distanceThreshold.pixels, 11)
              : 0;
            adaptiveMovement = createAdaptiveMovement(
              event.timeStamp,
              initialPixels
            );
          }
          state.status = "scrubbing";
          onStatusChange?.("scrubbing");
        }
        onValueInput?.({
          type: "scrubbing",
          target: targetNode,
          value: state.value,
          preventDefault: () => event.preventDefault(),
        });

        break;
      }

      case "pointercancel": {
        cancel();
        break;
      }

      case "lostpointercapture": {
        // On Mac if this happens it's near 100% probability that pointerup event will not fire
        if (isWindows()) {
          // This Windows fix cause other bug, in some cases pointerup event will not fire
          if (state.pointerCaptureRequested) {
            break;
          }
        }

        if (document.pointerLockElement === null) {
          cancel();
        }
        break;
      }
    }
  };

  const abortController = new AbortController();
  const eventOptions = { signal: abortController.signal };

  let hovered: Element | undefined;
  const setHover = (node?: Element) => {
    if (node !== hovered) {
      // React may replace className while the pointer is stationary.
      hovered?.removeAttribute("data-scrub-cursor");
      hovered = node;
      hovered?.setAttribute("data-scrub-cursor", hoverCursor);
    }
  };
  // Spacing handles attach the control after the pointer has already entered.
  if (targetNode.matches(":hover")) {
    const node =
      targetNode.querySelector(":hover:not(:has(:hover))") ?? targetNode;
    if (canScrub(node)) {
      setHover(node);
    }
  }
  const updateHover = (event: Event) => {
    setHover(canScrub(event.target) ? event.target : undefined);
  };
  targetNode.addEventListener("pointerover", updateHover, eventOptions);
  targetNode.addEventListener("pointermove", updateHover, eventOptions);
  targetNode.addEventListener("pointerout", () => setHover(), eventOptions);

  const eventNames = [
    "pointerup",
    "pointerdown",
    "pointercancel",
    "lostpointercapture",
  ] as const;
  eventNames.forEach((eventName) =>
    targetNode.addEventListener(eventName, handleEvent, eventOptions)
  );

  // Prevents dragging of the input content
  // Dragging breaks the setPointerCapture
  targetNode.addEventListener(
    "dragstart",
    (event) => {
      event.preventDefault();
    },
    eventOptions
  );

  return () => {
    abortController.abort();
    setHover();
    cleanup();
  };
};

const requestPointerLockSafe = async (targetNode: HTMLElement | SVGElement) => {
  try {
    return await targetNode.requestPointerLock({
      unadjustedMovement: true,
    });
  } catch {
    // Some platforms may not support unadjusted movement.
    return await targetNode.requestPointerLock();
  }
};

const requestPointerLock = (
  state: NumericScrubState,
  event: PointerEvent,
  targetNode: HTMLElement | SVGElement
) => {
  const cleanupTasks: Array<() => void> = [];
  const disposeOnCleanup = (fn: () => () => void) => cleanupTasks.push(fn());

  const { pointerId } = event;

  // Fixes an issue where setPointerCapture disrupts the input cursor if the input has a selection.
  // To reproduce: click into the input and observe that everything is selected.
  // Then click again and notice the cursor is not placed correctly.
  window.getSelection()?.removeAllRanges();

  disposeOnCleanup(() => {
    targetNode.setPointerCapture(pointerId);
    return () => {
      if (targetNode.hasPointerCapture(pointerId)) {
        targetNode.releasePointerCapture(pointerId);
      }
    };
  });

  let isDisposed = false;
  disposeOnCleanup(() => () => {
    isDisposed = true;
  });

  const isSafari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent);

  // Safari supports pointer lock well, but the issue lies with the pointer lock banner.
  // It shifts the entire page down, which creates a poor user experience.
  if (!isSafari && typeof targetNode.requestPointerLock === "function") {
    disposeOnCleanup(() => {
      const timerId = window.setTimeout(() => {
        state.pointerCaptureRequested = true;
        requestPointerLockSafe(targetNode)
          .then(() => {
            state.pointerCaptureRequested = false;

            if (
              isDisposed &&
              targetNode.ownerDocument.pointerLockElement === targetNode
            ) {
              targetNode.ownerDocument.exitPointerLock();
            }
          })
          .catch((error) => {
            state.pointerCaptureRequested = false;
            console.error("requestPointerLock", error);
          });
      }, scrubTimeout);

      return () => {
        state.pointerCaptureRequested = false;

        if (state.cursor) {
          state.cursor.remove();
          state.cursor = undefined;
        }

        if (targetNode.ownerDocument.pointerLockElement === targetNode) {
          targetNode.ownerDocument.exitPointerLock();
        }

        clearTimeout(timerId);
      };
    });
  }

  return () => {
    for (const task of [...cleanupTasks.reverse()]) {
      task();
    }
  };
};

// When the value is outside of the range make it come back to the range from the other side
//   |        | . -> | .      |
// . |        |   -> |      . |
const wrapAround = (value: number, min: number, max: number) => {
  const range = max - min;

  while (value < min) {
    value += range;
  }

  while (value > max) {
    value -= range;
  }

  return value;
};
