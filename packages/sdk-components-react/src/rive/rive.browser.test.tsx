import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { selectorIdAttribute } from "@webstudio-is/react-sdk";
import {
  ReactSdkContext,
  defaultReactSdkContext,
} from "@webstudio-is/react-sdk/runtime";
import { Rive as RuntimePlayer, StateMachineInput } from "@rive-app/canvas";
import {
  Rive as WebGLRuntimePlayer,
  StateMachineInput as WebGLStateMachineInput,
} from "@rive-app/webgl2";
import { Rive } from "./rive";
import { isSwiftShader } from "../test-utils/webgl";

const source = new URL(
  "../fixtures/rive/data_binding_test_2.riv",
  import.meta.url
).href;
const legacy = new URL(
  "../fixtures/rive/multiple_state_machines.riv",
  import.meta.url
).href;
const hosted = new URL("../fixtures/rive/hosted_font_file.riv", import.meta.url)
  .href;
const hostedFont = new URL(
  "../../../../fixtures/webstudio-features/public/assets/cabinsketch-bold_TLCbytfxf8ENHwZ6ze3Jj.ttf",
  import.meta.url
).href;
const artboardPaint = new URL(
  "../fixtures/rive/paint_artboard_bind.riv",
  import.meta.url
).href;

afterEach(cleanup);

test("switches between Canvas and WebGL2 without leaking the renderer prop", async () => {
  // Each renderer loads and initializes its own WASM on first use.
  const firstLoad = { timeout: 5000 };
  const softwareRenderer = isSwiftShader();
  const resize = vi.spyOn(
    RuntimePlayer.prototype,
    "resizeDrawingSurfaceToCanvas"
  );
  const webglResize = vi.spyOn(
    WebGLRuntimePlayer.prototype,
    "resizeDrawingSurfaceToCanvas"
  );
  const view = render(
    <Rive src={artboardPaint} style={{ width: 100, height: 100 }} />
  );
  try {
    await waitFor(() => expect(resize).toHaveBeenCalled(), firstLoad);
    const canvas = view.container.querySelector("canvas")!;
    expect(canvas.getContext("2d")!.getImageData(25, 50, 1, 1).data[3]).toBe(0);
    expect(view.container.firstElementChild?.hasAttribute("renderer")).toBe(
      false
    );
    view.rerender(
      <Rive
        src={artboardPaint}
        renderer="WebGL2"
        style={{ width: 100, height: 100 }}
      />
    );
    await waitFor(() => {
      const current = view.container.querySelector("canvas")!;
      expect(current).not.toBe(canvas);
      expect(webglResize).toHaveBeenCalled();
      if (!softwareRenderer) {
        const pixels = current.getContext("2d")!;
        expect(pixels.getImageData(25, 50, 1, 1).data[0]).toBe(255);
        expect(pixels.getImageData(75, 50, 1, 1).data[2]).toBe(255);
      }
    }, firstLoad);
    resize.mockClear();
    view.rerender(
      <Rive src={artboardPaint} style={{ width: 100, height: 100 }} />
    );
    await waitFor(() => expect(resize).toHaveBeenCalled());
    const restored = view.container.querySelector("canvas")!;
    expect(restored).not.toBe(canvas);
    expect(restored.getContext("2d")!.getImageData(25, 50, 1, 1).data[3]).toBe(
      0
    );
  } finally {
    view.unmount();
    resize.mockRestore();
    webglResize.mockRestore();
  }
});

test("downloads a hosted font before starting playback and reports missing hosted bytes", async () => {
  const request = globalThis.fetch;
  const cdn =
    "https://public.uat.rive.app/cdn/uuid/ce894ae5-869b-4fc3-bcbd-fd983423e82f";
  let response: Response | undefined;
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation((url, init) => {
      if (url !== cdn) {
        return request(url, init);
      }
      return response ? Promise.resolve(response) : request(hostedFont, init);
    });
  const renderPlayer = (src: string) => (
    <ReactSdkContext.Provider
      value={{ ...defaultReactSdkContext, renderer: "canvas" }}
    >
      <Rive src={src} style={{ width: 350, height: 350 }} />
    </ReactSdkContext.Provider>
  );
  try {
    const view = render(renderPlayer(hosted));
    await waitFor(() => {
      const canvas = view.container.querySelector("canvas")!;
      const pixels = canvas
        .getContext("2d")!
        .getImageData(0, 0, canvas.width, canvas.height).data;
      // The fixture renders light text on a dark background.
      expect(
        pixels.some((channel, index) => index % 4 === 0 && channel > 90)
      ).toBe(true);
    });
    expect(fetch).toHaveBeenCalledWith(
      cdn,
      expect.objectContaining({
        credentials: "omit",
        redirect: "error",
        signal: expect.any(AbortSignal),
      })
    );
    response = new Response(null, { status: 404 });
    view.rerender(renderPlayer(hosted + "?replacement"));
    await view.findByText("Could not load this Rive animation.");
    response = new Response(new Uint8Array([0, 1, 2]));
    view.rerender(renderPlayer(hosted + "?invalid"));
    await view.findByText("Could not load this Rive animation.");
  } finally {
    fetch.mockRestore();
  }
});

test("lets a visitor play, pause and resume an older file", async () => {
  const view = render(
    <Rive src={legacy} autoplay={false} alt="Sample animation" />
  );
  fireEvent.click(await view.findByRole("button", { name: "Play" }));
  fireEvent.click(await view.findByRole("button", { name: "Pause" }));
  fireEvent.click(await view.findByRole("button", { name: "Play" }));
  await view.findByRole("button", { name: "Pause" });
  view.rerender(<Rive src={legacy} controls={false} />);
  expect(view.queryByRole("button")).toBeNull();
});

test("updates alignment without replacing the player", async () => {
  const play = vi.spyOn(RuntimePlayer.prototype, "play");
  try {
    const view = render(<Rive src={legacy} alignment="top left" />);
    await waitFor(() => expect(play).toHaveBeenCalled());
    const player = play.mock.contexts.at(-1);
    if (!(player instanceof RuntimePlayer)) {
      throw new Error("Rive player did not start");
    }
    expect(player.layout.alignment).toBe("topLeft");
    view.rerender(<Rive src={legacy} alignment="bottom right" />);
    await waitFor(() => expect(player.layout.alignment).toBe("bottomRight"));
    expect(play.mock.contexts.at(-1)).toBe(player);
    view.rerender(<Rive src={legacy} />);
    await waitFor(() => expect(player.layout.alignment).toBe("center"));
  } finally {
    play.mockRestore();
  }
});

test("clears file options and flags a missing selection after replacement", async () => {
  const setPropOptions = vi.fn();
  const configure = (src: string) => (
    <ReactSdkContext.Provider
      value={{ ...defaultReactSdkContext, renderer: "canvas", setPropOptions }}
    >
      <Rive
        {...{ [selectorIdAttribute]: "player" }}
        src={src}
        artboard="artboard-3"
      />
    </ReactSdkContext.Provider>
  );
  const view = render(configure(source));
  await waitFor(() =>
    expect(setPropOptions).toHaveBeenLastCalledWith(
      "player",
      expect.objectContaining({
        artboard: expect.objectContaining({ value: "artboard-3" }),
      })
    )
  );
  view.rerender(configure(legacy));
  await view.findByText(
    "The selected artboard or state machine is unavailable in this file."
  );
  expect(view.queryByRole("button")).toBeNull();
  view.unmount();
  expect(setPropOptions).toHaveBeenLastCalledWith("player", undefined);
});

test("updates a bound number and releases replaced players", async () => {
  const play = vi.spyOn(RuntimePlayer.prototype, "play");
  const configure = (src: string, value: number) => (
    <Rive src={src} artboard="artboard-1" modelProperties={{ num: value }} />
  );
  try {
    const view = render(configure(source, 50));
    const currentPlayer = () => {
      const instance = play.mock.contexts.at(-1);
      return instance instanceof RuntimePlayer ? instance : undefined;
    };
    const currentValue = () =>
      currentPlayer()?.viewModelInstance?.number("num")?.value;
    await waitFor(() => expect(currentValue()).toBe(50));
    view.rerender(configure(source, 35));
    await waitFor(() => expect(currentValue()).toBe(35));
    const previous = currentPlayer();
    view.rerender(configure(source + "?replacement", 35));
    await waitFor(() => expect(currentPlayer()).not.toBe(previous));
    expect(currentValue()).toBe(35);
    view.unmount();
  } finally {
    play.mockRestore();
  }
});

test.each(["Canvas", "WebGL2"] as const)(
  "updates two bound Rive numbers with %s",
  async (renderer) => {
    const PlayerClass =
      renderer === "Canvas" ? RuntimePlayer : WebGLRuntimePlayer;
    const play = vi.spyOn(PlayerClass.prototype, "play");
    const configure = (num: number, other: number) => (
      <Rive
        src={source}
        renderer={renderer}
        artboard="artboard-1"
        modelProperties={{ num, "map-range-num": other }}
      />
    );
    try {
      const view = render(configure(25, 75));
      const values = () => {
        const instance = play.mock.contexts.at(-1);
        if (!(instance instanceof PlayerClass)) {
          return;
        }
        return [
          instance.viewModelInstance?.number("num")?.value,
          instance.viewModelInstance?.number("map-range-num")?.value,
        ];
      };
      await waitFor(() => expect(values()).toEqual([25, 75]));
      view.rerender(configure(100, 0));
      await waitFor(() => expect(values()).toEqual([100, 0]));
    } finally {
      play.mockRestore();
    }
  }
);

test("updates nested text, enum and color properties without restarting the player", async () => {
  const play = vi.spyOn(RuntimePlayer.prototype, "play");
  const src = new URL(
    "../fixtures/rive/library_view_model_test.riv",
    import.meta.url
  ).href;
  const configure = (text: string, color = "#ff00ff") => (
    <Rive
      src={src}
      artboard="host_artboard"
      modelProperties={{
        vm2inhost: { vm1invm2: { eventstring: text, place: "uk", color } },
      }}
    />
  );
  try {
    const view = render(configure("one"));
    await waitFor(() => expect(play).toHaveBeenCalled());
    const player = play.mock.contexts.at(-1) as RuntimePlayer;
    const model = player.viewModelInstance!;
    const text = model.string("vm2inhost/vm1invm2/eventstring")!;
    expect(text.value).toBe("one");
    expect(model.enum("vm2inhost/vm1invm2/place")?.value).toBe("uk");
    expect(model.color("vm2inhost/vm1invm2/color")!.value >>> 0).toBe(
      0xffff00ff
    );
    view.rerender(configure("two", "red"));
    await waitFor(() => expect(text.value).toBe("two"));
    const color = model.color("vm2inhost/vm1invm2/color")!;
    expect(color.value >>> 0).toBe(0xffff0000);
    view.rerender(configure("two", "transparent"));
    await waitFor(() => expect(color.value >>> 0).toBe(0));
  } finally {
    play.mockRestore();
  }
});

test("restores authored values when model properties are removed", async () => {
  const play = vi.spyOn(RuntimePlayer.prototype, "play");
  const src = new URL(
    "../fixtures/rive/library_view_model_test.riv",
    import.meta.url
  ).href;
  const configure = (active: boolean) => (
    <Rive
      src={src}
      artboard="host_artboard"
      modelProperties={
        active ? { vm2inhost: { vm1invm2: { eventstring: "sample" } } } : {}
      }
    />
  );
  try {
    const view = render(configure(true));
    await waitFor(() => expect(play).toHaveBeenCalled());
    const model = (play.mock.contexts.at(-1) as RuntimePlayer)
      .viewModelInstance!;
    await waitFor(() =>
      expect(model.string("vm2inhost/vm1invm2/eventstring")?.value).toBe(
        "sample"
      )
    );
    view.rerender(configure(false));
    await waitFor(() =>
      expect(model.string("vm2inhost/vm1invm2/eventstring")?.value).toBe(
        "hello"
      )
    );
  } finally {
    play.mockRestore();
  }
});

test("switches a bound artboard in both directions", async () => {
  const src = new URL("../fixtures/rive/artboard_db_test.riv", import.meta.url)
    .href;
  const configure = (board: string) => (
    <Rive
      src={src}
      style={{ width: 300, height: 300 }}
      artboard="Main"
      modelProperties={{ artboard_1: board, artboard_2: "ArtboardGreen" }}
    />
  );
  const view = render(configure("ArtboardBlue"));
  const renderedColor = () => {
    const canvas = view.container.querySelector("canvas")!;
    const pixels = canvas
      .getContext("2d")!
      .getImageData(0, 0, canvas.width, canvas.height).data;
    let difference = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      difference += pixels[i] - pixels[i + 2];
    }
    return difference > 0 ? "red" : difference < 0 ? "blue" : undefined;
  };
  await waitFor(() => expect(renderedColor()).toBe("blue"));
  view.rerender(configure("ArtboardRed"));
  await waitFor(() => expect(renderedColor()).toBe("red"));
  view.rerender(configure("ArtboardBlue"));
  await waitFor(() => expect(renderedColor()).toBe("blue"));
});

test.each(["Canvas", "WebGL2"] as const)(
  "updates state machine inputs and releases replaced %s players",
  async (renderer) => {
    const src = new URL(
      "../fixtures/rive/runtime_nested_inputs.riv",
      import.meta.url
    ).href;
    const PlayerClass =
      renderer === "Canvas" ? RuntimePlayer : WebGLRuntimePlayer;
    const InputClass =
      renderer === "Canvas" ? StateMachineInput : WebGLStateMachineInput;
    const play = vi.spyOn(PlayerClass.prototype, "play");
    const fire = vi.spyOn(InputClass.prototype, "fire");
    const configure = (amount?: number, artboard = "CircleOuter") => (
      <Rive
        src={src}
        renderer={renderer}
        artboard={artboard}
        style={{ width: 200, height: 200 }}
        stateMachineInputs={
          amount === undefined
            ? {}
            : {
                CircleOuterState: true,
                CircleOuterTrigger: amount >= 50,
                CircleOuterNumber: amount,
              }
        }
      />
    );
    try {
      const view = render(configure(25));
      const currentPlayer = () =>
        play.mock.contexts.at(-1) as
          | RuntimePlayer
          | WebGLRuntimePlayer
          | undefined;
      const inputValues = () =>
        currentPlayer()
          ?.stateMachineInputs("CircleStateMachine")
          ?.map(({ value }) => value);
      await waitFor(() => expect(inputValues()).toEqual([25, undefined, true]));
      expect(fire).not.toHaveBeenCalled();
      view.rerender(configure(75));
      await waitFor(() => expect(inputValues()?.[0]).toBe(75));
      expect(fire).toHaveBeenCalledTimes(1);
      view.rerender(configure());
      await waitFor(() => expect(inputValues()).toEqual([0, undefined, false]));
      view.rerender(configure(75));
      await waitFor(() => expect(inputValues()?.[0]).toBe(75));
      const previous = currentPlayer();
      view.rerender(configure(75, "MainArtboard"));
      await waitFor(() => expect(currentPlayer()).not.toBe(previous));
      expect(
        currentPlayer()
          ?.stateMachineInputs("MainStateMachine")
          ?.map(({ name }) => name)
      ).toEqual(["MainBool"]);
    } finally {
      play.mockRestore();
      fire.mockRestore();
    }
  }
);
