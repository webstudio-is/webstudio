import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { afterEach, beforeAll, expect, test } from "vitest";
import { useDrag } from "./use-drag";

beforeAll(() => {
  const reactEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const originalActEnvironment = reactEnvironment.IS_REACT_ACT_ENVIRONMENT;
  reactEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
  return () => {
    reactEnvironment.IS_REACT_ACT_ENVIRONMENT = originalActEnvironment;
  };
});

afterEach(() => {
  // Synthetic pointer events don't fire the click consumed after a drag.
  window.dispatchEvent(new MouseEvent("click"));
});

const setup = () => {
  const events: string[] = [];
  let cancel: () => boolean;
  const Surface = () => {
    const handlers = useDrag({
      elementToData: () => true,
      onStart: () => events.push("start"),
      onMove: () => events.push("move"),
      onEnd: ({ isCanceled }) => events.push(isCanceled ? "cancel" : "drop"),
    });
    cancel = handlers.cancelCurrentDrag;
    return <div ref={handlers.rootRef} />;
  };
  const container = document.createElement("div");
  const surface = createRoot(container);
  act(() => surface.render(<Surface />));
  const pointer = (type: string, x = 0) => {
    const target =
      type === "pointerdown" ? container.firstElementChild! : window;
    target.dispatchEvent(
      new PointerEvent(type, { pointerId: 1, button: 0, clientX: x })
    );
  };
  return {
    events,
    cancel: () => cancel(),
    pointer,
    unmount: () => act(() => surface.unmount()),
  };
};

test.each(["pending", "active"])(
  "canceling the %s drag clears the gesture exactly once",
  (phase) => {
    const { events, cancel, pointer, unmount } = setup();
    try {
      pointer("pointerdown");
      pointer("pointermove", phase === "pending" ? 1 : 8);
      expect(cancel()).toBe(true);
      expect(cancel()).toBe(false);
      pointer("pointermove", 12);
      pointer("pointerup");
      expect(events).toEqual(
        phase === "pending" ? [] : ["start", "move", "cancel"]
      );
      for (const end of ["pointerup", "pointercancel"]) {
        pointer("pointerdown");
        pointer(end);
        expect(cancel()).toBe(false);
      }
      pointer("pointerdown");
      pointer("pointermove", 8);
      pointer("pointerup");
      expect(events.slice(-3)).toEqual(["start", "move", "drop"]);
    } finally {
      unmount();
    }
  }
);

test.each(["pending", "active"])(
  "unmounting during the %s drag stops pointer tracking",
  (phase) => {
    const { events, pointer, unmount } = setup();
    pointer("pointerdown");
    pointer("pointermove", phase === "pending" ? 1 : 8);
    unmount();
    pointer("pointermove", 12);
    pointer("pointerup");
    expect(events).toEqual(
      phase === "pending" ? [] : ["start", "move", "cancel"]
    );
    expect(
      window.dispatchEvent(new Event("dragstart", { cancelable: true }))
    ).toBe(true);
  }
);

test.each([0, 1])(
  "only a pointer-generated click is consumed after dropping (detail %i)",
  (detail) => {
    const { pointer, unmount } = setup();
    try {
      pointer("pointerdown");
      pointer("pointermove", 8);
      pointer("pointerup");
      const click = new MouseEvent("click", { cancelable: true, detail });
      window.dispatchEvent(click);
      expect(click.defaultPrevented).toBe(detail > 0);
    } finally {
      unmount();
    }
  }
);
