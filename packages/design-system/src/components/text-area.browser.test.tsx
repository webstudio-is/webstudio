import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { userEvent } from "@vitest/browser/context";
import { expect, test } from "vitest";
import { TextArea } from "./text-area";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

test("auto-grow fits the placeholder until a value is entered and respects maxRows", async () => {
  const host = document.createElement("div");
  host.style.width = "200px";
  document.body.append(host);
  const root = createRoot(host);
  try {
    const placeholder = "A description that wraps over more than one line.";
    act(() =>
      root.render(<TextArea rows={1} autoGrow placeholder={placeholder} />)
    );
    const input = host.querySelector("textarea")!;
    const expanded = input.clientHeight;
    expect(input.scrollHeight).toBe(expanded);
    await act(async () => userEvent.fill(input, "Short"));
    const single = input.clientHeight;
    expect(single).toBeLessThan(expanded);
    await act(async () => userEvent.clear(input));
    expect(input.clientHeight).toBe(expanded);

    act(() =>
      root.render(
        <TextArea
          rows={1}
          autoGrow
          readOnly
          maxRows={2}
          placeholder={placeholder.repeat(5)}
        />
      )
    );
    expect(input.clientHeight).toBeGreaterThan(single);
    expect(input.clientHeight).toBeLessThan(input.scrollHeight);
    act(() => root.render(<TextArea rows={1} placeholder={placeholder} />));
    expect(input.clientHeight).toBe(single);
    act(() => root.render(<TextArea rows={1} autoGrow />));
    expect(input.clientHeight).toBe(single);
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});
