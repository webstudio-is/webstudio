import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { expect, test, vi } from "vitest";
import { useScrub } from "./scrub";

test.each([
  ["margin-left", "px", 13],
  ["padding-top", "rem", 12.0625],
  ["left", "%", 20],
  ["right", "rem", 20],
] as const)("drags %s in the diagram", (property, unit, expected) => {
  const element = document.createElement("button");
  const root = createRoot(element);
  const target = { element, property };
  const onChange = vi.fn();
  const Harness = () => {
    useScrub({
      target,
      value: { type: "unit", value: 12, unit },
      getModifiersGroup: (property) => [property],
      onChange,
    });
    return null;
  };
  const capture = vi
    .spyOn(element, "setPointerCapture")
    .mockImplementation(() => {});
  const pointer = (type: string, distance = 0) => {
    act(() => {
      element.dispatchEvent(
        new PointerEvent(type, {
          pressure: 0.5,
          movementX: property === "padding-top" ? 0 : distance,
          movementY: property === "padding-top" ? -distance : 0,
        })
      );
    });
  };
  try {
    act(() => root.render(<Harness />));
    pointer("pointerdown");
    pointer("pointermove", 2);
    pointer("pointermove", 4);
    pointer("pointermove", 4);
    const values = { [property]: { type: "unit", value: expected, unit } };
    expect(onChange).toHaveBeenLastCalledWith(values, { isEphemeral: true });
    pointer("pointerup");
    expect(onChange).toHaveBeenLastCalledWith(values, { isEphemeral: false });
  } finally {
    capture.mockRestore();
    act(() => root.unmount());
  }
});
