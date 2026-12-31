import { expect, test, vi } from "vitest";
import { loadFullRiveFile } from "./rive-full-player";
import { isSwiftShader } from "../test-utils/webgl";

test("the full renderer draws artboard paints and releases its player", async ({
  skip,
}) => {
  skip(isSwiftShader(), "Rive artboard paints are blank on SwiftShader.");
  const response = await fetch(
    new URL("../fixtures/rive/paint_artboard_bind.riv", import.meta.url)
  );
  const resource = await loadFullRiveFile(
    await response.arrayBuffer(),
    new AbortController().signal
  );
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 100;
  canvas.style.width = canvas.style.height = "100px";
  document.body.appendChild(canvas);
  let player: InstanceType<typeof resource.Rive> | undefined;
  try {
    const instance = await new Promise<InstanceType<typeof resource.Rive>>(
      (resolve, reject) => {
        const instance = new resource.Rive({
          canvas,
          riveFile: resource.source,
          autoplay: false,
          useOffscreenRenderer: true,
          onLoad: () => resolve(instance),
          onLoadError: reject,
        });
      }
    );
    player = instance;
    instance.resizeDrawingSurfaceToCanvas(1);
    await vi.waitFor(() => {
      const pixels = canvas.getContext("2d")!;
      const left = pixels.getImageData(25, 50, 1, 1).data;
      const right = pixels.getImageData(75, 50, 1, 1).data;
      expect([left[0], left[3], right[2], right[3]]).toEqual([
        255, 255, 255, 255,
      ]);
    });
  } finally {
    player?.cleanup();
    resource.source.cleanup();
    canvas.remove();
  }
});

test("the full renderer can draw many players with a shared context", async () => {
  const softwareRenderer = isSwiftShader();
  const response = await fetch(
    new URL("../fixtures/rive/data_binding_test_2.riv", import.meta.url)
  );
  const resource = await loadFullRiveFile(
    await response.arrayBuffer(),
    new AbortController().signal
  );
  const canvases = Array.from({ length: 20 }, () => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 20;
    canvas.style.width = canvas.style.height = "20px";
    document.body.appendChild(canvas);
    return canvas;
  });
  const players: InstanceType<typeof resource.Rive>[] = [];
  try {
    await Promise.all(
      canvases.map(
        (canvas) =>
          new Promise<void>((resolve, reject) => {
            const player = new resource.Rive({
              canvas,
              riveFile: resource.source,
              autoplay: false,
              useOffscreenRenderer: true,
              onLoad: () => {
                player.resizeDrawingSurfaceToCanvas(1);
                resolve();
              },
              onLoadError: reject,
            });
            players.push(player);
          })
      )
    );
    await vi.waitFor(() => {
      // SwiftShader can leave the first player blank; hardware checks all 20.
      for (const canvas of canvases.slice(softwareRenderer ? 1 : 0)) {
        const pixel = canvas.getContext("2d")!.getImageData(5, 10, 1, 1).data;
        expect(pixel[3]).toBeGreaterThan(0);
      }
    });
  } finally {
    players.forEach((player) => player.cleanup());
    resource.source.cleanup();
    canvases.forEach((canvas) => canvas.remove());
  }
});

test("the full renderer loads hosted assets and rejects a missing asset", async () => {
  const file = await (
    await fetch(
      new URL("../fixtures/rive/hosted_font_file.riv", import.meta.url)
    )
  ).arrayBuffer();
  const font = new URL(
    "../../../../fixtures/webstudio-features/public/assets/cabinsketch-bold_TLCbytfxf8ENHwZ6ze3Jj.ttf",
    import.meta.url
  );
  const cdn =
    "https://public.uat.rive.app/cdn/uuid/ce894ae5-869b-4fc3-bcbd-fd983423e82f";
  const request = globalThis.fetch;
  let missing = false;
  const fetchSpy = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation((url, init) =>
      url === cdn
        ? missing
          ? Promise.resolve(new Response(null, { status: 404 }))
          : request(font, init)
        : request(url, init)
    );
  try {
    const resource = await loadFullRiveFile(file, new AbortController().signal);
    expect(fetchSpy).toHaveBeenCalledWith(
      cdn,
      expect.objectContaining({ credentials: "omit", redirect: "error" })
    );
    resource.source.cleanup();
    missing = true;
    await expect(
      loadFullRiveFile(file, new AbortController().signal)
    ).rejects.toThrow();
  } finally {
    fetchSpy.mockRestore();
  }
});
