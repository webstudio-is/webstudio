import { act } from "react-dom/test-utils";
import { expect, test, vi } from "vitest";
import { TooltipProvider } from "@webstudio-is/design-system";
import { createAssetManagerTestRenderer } from "~/builder/shared/asset-manager/test-utils";
import { RadioControl } from "./radio";

test("names the radio group and keeps wrapped option labels clickable", () => {
  const renderer = createAssetManagerTestRenderer();
  const onChange = vi.fn();
  const longOption = "reverse".repeat(12);
  try {
    const container = renderer.render(
      <TooltipProvider>
        <RadioControl
          instanceId="item"
          propName="direction"
          prop={undefined}
          meta={{
            type: "string",
            control: "radio",
            required: false,
            options: ["forward", longOption],
          }}
          computedValue="forward"
          onChange={onChange}
        />
      </TooltipProvider>
    );
    const group = container.querySelector('[role="radiogroup"]')!;
    const [short, long] = group.querySelectorAll("label");
    for (const width of [140, 96]) {
      container.style.width = `${width}px`;
      expect(long.getBoundingClientRect().height).toBeGreaterThan(
        short.getBoundingClientRect().height
      );
      expect(container.scrollWidth).toBe(container.clientWidth);
    }
    const label = document.getElementById(
      group.getAttribute("aria-labelledby") ?? ""
    );
    expect(label?.textContent).toBe("Direction");
    expect(long.control).toHaveAccessibleName(longOption);
    act(() => long.click());
    expect(onChange).toHaveBeenCalledWith({
      type: "string",
      value: longOption,
    });
  } finally {
    renderer.cleanup();
  }
});
