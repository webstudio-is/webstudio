import { projectObjectProps } from "@webstudio-is/sdk/runtime";
import { meta } from "./rive.ws";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { selectorIdAttribute } from "@webstudio-is/react-sdk";
import {
  ReactSdkContext,
  defaultReactSdkContext,
} from "@webstudio-is/react-sdk/runtime";
import { atom } from "nanostores";
import { Rive as RuntimePlayer, StateMachineInput } from "@rive-app/canvas";
import {
  Rive as WebGLRuntimePlayer,
  StateMachineInput as WebGLStateMachineInput,
} from "@rive-app/webgl2";
import { AnimationGroupContext } from "../player-progress";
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
        number="wrong-pad-type"
      />
    </ReactSdkContext.Provider>
  );
  const view = render(configure(source));
  await waitFor(() =>
    expect(setPropOptions).toHaveBeenLastCalledWith(
      "player",
      expect.objectContaining({
        number: { options: ["wrong-pad-type"], value: "wrong-pad-type" },
      })
    )
  );
  view.rerender(configure(legacy));
  await view.findByText(
    "The selected artboard, state machine, or number is unavailable in this file."
  );
  expect(view.queryByRole("button")).toBeNull();
  view.unmount();
  expect(setPropOptions).toHaveBeenLastCalledWith("player", undefined);
});

test("resumes a connected number at the current position and releases replaced players", async () => {
  const progress = atom<number | undefined>(0.5);
  const group = {
    connect: () => ({ $progress: progress, $visible: atom(true) }),
  };
  const play = vi.spyOn(RuntimePlayer.prototype, "play");
  const configure = (src: string, range = true, number = "num") => (
    <AnimationGroupContext.Provider value={group}>
      <Rive
        src={src}
        group="nearest"
        timeline
        artboard="artboard-1"
        number={number}
        startValue={20}
        endValue={range ? 80 : undefined}
      />
    </AnimationGroupContext.Provider>
  );
  try {
    const view = render(configure(source, false));
    const currentPlayer = () => {
      const instance = play.mock.contexts.at(-1);
      return instance instanceof RuntimePlayer ? instance : undefined;
    };
    const currentValue = () =>
      currentPlayer()?.viewModelInstance?.number("num")?.value;
    await waitFor(() => expect(currentValue()).toBeTypeOf("number"));
    const authored = currentValue();
    view.rerender(configure(source));
    await waitFor(() => expect(currentValue()).toBe(50));
    view.rerender(configure(source, true, "map-range-num"));
    await waitFor(() =>
      expect(
        currentPlayer()?.viewModelInstance?.number("map-range-num")?.value
      ).toBe(50)
    );
    view.rerender(configure(source, false));
    await waitFor(() => expect(currentValue()).toBe(authored));
    expect(currentPlayer()?.isPlaying).toBe(true);
    view.rerender(configure(source));
    await waitFor(() => expect(currentValue()).toBe(50));
    fireEvent.click(await view.findByRole("button", { name: "Pause" }));
    await view.findByRole("button", { name: "Play" });
    progress.set(1);
    expect(currentValue()).toBe(50);
    fireEvent.click(view.getByRole("button", { name: "Play" }));
    await waitFor(() => expect(currentValue()).toBe(80));
    progress.set(0.25);
    await waitFor(() => expect(currentValue()).toBe(35));
    const original = currentPlayer();
    view.rerender(configure(source + "?replacement"));
    await waitFor(() => expect(currentPlayer()).not.toBe(original));
    expect(currentValue()).toBe(35);
    expect(progress.lc).toBe(1);
    progress.set(undefined);
    await waitFor(() => expect(currentPlayer()?.isPlaying).toBe(false));
    view.unmount();
    expect(progress.lc).toBe(0);
  } finally {
    play.mockRestore();
  }
});

test.each(["Canvas", "WebGL2"] as const)(
  "drives two Rive numbers from separate animation entries with %s",
  async (renderer) => {
    const first = atom<number | undefined>(0.25);
    const second = atom<number | undefined>(0.75);
    const group = {
      connect: (_element: Element, name?: string) => ({
        $progress: name === "first" ? first : second,
        $visible: atom(true),
      }),
    };
    const PlayerClass =
      renderer === "Canvas" ? RuntimePlayer : WebGLRuntimePlayer;
    const play = vi.spyOn(PlayerClass.prototype, "play");
    try {
      const view = render(
        <AnimationGroupContext.Provider value={group}>
          <Rive
            src={source}
            renderer={renderer}
            artboard="artboard-1"
            {...Object.fromEntries(
              projectObjectProps({
                metas: meta.props,
                values: new Map<string, unknown>([
                  ["modelProperties-a-path", ["num"]],
                  ["modelProperties-a-group", "nearest"],
                  ["modelProperties-a-animation", "first"],
                  ["modelProperties-a-start", 0],
                  ["modelProperties-a-end", 100],
                  ["modelProperties-b-path", ["map-range-num"]],
                  ["modelProperties-b-group", "nearest"],
                  ["modelProperties-b-animation", "second"],
                  ["modelProperties-b-start", 0],
                  ["modelProperties-b-end", 100],
                ]),
                render: Object.fromEntries,
              })
            )}
          />
        </AnimationGroupContext.Provider>
      );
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
      fireEvent.click(await view.findByRole("button", { name: "Pause" }));
      await view.findByRole("button", { name: "Play" });
      first.set(1);
      second.set(0);
      expect(values()).toEqual([25, 75]);
      fireEvent.click(view.getByRole("button", { name: "Play" }));
      await waitFor(() => expect(values()).toEqual([100, 0]));
      first.set(undefined);
      second.set(undefined);
      expect(
        (play.mock.contexts.at(-1) as { isPlaying: boolean }).isPlaying
      ).toBe(true);
      view.unmount();
      expect(first.lc).toBe(0);
      expect(second.lc).toBe(0);
    } finally {
      play.mockRestore();
    }
  }
);

test("drives Rive numbers from different ancestor groups", async () => {
  const outer = atom<number | undefined>(0.2);
  const inner = atom<number | undefined>(0.8);
  const group = {
    instanceId: "inner",
    connect: () => ({ $progress: inner, $visible: atom(true) }),
    parent: {
      instanceId: "outer",
      connect: () => ({ $progress: outer, $visible: atom(true) }),
    },
  };
  const play = vi.spyOn(RuntimePlayer.prototype, "play");
  try {
    const view = render(
      <AnimationGroupContext.Provider value={group}>
        <Rive
          src={source}
          artboard="artboard-1"
          modelProperties-a-path={["num"]}
          modelProperties-a-group="nearest"
          modelProperties-a-animation="first"
          modelProperties-a-start={0}
          modelProperties-a-end={100}
          modelProperties-b-path={["map-range-num"]}
          autoplay={false}
          modelProperties-b-group="outer"
          modelProperties-b-animation="second"
          modelProperties-b-start={0}
          modelProperties-b-end={100}
        />
      </AnimationGroupContext.Provider>
    );
    const values = () => {
      const instance = play.mock.contexts.at(-1);
      if (!(instance instanceof RuntimePlayer)) {
        return;
      }
      return [
        instance.viewModelInstance?.number("num")?.value,
        instance.viewModelInstance?.number("map-range-num")?.value,
      ];
    };
    await waitFor(() => expect(values()).toEqual([80, 20]));
    inner.set(0);
    outer.set(1);
    await waitFor(() => expect(values()).toEqual([0, 100]));
    view.unmount();
    expect(outer.lc).toBe(0);
    expect(inner.lc).toBe(0);
  } finally {
    play.mockRestore();
  }
});

test("updates nested text, enum and color properties without restarting the player", async () => {
  const play = vi.spyOn(RuntimePlayer.prototype, "play");
  const src = new URL(
    "../fixtures/rive/library_view_model_test.riv",
    import.meta.url
  ).href;
  const configure = (text: string, value = "#ff00ff") => (
    <Rive
      src={src}
      artboard="host_artboard"
      modelProperties={{ vm2inhost: { vm1invm2: { eventstring: text } } }}
      modelProperties-b-path={["vm2inhost", "vm1invm2", "place"]}
      modelProperties-b-object="unrelated"
      modelProperties-b-value="uk"
      modelProperties-d-path={["vm2inhost", "vm1invm2", "place"]}
      modelProperties-d-value="usa"
      modelProperties-c-path={["vm2inhost", "vm1invm2", "color"]}
      modelProperties-c-value={value}
    />
  );
  try {
    const view = render(configure("one"));
    expect(
      view.container.querySelector("[modelProperties-b-object]")
    ).toBeNull();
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

test("plays while any timeline is active and restores authored values when rows are removed", async () => {
  const primary = atom<number | undefined>(undefined);
  const secondary = atom<number | undefined>(0.5);
  const group = {
    connect: (_: Element, name?: string) => ({
      $progress: name === "primary" ? primary : secondary,
      $visible: atom(true),
    }),
  };
  const play = vi.spyOn(RuntimePlayer.prototype, "play");
  const src = new URL(
    "../fixtures/rive/library_view_model_test.riv",
    import.meta.url
  ).href;
  const configure = (active: boolean) => (
    <AnimationGroupContext.Provider value={group}>
      <Rive
        src={src}
        artboard="host_artboard"
        group="nearest"
        animation="primary"
        timeline
        modelProperties-a-path={
          active ? ["vm2inhost", "vm1invm2", "color"] : undefined
        }
        modelProperties-a-group="nearest"
        modelProperties-a-start="#ff000000"
        modelProperties-a-end="#0000ff"
        modelProperties-b-path={
          active ? ["vm2inhost", "vm1invm2", "eventstring"] : undefined
        }
        modelProperties-b-value="sample"
      />
    </AnimationGroupContext.Provider>
  );
  try {
    const view = render(configure(true));
    await waitFor(() => expect(play).toHaveBeenCalled());
    const player = play.mock.contexts.at(-1) as RuntimePlayer;
    const model = player.viewModelInstance!;
    const color = model.color("vm2inhost/vm1invm2/color")!;
    expect(color.value >>> 0).toBe(0x80800080);
    primary.set(0.25);
    secondary.set(undefined);
    expect(player.isPlaying).toBe(true);
    primary.set(undefined);
    expect(player.isPlaying).toBe(false);
    secondary.set(1);
    expect(player.isPlaying).toBe(true);
    expect(color.value >>> 0).toBe(0xff0000ff);
    view.rerender(configure(false));
    await waitFor(() =>
      expect(model.string("vm2inhost/vm1invm2/eventstring")?.value).toBe(
        "hello"
      )
    );
    expect(secondary.lc).toBe(0);
  } finally {
    play.mockRestore();
  }
});

test("switches the rendered artboard and restores it on reverse and removal", async () => {
  const src = new URL("../fixtures/rive/artboard_db_test.riv", import.meta.url)
    .href;
  const progress = atom<number | undefined>(0);
  const group = {
    connect: () => ({ $progress: progress, $visible: atom(true) }),
  };
  const configure = (connected: boolean) => (
    <AnimationGroupContext.Provider value={group}>
      <Rive
        src={src}
        style={{ width: 300, height: 300 }}
        artboard="Main"
        modelProperties-a-path={connected ? ["artboard_1"] : undefined}
        modelProperties-a-group="nearest"
        modelProperties-a-start={0.5}
        modelProperties-a-value="ArtboardBlue"
        modelProperties-a-end="ArtboardRed"
        modelProperties-b-path={["artboard_2"]}
        modelProperties-b-value="ArtboardGreen"
      />
    </AnimationGroupContext.Provider>
  );
  const view = render(configure(true));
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
  progress.set(0.5);
  await waitFor(() => expect(renderedColor()).toBe("red"));
  progress.set(0.25);
  await waitFor(() => expect(renderedColor()).toBe("blue"));
  progress.set(1);
  await waitFor(() => expect(renderedColor()).toBe("red"));
  view.rerender(configure(false));
  await waitFor(() => expect(renderedColor()).toBe("blue"));
  expect(progress.lc).toBe(0);
});

test.each(["Canvas", "WebGL2"] as const)(
  "updates legacy inputs and releases replaced %s players",
  async (renderer) => {
    const src = new URL(
      "../fixtures/rive/runtime_nested_inputs.riv",
      import.meta.url
    ).href;
    const progress = atom<number | undefined>(0.25);
    const group = {
      connect: () => ({ $progress: progress, $visible: atom(true) }),
    };
    const PlayerClass =
      renderer === "Canvas" ? RuntimePlayer : WebGLRuntimePlayer;
    const InputClass =
      renderer === "Canvas" ? StateMachineInput : WebGLStateMachineInput;
    const play = vi.spyOn(PlayerClass.prototype, "play");
    const fire = vi.spyOn(InputClass.prototype, "fire");
    const configure = (connected = true, artboard = "CircleOuter") => (
      <AnimationGroupContext.Provider value={group}>
        <Rive
          src={src}
          renderer={renderer}
          artboard={artboard}
          style={{ width: 200, height: 200 }}
          {...Object.fromEntries(
            projectObjectProps({
              metas: meta.props,
              values: new Map<string, unknown>(
                connected
                  ? [
                      ["stateMachineInputs-b-path", ["CircleOuterState"]],
                      ["stateMachineInputs-b-value", true],
                      ["stateMachineInputs-c-path", ["CircleOuterTrigger"]],
                      ["stateMachineInputs-c-group", "nearest"],
                      ["stateMachineInputs-c-start", 0.5],
                      ["stateMachineInputs-a-path", ["CircleOuterNumber"]],
                      ["stateMachineInputs-a-group", "nearest"],
                      ["stateMachineInputs-a-start", 0],
                      ["stateMachineInputs-a-end", 100],
                    ]
                  : []
              ),
              render: Object.fromEntries,
            })
          )}
        />
      </AnimationGroupContext.Provider>
    );
    try {
      const view = render(configure());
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
      expect(
        view.container.querySelector("[stateMachineInputs-a-path]")
      ).toBeNull();
      expect(fire).not.toHaveBeenCalled();
      progress.set(0.75);
      await waitFor(() => expect(inputValues()?.[0]).toBe(75));
      expect(fire).toHaveBeenCalledTimes(1);
      view.rerender(configure(false));
      await waitFor(() => expect(inputValues()).toEqual([0, undefined, false]));
      expect(progress.lc).toBe(0);
      view.rerender(configure());
      await waitFor(() => expect(inputValues()?.[0]).toBe(75));
      const previous = currentPlayer();
      view.rerender(configure(true, "MainArtboard"));
      await waitFor(() => expect(currentPlayer()).not.toBe(previous));
      expect(
        currentPlayer()
          ?.stateMachineInputs("MainStateMachine")
          ?.map(({ name }) => name)
      ).toEqual(["MainBool"]);
      expect(progress.lc).toBe(0);
      view.unmount();
      expect(progress.lc).toBe(0);
    } finally {
      play.mockRestore();
      fire.mockRestore();
    }
  }
);
