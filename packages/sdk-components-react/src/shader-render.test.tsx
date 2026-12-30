// @vitest-environment jsdom
import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { useContext, type ComponentProps } from "react";
import { render, waitFor, cleanup, act } from "@testing-library/react";
import { afterEach, expect, test, vi, onTestFinished } from "vitest";
import { ReactSdkContext } from "@webstudio-is/react-sdk/runtime";
import { normalizeProps } from "@webstudio-is/react-sdk";
import { projectObjectProps } from "@webstudio-is/sdk/runtime";
import { atom } from "nanostores";
import { Shader } from "./shader";
import { meta as shaderMeta } from "./shader.ws";
import { AnimationGroupContext } from "./player-progress";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const Preview = (props: ComponentProps<typeof Shader>) => {
  const context = useContext(ReactSdkContext);
  return (
    <ReactSdkContext.Provider value={{ ...context, renderer: "canvas" }}>
      <Shader {...props} />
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
    <Shader code="test" parameters='{"image":"//example.org/texture.png"}' />
  );
  act(() => visible(true));
  await waitFor(() => expect(crossOrigin).toBe("anonymous"));
  view.unmount();
});

const setupRenderer = (activeUniforms: WebGLActiveInfo[] = []) => {
  const style = document.createElement("style");
  style.dataset.paperShader = "";
  document.head.append(style);
  onTestFinished(() => style.remove());
  let visible: (value: boolean) => void = () => {};
  let resize: () => void = () => {};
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
      constructor(callback: (entries: unknown[]) => void) {
        resize = () =>
          callback([{ borderBoxSize: [{ inlineSize: 100, blockSize: 100 }] }]);
      }
      observe() {}
      disconnect() {}
    }
  );
  vi.stubGlobal("visualViewport", undefined);
  const generateMipmap = vi.fn();
  const texImage2D = vi.fn();
  const getError = vi.fn(() => 0);
  const shaderSource = vi.fn();
  const uniform1f = vi.fn();
  const uniform1i = vi.fn();
  const uniform3fv = vi.fn();
  const uniform4fv = vi.fn();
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
        ACTIVE_UNIFORMS: 0x8b86,
        FLOAT_VEC3: 0x8b51,
        getProgramParameter: (_: unknown, key: number) =>
          key === 0x8b86 ? activeUniforms.length : true,
        getActiveUniform: (_: unknown, index: number) => activeUniforms[index],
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
        uniform3fv,
        uniform4fv,
        uniform2f: vi.fn(),
        viewport: vi.fn(),
        clear: vi.fn(),
        drawArrays,
        deleteProgram: vi.fn(),
        bindRenderbuffer: vi.fn(),
        bindFramebuffer: vi.fn(),
        getError,
        NO_ERROR: 0,
        createTexture: () => ({}),
        activeTexture: vi.fn(),
        bindTexture: vi.fn(),
        texParameteri: vi.fn(),
        generateMipmap,
        texImage2D,
        uniform1i,
        deleteTexture: vi.fn(),
        getExtension: () => ({ loseContext }),
      } as unknown as WebGL2RenderingContext;
    }
  );
  return {
    visible: () => visible(true),
    resize: () => resize(),
    shaderSource,
    uniform1f,
    uniform1i,
    uniform3fv,
    uniform4fv,
    drawArrays,
    loseContext,
    getError,
    generateMipmap,
    texImage2D,
  };
};

test("applies and updates rendering quality limits", async () => {
  const { visible, resize, shaderSource } = setupRenderer();
  vi.stubGlobal("matchMedia", () => new EventTarget());
  vi.stubGlobal("devicePixelRatio", 1);
  const view = render(
    <Preview code="shader" minPixelRatio={2} maxPixelCount={100000} />
  );
  act(visible);
  await waitFor(() => expect(shaderSource).toHaveBeenCalled());
  act(resize);
  const canvas = view.container.querySelector("canvas")!;
  expect([canvas.width, canvas.height]).toEqual([200, 200]);
  view.rerender(
    <Preview code="shader" minPixelRatio={2} maxPixelCount={10000} />
  );
  await waitFor(() =>
    expect([canvas.width, canvas.height]).toEqual([100, 100])
  );
});

const serveShader = async (handler: RequestListener) => {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  onTestFinished(() => {
    server.close();
    server.closeAllConnections();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

test("loads visible files, cancels stale requests and restores pasted code", async () => {
  const { visible, shaderSource, uniform1f } = setupRenderer();
  vi.stubGlobal("matchMedia", () => new EventTarget());
  const requests: string[] = [];
  const cancelled = vi.fn();
  const origin = await serveShader((request, response) => {
    requests.push(`${request.method} ${request.url}`);
    if (request.url === "/first.frag") {
      response.on("close", cancelled);
      return;
    }
    response.setHeader("Content-Type", "application/octet-stream");
    response.end("second");
  });
  const preview = (src: string, shader = "File") => (
    <Preview
      shader={shader}
      src={origin + src}
      code="pasted"
      parameters='{"amount":3}'
      parameterOverrides={{ amount: 7 }}
    />
  );
  const view = render(preview("/first.frag"));
  expect(requests).toEqual([]);
  act(visible);
  await waitFor(() => expect(requests).toEqual(["GET /first.frag"]));
  view.rerender(preview("/download?v=2"));
  await waitFor(() => expect(cancelled).toHaveBeenCalledOnce());
  await waitFor(() =>
    expect(shaderSource).toHaveBeenCalledWith(expect.anything(), "second")
  );
  expect(uniform1f).toHaveBeenCalledWith({ name: "amount" }, 7);
  view.rerender(preview("/first.frag", "Custom"));
  await waitFor(() =>
    expect(shaderSource).toHaveBeenCalledWith(expect.anything(), "pasted")
  );
  expect(requests).toEqual(["GET /first.frag", "GET /download?v=2"]);
});

test("keeps the same file while parameters change during and after loading", async () => {
  const { visible, uniform1f } = setupRenderer();
  vi.stubGlobal("matchMedia", () => new EventTarget());
  let requests = 0;
  let finish: (() => void) | undefined;
  const src = await serveShader((_request, response) => {
    requests++;
    if (requests === 1) {
      finish = () => response.end("shader");
    } else {
      response.end("shader");
    }
  });
  const shader = (parameters: string) => (
    <Preview shader="File" src={src} parameters={parameters} />
  );
  const view = render(shader("{}"));
  act(visible);
  await waitFor(() => expect(finish).toBeDefined());
  view.rerender(shader('{"amount":3}'));
  finish!();
  await waitFor(() =>
    expect(uniform1f).toHaveBeenCalledWith({ name: "amount" }, 3)
  );
  view.rerender(shader("{"));
  expect(view.container.querySelector("canvas")).toBeNull();
  expect(view.container.textContent).not.toBe("");
  view.rerender(shader('{"amount":3,"scale":2}'));
  await waitFor(() =>
    expect(uniform1f).toHaveBeenCalledWith({ name: "scale" }, 2)
  );
  expect(requests).toBe(1);
});

test("loads relative files without inheriting credentials from the page", async () => {
  const { visible, shaderSource } = setupRenderer();
  vi.stubGlobal("matchMedia", () => new EventTarget());
  const origin = await serveShader((request, response) => {
    if (
      request.url === "/cgi/asset/water.frag" &&
      !request.headers.authorization
    ) {
      response.end("water");
      return;
    }
    response.writeHead(400).end();
  });
  const page = new URL("/nested/page", origin);
  page.username = "test";
  page.password = "test";
  const base = document.createElement("base");
  base.href = page.href;
  document.head.prepend(base);
  onTestFinished(() => base.remove());

  render(<Shader shader="File" src="/cgi/asset/water.frag" />);
  act(visible);
  await waitFor(() =>
    expect(shaderSource).toHaveBeenCalledWith(expect.anything(), "water")
  );
});

test("rejects unsafe URLs and bounds failed file reads", async () => {
  const { visible, shaderSource } = setupRenderer();
  const cancelled = vi.fn();
  const origin = await serveShader((request, response) => {
    if (request.url === "/oversized.frag") {
      response.on("close", cancelled);
      response.write(new Uint8Array(1024 * 1024 + 1));
    } else if (request.url === "/binary.frag") {
      response.end(new Uint8Array([0xff]));
    } else {
      response.writeHead(404).end("missing");
    }
  });
  const preview = (src: string) => (
    <Preview shader="File" src={src} code="pasted" />
  );
  const view = render(preview(""));
  act(visible);
  await waitFor(() =>
    expect(view.container.textContent).toBe("Select a .frag file.")
  );
  for (const src of [
    "data:text/plain,x.frag",
    "https://user@example.com/x.frag",
  ]) {
    view.rerender(preview(src));
    await waitFor(() =>
      expect(view.container.textContent).toBe("Select a .frag file.")
    );
  }
  for (const src of ["/missing.frag", "/oversized.frag", "/binary.frag"]) {
    view.rerender(preview(origin + src));
    await waitFor(() =>
      expect(view.container.textContent).toBe(
        src === "/oversized.frag"
          ? "Shader file is too large."
          : "Could not load shader file."
      )
    );
  }
  await waitFor(() => expect(cancelled).toHaveBeenCalledOnce());
  expect(shaderSource).not.toHaveBeenCalled();
});

test("aborts stalled shader loads and keeps published failures silent", async () => {
  const src = await serveShader(() => {});
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const { visible } = setupRenderer();
  const view = render(<Preview shader="File" src={src} />);
  act(visible);
  act(() => vi.advanceTimersByTime(10_000));
  expect(view.container.textContent).toBe("Could not load shader file.");
  view.rerender(<Shader shader="File" src={src} />);
  act(visible);
  act(() => vi.advanceTimersByTime(10_000));
  expect(view.container.textContent).toBe("");
  expect(view.container.querySelector("canvas")).toBeNull();
});

test("switches Paper effects and restores custom shader code", async () => {
  const { visible, shaderSource, loseContext } = setupRenderer();
  vi.stubGlobal("matchMedia", () => new EventTarget());
  const view = render(<Preview shader="Mesh Gradient" code="custom source" />);
  act(visible);
  await waitFor(() =>
    expect(
      shaderSource.mock.calls.some(([, source]) =>
        source.includes("u_grainMixer")
      )
    ).toBe(true)
  );
  view.rerender(<Preview shader="Swirl" code="custom source" />);
  await waitFor(() =>
    expect(
      shaderSource.mock.calls.some(([, source]) =>
        source.includes("u_bandCount")
      )
    ).toBe(true)
  );
  expect(loseContext).toHaveBeenCalled();
  view.rerender(<Preview shader="Custom" code="custom source" />);
  await waitFor(() =>
    expect(
      shaderSource.mock.calls.some(([, source]) => source === "custom source")
    ).toBe(true)
  );
});

test("updates a bound preset number without resetting the parameter controls", async () => {
  const { visible, uniform1f } = setupRenderer([
    { name: "u_swirl", size: 1, type: 0x1406 } as WebGLActiveInfo,
  ]);
  vi.stubGlobal("matchMedia", () => new EventTarget());
  const setPropOptions = vi.fn();
  const shader = (value: number, speed?: number) => (
    <ReactSdkContext.Consumer>
      {(context) => (
        <ReactSdkContext.Provider
          value={{ ...context, renderer: "canvas", setPropOptions }}
        >
          <Shader
            shader="Mesh Gradient"
            data-ws-selector="hero"
            parameterOverrides={{ u_swirl: value }}
            speed={speed}
          />
        </ReactSdkContext.Provider>
      )}
    </ReactSdkContext.Consumer>
  );
  const view = render(shader(0.7));
  act(visible);
  await waitFor(() =>
    expect(uniform1f).toHaveBeenCalledWith({ name: "u_swirl" }, 0.7)
  );
  expect(setPropOptions).toHaveBeenCalled();
  setPropOptions.mockClear();
  view.rerender(shader(0.3));
  await waitFor(() =>
    expect(uniform1f).toHaveBeenCalledWith({ name: "u_swirl" }, 0.3)
  );
  expect(setPropOptions).not.toHaveBeenCalled();
  await act(async () => view.rerender(shader(0.3, 0)));
  expect(
    uniform1f.mock.calls
      .filter(([location]) => location.name === "u_swirl")
      .at(-1)?.[1]
  ).toBe(0.3);
});

test("applies a Paper effect's selected shape", async () => {
  const { visible, uniform1f } = setupRenderer([
    { name: "u_shape", size: 1, type: 0x1404 } as WebGLActiveInfo,
  ]);
  vi.stubGlobal("matchMedia", () => new EventTarget());
  const view = render(
    <Preview shader="Dithering" parameterOverrides={{ u_shape: "warp" }} />
  );
  act(visible);
  await waitFor(() =>
    expect(uniform1f).toHaveBeenCalledWith({ name: "u_shape" }, 2)
  );
  view.rerender(
    <Preview shader="Dithering" parameterOverrides={{ u_shape: "dots" }} />
  );
  await waitFor(() =>
    expect(uniform1f).toHaveBeenCalledWith({ name: "u_shape" }, 3)
  );
});

test("renders and updates an array of Paper-style colors", async () => {
  const { visible, uniform4fv } = setupRenderer();
  vi.stubGlobal("matchMedia", () => new EventTarget());
  const view = render(
    <Preview code="shader" parameters='{"u_colors":[[1,0,0,1],[0,1,0,1]]}' />
  );
  act(visible);
  await waitFor(() =>
    expect(uniform4fv).toHaveBeenCalledWith(
      { name: "u_colors" },
      [1, 0, 0, 1, 0, 1, 0, 1]
    )
  );
  view.rerender(
    <Preview code="shader" parameters='{"u_colors":[[0,0,1,1],[1,1,0,1]]}' />
  );
  await waitFor(() =>
    expect(uniform4fv).toHaveBeenCalledWith(
      { name: "u_colors" },
      [0, 0, 1, 1, 1, 1, 0, 1]
    )
  );
});

const setupTexture = () => {
  vi.stubGlobal("matchMedia", () => new EventTarget());
  const renderer = setupRenderer();
  const images: HTMLImageElement[] = [];
  const sources: string[] = [];
  vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(
    function (this: HTMLImageElement, value: string) {
      Object.defineProperties(this, {
        naturalWidth: { value: 100 },
        naturalHeight: { value: 100 },
        complete: { value: true },
        decode: { value: async () => {} },
      });
      images.push(this);
      sources.push(value);
    }
  );
  return { ...renderer, images, sources };
};

test("passes a selected image to an image-based Paper effect", async () => {
  const { visible, images, sources } = setupTexture();
  const view = render(
    <Preview shader="Water" parameterOverrides={{ u_image: "/texture.png" }} />
  );
  act(visible);
  await waitFor(() => expect(sources).toContain("/texture.png"));

  view.rerender(
    <Preview shader="Water" parameterOverrides={{ u_image: "/other.png" }} />
  );
  await waitFor(() => expect(sources).toContain("/other.png"));
  await act(async () => images[0].dispatchEvent(new Event("error")));
  expect(view.container.textContent).toBe("");
  await act(async () => images[1].dispatchEvent(new Event("error")));
  expect(view.container.textContent).not.toBe("");
  view.rerender(
    <Preview shader="Water" parameterOverrides={{ u_image: "/fixed.png" }} />
  );
  await waitFor(() => expect(sources.at(-1)).toBe("/fixed.png"));
  await act(async () => images.at(-1)?.dispatchEvent(new Event("load")));
  expect(view.container.querySelector("canvas")).not.toBeNull();
});

test.each(["throw", "gl error"])(
  "releases a failed texture upload (%s)",
  async (failure) => {
    const { visible, images, texImage2D, getError, loseContext } =
      setupTexture();
    if (failure === "throw") {
      texImage2D.mockImplementation(() => {
        throw new DOMException("failed upload");
      });
    } else {
      getError.mockReturnValueOnce(1281);
    }
    const view = render(
      <Preview code="shader" parameters='{"image":"/texture.png"}' />
    );
    act(visible);
    await waitFor(() => expect(images).toHaveLength(1));
    await act(async () => {
      images[0].dispatchEvent(new Event("load"));
    });
    expect(loseContext).toHaveBeenCalledOnce();
    expect(view.container.querySelector("canvas")).toBeNull();
    expect(view.container.textContent).not.toBe("");
  }
);

test("keeps textures and timeline position across edits during and after loading", async () => {
  const { visible, images, texImage2D, uniform1f, loseContext } =
    setupTexture();
  const $progress = atom<number | undefined>(0.5);
  const group = { connect: () => ({ $progress, $visible: atom(true) }) };
  const preview = (amount: number, image = "/texture.png") => (
    <AnimationGroupContext.Provider value={group}>
      <Preview
        code="shader"
        group="nearest"
        timeline
        parameters={{ image, amount }}
      />
    </AnimationGroupContext.Provider>
  );
  const view = render(preview(1));
  act(visible);
  await waitFor(() => expect(images).toHaveLength(1));
  view.rerender(preview(2));
  await act(async () => {
    images[0].dispatchEvent(new Event("load"));
  });
  expect(uniform1f).toHaveBeenCalledWith({ name: "amount" }, 2);
  view.rerender(preview(3));
  expect(uniform1f).toHaveBeenCalledWith({ name: "amount" }, 3);
  expect(
    uniform1f.mock.calls
      .filter(([location]) => location.name === "u_progress")
      .at(-1)?.[1]
  ).toBe(0.5);
  expect(images).toHaveLength(1);
  expect(texImage2D).toHaveBeenCalledOnce();
  expect(loseContext).not.toHaveBeenCalled();
  view.rerender(preview(3, "/new.png"));
  await waitFor(() => expect(images).toHaveLength(2));
  expect(loseContext).toHaveBeenCalledOnce();
});

test("updates a color without reloading the image texture", async () => {
  const { visible, images, texImage2D, uniform4fv, loseContext } =
    setupTexture();
  const preview = (color: string) => (
    <Preview
      code="shader"
      parameters={JSON.stringify({ image: "/texture.png", color })}
    />
  );
  const view = render(preview("#ff0000"));
  act(visible);
  await waitFor(() => expect(images).toHaveLength(1));
  await act(async () => images[0].dispatchEvent(new Event("load")));
  expect(uniform4fv).toHaveBeenLastCalledWith({ name: "color" }, [1, 0, 0, 1]);
  view.rerender(preview("#0000ff"));
  expect(uniform4fv).toHaveBeenLastCalledWith({ name: "color" }, [0, 0, 1, 1]);
  expect(images).toHaveLength(1);
  expect(texImage2D).toHaveBeenCalledOnce();
  expect(loseContext).not.toHaveBeenCalled();
});

test.each(["File", "Inline", "Custom"])(
  "renders %s and updates a uniform from animation progress",
  async (shader) => {
    const { visible, shaderSource, uniform1f, drawArrays, loseContext } =
      setupRenderer();
    const $progress = atom<number | undefined>(0.5);
    const $visible = atom(true);
    const code = `#version 300 es
precision mediump float;
uniform float amount;
out vec4 color;
void main() { color = vec4(amount, 0.0, 0.0, 1.0); }`;
    const origin = await serveShader((_request, response) => {
      response.setHeader("Content-Type", "text/plain");
      response.end(code);
    });
    const view = render(
      <AnimationGroupContext.Provider
        value={{ connect: () => ({ $progress, $visible }) }}
      >
        <Shader
          shader={shader}
          code={shader === "File" ? "unused" : code}
          src={origin + "/water.frag"}
          group="nearest"
          timeline
          parameter="amount"
          startValue={20}
          endValue={80}
        />
      </AnimationGroupContext.Provider>
    );
    act(visible);
    await waitFor(() =>
      expect(uniform1f).toHaveBeenCalledWith({ name: "amount" }, 50)
    );
    expect(shaderSource).toHaveBeenCalledWith(expect.anything(), code);
    expect(drawArrays).toHaveBeenCalled();
    act(() => $progress.set(0.25));
    expect(uniform1f).toHaveBeenCalledWith({ name: "amount" }, 35);
    view.unmount();
    expect(loseContext).toHaveBeenCalledOnce();
  }
);

test("scrubs shader time in seconds and reverses with the animation", async () => {
  const { visible, uniform1f } = setupRenderer();
  vi.stubGlobal("matchMedia", () => new EventTarget());
  const progress = atom<number | undefined>(0.5);
  const group = {
    connect: () => ({ $progress: progress, $visible: atom(true) }),
  };
  const shader = (frame: number, timeline = true) => (
    <AnimationGroupContext.Provider value={group}>
      <Preview
        code="shader"
        group="nearest"
        timeline={timeline}
        speed={0}
        parameter="u_time"
        startValue={2}
        endValue={6}
        frame={frame}
      />
    </AnimationGroupContext.Provider>
  );
  const view = render(shader(9000));
  act(visible);
  await waitFor(() =>
    expect(uniform1f).toHaveBeenCalledWith({ name: "u_time" }, 4)
  );
  act(() => progress.set(0.25));
  await waitFor(() =>
    expect(uniform1f).toHaveBeenLastCalledWith({ name: "u_time" }, 3)
  );
  view.rerender(shader(10000));
  expect(uniform1f).toHaveBeenLastCalledWith({ name: "u_time" }, 3);
  view.rerender(shader(0, false));
  expect(uniform1f).toHaveBeenLastCalledWith({ name: "u_time" }, 0);
  view.unmount();
  expect(progress.lc).toBe(0);
});

test("sets and updates the standalone frame in milliseconds", async () => {
  const { visible, uniform1f } = setupRenderer();
  vi.stubGlobal("matchMedia", () => new EventTarget());
  const view = render(<Preview code="shader" speed={0} frame={1500} />);
  act(visible);
  await waitFor(() =>
    expect(uniform1f).toHaveBeenCalledWith({ name: "u_time" }, 1.5)
  );
  view.rerender(<Preview code="shader" speed={0} frame={2500} />);
  await waitFor(() =>
    expect(uniform1f).toHaveBeenLastCalledWith({ name: "u_time" }, 2.5)
  );
});

test("connects independent uniforms and restores their JSON defaults without restarting the other input", async () => {
  const { visible, uniform1f, loseContext } = setupRenderer();
  const inner = atom<number | undefined>(0.25);
  const outer = atom<number | undefined>(0.75);
  const legacy = atom<number | undefined>(0.5);
  const group = {
    connect: (_: Element, name?: string) => ({
      $progress: name === "scroll" ? inner : legacy,
      $visible: atom(true),
    }),
    parent: {
      instanceId: "outer",
      connect: () => ({ $progress: outer, $visible: atom(true) }),
    },
  };
  const last = (name: string) =>
    uniform1f.mock.calls.filter(([loc]) => loc.name === name).at(-1)?.[1];
  const renderShader = (first: boolean, value?: number) => (
    <AnimationGroupContext.Provider value={group}>
      <Preview
        code="shader"
        parameters='{"amount":3,"group":4,"speed":5,"u_progress":7}'
        group="nearest"
        timeline
        parameterOverrides={{ amount: value, speed: value, u_progress: 99 }}
        {...(first && {
          "parameterOverrides-a-b-path": ["amount"],
          "parameterOverrides-a-b-group": "nearest",
          "parameterOverrides-a-b-animation": "scroll",
          "parameterOverrides-a-b-start": 20,
          "parameterOverrides-a-b-end": 80,
        })}
        parameterOverrides-c-path={["group"]}
        parameterOverrides-c-group="outer"
        parameterOverrides-c-start={1}
        parameterOverrides-c-end={-1}
      />
    </AnimationGroupContext.Provider>
  );
  const view = render(renderShader(true, 8));
  act(visible);
  await waitFor(() => expect(last("amount")).toBe(35));
  expect(last("group")).toBe(-0.5);
  expect(last("speed")).toBe(8);
  expect(last("u_progress")).toBe(0.5);
  act(() => inner.set(1));
  expect(last("amount")).toBe(80);
  expect(last("group")).toBe(-0.5);
  view.rerender(renderShader(false, 0));
  expect(last("amount")).toBe(0);
  expect(inner.lc).toBe(0);
  expect(outer.lc).toBe(1);
  view.rerender(renderShader(false));
  expect(last("amount")).toBe(3);
  expect(last("speed")).toBe(5);
  act(() => outer.set(0));
  expect(last("group")).toBe(1);
  expect(loseContext).not.toHaveBeenCalled();
  view.unmount();
  expect(outer.lc).toBe(0);
  expect(legacy.lc).toBe(0);
});

test("offers numeric and boolean JSON inputs outside the active timeline before mounting WebGL", () => {
  const { shaderSource } = setupRenderer();
  const setPropOptions = vi.fn();
  const Options = () => {
    const context = useContext(ReactSdkContext);
    return (
      <ReactSdkContext.Provider
        value={{ ...context, renderer: "canvas", setPropOptions }}
      >
        <AnimationGroupContext.Provider
          value={{
            connect: () => ({ $progress: atom(0), $visible: atom(true) }),
          }}
        >
          <Shader
            data-ws-selector="hero"
            code="shader"
            parameters='{"amount":1,"u_progress":0,"color":"#ff0000","enabled":true,"image":"/image.png"}'
            timeline
            group="nearest"
          />
        </AnimationGroupContext.Provider>
      </ReactSdkContext.Provider>
    );
  };
  const view = render(<Options />);
  expect(setPropOptions).toHaveBeenCalledWith("hero", {
    parameterOverrides: {
      options: [],
      properties: {
        amount: expect.objectContaining({ control: "number" }),
        color: expect.objectContaining({ control: "color" }),
        enabled: expect.objectContaining({ control: "boolean" }),
        image: expect.objectContaining({ control: "file", accept: "image/*" }),
      },
    },
  });
  expect(shaderSource).not.toHaveBeenCalled();
  view.unmount();
  expect(setPropOptions).toHaveBeenLastCalledWith("hero", undefined);
});

test("uses a selected texture and restores its source when the override is removed", async () => {
  const { visible, images, sources } = setupTexture();
  const props = normalizeProps({
    props: [
      {
        id: "path",
        instanceId: "shader",
        name: "parameterOverrides-a-path",
        type: "string[]",
        value: ["image"],
      },
      {
        id: "value",
        instanceId: "shader",
        name: "parameterOverrides-a-value",
        type: "asset",
        value: "asset",
      },
    ],
    assetBaseUrl: "/assets/",
    assets: new Map([
      [
        "asset",
        {
          id: "asset",
          projectId: "project",
          type: "image",
          name: "picked.png",
          filename: "picked",
          size: 10,
          format: "png",
          createdAt: "",
          meta: { width: 10, height: 10 },
        },
      ],
    ]),
    uploadingImageAssets: [],
    pages: {
      homePageId: "home",
      rootFolderId: "root",
      pages: new Map(),
      folders: new Map(),
    },
    source: "prebuild",
  });
  const projected = projectObjectProps({
    metas: shaderMeta.props,
    values: new Map(props.map(({ name, value }) => [name, value])),
    render: Object.fromEntries,
  });
  const image = (projected.get("parameterOverrides") as Record<string, string>)
    .image;
  const shader = (image?: string) => (
    <Preview
      code="shader"
      parameters='{"image":""}'
      parameterOverrides={image === undefined ? undefined : { image }}
    />
  );
  const view = render(shader(image));
  act(visible);
  await waitFor(() => expect(sources).toEqual(["/assets/picked.png"]));
  await act(async () => images[0].dispatchEvent(new Event("load")));
  view.rerender(shader("/other.png"));
  await waitFor(() =>
    expect(sources).toEqual(["/assets/picked.png", "/other.png"])
  );
  await act(async () => images[1].dispatchEvent(new Event("load")));
  view.rerender(shader());
  await waitFor(() => expect(sources).toHaveLength(3));
  expect(sources[2]).toMatch(/^data:image\//);
});

test("animates and restores a CSS color uniform", async () => {
  const { visible, uniform4fv } = setupRenderer();
  vi.stubGlobal("matchMedia", () => new EventTarget());
  const progress = atom<number | undefined>(0.5);
  const group = {
    connect: () => ({ $progress: progress, $visible: atom(true) }),
  };
  const shader = (connected: boolean) => (
    <AnimationGroupContext.Provider value={group}>
      <Preview
        code="shader"
        parameters='{"color":"#00ff00"}'
        parameterOverrides-a-path={["color"]}
        parameterOverrides-a-group={connected ? "nearest" : "none"}
        parameterOverrides-a-start="#ff0000"
        parameterOverrides-a-end="#0000ff"
      />
    </AnimationGroupContext.Provider>
  );
  const view = render(shader(true));
  act(visible);
  await waitFor(() =>
    expect(uniform4fv).toHaveBeenLastCalledWith({ name: "color" }, [
      128 / 255,
      0,
      128 / 255,
      1,
    ])
  );
  act(() => progress.set(1));
  expect(uniform4fv).toHaveBeenLastCalledWith({ name: "color" }, [0, 0, 1, 1]);
  view.rerender(shader(false));
  expect(uniform4fv).toHaveBeenLastCalledWith({ name: "color" }, [0, 1, 0, 1]);
});

test("updates and restores a boolean uniform override", async () => {
  const { visible, uniform1i } = setupRenderer();
  vi.stubGlobal("matchMedia", () => new EventTarget());
  const shader = (override?: boolean) => (
    <Preview
      code="shader"
      parameters='{"enabled":true}'
      parameterOverrides={
        override === undefined ? undefined : { enabled: override }
      }
    />
  );
  const view = render(shader(false));
  act(visible);
  await waitFor(() =>
    expect(uniform1i).toHaveBeenLastCalledWith({ name: "enabled" }, 0)
  );
  view.rerender(shader());
  await waitFor(() =>
    expect(uniform1i).toHaveBeenLastCalledWith({ name: "enabled" }, 1)
  );
});

test("editing a fallback preserves the last sample until the range is cleared", async () => {
  const { visible, uniform1f } = setupRenderer();
  vi.stubGlobal("matchMedia", () => new EventTarget());
  const progress = atom<number | undefined>();
  const group = {
    connect: () => ({
      $visible: atom(true),
      $progress: {
        subscribe(listener: (value: number | undefined) => void) {
          // Animation Group sends undefined until its next visible sample.
          listener(undefined);
          return progress.listen(listener);
        },
      },
    }),
  };
  const shader = (amount: number, end?: number) => (
    <AnimationGroupContext.Provider value={group}>
      <Preview
        code="shader"
        speed={0}
        parameters={JSON.stringify({ amount })}
        parameterOverrides-a-path={["amount"]}
        parameterOverrides-a-group="nearest"
        parameterOverrides-a-start={1}
        parameterOverrides-a-end={end}
      />
    </AnimationGroupContext.Provider>
  );
  const last = () =>
    uniform1f.mock.calls.filter(([loc]) => loc.name === "amount").at(-1)?.[1];
  const view = render(shader(4, 3));
  act(visible);
  await waitFor(() => expect(last()).toBe(1));
  act(() => progress.set(0.5));
  expect(last()).toBe(2);
  view.rerender(shader(5, 3));
  expect(last()).toBe(2);
  view.rerender(shader(5));
  expect(last()).toBe(5);
  view.rerender(shader(6));
  expect(last()).toBe(6);
  view.rerender(shader(7, NaN));
  expect(last()).toBe(7);
  expect(progress.lc).toBe(0);
});

test("context loss disposes the player and subscriptions while the fallback stays mounted", async () => {
  const { visible, loseContext } = setupRenderer();
  const $progress = atom<number | undefined>(0.5);
  const connect = vi.fn(() => ({ $progress, $visible: atom(true) }));
  const view = render(
    <AnimationGroupContext.Provider value={{ connect }}>
      <Preview code="shader" group="nearest" timeline />
    </AnimationGroupContext.Provider>
  );
  const root = view.container.firstElementChild;
  act(visible);
  await waitFor(() => expect($progress.lc).toBe(1));
  expect(connect).toHaveBeenCalledWith(root, undefined);
  const canvas = view.container.querySelector("canvas")!;
  const remove = vi.spyOn(canvas, "removeEventListener");
  act(() => {
    canvas.dispatchEvent(new Event("webglcontextlost"));
  });
  expect(view.container.querySelector("canvas")).toBeNull();
  expect(view.container.firstElementChild).toBe(root);
  expect(view.container.textContent).not.toBe("");
  expect(loseContext).toHaveBeenCalledOnce();
  expect($progress.lc).toBe(0);
  expect(remove).toHaveBeenCalledWith("webglcontextlost", expect.any(Function));
  view.unmount();
  expect(loseContext).toHaveBeenCalledOnce();
});

test("paused uniforms draw once together and skip the pending draw after unmount", async () => {
  const { visible, drawArrays, uniform1f } = setupRenderer();
  vi.stubGlobal("matchMedia", () => new EventTarget());
  const $progress = atom<number | undefined>(0);
  const group = { connect: () => ({ $progress, $visible: atom(true) }) };
  const view = render(
    <AnimationGroupContext.Provider value={group}>
      <Preview
        code="shader"
        speed={0}
        parameters='{"amount":0,"scale":0}'
        parameterOverrides-a-path={["amount"]}
        parameterOverrides-a-group="nearest"
        parameterOverrides-a-start={0}
        parameterOverrides-a-end={2}
        parameterOverrides-b-path={["scale"]}
        parameterOverrides-b-group="nearest"
        parameterOverrides-b-start={0}
        parameterOverrides-b-end={4}
      />
    </AnimationGroupContext.Provider>
  );
  act(visible);
  await waitFor(() => expect($progress.lc).toBe(2));
  drawArrays.mockClear();
  act(() => $progress.set(0.5));
  await Promise.resolve();
  expect(uniform1f).toHaveBeenCalledWith({ name: "amount" }, 1);
  expect(uniform1f).toHaveBeenCalledWith({ name: "scale" }, 2);
  expect(drawArrays).toHaveBeenCalledOnce();
  act(() => $progress.set(1));
  view.unmount();
  await Promise.resolve();
  expect(drawArrays).toHaveBeenCalledOnce();
});

test("draws the last uniform sample when the same group pauses playback", async () => {
  const { visible, drawArrays, uniform1f } = setupRenderer();
  const $progress = atom<number | undefined>(0.5);
  const drawn: number[] = [];
  drawArrays.mockImplementation(() => {
    drawn.push(
      uniform1f.mock.calls.filter(([loc]) => loc.name === "amount").at(-1)?.[1]
    );
  });
  render(
    <AnimationGroupContext.Provider
      value={{ connect: () => ({ $progress, $visible: atom(true) }) }}
    >
      <Preview
        code="shader"
        group="nearest"
        parameters='{"amount":0}'
        parameterOverrides-a-path={["amount"]}
        parameterOverrides-a-group="nearest"
        parameterOverrides-a-start={0}
        parameterOverrides-a-end={100}
      />
    </AnimationGroupContext.Provider>
  );
  act(visible);
  await waitFor(() => expect(drawn.at(-1)).toBe(50));
  act(() => $progress.set(1));
  await Promise.resolve();
  expect(drawn.at(-1)).toBe(100);
});

test("imports ShaderMount data and updates its palette and fit without reloading the image", async () => {
  const {
    visible,
    shaderSource,
    uniform1f,
    uniform4fv,
    images,
    generateMipmap,
  } = setupTexture();
  const code = JSON.stringify({
    fragmentShader: "paper fragment",
    frame: 2500,
    speed: 0,
    uniforms: {
      u_image: "/mask.png",
      u_colors: ["red", "green"],
      u_fit: "contain",
      u_scale: 2,
    },
    mipmaps: ["u_image"],
  });
  const shader = (
    parameterOverrides?: Record<string, unknown>,
    frame?: number
  ) => (
    <Preview
      code={code}
      frame={frame}
      parameters='{"u_scale":3}'
      parameterOverrides={parameterOverrides}
    />
  );
  const view = render(shader());
  act(visible);
  await waitFor(() => expect(images).toHaveLength(1));
  await act(async () => images[0].dispatchEvent(new Event("load")));
  expect(shaderSource).toHaveBeenCalledWith(
    expect.anything(),
    "paper fragment"
  );
  expect(generateMipmap).toHaveBeenCalledOnce();
  expect(uniform1f).toHaveBeenCalledWith({ name: "u_time" }, 2.5);
  expect(uniform1f).toHaveBeenCalledWith({ name: "u_scale" }, 3);
  expect(uniform1f).toHaveBeenCalledWith({ name: "u_fit" }, 1);
  view.rerender(shader({ "u_colors[0]": "blue", u_fit: "cover" }, 500));
  expect(uniform1f).toHaveBeenCalledWith({ name: "u_time" }, 0.5);
  expect(uniform1f).toHaveBeenCalledWith({ name: "u_fit" }, 2);
  expect(uniform4fv).toHaveBeenCalledWith(
    { name: "u_colors[0]" },
    [0, 0, 1, 1]
  );
  view.rerender(shader());
  expect(uniform4fv).toHaveBeenLastCalledWith(
    { name: "u_colors[0]" },
    [1, 0, 0, 1]
  );
  expect(images).toHaveLength(1);
});

test("prepares logo masks only when visible and ignores a stale failure", async () => {
  const { visible, sources, images, shaderSource } = setupTexture();
  const shader = (image: string) => (
    <Preview
      code={JSON.stringify({
        fragmentShader: "mask",
        uniforms: { u_image: image },
        imageMask: "heatmap",
      })}
    />
  );
  const view = render(shader("/first.png"));
  expect(images).toHaveLength(0);
  act(visible);
  await waitFor(() => expect(sources).toEqual(["/first.png"]));
  expect(images[0].crossOrigin).toBe("anonymous");
  view.rerender(shader("/second.png"));
  await waitFor(() => expect(sources).toHaveLength(2));
  await act(async () => images[0].dispatchEvent(new Event("error")));
  expect(view.container.textContent).toBe("");
  await act(async () => images[1].dispatchEvent(new Event("error")));
  expect(view.container.textContent).not.toBe("");
  expect(shaderSource).not.toHaveBeenCalled();
});

test("uses Paper's noise image once for an opted-in effect", async () => {
  const { visible, sources, texImage2D } = setupTexture();
  const shader = (amount: number) => (
    <Preview
      code={JSON.stringify({
        fragmentShader: "shader",
        noiseTexture: true,
        uniforms: { amount },
      })}
    />
  );
  const view = render(shader(1));
  act(visible);
  await waitFor(() => expect(texImage2D).toHaveBeenCalledOnce());
  view.rerender(shader(2));
  expect(sources).toHaveLength(1);
  expect(sources[0].startsWith("data:image/png;base64,")).toBe(true);
});

test("matches CSS colors and palette entries to linked vec3 and vec4 uniforms on mount and edit", async () => {
  const { visible, uniform3fv, uniform4fv } = setupRenderer([
    { name: "tint", type: 0x8b51, size: 1 },
    { name: "palette[0]", type: 0x8b51, size: 2 },
    { name: "overlay", type: 0x8b52, size: 1 },
  ]);
  vi.stubGlobal("matchMedia", () => new EventTarget());
  const shader = (color: string) => (
    <Preview
      code="shader"
      parameters={JSON.stringify({
        tint: color,
        overlay: color,
        palette: ["blue", color],
      })}
    />
  );
  const view = render(shader("rgba(255,0,0,0.5)"));
  act(visible);
  await waitFor(() =>
    expect(uniform4fv).toHaveBeenCalledWith({ name: "overlay" }, [1, 0, 0, 0.5])
  );
  expect(uniform3fv).toHaveBeenCalledWith({ name: "tint" }, [1, 0, 0]);
  expect(uniform3fv).toHaveBeenCalledWith({ name: "palette[1]" }, [1, 0, 0]);
  view.rerender(shader("blue"));
  expect(uniform3fv).toHaveBeenCalledWith({ name: "tint" }, [0, 0, 1]);
  expect(uniform3fv).toHaveBeenCalledWith({ name: "palette[1]" }, [0, 0, 1]);
  expect(uniform4fv).toHaveBeenCalledWith({ name: "overlay" }, [0, 0, 1, 1]);
  expect(uniform4fv).toHaveBeenCalledTimes(2);
});

test("keeps derived built-in inputs independent of custom overrides and timelines", async () => {
  const { visible, uniform1f, uniform1i, images, sources } = setupTexture();
  const $progress = atom<number | undefined>(0.5);
  const controller = { connect: () => ({ $progress, $visible: atom(true) }) };
  const preview = (shader: string, timeline?: "row" | "legacy") => (
    <AnimationGroupContext.Provider value={controller}>
      <Preview
        shader={shader}
        code="custom"
        parameters='{"u_colorsCount":4,"u_isImage":true}'
        parameterOverrides={{
          u_colorsCount: 0,
          u_isImage: false,
          u_image: "/photo.png",
        }}
        parameterOverrides-count-path={["u_colorsCount"]}
        parameterOverrides-count-group={timeline === "row" ? "nearest" : "none"}
        parameterOverrides-count-start={0}
        parameterOverrides-count-end={2}
        group="nearest"
        timeline={timeline === "legacy"}
        parameter="u_colorsCount"
      />
    </AnimationGroupContext.Provider>
  );
  const count = () =>
    uniform1f.mock.calls
      .filter(([location]) => location.name === "u_colorsCount")
      .at(-1)?.[1];
  const isImage = () =>
    uniform1i.mock.calls
      .filter(([location]) => location.name === "u_isImage")
      .at(-1)?.[1];
  const view = render(preview("Custom"));
  act(visible);
  await waitFor(() => expect(count()).toBe(0));
  expect(isImage()).toBe(0);
  view.rerender(preview("Mesh Gradient", "legacy"));
  await waitFor(() => expect(count()).toBe(4));
  act(() => $progress.set(0.75));
  expect(count()).toBe(4);
  view.rerender(preview("Mesh Gradient", "row"));
  act(() => $progress.set(0.25));
  expect(count()).toBe(4);
  view.rerender(preview("Mesh Gradient"));
  expect(count()).toBe(4);
  view.rerender(preview("Paper Texture"));
  await waitFor(() => expect(sources).toContain("/photo.png"));
  await act(async () =>
    images[sources.indexOf("/photo.png")].dispatchEvent(new Event("load"))
  );
  await waitFor(() => expect(isImage()).toBe(1));
});
