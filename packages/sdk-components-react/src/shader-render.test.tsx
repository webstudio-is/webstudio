// @vitest-environment jsdom
import { useContext } from "react";
import { render, waitFor, cleanup, act } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { ReactSdkContext } from "@webstudio-is/react-sdk/runtime";
import { Shader } from "./shader";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const Preview = ({ code }: { code: string }) => {
  const context = useContext(ReactSdkContext);
  return (
    <ReactSdkContext.Provider value={{ ...context, renderer: "canvas" }}>
      <Shader code={code} />
    </ReactSdkContext.Provider>
  );
};

test("waits for visibility and reports failed WebGL initialization without leaking a canvas", async ({
  onTestFinished,
}) => {
  // jsdom cannot parse Paper’s nested CSS. This test exercises WebGL failures.
  const style = document.createElement("style");
  style.dataset.paperShader = "";
  document.head.append(style);
  onTestFinished(() => style.remove());
  let visible: (value: boolean) => void = () => {};
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        visible = (value) => callback([{ isIntersecting: value }]);
      }
      observe() {}
      disconnect() {}
    }
  );
  vi.stubGlobal("visualViewport", undefined);
  const context = vi
    .spyOn(HTMLCanvasElement.prototype, "getContext")
    .mockReturnValue(null);
  const view = render(<Preview code="invalid" />);
  expect(context).not.toHaveBeenCalled();
  act(() => visible(true));
  await waitFor(() => expect(view.container.textContent).not.toBe(""));
  expect(view.container.querySelector("canvas")).toBeNull();

  const loseContext = vi.fn();
  const gl = {
    pixelStorei: vi.fn(),
    getShaderPrecisionFormat: () => null,
    createShader: () => ({}),
    shaderSource: vi.fn(),
    compileShader: vi.fn(),
    getShaderParameter: () => false,
    getShaderInfoLog: () => "line 2",
    deleteShader: vi.fn(),
    getExtension: () => ({ loseContext }),
  };
  context.mockReturnValue(gl as unknown as WebGL2RenderingContext);
  view.rerender(<Preview code="changed" />);
  await waitFor(() => expect(view.container.textContent).toContain("line 2"));
  expect(loseContext).toHaveBeenCalledOnce();
  expect(view.container.querySelector("canvas")).toBeNull();
});

test("loads protocol-relative external textures with cross-origin access", async () => {
  let visible: (value: boolean) => void = () => {};
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        visible = (value) => callback([{ isIntersecting: value }]);
      }
      observe() {}
      disconnect() {}
    }
  );
  let crossOrigin: string | null | undefined;
  vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(
    function (this: HTMLImageElement) {
      crossOrigin = this.crossOrigin;
    }
  );
  const view = render(
    <Shader code="test" uniforms='{"image":"//example.org/texture.png"}' />
  );
  act(() => visible(true));
  await waitFor(() => expect(crossOrigin).toBe("anonymous"));
  view.unmount();
});
