import { render, cleanup, waitFor } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, expect, test } from "vitest";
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
