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
    options: NumericScrubOptions,
    event: PointerEvent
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
    getAcceleration,
  }: NumericScrubOptions,
  event: PointerEvent
) => {
  // toFixed is needed to fix `1.3 - 1 = 0.30000000000000004`
  const acceleration = getAcceleration?.(event) ?? 1;
  const value = Number((state.value + movement * acceleration).toFixed(6));
  return clamp(value, minValue, maxValue);
};

const scrubTimeout = 150;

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

  const document = targetNode.ownerDocument;
  const root = document.documentElement;
  let adaptiveMovement: ReturnType<typeof createAdaptiveMovement> | undefined;
  let endDrag: (() => void) | undefined;

  const state: NumericScrubState = {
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
    const scrubbing = state.status === "scrubbing";
    endDrag?.();
    endDrag = undefined;
    if (scrubbing) {
      state.status = "idle";
      onStatusChange?.("idle");
    }
    return scrubbing;
  };

  const cancel = () => {
    if (cleanup()) {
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

  // Called on ESC key press or in cases of third-party pointer lock exit.
  const handlePointerLockChange = () => {
    if (document.pointerLockElement !== targetNode) {
      cleanup();
      onAbort?.();
      return;
    }

    root.classList.remove(cursorClass);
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
      root.appendChild(image);
      state.cursor = image;
    }
  };

  const handleRelease = (event: Event) => {
    if (cleanup()) {
      onValueChange?.({
        type: "scrubend",
        target: targetNode,
        value: state.value,
        preventDefault: () => event.preventDefault(),
      });
    }
  };

  const handleLostCapture = () => {
    // Windows may lose capture before the pending lock becomes visible.
    const pendingLock =
      state.pointerCaptureRequested &&
      navigator.platform.toLowerCase().includes("win");
    if (!pendingLock && document.pointerLockElement === null) {
      cancel();
    }
  };

  const handleMove = (event: Event) => {
    if (!(event instanceof PointerEvent)) {
      return;
    }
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
        return;
      }
    }
    const getValue = options.getValue ?? getValueDefault;
    const nextValue = pixels
      ? state.value + movement
      : getValue(state, movement, options, event);
    if (nextValue === state.value) {
      return;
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
      // The first preview echoes the value at activation.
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
  };

  const handlePress = (event: Event) => {
    if (!(event instanceof PointerEvent)) {
      return;
    }
    cleanup();

    if (!canScrub(event.target)) {
      return;
    }
    // light touches don't register corresponding pointerup
    if (event.pressure === 0 || event.button !== 0) {
      return;
    }

    mouseState.x = event.clientX;
    mouseState.y = event.clientY;

    onStart?.();
    state.value = typeof distanceThreshold === "number" ? getInitialValue() : 0;

    const { pointerId } = event;
    // Clear the selection before capture so a second click can place the caret.
    window.getSelection()?.removeAllRanges();
    targetNode.setPointerCapture(pointerId);

    const drag = new AbortController();
    const { signal } = drag;
    const uiClass = scrubUI().toString();
    root.classList.add(uiClass, cursorClass);
    targetNode.addEventListener("pointermove", handleMove, { signal });
    targetNode.addEventListener("pointerup", handleRelease, { signal });
    targetNode.addEventListener("pointercancel", cancel, { signal });
    targetNode.addEventListener("lostpointercapture", handleLostCapture, {
      signal,
    });
    document.addEventListener("pointerlockchange", handlePointerLockChange, {
      signal,
    });
    window.addEventListener("contextmenu", (event) => event.preventDefault(), {
      signal,
    });
    targetNode.addEventListener(
      "click",
      (event) => {
        if (state.status === "scrubbing") {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
      },
      { signal }
    );

    const exitLock = () => {
      if (document.pointerLockElement === targetNode) {
        document.exitPointerLock();
      }
    };
    const timer = window.setTimeout(async () => {
      // Suppress Safari hover effects, but avoid its layout-shifting lock banner.
      root.inert = true;
      const isSafari = /^((?!chrome|android).)*safari/i.test(
        navigator.userAgent
      );
      if (isSafari || typeof targetNode.requestPointerLock !== "function") {
        return;
      }
      state.pointerCaptureRequested = true;
      try {
        await requestPointerLockSafe(targetNode);
        if (signal.aborted) {
          exitLock();
        }
      } catch (error) {
        console.error("requestPointerLock", error);
      } finally {
        if (!signal.aborted) {
          state.pointerCaptureRequested = false;
        }
      }
    }, scrubTimeout);

    endDrag = () => {
      drag.abort();
      clearTimeout(timer);
      root.classList.remove(uiClass, cursorClass);
      root.inert = false;
      state.pointerCaptureRequested = false;
      state.cursor?.remove();
      state.cursor = undefined;
      exitLock();
      if (targetNode.hasPointerCapture(pointerId)) {
        targetNode.releasePointerCapture(pointerId);
      }
    };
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

  targetNode.addEventListener("pointerdown", handlePress, eventOptions);
  // Dragging selected input text breaks pointer capture.
  targetNode.addEventListener(
    "dragstart",
    (event) => event.preventDefault(),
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
