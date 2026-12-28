// @vitest-environment jsdom
import { useContext } from "react";
import { render, waitFor, cleanup, act } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { ReactSdkContext } from "@webstudio-is/react-sdk/runtime";
import { atom } from "nanostores";
import { Shader } from "./shader";
import { AnimationGroupContext } from "./player-progress";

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

test("renders shader code and updates a uniform from animation progress", async ({
  onTestFinished,
}) => {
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
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    }
  );
  vi.stubGlobal("visualViewport", undefined);
  const shaderSource = vi.fn();
  const uniform1f = vi.fn();
  const drawArrays = vi.fn();
  const loseContext = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    function (this: HTMLCanvasElement) {
      return {
        canvas: this,
        pixelStorei: vi.fn(),
        getShaderPrecisionFormat: () => null,
        createShader: () => ({}),
        shaderSource,
        compileShader: vi.fn(),
        getShaderParameter: () => true,
        createProgram: () => ({}),
        attachShader: vi.fn(),
        linkProgram: vi.fn(),
        getProgramParameter: () => true,
        detachShader: vi.fn(),
        deleteShader: vi.fn(),
        useProgram: vi.fn(),
        getAttribLocation: () => 0,
        createBuffer: () => ({}),
        bindBuffer: vi.fn(),
        bufferData: vi.fn(),
        enableVertexAttribArray: vi.fn(),
        vertexAttribPointer: vi.fn(),
        getUniformLocation: (_: unknown, name: string) => ({ name }),
        uniform1f,
        uniform2f: vi.fn(),
        viewport: vi.fn(),
        clear: vi.fn(),
        drawArrays,
        deleteProgram: vi.fn(),
        bindRenderbuffer: vi.fn(),
        bindFramebuffer: vi.fn(),
        getError: () => 0,
        getExtension: () => ({ loseContext }),
      } as unknown as WebGL2RenderingContext;
    }
  );
  const $progress = atom<number | undefined>(0.5);
  const $visible = atom(true);
  const code = `#version 300 es
precision mediump float;
uniform float amount;
out vec4 color;
void main() { color = vec4(amount, 0.0, 0.0, 1.0); }`;
  const view = render(
    <AnimationGroupContext.Provider
      value={{ connect: () => ({ $progress, $visible }) }}
    >
      <Shader
        code={code}
        group="nearest"
        timeline
        uniform="amount"
        startValue={20}
        endValue={80}
      />
    </AnimationGroupContext.Provider>
  );
  act(() => visible(true));
  await waitFor(() =>
    expect(uniform1f).toHaveBeenCalledWith({ name: "amount" }, 50)
  );
  expect(shaderSource).toHaveBeenCalledWith(expect.anything(), code);
  expect(drawArrays).toHaveBeenCalled();
  act(() => $progress.set(0.25));
  expect(uniform1f).toHaveBeenCalledWith({ name: "amount" }, 35);
  view.unmount();
  expect(loseContext).toHaveBeenCalledOnce();
});
