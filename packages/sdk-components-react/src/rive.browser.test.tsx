import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { selectorIdAttribute } from "@webstudio-is/react-sdk";
import {
  ReactSdkContext,
  defaultReactSdkContext,
} from "@webstudio-is/react-sdk/runtime";
import { atom } from "nanostores";
import { Rive as RuntimePlayer } from "@rive-app/canvas";
import { AnimationGroupContext } from "./player-progress";
import { Rive } from "./rive";

const source = new URL(
  "./fixtures/rive/data_binding_test_2.riv",
  import.meta.url
).href;
const legacy = new URL(
  "./fixtures/rive/multiple_state_machines.riv",
  import.meta.url
).href;
const hosted = new URL("./fixtures/rive/hosted_font_file.riv", import.meta.url)
  .href;
const hostedFont = new URL(
  "../../../fixtures/webstudio-features/public/assets/cabinsketch-bold_TLCbytfxf8ENHwZ6ze3Jj.ttf",
  import.meta.url
).href;

afterEach(cleanup);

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
  const configure = (src: string) => (
    <AnimationGroupContext.Provider value={group}>
      <Rive
        src={src}
        group="nearest"
        timeline
        artboard="artboard-1"
        number="num"
        startValue={20}
        endValue={80}
      />
    </AnimationGroupContext.Provider>
  );
  try {
    const view = render(configure(source));
    const currentPlayer = () => {
      const instance = play.mock.contexts.at(-1);
      return instance instanceof RuntimePlayer ? instance : undefined;
    };
    const currentValue = () =>
      currentPlayer()?.viewModelInstance?.number("num")?.value;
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
