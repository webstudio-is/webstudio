import { cleanup, render, waitFor } from "@testing-library/react";
import { atom } from "nanostores";
import { strToU8, zipSync } from "fflate";
import { afterEach, expect, test, vi } from "vitest";
import { selectorIdAttribute } from "@webstudio-is/react-sdk";
import {
  defaultReactSdkContext,
  ReactSdkContext,
} from "@webstudio-is/react-sdk/runtime";
import bouncyBall from "../fixtures/lottie/bouncy-ball.json?raw";
import ellipse from "../fixtures/lottie/ellipse.json?raw";
import fill from "../fixtures/lottie/fill.json?raw";
import layerOrder from "../fixtures/lottie/layer-order.json?raw";
import circle from "../fixtures/lottie/precomp-circle.json?raw";
import star from "../fixtures/lottie/precomp-star-comp.json?raw";
import outline from "../fixtures/lottie/star.json?raw";
import { Lottie } from "./lottie";
import { Video } from "../video";
import { AnimationGroupContext } from "../player-progress";

const solid = (color: string, start: number, end: number) => ({
  ty: 1,
  ind: start + 1,
  sw: 32,
  sh: 32,
  sc: color,
  ip: start,
  op: end,
  st: 0,
  ks: {
    o: { a: 0, k: 100 },
    r: { a: 0, k: 0 },
    p: { a: 0, k: [0, 0] },
    a: { a: 0, k: [0, 0] },
    s: { a: 0, k: [100, 100] },
  },
});
const animation = (first: string, last: string) =>
  JSON.stringify({
    v: "5.7.4",
    fr: 30,
    ip: 0,
    op: 30,
    w: 32,
    h: 32,
    assets: [],
    layers: [solid(first, 0, 15), solid(last, 15, 30)],
  });
const red = [255, 0, 0, 255];
const blue = [0, 0, 255, 255];
const json = animation("#ff0000", "#0000ff");
const archive = (first = json, second = animation("#0000ff", "#ff0000")) =>
  zipSync({
    "manifest.json": strToU8(
      JSON.stringify({
        version: "2",
        animations: [{ id: "one" }, { id: "two" }],
      })
    ),
    "a/one.json": strToU8(first),
    "a/two.json": strToU8(second),
  });
const urls: string[] = [];
const source = (data: string | Uint8Array) => {
  const blob = new Blob([
    typeof data === "string" ? data : new Uint8Array(data),
  ]);
  const url = URL.createObjectURL(blob);
  urls.push(url);
  return url;
};
const pixel = (index = 0, x = 0.5, y = 0.5) => {
  const canvas = document.querySelectorAll("canvas")[index];
  return Array.from(
    canvas
      .getContext("2d")!
      .getImageData(canvas.width * x, canvas.height * y, 1, 1).data
  );
};

afterEach(() => {
  cleanup();
  for (const url of urls.splice(0)) {
    URL.revokeObjectURL(url);
  }
  vi.restoreAllMocks();
});

test("reports the Auto player choice for the selected animation and clears it when Auto is disabled", async () => {
  const setPropOptions = vi.fn();
  const props = { [selectorIdAttribute]: "item" };
  const compatible = source(json);
  const incompatibleData = JSON.parse(json);
  incompatibleData.layers[0].ddd = 1;
  const incompatible = source(JSON.stringify(incompatibleData));
  const renderPlayer = (src: string, player: "Auto" | "Full") => (
    <ReactSdkContext.Provider
      value={{ ...defaultReactSdkContext, renderer: "canvas", setPropOptions }}
    >
      <Lottie {...props} src={src} player={player} />
    </ReactSdkContext.Provider>
  );
  const { rerender } = render(renderPlayer(compatible, "Auto"));
  await waitFor(() =>
    expect(setPropOptions).toHaveBeenLastCalledWith("item", {
      player: { options: [], description: "Selected: Lightweight." },
    })
  );
  rerender(renderPlayer(incompatible, "Auto"));
  await waitFor(() =>
    expect(setPropOptions).toHaveBeenLastCalledWith("item", {
      inputs: { options: [], properties: {} },
      slots: { options: [], properties: {} },
      player: {
        options: [],
        description:
          "Selected: Full. This animation contains settings that haven’t been verified with Lightweight. 3D settings.",
      },
    })
  );
  rerender(renderPlayer(incompatible, "Full"));
  await waitFor(() =>
    expect(setPropOptions).toHaveBeenLastCalledWith("item", {
      inputs: { options: [], properties: {} },
      slots: { options: [], properties: {} },
    })
  );
});

test("keeps animation choices alongside the Auto player hint", async () => {
  const setPropOptions = vi.fn();
  const props = { [selectorIdAttribute]: "item" };
  render(
    <ReactSdkContext.Provider
      value={{ ...defaultReactSdkContext, renderer: "canvas", setPropOptions }}
    >
      <Lottie {...props} src={source(archive())} player="Auto" />
    </ReactSdkContext.Provider>
  );
  await waitFor(() =>
    expect(setPropOptions).toHaveBeenLastCalledWith("item", {
      animationId: { options: ["one", "two"], value: "one" },
      player: { options: [], description: "Selected: Lightweight." },
    })
  );
});

test("keeps the player loaded when switching between canvas and preview", async () => {
  const src = source(json);
  const fetchSpy = vi.spyOn(window, "fetch");
  const renderPlayer = (renderer: "canvas" | "preview") => (
    <ReactSdkContext.Provider value={{ ...defaultReactSdkContext, renderer }}>
      <Lottie src={src} player="Auto" autoplay={false} />
    </ReactSdkContext.Provider>
  );
  const { rerender } = render(renderPlayer("canvas"));
  await waitFor(() => expect(pixel()).toEqual(red));
  rerender(renderPlayer("preview"));
  await waitFor(() => expect(pixel()).toEqual(red));
  expect(fetchSpy.mock.calls.filter(([input]) => input === src)).toHaveLength(
    1
  );
});

test("shows the Auto explanation after returning from preview", async () => {
  const data = JSON.parse(json);
  data.layers[0].ddd = 1;
  const src = source(JSON.stringify(data));
  const setPropOptions = vi.fn();
  const fetchSpy = vi.spyOn(window, "fetch");
  const props = { [selectorIdAttribute]: "item" };
  const renderPlayer = (renderer: "canvas" | "preview") => (
    <ReactSdkContext.Provider
      value={{
        ...defaultReactSdkContext,
        renderer,
        setPropOptions: renderer === "canvas" ? setPropOptions : undefined,
      }}
    >
      <Lottie {...props} src={src} player="Auto" autoplay={false} />
    </ReactSdkContext.Provider>
  );
  const { rerender } = render(renderPlayer("preview"));
  await waitFor(() => expect(pixel()).toEqual(red));
  rerender(renderPlayer("canvas"));
  await waitFor(() =>
    expect(setPropOptions).toHaveBeenLastCalledWith("item", {
      inputs: { options: [], properties: {} },
      slots: { options: [], properties: {} },
      player: {
        options: [],
        description:
          "Selected: Full. This animation contains settings that haven’t been verified with Lightweight. 3D settings.",
      },
    })
  );
  expect(fetchSpy.mock.calls.filter(([input]) => input === src)).toHaveLength(
    1
  );
});

test("uses the latest frame range while loading and previews reverse playback from its end", async () => {
  const src = source(json);
  const { rerender } = render(<Lottie src={src} />);
  rerender(<Lottie src={src} autoplay={false} startFrame={16} />);
  await waitFor(() => expect(pixel()).toEqual(blue));
  rerender(<Lottie src={src} autoplay={false} endFrame={10} />);
  await waitFor(() => expect(pixel()).toEqual(red));
  rerender(<Lottie src={src} autoplay={false} direction="reverse" />);
  await waitFor(() => expect(pixel()).toEqual(blue));
});

test.each(["Full", "Lightweight"] as const)(
  "%s renders a bound progress value and updates without reloading",
  async (player) => {
    const src = source(json);
    const fetchSpy = vi.spyOn(window, "fetch");
    const { rerender } = render(
      <Lottie player={player} src={src} progress={0} autoplay={false} />
    );
    await waitFor(() => expect(pixel()).toEqual(red));
    rerender(
      <Lottie player={player} src={src} progress={1} autoplay={false} />
    );
    await waitFor(() => expect(pixel()).toEqual(blue));
    rerender(<Lottie player={player} src={src} progress={1} autoplay />);
    expect(pixel()).toEqual(blue);
    rerender(
      <Lottie player={player} src={src} progress={undefined} autoplay />
    );
    expect(pixel()).toEqual(blue);
    expect(fetchSpy.mock.calls.filter(([input]) => input === src)).toHaveLength(
      1
    );
  }
);

test.each(["Full", "Lightweight"] as const)(
  "%s plays and pauses when play state changes",
  async (player) => {
    const src = source(json);
    const { rerender } = render(
      <Lottie player={player} src={src} playState="paused" autoplay={false} />
    );
    await waitFor(() => expect(pixel()).toEqual(red));
    rerender(
      <Lottie
        player={player}
        src={src}
        playState="running"
        autoplay={false}
        loop={false}
        speed={2}
      />
    );
    await waitFor(() => expect(pixel()).toEqual(blue));
    rerender(
      <Lottie player={player} src={src} playState="paused" autoplay={false} />
    );
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(pixel()).toEqual(blue);
  }
);

test.each(["Full", "Lightweight"] as const)(
  "%s keeps playing when direction changes with a running play state",
  async (player) => {
    const props = {
      player,
      src: source(json),
      playState: "running",
      loop: false,
      speed: 2,
    } as const;
    const { rerender } = render(<Lottie {...props} />);
    await waitFor(() => expect(pixel()).toEqual(blue));
    rerender(<Lottie {...props} direction="reverse" />);
    await waitFor(() => expect(pixel()).toEqual(red));
  }
);

test("plays by default and lets a faster looping player pass a stopped one", async () => {
  const src = source(json);
  render(
    <>
      <Lottie src={src} loop={false} speed={2} />
      <Lottie src={src} speed={2} />
      <Lottie src={src} />
    </>
  );
  // The slower player marks the second half of a cycle without a fixed delay.
  await waitFor(() =>
    expect([pixel(0), pixel(1), pixel(2)]).toEqual([blue, blue, red])
  );
  await waitFor(() => expect([pixel(1), pixel(2)]).toEqual([red, blue]));
  expect(pixel(0)).toEqual(blue);
});

test("fits the whole animation by default and resizes it when fit changes", async () => {
  const props = {
    src: source(json),
    autoplay: false,
    style: { width: 200, height: 100 },
  };
  const { rerender } = render(<Lottie {...props} />);
  await waitFor(() => expect(pixel()).toEqual(red));
  expect(pixel(0, 0.1)[3]).toBe(0);
  rerender(<Lottie {...props} fit="cover" />);
  await waitFor(() => expect(pixel(0, 0.1)).toEqual(red));
});

test("cancels a pending source request when the player is removed", async () => {
  const src = source(json);
  const originalFetch = window.fetch;
  let signal: AbortSignal | undefined;
  vi.spyOn(window, "fetch").mockImplementation((input, init) => {
    if (input !== src) {
      return originalFetch(input, init);
    }
    signal = init?.signal ?? undefined;
    return new Promise((_resolve, reject) =>
      signal?.addEventListener("abort", () => reject(signal?.reason))
    );
  });
  const { unmount } = render(<Lottie src={src} />);
  await waitFor(() => expect(signal?.aborted).toBe(false));
  unmount();
  expect(signal?.aborted).toBe(true);
});

test("loads the default archive animation, switches IDs, and falls back on a stale selection", async () => {
  const src = source(archive());
  const { rerender } = render(<Lottie src={src} autoplay={false} />);
  await waitFor(() => expect(pixel()).toEqual(red));
  rerender(<Lottie src={src} animationId="two" autoplay={false} />);
  await waitFor(() => expect(pixel()).toEqual(blue));
  rerender(<Lottie src={src} animationId="missing" autoplay={false} />);
  await waitFor(() => expect(pixel()).toEqual(red));
});

test("the lightweight player seeks, changes fit, and switches archive animations", async () => {
  const src = source(archive());
  const { rerender } = render(
    <Lottie
      player="Lightweight"
      src={src}
      autoplay={false}
      style={{ width: 200, height: 100 }}
    />
  );
  await waitFor(() => expect(pixel()).toEqual(red));
  expect(pixel(0, 0.1)[3]).toBe(0);
  rerender(
    <Lottie
      player="Lightweight"
      src={src}
      autoplay={false}
      fit="cover"
      style={{ width: 200, height: 100 }}
    />
  );
  await waitFor(() => expect(pixel(0, 0.1)).toEqual(red));
  rerender(
    <Lottie
      player="Lightweight"
      src={src}
      autoplay={false}
      fit="fit-height"
      style={{ width: 200, height: 100 }}
    />
  );
  await waitFor(() => expect(pixel(0, 0.1)[3]).toBe(0));
  rerender(
    <Lottie
      player="Lightweight"
      src={src}
      autoplay={false}
      fit="fit-width"
      style={{ width: 200, height: 100 }}
    />
  );
  await waitFor(() => expect(pixel(0, 0.1)).toEqual(red));
  rerender(
    <Lottie
      player="Lightweight"
      src={src}
      autoplay={false}
      fit="none"
      style={{ width: 200, height: 100 }}
    />
  );
  await waitFor(() => expect(document.querySelector("canvas")?.width).toBe(32));
  expect(getComputedStyle(document.querySelector("canvas")!).objectFit).toBe(
    "none"
  );
  rerender(
    <Lottie player="Lightweight" src={src} autoplay={false} animationId="two" />
  );
  await waitFor(() => expect(pixel()).toEqual(blue));
  rerender(
    <Lottie
      player="Lightweight"
      src={src}
      autoplay={false}
      animationId="missing"
    />
  );
  await waitFor(() => expect(pixel()).toEqual(red));
});

test("the lightweight player follows Animation Group progress and releases its subscription", async () => {
  const progress = atom<number | undefined>(0.1);
  const src = source(json);
  const { unmount } = render(
    <AnimationGroupContext.Provider
      value={{ connect: () => ({ $progress: progress, $visible: atom(true) }) }}
    >
      <Lottie
        player="Lightweight"
        src={src}
        group="nearest"
        timeline
        startFrame={12}
        endFrame={20}
      />
    </AnimationGroupContext.Provider>
  );
  await waitFor(() => expect(pixel()).toEqual(red));
  progress.set(1);
  await waitFor(() => expect(pixel()).toEqual(blue));
  unmount();
  expect(progress.lc).toBe(0);
});

test.each([
  {
    player: "Full",
    version: "2",
    folder: "a",
    initial: { initial: { animation: "two" } },
  },
  {
    player: "Lightweight",
    version: "2",
    folder: "a",
    initial: { initial: { animation: "two" } },
  },
  {
    player: "Full",
    version: "1.0",
    folder: "animations",
    initial: { activeAnimationId: "two" },
  },
  {
    player: "Lightweight",
    version: "1.0",
    folder: "animations",
    initial: { activeAnimationId: "two" },
  },
] as const)(
  "$player matches the archive selection default in version $version",
  async ({ player, version, folder, initial }) => {
    const src = source(
      zipSync({
        "manifest.json": strToU8(
          JSON.stringify({
            version,
            ...initial,
            animations: [{ id: "one" }, { id: "two" }],
          })
        ),
        [`${folder}/one.json`]: strToU8(json),
        [`${folder}/two.json`]: strToU8(animation("#0000ff", "#ff0000")),
      })
    );
    render(<Lottie player={player} src={src} autoplay={false} />);
    await waitFor(() => expect(pixel()).toEqual(version === "2" ? blue : red));
  }
);

test.each(["Full", "Lightweight"] as const)(
  "%s falls back to the initial animation when the selected ID is missing",
  async (player) => {
    const src = source(
      zipSync({
        "manifest.json": strToU8(
          JSON.stringify({
            version: "2",
            initial: { animation: "two" },
            animations: [{ id: "one" }, { id: "two" }],
          })
        ),
        "a/one.json": strToU8(json),
        "a/two.json": strToU8(animation("#0000ff", "#ff0000")),
      })
    );
    render(
      <Lottie
        player={player}
        src={src}
        animationId="missing"
        autoplay={false}
      />
    );
    await waitFor(() => expect(pixel()).toEqual(blue));
  }
);

test("the lightweight player applies frame ranges and reverse playback", async () => {
  const src = source(json);
  const { rerender } = render(
    <Lottie player="Lightweight" src={src} autoplay={false} startFrame={16} />
  );
  await waitFor(() => expect(pixel()).toEqual(blue));
  rerender(
    <Lottie player="Lightweight" src={src} autoplay={false} endFrame={10} />
  );
  await waitFor(() => expect(pixel()).toEqual(red));
  rerender(
    <Lottie
      player="Lightweight"
      src={src}
      autoplay={false}
      direction="reverse"
    />
  );
  await waitFor(() => expect(pixel()).toEqual(blue));
});

// These exports are 512px square. With fit="none" Lightweight uses a native
// canvas while Full renders in the 640px wrapper.
const exported = {
  player: "Auto",
  autoplay: false,
  fit: "none",
  style: { width: 640, height: 640 },
} as const;
const canvasWidth = { Lightweight: 512, Full: 640 };
const clear = [0, 0, 0, 0];
const yellow = [255, 250, 72, 255];
const indigo = [50, 80, 176, 255];

test.each([
  ["ellipse stroke", "Lightweight", ellipse, yellow, clear],
  // Lightweight rounds the green channel down by one compared to Full.
  [
    "filled path",
    "Lightweight",
    fill,
    clear,
    [255, expect.closeTo(250, -1), 71, 255],
  ],
  ["overlapping layers", "Lightweight", layerOrder, indigo, [240, 29, 10, 255]],
  ["star outline", "Full", outline, [255, 250, 71, 255], clear],
] as const)(
  "Auto draws the exported %s with %s",
  async (_, player, data, left, middle) => {
    render(<Lottie {...exported} src={source(data)} />);
    await waitFor(() => {
      expect(document.querySelector("canvas")?.width).toBe(canvasWidth[player]);
      expect(pixel(0, 0.25)).toEqual(left);
      expect(pixel()).toEqual(middle);
    });
  }
);

test.each([
  ["bouncing ball", "Lightweight", bouncyBall, 0.5, [181, 48, 70, 255], 0],
  ["fading circle", "Lightweight", circle, 0.5, indigo, 85],
  [
    "nested star in an archive",
    "Full",
    archive(ellipse, star),
    0.3,
    yellow,
    0,
    "two",
  ],
] as const)(
  "Auto seeks the exported %s with %s",
  async (_, player, data, position, color, alpha, animationId?: string) => {
    const src = source(data);
    const view = (startFrame: number) => (
      <Lottie
        {...exported}
        src={src}
        animationId={animationId}
        startFrame={startFrame}
      />
    );
    const { rerender } = render(view(30));
    await waitFor(() => {
      expect(document.querySelector("canvas")?.width).toBe(canvasWidth[player]);
      expect(pixel(0, position, position)).toEqual(color);
    });
    rerender(view(50));
    await waitFor(() =>
      expect(pixel(0, position, position)[3]).toBeCloseTo(alpha, -1)
    );
  }
);

const center = { a: 0, k: [16, 16] };
const size = { a: 0, k: [28, 28] };
const tangents = [
  [0, 0],
  [0, 0],
  [0, 0],
  [0, 0],
];

test.each([
  { ty: "rc", s: size, p: center, r: { a: 0, k: 0 } },
  { ty: "el", s: size, p: center },
  {
    ty: "sh",
    ks: {
      a: 0,
      k: {
        c: true,
        v: [
          [2, 2],
          [30, 2],
          [30, 30],
          [2, 30],
        ],
        i: tangents,
        o: tangents,
      },
    },
  },
])("Auto animates a grouped $ty shape with Lightweight", async (shape) => {
  const ks = solid("#ff0000", 0, 30).ks;
  const opacity = {
    a: 1,
    k: [
      { t: 0, s: [100], i: { x: 0.75, y: 0.75 }, o: { x: 0.25, y: 0.25 } },
      { t: 20, s: [50], h: 1 },
    ],
  };
  const group = {
    ty: "gr",
    it: [
      shape,
      { ty: "fl", c: { a: 0, k: [1, 0, 0, 1] }, o: ks.o },
      { ty: "tr", ...ks, o: opacity },
    ],
  };
  const src = source(
    JSON.stringify({
      ...JSON.parse(json),
      layers: [{ ty: 4, ip: 0, op: 30, st: 0, ind: 1, ks, shapes: [group] }],
    })
  );
  const view = (startFrame: number) => (
    <Lottie
      player="Auto"
      src={src}
      fit="none"
      style={{ width: 96, height: 96 }}
      startFrame={startFrame}
      autoplay={false}
    />
  );
  const { rerender } = render(view(0));
  await waitFor(() => expect(document.querySelector("canvas")?.width).toBe(32));
  await waitFor(() => expect(pixel()).toEqual(red));
  rerender(view(10));
  await waitFor(() => expect(pixel()[3]).toBeCloseTo(191, -1));
  rerender(view(20));
  await waitFor(() => expect(pixel()[3]).toBeCloseTo(128, -1));
});

test("Auto draws a plain round stroke with Lightweight", async () => {
  const ks = solid("#ff0000", 0, 30).ks;
  const shapes = [
    { ty: "rc", s: { a: 0, k: [24, 24] }, p: center, r: { a: 0, k: 0 } },
    {
      ty: "st",
      c: { a: 0, k: [1, 0, 0, 1] },
      o: ks.o,
      w: { a: 0, k: 4 },
      lc: 2,
      lj: 2,
      ml: 0,
    },
  ];
  const src = source(
    JSON.stringify({
      ...JSON.parse(json),
      mn: "example",
      layers: [{ ty: 4, ip: 0, op: 30, st: 0, ind: 1, ks, shapes }],
    })
  );
  render(
    <Lottie
      player="Auto"
      src={src}
      fit="none"
      style={{ width: 96, height: 96 }}
      autoplay={false}
    />
  );
  await waitFor(() => expect(document.querySelector("canvas")?.width).toBe(32));
  await waitFor(() => expect(pixel(0, 0.125)).toEqual(red));
  expect(pixel()[3]).toBe(0);
});

test("Auto keeps the first visible frame of a zero-duration export", async () => {
  // Lightweight can display the poster even when Full renders a blank canvas.
  const data = { ...JSON.parse(json), op: 0 };
  render(
    <Lottie player="Auto" src={source(JSON.stringify(data))} autoplay={false} />
  );
  await waitFor(() => expect(pixel()).toEqual(red));
});

test.each([
  ["1.0", "animations", "toggle.json.dark", "toggle.json.dark.json"],
  ["2", "a", "toggle.json.dark", "toggle.json.dark.json"],
  ["1.0", "animations", "toggle", "toggle"],
  ["2", "a", "toggle", "toggle"],
  ["1.0", "animations", "toggle.dark", "toggle.json.dark", "toggle.dark.json"],
  ["2", "a", "toggle.dark", "toggle.dark.json", "toggle.json.dark"],
  ["2", "a", "toggle.dark", "toggle.json.dark"],
])(
  "Auto selects the version %s entry in %s for %s from %s",
  async (version, folder, id, entry, earlier?: string) => {
    const src = source(
      zipSync({
        "manifest.json": strToU8(
          JSON.stringify({ version, animations: [{ id: "unused" }, { id }] })
        ),
        [`${folder}/unused.json`]: strToU8("invalid"),
        ...(earlier && {
          [`${folder}/${earlier}`]: strToU8(animation("#0000ff", "#ff0000")),
        }),
        [`${folder}/${entry}`]: strToU8(json),
      })
    );
    render(
      <Lottie
        player="Auto"
        src={src}
        animationId={id}
        autoplay={false}
        fit="none"
        style={{ width: 96, height: 96 }}
      />
    );
    await waitFor(() => {
      expect(document.querySelector("canvas")?.width).toBe(32);
      expect(pixel()).toEqual(red);
    });
  }
);

test("Auto displays a solid layer without a start time", async () => {
  const data = JSON.parse(json);
  delete data.layers[0].st;
  render(
    <Lottie player="Auto" src={source(JSON.stringify(data))} autoplay={false} />
  );
  await waitFor(() => expect(pixel()).toEqual(red));
});

test("Auto inspects the active archive entry, keeps timeline control and honors overrides", async () => {
  const layer = solid("#ff0000", 0, 30);
  const data = {
    v: "5.7.4",
    fr: 30,
    ip: 0,
    op: 30,
    w: 32,
    h: 32,
    assets: [],
    layers: [layer],
  };
  const expression = {
    ...data,
    layers: [
      {
        ...layer,
        ks: { ...layer.ks, o: { a: 0, k: 100, x: "$bm_rt = time * 100;" } },
      },
    ],
  };
  const src = source(
    zipSync({
      "manifest.json": strToU8(
        JSON.stringify({
          version: "2",
          animations: [{ id: "basic" }, { id: "advanced" }],
          initial: { animation: "advanced" },
        })
      ),
      "a/basic.json": strToU8(JSON.stringify(data)),
      "a/advanced.json": strToU8(JSON.stringify(expression)),
    })
  );
  const requests = vi.spyOn(window, "fetch");
  const progress = atom<number | undefined>(0.5);
  const group = {
    connect: () => ({ $progress: progress, $visible: atom(true) }),
  };
  const view = (
    player?: "Auto" | "Full" | "Lightweight",
    animationId?: string,
    url = src
  ) => (
    <AnimationGroupContext.Provider value={group}>
      <Lottie
        player={player}
        src={url}
        animationId={animationId}
        group="nearest"
        timeline
        endFrame={20}
        fit="none"
        style={{ width: 96, height: 96 }}
      />
    </AnimationGroupContext.Provider>
  );
  const { rerender, unmount } = render(view("Auto", "basic"));
  await waitFor(() => expect(pixel()).toEqual(red));
  // Lightweight keeps a native-sized canvas for "none", Full draws into the wrapper.
  await waitFor(() => expect(document.querySelector("canvas")?.width).toBe(32));
  expect(requests.mock.calls.filter(([url]) => url === src)).toHaveLength(1);
  rerender(view("Auto", "missing"));
  await waitFor(() => expect(pixel()[3]).toBe(85));
  expect(requests.mock.calls.filter(([url]) => url === src)).toHaveLength(2);
  progress.set(1);
  await waitFor(() => expect(pixel()[3]).toBe(170));
  rerender(view("Auto", undefined, source(JSON.stringify(data))));
  await waitFor(() => expect(document.querySelector("canvas")?.width).toBe(32));
  await waitFor(() => expect(pixel()).toEqual(red));
  rerender(view("Lightweight"));
  await waitFor(() => expect(pixel()).toEqual(red));
  rerender(view());
  await waitFor(() => expect(pixel()[3]).toBe(170));
  unmount();
  expect(progress.lc).toBe(0);
});

test("the lightweight player does not execute embedded expressions", async () => {
  const layer = solid("#ff0000", 0, 30);
  const data = {
    v: "5.7.4",
    fr: 30,
    ip: 0,
    op: 30,
    w: 32,
    h: 32,
    assets: [],
    layers: [
      { ...layer, ks: { ...layer.ks, o: { k: 100, x: "var $bm_rt = 0;" } } },
    ],
  };
  render(
    <Lottie
      player="Lightweight"
      src={source(JSON.stringify(data))}
      autoplay={false}
    />
  );
  await waitFor(() => expect(pixel()).toEqual(red));
});

test("the lightweight player loops while a non-looping player stops", async () => {
  const src = source(json);
  render(
    <>
      <Lottie player="Lightweight" src={src} loop={false} speed={2} />
      <Lottie player="Lightweight" src={src} speed={2} />
      <Lottie player="Lightweight" src={src} />
    </>
  );
  await waitFor(() =>
    expect([pixel(0), pixel(1), pixel(2)]).toEqual([blue, blue, red])
  );
  await waitFor(() => expect([pixel(1), pixel(2)]).toEqual([red, blue]));
  expect(pixel(0)).toEqual(blue);
});

test.each([
  { version: "1.0", animationFolder: "animations", imageFolder: "images" },
  { version: "2", animationFolder: "a", imageFolder: "i" },
])(
  "the lightweight player renders a packaged image from a dotLottie $version archive",
  async ({ version, animationFolder, imageFolder }) => {
    const image = document.createElement("canvas");
    image.width = image.height = 32;
    const context = image.getContext("2d")!;
    context.fillStyle = "red";
    context.fillRect(0, 0, 32, 32);
    const binary = atob(image.toDataURL("image/png").split(",")[1]);
    const png = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const data = {
      v: "5.7.4",
      fr: 30,
      ip: 0,
      op: 30,
      w: 32,
      h: 32,
      assets: [{ id: "image_0", w: 32, h: 32, u: "", p: "red.png", e: 0 }],
      layers: [{ ...solid("#000000", 0, 30), ty: 2, refId: "image_0" }],
    };
    const src = source(
      zipSync({
        "manifest.json": strToU8(
          JSON.stringify({ version, animations: [{ id: "image" }] })
        ),
        [`${animationFolder}/image.json`]: strToU8(JSON.stringify(data)),
        [`${imageFolder}/red.png`]: png,
      })
    );
    render(<Lottie player="Lightweight" src={src} autoplay={false} />);
    await waitFor(() => expect(pixel()).toEqual(red));
  }
);

test("the lightweight player handles source failures and player changes", async () => {
  const view = (src: string, player: "Lightweight" | "Full") => (
    <ReactSdkContext.Provider
      value={{ ...defaultReactSdkContext, renderer: "canvas" }}
    >
      <Lottie player={player} src={src} autoplay={false} />
    </ReactSdkContext.Provider>
  );
  const { rerender, findByText } = render(
    view(source(archive().slice(0, 40)), "Lightweight")
  );
  await findByText("Could not load this Lottie animation.");
  const src = source(json);
  rerender(view(src, "Lightweight"));
  await waitFor(() => expect(pixel()).toEqual(red));
  rerender(view(source('{"w":32,"h":32}'), "Lightweight"));
  await findByText("Could not load this Lottie animation.");
  rerender(view(src, "Lightweight"));
  await waitFor(() => expect(pixel()).toEqual(red));
  rerender(view(source(animation("#0000ff", "#ff0000")), "Full"));
  await waitFor(() => expect(pixel()).toEqual(blue));
  rerender(view(src, "Lightweight"));
  await waitFor(() => expect(pixel()).toEqual(red));
});

test("the lightweight player cancels an in-flight source request on removal", async () => {
  const src = source(json);
  const originalFetch = window.fetch;
  let signal: AbortSignal | undefined;
  vi.spyOn(window, "fetch").mockImplementation((input, init) => {
    if (input !== src) {
      return originalFetch(input, init);
    }
    signal = init?.signal ?? undefined;
    return new Promise((_resolve, reject) =>
      signal?.addEventListener("abort", () => reject(signal?.reason))
    );
  });
  const { unmount } = render(<Lottie player="Lightweight" src={src} />);
  await waitFor(() => expect(signal?.aborted).toBe(false));
  unmount();
  expect(signal?.aborted).toBe(true);
});

test("shows source failures only in the Builder and recovers on replacement", async () => {
  const canvas = (src?: string) => (
    <ReactSdkContext.Provider
      value={{ ...defaultReactSdkContext, renderer: "canvas" }}
    >
      <Lottie src={src} autoplay={false} />
    </ReactSdkContext.Provider>
  );
  const { getByText, findByText, rerender, queryByText } = render(canvas());
  getByText("Choose a Lottie file in Settings.");
  rerender(canvas(source(archive().slice(0, 40))));
  await findByText("Could not load this Lottie animation.");
  rerender(canvas(source("invalid")));
  await findByText("Could not load this Lottie animation.");
  rerender(canvas(source(json)));
  await waitFor(() => expect(pixel()).toEqual(red));
  expect(queryByText("Could not load this Lottie animation.")).toBeNull();
  rerender(<Lottie />);
  expect(queryByText("Choose a Lottie file in Settings.")).toBeNull();
});

test.each(["Full", "Lightweight"] as const)(
  "%s exposes only the loaded archive's choices in the canvas and clears them on cleanup",
  async (player) => {
    const setPropOptions = vi.fn();
    const src = source(archive());
    const view = (src: string) => (
      <ReactSdkContext.Provider
        value={{
          ...defaultReactSdkContext,
          renderer: "canvas",
          setPropOptions,
        }}
      >
        <Lottie
          data-ws-selector="item,parent"
          player={player}
          src={src}
          animationId="two"
          autoplay={false}
        />
      </ReactSdkContext.Provider>
    );
    const { rerender, unmount } = render(view(src));
    await waitFor(() =>
      expect(setPropOptions).toHaveBeenCalledWith("item,parent", {
        animationId: { options: ["one", "two"], value: "two" },
        ...(player === "Full"
          ? {
              inputs: { options: [], properties: {} },
              slots: { options: [], properties: {} },
            }
          : {}),
      })
    );
    rerender(view(source(json)));
    await waitFor(() => expect(pixel()).toEqual(red));
    await waitFor(() =>
      expect(setPropOptions).toHaveBeenLastCalledWith(
        "item,parent",
        player === "Full"
          ? {
              inputs: { options: [], properties: {} },
              slots: { options: [], properties: {} },
            }
          : undefined
      )
    );
    rerender(view(src));
    await waitFor(() => expect(pixel()).toEqual(blue));
    unmount();
    expect(setPropOptions).toHaveBeenLastCalledWith("item,parent", undefined);
  }
);

test("labels meaningful animations and hides decorative playback from assistive technology", () => {
  const src = source(json);
  const { getByRole, queryByRole, rerender } = render(
    <Lottie src={src} alt="Growing seed" />
  );
  getByRole("img", { name: "Growing seed" });
  rerender(<Lottie src={src} alt="" />);
  expect(queryByRole("img")).toBeNull();
  expect(document.querySelector("canvas")?.getAttribute("aria-hidden")).toBe(
    "true"
  );
});

test("catches up after loading, scrubs the selected range and releases the old player", async () => {
  const $progress = atom<number | undefined>(0.5);
  const control = { group: "nearest", timeline: true };
  const group = { connect: () => ({ $progress, $visible: atom(true) }) };
  const src = source(json);
  const { rerender, unmount } = render(
    <Lottie {...control} src={src} startFrame={12} endFrame={20} />,
    {
      wrapper: ({ children }) => (
        <AnimationGroupContext.Provider value={group}>
          {children}
        </AnimationGroupContext.Provider>
      ),
    }
  );
  await waitFor(() => expect(pixel()).toEqual(blue));
  $progress.set(0.1);
  await waitFor(() => expect(pixel()).toEqual(red));
  rerender(<Lottie {...control} src={src} direction="reverse" />);
  await waitFor(() => expect(pixel()).toEqual(blue));
  rerender(<Lottie {...control} src={source(archive())} animationId="two" />);
  await waitFor(() => expect(pixel()).toEqual(blue));
  $progress.set(1);
  await waitFor(() => expect(pixel()).toEqual(red));
  expect($progress.lc).toBe(1);
  unmount();
  expect($progress.lc).toBe(0);
});

test("one Group scrubs Video while Lottie plays normally during its active range with autoplay off", async () => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, "readyState", "get").mockReturnValue(1);
  vi.spyOn(HTMLMediaElement.prototype, "duration", "get").mockReturnValue(10);
  const $progress = atom<number | undefined>(undefined);
  const $visible = atom(true);
  const { container, unmount } = render(
    <>
      <Video group="nearest" timeline />
      <Lottie
        src={source(json)}
        group="nearest"
        autoplay={false}
        loop={false}
      />
    </>,
    {
      wrapper: ({ children }) => (
        <AnimationGroupContext.Provider
          value={{ connect: () => ({ $progress, $visible }) }}
        >
          {children}
        </AnimationGroupContext.Provider>
      ),
    }
  );
  await waitFor(() => expect(pixel()).toEqual(red));
  const video = container.querySelector("video")!;
  $progress.set(0.2);
  await waitFor(() => expect(pixel()).toEqual(blue));
  expect(video.currentTime).toBe(2);
  $progress.set(0.8);
  expect(video.currentTime).toBe(8);
  $progress.set(undefined);
  $visible.set(false);
  await waitFor(() => expect(pixel()).toEqual(red));
  expect(video.currentTime).toBe(0);
  unmount();
  expect($progress.lc).toBe(0);
});

test("an empty Group leaves Lottie autonomous and resumes control when an entry returns", async () => {
  const src = source(json);
  const $progress = atom<number | undefined>(0.95);
  const view = (empty: boolean) => (
    <AnimationGroupContext.Provider
      value={{
        instanceId: "outer",
        empty,
        connect: () => ({ $progress, $visible: atom(true) }),
      }}
    >
      <Lottie
        group="outer"
        animation="removed"
        src={src}
        timeline
        autoplay={false}
      />
    </AnimationGroupContext.Provider>
  );
  const { rerender } = render(view(false));
  await waitFor(() => expect(pixel()).toEqual(blue));
  rerender(view(true));
  await waitFor(() => expect(pixel()).toEqual(red));
  expect($progress.lc).toBe(0);
  rerender(view(false));
  await waitFor(() => expect(pixel()).toEqual(blue));
  expect($progress.lc).toBe(1);
});

test("Auto lets Full read an archive whose entry has no usable name", async () => {
  const src = source(
    zipSync({
      "manifest.json": strToU8(
        JSON.stringify({ version: "2", animations: [{ id: "" }] })
      ),
      "a/.json": strToU8(json),
    })
  );
  const requests = vi.spyOn(window, "fetch");
  render(<Lottie player="Auto" src={src} autoplay={false} />);
  await waitFor(() => expect(pixel()).toEqual(red));
  expect(requests.mock.calls.filter(([url]) => url === src)).toHaveLength(1);
});

const interactiveArchive = (numeric = false) => {
  const state = (name: string, toState: string) => ({
    name,
    type: "PlaybackState",
    animation: "toggle",
    segment: name,
    autoplay: true,
    transitions: [
      {
        type: "Transition",
        toState,
        guards: [{ type: "Event", inputName: "toggle" }],
      },
    ],
  });
  return source(
    zipSync({
      "manifest.json": strToU8(
        JSON.stringify({
          version: "2",
          animations: [{ id: "toggle" }],
          stateMachines: [{ id: "switch" }],
        })
      ),
      "a/toggle.json": strToU8(
        JSON.stringify({
          ...JSON.parse(json),
          markers: [
            { cm: "red", tm: 0, dr: 10 },
            { cm: "blue", tm: 16, dr: 10 },
          ],
        })
      ),
      "s/switch.json": strToU8(
        JSON.stringify({
          initial: "red",
          states: [state("red", "blue"), state("blue", "red")],
          inputs: [
            { type: "Event", name: "toggle" },
            ...(numeric
              ? [{ type: "Numeric", name: "amount", value: 17 }]
              : []),
          ],
          interactions: [
            {
              type: "Click",
              actions: [
                { type: "Fire", inputName: "toggle" },
                {
                  type: "OpenUrl",
                  url: "https://example.com",
                  target: "_blank",
                },
              ],
            },
          ],
        })
      ),
    })
  );
};

test.each(["Auto", "Full"] as const)(
  "%s runs the selected machine with pointer and keyboard input without opening embedded links",
  async (player) => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const requests = vi.spyOn(window, "fetch");
    const src = interactiveArchive();
    const view = (stateMachine?: string) => (
      <Lottie
        player={player}
        src={src}
        alt="Switch"
        stateMachine={stateMachine}
      />
    );
    const { findByRole, getByRole, rerender, container } = render(
      view("switch")
    );
    const button = await findByRole("button", { name: "Switch" });
    await waitFor(() => expect(pixel()).toEqual(red));
    container.querySelector("canvas")!.click();
    await waitFor(() => expect(pixel()).toEqual(blue));
    button.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
    );
    await waitFor(() => expect(pixel()).toEqual(red));
    button.dispatchEvent(
      new KeyboardEvent("keydown", { key: " ", bubbles: true })
    );
    await waitFor(() => expect(pixel()).toEqual(blue));
    expect(open).not.toHaveBeenCalled();
    rerender(view());
    getByRole("img", { name: "Switch" });
    await waitFor(() => expect(pixel()).toEqual(red));
    await waitFor(() => expect(pixel()).toEqual(blue));
    expect(requests.mock.calls.filter(([url]) => url === src)).toHaveLength(
      player === "Auto" ? 2 : 1
    );
  }
);

test("keeps a selected machine inactive on the design canvas and yields to an Animation Group", async () => {
  const src = interactiveArchive();
  const $progress = atom<number | undefined>(1);
  const group = { connect: () => ({ $progress, $visible: atom(true) }) };
  const view = (renderer: "canvas" | "preview", connected = false) => (
    <ReactSdkContext.Provider value={{ ...defaultReactSdkContext, renderer }}>
      <AnimationGroupContext.Provider value={group}>
        <Lottie
          src={src}
          player="Auto"
          stateMachine="switch"
          alt="Switch"
          group={connected ? "nearest" : "none"}
          timeline
        />
      </AnimationGroupContext.Provider>
    </ReactSdkContext.Provider>
  );
  const { getByRole, rerender, findByRole } = render(view("canvas"));
  await waitFor(() => expect(pixel()).toEqual(red));
  getByRole("img");
  rerender(view("preview"));
  await findByRole("button");
  rerender(view("preview", true));
  getByRole("img");
  await waitFor(() => expect(pixel()).toEqual(blue));
  $progress.set(0);
  await waitFor(() => expect(pixel()).toEqual(red));
  rerender(view("preview"));
  await findByRole("button");
  expect($progress.lc).toBe(0);
});

test("discovers machine choices and applies a bound event only on its rising edge", async () => {
  const src = interactiveArchive();
  const setPropOptions = vi.fn();
  const view = (toggle: boolean, renderer: "canvas" | "preview") => (
    <ReactSdkContext.Provider
      value={{ ...defaultReactSdkContext, renderer, setPropOptions }}
    >
      <Lottie
        data-ws-selector="item"
        src={src}
        player="Auto"
        stateMachine="Auto"
        inputs={{ toggle }}
        alt="Switch"
      />
    </ReactSdkContext.Provider>
  );
  const { rerender, findByRole } = render(view(false, "canvas"));
  await waitFor(() =>
    expect(setPropOptions).toHaveBeenLastCalledWith(
      "item",
      expect.objectContaining({
        stateMachine: { options: ["None", "Auto", "switch"], value: "Auto" },
        inputs: {
          options: [],
          properties: {
            toggle: { type: "boolean", control: "boolean", required: false },
          },
        },
      })
    )
  );
  rerender(view(false, "preview"));
  await findByRole("button");
  await waitFor(() => expect(pixel()).toEqual(red));
  rerender(view(true, "preview"));
  await waitFor(() => expect(pixel()).toEqual(blue));
  rerender(view(true, "preview"));
  rerender(view(false, "preview"));
  rerender(view(true, "preview"));
  await waitFor(() => expect(pixel()).toEqual(red));
});

test("pauses and resumes a selected state machine with play state", async () => {
  const src = interactiveArchive();
  const view = (playState: "running" | "paused", toggle: boolean) => (
    <Lottie
      player="Full"
      src={src}
      stateMachine="switch"
      autoplay={false}
      playState={playState}
      inputs={{ toggle }}
    />
  );
  const { rerender } = render(view("paused", false));
  await waitFor(() => expect(pixel()).toEqual(red));
  rerender(view("paused", true));
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(pixel()).toEqual(red);
  rerender(view("running", true));
  await waitFor(() => expect(pixel()).toEqual(blue));
});

const slotArchive = () => {
  const data = JSON.parse(fill);
  const paint = data.layers[0].shapes[0].it.find(
    (item: { ty: string }) => item.ty === "fl"
  );
  paint.c.sid = "paint";
  paint.o.sid = "amount";
  data.slots = {
    paint: { p: { a: 0, k: [1, 0, 0] } },
    amount: { p: { a: 0, k: 100 } },
  };
  return source(JSON.stringify(data));
};

test("discovers and updates a text slot without changing its styling", async () => {
  const { FullPlayer } = await import("./lottie-player");
  const setTextSlot = vi.spyOn(FullPlayer.prototype, "setTextSlot");
  const resetSlot = vi.spyOn(FullPlayer.prototype, "resetSlot");
  const data = JSON.parse(fill);
  const document = { t: "Original", f: "Arial", s: 24, fc: [1, 0, 0] };
  const keyframes = [{ t: 0, s: document }];
  data.slots = { message: { p: { a: 1, k: keyframes } } };
  data.layers.unshift({
    ...solid("#000000", 0, 30),
    ty: 5,
    t: { d: { sid: "message", k: keyframes } },
  });
  const src = source(JSON.stringify(data));
  const setPropOptions = vi.fn();
  const view = (value?: string) => (
    <ReactSdkContext.Provider
      value={{ ...defaultReactSdkContext, renderer: "canvas", setPropOptions }}
    >
      <Lottie
        data-ws-selector="item"
        player="Auto"
        src={src}
        slots={value === undefined ? {} : { message: value }}
      />
    </ReactSdkContext.Provider>
  );
  const { rerender } = render(view("Updated"));
  await waitFor(() =>
    expect(setPropOptions).toHaveBeenLastCalledWith(
      "item",
      expect.objectContaining({
        slots: {
          options: [],
          properties: {
            message: { type: "string", control: "text", required: false },
          },
        },
      })
    )
  );
  await waitFor(() =>
    expect(setTextSlot).toHaveBeenCalledWith("message", { t: "Updated" })
  );
  const player = setTextSlot.mock.contexts[0] as InstanceType<
    typeof FullPlayer
  >;
  expect(player.getSlot("message")).toMatchObject({
    k: [
      expect.objectContaining({
        s: expect.objectContaining({
          t: "Updated",
          f: "Arial",
          s: 24,
          fc: [1, 0, 0],
        }),
      }),
    ],
  });
  rerender(view(""));
  await waitFor(() =>
    expect(setTextSlot).toHaveBeenLastCalledWith("message", { t: "" })
  );
  rerender(view());
  await waitFor(() => expect(resetSlot).toHaveBeenCalledWith("message"));
  expect(player.getSlot("message")).toMatchObject({
    k: [
      expect.objectContaining({
        s: expect.objectContaining({ t: "Original", f: "Arial", s: 24 }),
      }),
    ],
  });
});

test("applies and clears bound scalar and color slots on a paused animation", async () => {
  const src = slotArchive();
  const view = (slots?: Record<string, unknown>) => (
    <Lottie player="Auto" autoplay={false} src={src} slots={slots} />
  );
  const { rerender } = render(view({ paint: "#0000ff", amount: 50 }));
  await waitFor(() =>
    expect(pixel()).toEqual([0, 0, 255, expect.closeTo(128, -1)])
  );
  rerender(view({ paint: "lime", amount: 100 }));
  await waitFor(() => expect(pixel()).toEqual([0, 255, 0, 255]));
  rerender(view());
  await waitFor(() => expect(pixel()).toEqual(red));
});

test("animates Lottie slots from independent groups and restores bound values on disconnect", async () => {
  const src = slotArchive();
  const paint = atom<number | undefined>(0.5);
  const amount = atom<number | undefined>(0.25);
  const parent = {
    instanceId: "outer",
    connect: () => ({ $progress: paint, $visible: atom(true) }),
  };
  const group = {
    parent,
    connect: (_element: Element, entry?: string) => ({
      $progress: entry === "fade" ? amount : atom(0),
      $visible: atom(true),
    }),
  };
  const view = (connected: boolean) => (
    <AnimationGroupContext.Provider value={group}>
      <Lottie
        player="Auto"
        autoplay={false}
        src={src}
        slots={{ paint: "#00ff00", amount: 100 }}
        slots-a-path={["paint"]}
        slots-a-group={connected ? "outer" : "none"}
        slots-a-start="#ff0000"
        slots-a-end="#0000ff"
        slots-b-path={["amount"]}
        slots-b-group={connected ? "nearest" : "none"}
        slots-b-animation="fade"
        slots-b-start={0}
        slots-b-end={100}
      />
    </AnimationGroupContext.Provider>
  );
  const { rerender, container } = render(view(true));
  await waitFor(() =>
    expect(pixel()).toEqual([
      expect.closeTo(128, -1),
      0,
      expect.closeTo(128, -1),
      expect.closeTo(64, -1),
    ])
  );
  expect(container.firstElementChild?.hasAttribute("slots-a-group")).toBe(
    false
  );
  paint.set(undefined);
  amount.set(undefined);
  rerender(view(true));
  expect(pixel()).toEqual([
    expect.closeTo(128, -1),
    0,
    expect.closeTo(128, -1),
    expect.closeTo(64, -1),
  ]);
  amount.set(1);
  paint.set(1.2);
  await waitFor(() => expect(pixel()).toEqual(blue));
  paint.set(0);
  await waitFor(() => expect(pixel()).toEqual(red));
  rerender(view(false));
  await waitFor(() => expect(pixel()).toEqual([0, 255, 0, 255]));
  expect([paint.lc, amount.lc]).toEqual([0, 0]);
});

test("updates a numeric machine input independently and restores its authored value", async () => {
  const { FullPlayer } = await import("./lottie-player");
  const started = vi.spyOn(FullPlayer.prototype, "startMachine");
  const src = interactiveArchive(true);
  const progress = atom<number | undefined>(0.25);
  const group = {
    connect: () => ({ $progress: progress, $visible: atom(true) }),
  };
  const view = (end?: number) => (
    <AnimationGroupContext.Provider value={group}>
      <Lottie
        player="Auto"
        stateMachine="switch"
        src={src}
        inputs-n-path={["amount"]}
        inputs-n-group="nearest"
        inputs-n-start={80}
        inputs-n-end={end}
      />
    </AnimationGroupContext.Provider>
  );
  const { rerender, findByRole } = render(view(20));
  await findByRole("button");
  const runtime = started.mock.contexts[0] as InstanceType<typeof FullPlayer>;
  expect(runtime.stateMachineGetNumericInput("amount")).toBe(65);
  progress.set(undefined);
  rerender(view(20));
  expect(runtime.stateMachineGetNumericInput("amount")).toBe(65);
  progress.set(1);
  expect(runtime.stateMachineGetNumericInput("amount")).toBe(20);
  rerender(view());
  expect(runtime.stateMachineGetNumericInput("amount")).toBe(17);
  expect(progress.lc).toBe(0);
});
