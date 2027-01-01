import { createScrubPointer } from "~/shared/test-utils";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { expect, test, vi } from "vitest";
import { ReadonlyProvider } from "../../shared/readonly";
import { useScrub } from "./scrub";

test.each([
  ["margin-left", "px", 13],
  ["padding-top", "rem", 12.0625],
  ["left", "%", 13],
  ["right", "rem", 12.0625],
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
  const pointer = createScrubPointer(element);
  const move = (distance: number) =>
    property === "padding-top"
      ? pointer("pointermove", 0, -distance)
      : pointer("pointermove", distance);
  try {
    act(() =>
      root.render(
        <ReadonlyProvider value={true}>
          <Harness />
        </ReadonlyProvider>
      )
    );
    pointer("pointerdown");
    move(2);
    move(12);
    pointer("pointerup");
    expect(onChange).not.toHaveBeenCalled();
    act(() => root.render(<Harness />));
    pointer("pointerdown");
    move(2);
    move(6);
    move(6);
    const values = { [property]: { type: "unit", value: expected, unit } };
    expect(onChange).toHaveBeenLastCalledWith(values, { isEphemeral: true });
    move(-3000);
    move(12);
    if (property === "padding-top") {
      expect(onChange.mock.lastCall?.[0][property].value).toBe(0.0625);
    } else {
      expect(onChange.mock.lastCall?.[0][property].value).toBeLessThan(0);
    }
    const lastPreview = onChange.mock.lastCall?.[0];
    pointer("pointerup");
    expect(onChange).toHaveBeenLastCalledWith(lastPreview, {
      isEphemeral: false,
    });
  } finally {
    capture.mockRestore();
    act(() => root.unmount());
  }
});
