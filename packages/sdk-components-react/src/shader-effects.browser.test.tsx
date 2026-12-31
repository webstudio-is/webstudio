import { render, cleanup, waitFor } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { Shader } from "./shader";
import {
  ReactSdkContext,
  type PropOptions,
} from "@webstudio-is/react-sdk/runtime";
import { paperEffects } from "./__generated__/paper-effects";

afterEach(cleanup);

test("discovers active external inputs without guessing vector or array semantics", async () => {
  let properties: PropOptions[string]["properties"];
  const code = `#version 300 es
precision highp float;
uniform float amount, unused;
uniform bool enabled;
uniform sampler2D image;
uniform vec3 direction;
uniform float weights[2];
out vec4 color;
void main() {
  color = enabled ? texture(image, vec2(amount)) : vec4(direction, weights[1]);
}`;
  const view = render(
    <ReactSdkContext.Consumer>
      {(context) => (
        <ReactSdkContext.Provider
          value={{
            ...context,
            renderer: "canvas",
            setPropOptions: (_, options) => {
              properties = options?.parameterOverrides.properties;
            },
          }}
        >
          <Shader
            data-ws-selector="hero"
            code={code}
            style={{ width: 200, height: 200 }}
          />
        </ReactSdkContext.Provider>
      )}
    </ReactSdkContext.Consumer>
  );
  await waitFor(() =>
    expect(properties).toMatchObject({
      amount: { control: "number", defaultValue: 0 },
      enabled: { control: "boolean", defaultValue: false },
      image: { control: "file", accept: "image/*" },
    })
  );
  expect(Object.keys(properties!).sort()).toEqual([
    "amount",
    "enabled",
    "image",
  ]);
  view.unmount();
  expect(properties).toBeUndefined();
});

test("plays a .frag file from a URL with separate parameters", async () => {
  const src = new URL("./fixtures/water.frag?v=2", import.meta.url).href;
  const ref = createRef<HTMLDivElement>();
  const style = {
    width: 200,
    height: 200,
    backgroundColor: "red",
    position: "static",
    isolation: "auto",
  } as const;
  const view = render(
    <Shader
      ref={ref}
      shader="File"
      src={src}
      code="unused"
      parameters='{"amount":0.5}'
      style={style}
    />
  );
  const root = ref.current!;
  await waitFor(
    () => expect(view.container.querySelector("canvas")).not.toBeNull(),
    { timeout: 10000 }
  );
  const canvas = view.container.querySelector("canvas")!;
  expect(canvas.parentElement).toBe(root);
  expect(canvas.getAttribute("aria-hidden")).toBe("true");
  expect(canvas.getBoundingClientRect().toJSON()).toEqual(
    root.getBoundingClientRect().toJSON()
  );
  const { x, y } = root.getBoundingClientRect();
  expect(document.elementFromPoint(x + 10, y + 10)).toBe(canvas);
  root.style.height = "auto";
  expect(root.offsetHeight).toBe(0);
  root.style.height = "200px";
  view.rerender(<Shader ref={ref} style={style} />);
  expect(ref.current).toBe(root);
  expect(root.childElementCount).toBe(0);
  expect(root.hasAttribute("data-paper-shader")).toBe(false);
  expect(root.style.backgroundColor).toBe("red");
});

test("Gem Smoke respects image alpha when background and outer glow are transparent", async () => {
  const image = new URL("./fixtures/mask.svg?no-inline", import.meta.url).href;
  const draw = WebGL2RenderingContext.prototype.drawArrays;
  let samples: number[] = [];
  const spy = vi
    .spyOn(WebGL2RenderingContext.prototype, "drawArrays")
    .mockImplementation(function (this: WebGL2RenderingContext, ...args) {
      draw.apply(this, args);
      samples = [0.1, 0.4, 0.9].map((x) => {
        const pixel = new Uint8Array(4);
        this.readPixels(
          this.drawingBufferWidth * x,
          this.drawingBufferHeight / 2,
          1,
          1,
          this.RGBA,
          this.UNSIGNED_BYTE,
          pixel
        );
        return pixel[3];
      });
    });
  const scene = (mask: boolean) => (
    <Shader
      shader="Gem Smoke"
      style={{ width: 128, height: 128 }}
      parameterOverrides={{
        u_image: image,
        u_scale: 1,
        u_shape: "metaballs",
        ...(mask ? { u_colorBack: "transparent", u_outerGlow: 0 } : {}),
      }}
    />
  );
  try {
    const view = render(scene(false));
    await waitFor(() => expect(samples).toEqual([255, 255, 255]), {
      timeout: 10000,
    });
    view.rerender(scene(true));
    await waitFor(() => expect(samples).toEqual([0, 255, 0]), {
      timeout: 10000,
    });
  } finally {
    spy.mockRestore();
  }
});

test.each(Object.keys(paperEffects))(
  "renders %s with its default inputs",
  async (shader) => {
    const view = render(
      <Shader shader={shader} style={{ width: 200, height: 200 }} />
    );
    await waitFor(
      () => expect(view.container.querySelector("canvas")).not.toBeNull(),
      { timeout: 10000 }
    );
  }
);
