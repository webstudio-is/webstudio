import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import env from "~/env/env.server";
import { isBlockedBuildSnapshotAssetRequest } from "~/shared/asset-route-guard.server";
import { defaultLocalBuildSnapshotsDir } from "~/shared/build-storage-client.server";
import { loader as assetLoader } from "~/routes/cgi.asset.$";
import { loader as imageLoader } from "~/routes/cgi.image.$";
import { loader as videoLoader } from "~/routes/cgi.video.$";

const callLoaderExpectThrownResponse = async (
  loader: typeof assetLoader,
  url: string
): Promise<Response> => {
  try {
    await loader({
      request: new Request(url),
      params: {},
      context: {},
    });
  } catch (thrown) {
    if (thrown instanceof Response) {
      return thrown;
    }
    throw thrown;
  }
  throw new Error(`Expected loader for "${url}" to throw a Response`);
};

describe("Build snapshot public asset privacy guard", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("default local build snapshot directory is outside public/ static webroot", () => {
    expect(defaultLocalBuildSnapshotsDir.startsWith("public/")).toBe(false);
    expect(defaultLocalBuildSnapshotsDir).not.toContain("public/");
  });

  test("blocks reserved Build snapshot keys and protected-host URLs while preserving ordinary and third-party assets", () => {
    const blockedCases = [
      "builds",
      "builds/project-1/build-1/000000000001/a1b2c3d4.json",
      "BUILDS/project-1/build-1/000000000001/a1b2c3d4.json",
      "builds%2Fproject-1%2Fbuild-1%2F000000000001%2Fa1b2c3d4.json",
      "builds%252Fproject-1%252Fbuild-1%252F000000000001%252Fa1b2c3d4.json",
      "builds%25252Fproject-1%25252Fbuild-1%25252F000000000001%25252Fa1b2c3d4.json",
      "builds%2525252Fproject-1%2525252Fbuild-1%2525252F000000000001%2525252Fa1b2c3d4.json",
      "https%2525253A%2525252F%2525252Fassets-dev.webstudio.is%2525252Fbuilds%2525252Fp%2525252Fb%2525252F000000000001%2525252Fa1b2c3d4.json",
      "builds\\project-1\\build-1\\000000000001\\a1b2c3d4.json",
      "./builds/project-1/build-1/000000000001/a1b2c3d4.json",
      "/builds/project-1/build-1/000000000001/a1b2c3d4.json",
      "../.cache/build-snapshots/builds/p/b/000000000001/a1b2c3d4.json",
      "%E0%A4%A",
      encodeURIComponent(
        "https://assets-dev.webstudio.is/builds/project-1/build-1/000000000001/a1b2c3d4.json"
      ),
      encodeURIComponent(
        "https://assets.wstd.work/builds/project-1/build-1/000000000001/a1b2c3d4.json"
      ),
      encodeURIComponent(
        "https://assets.webstudio.is/builds/project-1/build-1/000000000001/a1b2c3d4.json"
      ),
      encodeURIComponent(
        "https://assets.wstd.io/builds/project-1/build-1/000000000001/a1b2c3d4.json"
      ),
      encodeURIComponent(
        "https://sync.staging.webstudio.is/cgi/asset/builds/project-1/build-1/000000000001/a1b2c3d4.json"
      ),
      encodeURIComponent(
        "https://example.wstd.work/cgi/image/builds/project-1/build-1/000000000001/a1b2c3d4.json"
      ),
      encodeURIComponent(
        "https://r2.example.com/assets-dev/builds/project-1/build-1/000000000001/a1b2c3d4.json"
      ),
    ];

    for (const rawName of blockedCases) {
      expect(
        isBlockedBuildSnapshotAssetRequest({
          rawName,
          requestHostname: "sync.staging.webstudio.is",
          keyPrefix: "builds",
          protectedOrigins: ["https://r2.example.com"],
          protectedBuckets: ["assets-dev"],
        }),
        `expected blocked: ${rawName}`
      ).toBe(true);
    }

    // Custom BUILD_S3_KEY_PREFIX is also blocked alongside default "builds"
    expect(
      isBlockedBuildSnapshotAssetRequest({
        rawName: "staging-builds/project-1/build-1/000000000001/a1b2c3d4.json",
        keyPrefix: "staging-builds",
      })
    ).toBe(true);
    expect(
      isBlockedBuildSnapshotAssetRequest({
        rawName: "builds/project-1/build-1/000000000001/a1b2c3d4.json",
        keyPrefix: "staging-builds",
      })
    ).toBe(true);

    const allowedCases = [
      "logo_abc123.svg",
      "builds.png",
      "builds-banner_abc123.webp",
      "my-builds_hash.json",
      "font_hash.woff2",
      "clip_hash.mp4",
      encodeURIComponent("https://assets-dev.webstudio.is/logo_abc123.png"),
      encodeURIComponent("https://assets.wstd.work/builds-banner_abc123.webp"),
      encodeURIComponent("https://example.com/builds/hero.png"),
      "https%3A//example.com/lo%253Fgo.webp%3Fa%3D1",
      "https%3A//example.com/100%25_off.png",
    ];

    for (const rawName of allowedCases) {
      expect(
        isBlockedBuildSnapshotAssetRequest({
          rawName,
          requestHostname: "sync.staging.webstudio.is",
          keyPrefix: "builds",
          protectedOrigins: ["https://r2.example.com"],
          protectedBuckets: ["assets-dev"],
        }),
        `expected allowed: ${rawName}`
      ).toBe(false);
    }
  });

  test("cgi.asset.$ rejects Build snapshot paths before origin fetch or filesystem access and preserves ordinary assets", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("ok", { status: 200 }));

    const blockedUrls = [
      "https://sync.staging.webstudio.is/cgi/asset/builds/project-1/build-1/000000000001/a1b2c3d4.json",
      "https://sync.staging.webstudio.is/cgi/asset/builds%2Fproject-1%2Fbuild-1%2F000000000001%2Fa1b2c3d4.json",
      "https://sync.staging.webstudio.is/cgi/asset/builds%2525252Fproject-1%2525252Fbuild-1%2525252F000000000001%2525252Fa1b2c3d4.json",
      `https://sync.staging.webstudio.is/cgi/asset/${encodeURIComponent("https://assets-dev.webstudio.is/builds/_staging-access-probe/test.txt")}`,
      `https://sync.staging.webstudio.is/cgi/asset/${encodeURIComponent("https://assets.wstd.work/builds/_staging-access-probe/test.txt")}`,
      `https://sync.staging.webstudio.is/cgi/asset/${encodeURIComponent("https://sync.staging.webstudio.is/cgi/asset/builds/p/b/000000000001/a1b2c3d4.json")}`,
    ];

    for (const url of blockedUrls) {
      const response = await callLoaderExpectThrownResponse(assetLoader, url);
      expect(response.status).toBe(404);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    expect(fetchSpy).not.toHaveBeenCalled();

    // Ordinary local asset whose filename starts with "builds" (no slash) is still served
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "ws-cgi-asset-"));
    try {
      const assetDir = path.join(tmpDir, "public/cgi/asset");
      await fs.mkdir(assetDir, { recursive: true });
      await fs.writeFile(
        path.join(assetDir, "builds.svg"),
        "<svg></svg>",
        "utf8"
      );
      vi.spyOn(process, "cwd").mockReturnValue(tmpDir);

      const response = await assetLoader({
        request: new Request("https://wstd.dev/cgi/asset/builds.svg"),
        params: {},
        context: {},
      });
      expect(response.status).toBe(200);
      expect(await response.text()).toBe("<svg></svg>");
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  test("cgi.image.$ rejects Build snapshot paths before RESIZE_ORIGIN transform or direct fetch and preserves ordinary images", async () => {
    const previousResizeOrigin = env.RESIZE_ORIGIN;
    env.RESIZE_ORIGIN = "https://image-transform.wstd.work";
    try {
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        new Response("image-bytes", {
          status: 200,
          headers: { "content-type": "image/webp" },
        })
      );

      const blockedUrls = [
        "https://sync.staging.webstudio.is/cgi/image/builds/project-1/build-1/000000000001/a1b2c3d4.json?width=256&format=raw",
        "https://sync.staging.webstudio.is/cgi/image/builds%2525252Fproject-1%2525252Fbuild-1%2525252F000000000001%2525252Fa1b2c3d4.json?width=256&format=raw",
        `https://sync.staging.webstudio.is/cgi/image/${encodeURIComponent("https://assets-dev.webstudio.is/builds/project-1/build-1/000000000001/a1b2c3d4.json")}?width=256&format=raw`,
        `https://sync.staging.webstudio.is/cgi/image/${encodeURIComponent("https://assets.wstd.work/builds/project-1/build-1/000000000001/a1b2c3d4.json")}?width=256&format=raw`,
      ];

      for (const url of blockedUrls) {
        const response = await callLoaderExpectThrownResponse(imageLoader, url);
        expect(response.status).toBe(404);
      }
      expect(fetchSpy).not.toHaveBeenCalled();

      // Ordinary asset still forwards to RESIZE_ORIGIN normally
      const okResponse = await imageLoader({
        request: new Request(
          "https://sync.staging.webstudio.is/cgi/image/builds-banner_abc123.png?width=256&quality=80&format=auto"
        ),
        params: {},
        context: {},
      });
      expect(okResponse.status).toBe(200);
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      // External third-party URL with /builds/ path segment is preserved
      const externalResponse = await imageLoader({
        request: new Request(
          `https://sync.staging.webstudio.is/cgi/image/${encodeURIComponent("https://example.com/builds/hero.png")}?width=256&quality=80&format=auto`
        ),
        params: {},
        context: {},
      });
      expect(externalResponse.status).toBe(200);
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    } finally {
      env.RESIZE_ORIGIN = previousResizeOrigin;
    }
  });

  test("cgi.video.$ rejects Build snapshot paths before RESIZE_ORIGIN or direct fetch and preserves ordinary videos", async () => {
    const previousResizeOrigin = env.RESIZE_ORIGIN;
    env.RESIZE_ORIGIN = "https://image-transform.wstd.work";
    try {
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        new Response("video-bytes", {
          status: 200,
          headers: { "content-type": "video/mp4" },
        })
      );

      const blockedUrls = [
        "https://sync.staging.webstudio.is/cgi/video/builds/project-1/build-1/000000000001/a1b2c3d4.json",
        "https://sync.staging.webstudio.is/cgi/video/builds%2525252Fproject-1%2525252Fbuild-1%2525252F000000000001%2525252Fa1b2c3d4.json",
        `https://sync.staging.webstudio.is/cgi/video/${encodeURIComponent("https://assets-dev.webstudio.is/builds/project-1/build-1/000000000001/a1b2c3d4.json")}`,
        `https://sync.staging.webstudio.is/cgi/video/${encodeURIComponent("https://assets.wstd.work/builds/project-1/build-1/000000000001/a1b2c3d4.json")}`,
      ];

      for (const url of blockedUrls) {
        const response = await callLoaderExpectThrownResponse(videoLoader, url);
        expect(response.status).toBe(404);
      }
      expect(fetchSpy).not.toHaveBeenCalled();

      // Ordinary video still forwards to RESIZE_ORIGIN normally
      const okResponse = await videoLoader({
        request: new Request(
          "https://sync.staging.webstudio.is/cgi/video/clip_abc123.mp4"
        ),
        params: {},
        context: {},
      });
      expect(okResponse.status).toBe(200);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    } finally {
      env.RESIZE_ORIGIN = previousResizeOrigin;
    }
  });
});
