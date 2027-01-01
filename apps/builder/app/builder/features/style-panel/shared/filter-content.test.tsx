import { toValue } from "@webstudio-is/css-engine";
import { TooltipProvider } from "@webstudio-is/design-system";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { expect, test, vi } from "vitest";
import { FilterSectionContent } from "./filter-content";

test.each([
  ["blur", "px", 0, "ArrowDown", "blur(0px)"],
  ["brightness", "%", 100, "ArrowUp", "brightness(101%)"],
  ["contrast", "%", 100, "ArrowUp", "contrast(101%)"],
  ["saturate", "%", 100, "ArrowUp", "saturate(101%)"],
  ["invert", "%", 100, "ArrowUp", "invert(100%)"],
  ["hue-rotate", "deg", 0, "ArrowDown", "hue-rotate(-1deg)"],
] as const)("limits %s steps", (name, unit, value, key, expected) => {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const onEditLayer = vi.fn();
  try {
    act(() =>
      root.render(
        <TooltipProvider>
          <FilterSectionContent
            index={0}
            property="filter"
            tooltip={<></>}
            layer={{
              type: "function",
              name,
              args: { type: "tuple", value: [{ type: "unit", value, unit }] },
            }}
            propertyValue={`${name}(${value}${unit})`}
            onEditLayer={onEditLayer}
          />
        </TooltipProvider>
      )
    );
    const input = container.querySelector("input")!;
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key }));
    });
    expect(toValue(onEditLayer.mock.lastCall?.[1])).toBe(expected);
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});
