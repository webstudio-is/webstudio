import { render } from "@testing-library/react";
import { test, vi } from "vitest";
import {
  defaultReactSdkContext,
  ReactSdkContext,
} from "@webstudio-is/react-sdk/runtime";
import { Rive } from "./rive";

test("reports an unavailable WebGL2 renderer in the Builder", async () => {
  const getContext = HTMLCanvasElement.prototype.getContext;
  const spy = vi.spyOn(HTMLCanvasElement.prototype, "getContext");
  spy.mockImplementation(function (
    this: HTMLCanvasElement,
    type: string,
    ...args: unknown[]
  ) {
    if (
      type === "webgl2" ||
      type === "webgl" ||
      type === "experimental-webgl"
    ) {
      return null;
    }
    return Reflect.apply(getContext, this, [type, ...args]);
  } as typeof HTMLCanvasElement.prototype.getContext);
  try {
    const view = render(
      <ReactSdkContext.Provider
        value={{ ...defaultReactSdkContext, renderer: "canvas" }}
      >
        <Rive
          src={
            new URL("../fixtures/rive/paint_artboard_bind.riv", import.meta.url)
              .href
          }
          renderer="WebGL2"
        />
      </ReactSdkContext.Provider>
    );
    // The WebGL2 renderer loads its WASM before reporting the missing context.
    await view.findByText(
      "Could not load this Rive animation.",
      {},
      { timeout: 5000 }
    );
    view.unmount();
  } finally {
    spy.mockRestore();
  }
});
