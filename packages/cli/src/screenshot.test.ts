import { describe, expect, test, vi } from "vitest";
import { constants } from "node:fs";
import { Buffer } from "node:buffer";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BrowserStartupError } from "@webstudio-is/vision/browser";
import {
  BrowserNotFoundError,
  BrowserInstallUnavailableError,
  captureScreenshot,
  captureScreenshotWithBrowserInstall,
  createScreenshotCaptureSession,
  defaultScreenshotDependencies,
  getChromiumInstallCommand,
  getNoBrowserFoundMessage,
  getPlaywrightInstallations,
  installTesseractForOcr,
  resolveScreenshotBrowser,
  shouldOfferBrowserInstall,
  tesseractInstallUrl,
  type ScreenshotDependencies,
} from "./screenshot";

const createDependencies = (
  overrides: Partial<ScreenshotDependencies> = {}
): ScreenshotDependencies => ({
  env: {},
  platform: "linux",
  access: vi.fn(async () => undefined),
  mkdir: vi.fn(async () => undefined),
  which: vi.fn(async () => undefined),
  getChromeLauncherInstallations: vi.fn(() => []),
  getPlaywrightInstallations: vi.fn(async () => []),
  spawnBrowser: vi.fn(() => ({
    kill: vi.fn(),
    once: vi.fn(),
  })),
  readFile: vi.fn(async () => Buffer.from("image")) as never,
  writeFile: vi.fn(),
  mkdtemp: vi.fn(
    async () => "/tmp/webstudio-browser"
  ) as unknown as ScreenshotDependencies["mkdtemp"],
  rm: vi.fn(async () => undefined),
  fetch: vi.fn(),
  createWebSocket: vi.fn(),
  captureBrowserScreenshot: vi.fn(async () => undefined),
  createBrowserScreenshotSession:
    defaultScreenshotDependencies.createBrowserScreenshotSession,
  installCommand: vi.fn(async () => undefined),
  readArtifactByte: vi.fn(async () => 1),
  getuid: vi.fn(() => 1000),
  now: vi.fn(() => 123),
  ...overrides,
});

const chromiumPath = "/usr/bin/chromium";
const chromePath = "/usr/bin/google-chrome";

const createDiscoveredBrowserDependencies = (
  overrides: Partial<ScreenshotDependencies> = {}
) =>
  createDependencies({
    access: vi.fn(async (path) => {
      if (path === chromiumPath || path === chromePath) {
        return;
      }
      throw new Error("missing");
    }),
    which: vi.fn(async (command) => {
      if (command === "chromium") {
        return chromiumPath;
      }
      if (command === "google-chrome") {
        return chromePath;
      }
    }),
    ...overrides,
  });

const getBrowserStartupFailureMessage = (
  getFailure: (path: string) => string
) =>
  [
    "Unable to start any discovered Chromium-family browser.",
    `- chromium (path): ${chromiumPath}: ${getFailure(chromiumPath)}`,
    `- chrome (path): ${chromePath}: ${getFailure(chromePath)}`,
  ].join("\n");

const genericNavigation = {
  requestedUrl: "https://example.com",
  finalUrl: "https://example.com/home",
  redirects: [],
  documentReadyState: "complete",
  pageMetadata: {
    rootMarkerPresent: true,
    id: "project-1",
    version: 7,
  },
  layoutStable: true,
};

const webstudioNavigation = {
  requestedUrl: "https://example.com",
  finalUrl: "https://example.com/home",
  redirects: [],
  documentReadyState: "complete",
  generatedSiteRootPresent: true,
  projectId: "project-1",
  projectVersion: 7,
  layoutStable: true,
};

describe("resolveScreenshotBrowser", () => {
  test("finds Playwright Chromium executables in the configured cache", async () => {
    const cacheDirectory = await mkdtemp(
      join(tmpdir(), "webstudio-playwright-cache-")
    );
    try {
      await mkdir(join(cacheDirectory, "chromium-1208"));

      await expect(
        getPlaywrightInstallations({
          env: { PLAYWRIGHT_BROWSERS_PATH: cacheDirectory },
          platform: "linux",
        })
      ).resolves.toEqual([
        join(cacheDirectory, "chromium-1208", "chrome-linux64", "chrome"),
        join(cacheDirectory, "chromium-1208", "chrome-linux", "chrome"),
      ]);
    } finally {
      await rm(cacheDirectory, { recursive: true, force: true });
    }
  });

  test.each([
    {
      platform: "darwin" as const,
      cacheSegments: ["Library", "Caches", "ms-playwright"],
      executableSegments: [
        "chromium-1208",
        "chrome-mac",
        "Chromium.app",
        "Contents",
        "MacOS",
        "Chromium",
      ],
    },
    {
      platform: "win32" as const,
      cacheSegments: ["AppData", "Local", "ms-playwright"],
      executableSegments: ["chromium-1208", "chrome-win", "chrome.exe"],
    },
  ])(
    "finds Playwright Chromium in the default $platform cache",
    async ({ platform, cacheSegments, executableSegments }) => {
      const homeDirectory = await mkdtemp(
        join(tmpdir(), "webstudio-playwright-home-")
      );
      try {
        const cacheDirectory = join(homeDirectory, ...cacheSegments);
        await mkdir(join(cacheDirectory, "chromium-1208"), {
          recursive: true,
        });

        await expect(
          getPlaywrightInstallations({ env: {}, platform, homeDirectory })
        ).resolves.toContain(join(cacheDirectory, ...executableSegments));
      } finally {
        await rm(homeDirectory, { recursive: true, force: true });
      }
    }
  );

  test("uses explicit browser path before discovered browsers", async () => {
    const dependencies = createDependencies({
      which: vi.fn(async (command) =>
        command === "chromium" ? "/usr/bin/chromium" : undefined
      ),
    });

    await expect(
      resolveScreenshotBrowser(
        {
          browser: "auto",
          browserPath: "/custom/chromium",
        },
        dependencies
      )
    ).resolves.toEqual({
      path: "/custom/chromium",
      source: "option",
      browser: "chromium",
    });
    expect(dependencies.access).toHaveBeenCalledWith(
      "/custom/chromium",
      constants.X_OK
    );
    expect(dependencies.access).not.toHaveBeenCalledWith(
      "/usr/bin/chromium",
      constants.X_OK
    );
  });

  test("uses browser path from environment", async () => {
    const dependencies = createDependencies({
      env: { WEBSTUDIO_BROWSER_PATH: "/env/brave-browser" },
    });

    await expect(
      resolveScreenshotBrowser({ browser: "auto" }, dependencies)
    ).resolves.toEqual({
      path: "/env/brave-browser",
      source: "env",
      browser: "brave",
    });
  });

  test("prefers Chromium over Chrome and chrome-launcher fallback", async () => {
    const dependencies = createDependencies({
      which: vi.fn(async (command) => {
        if (command === "chromium") {
          return "/usr/local/bin/chromium";
        }
        if (command === "google-chrome") {
          return "/usr/local/bin/google-chrome";
        }
        return undefined;
      }),
      getChromeLauncherInstallations: vi.fn(() => [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      ]),
    });

    await expect(
      resolveScreenshotBrowser({ browser: "auto" }, dependencies)
    ).resolves.toEqual({
      path: "/usr/local/bin/chromium",
      source: "path",
      browser: "chromium",
    });
    expect(dependencies.access).toHaveBeenCalledWith(
      "/usr/local/bin/chromium",
      constants.X_OK
    );
  });

  test("stops discovery at the first executable platform browser", async () => {
    const dependencies = createDependencies({ platform: "darwin" });
    await expect(
      resolveScreenshotBrowser({ browser: "auto" }, dependencies)
    ).resolves.toMatchObject({ source: "platform" });
    expect(dependencies.getPlaywrightInstallations).not.toHaveBeenCalled();
    expect(dependencies.getChromeLauncherInstallations).not.toHaveBeenCalled();
  });

  test("tries the launcher after unavailable platform and Playwright candidates only once per path", async () => {
    const dependencies = createDependencies({
      access: vi.fn(async (path) => {
        if (path !== "/custom/chrome") {
          throw new Error("missing");
        }
      }),
      getPlaywrightInstallations: vi.fn(async () => [
        chromiumPath,
        "/cache/chromium",
      ]),
      getChromeLauncherInstallations: vi.fn(() => [
        chromePath,
        "/custom/chrome",
      ]),
    });
    await expect(
      resolveScreenshotBrowser({ browser: "auto" }, dependencies)
    ).resolves.toMatchObject({
      source: "chrome-launcher",
      path: "/custom/chrome",
    });
    const checked = vi
      .mocked(dependencies.access)
      .mock.calls.map(([path]) => path);
    expect(checked.slice(-2)).toEqual(["/cache/chromium", "/custom/chrome"]);
    expect(new Set(checked).size).toBe(checked.length);
  });

  test("discovers Chromium installed in the Playwright browser cache", async () => {
    const dependencies = createDependencies({
      access: vi.fn(async (path) => {
        if (
          path ===
          "/root/.cache/ms-playwright/chromium-1208/chrome-linux64/chrome"
        ) {
          return;
        }
        throw new Error("missing");
      }),
      getPlaywrightInstallations: vi.fn(async () => [
        "/root/.cache/ms-playwright/chromium-1208/chrome-linux64/chrome",
      ]),
    });

    await expect(
      resolveScreenshotBrowser({ browser: "auto" }, dependencies)
    ).resolves.toEqual({
      path: "/root/.cache/ms-playwright/chromium-1208/chrome-linux64/chrome",
      source: "playwright",
      browser: "chromium",
    });
  });

  test("throws with checked paths when no browser is executable", async () => {
    const dependencies = createDependencies({
      access: vi.fn(async () => {
        throw new Error("missing");
      }),
      which: vi.fn(async (command) =>
        command === "chromium" ? "/usr/bin/chromium" : undefined
      ),
      getChromeLauncherInstallations: vi.fn(() => ["/opt/google/chrome"]),
    });

    await expect(
      resolveScreenshotBrowser({ browser: "auto" }, dependencies)
    ).rejects.toMatchObject({
      checked: expect.arrayContaining([
        "/usr/bin/chromium",
        "/opt/google/chrome",
      ]),
    });
  });

  test("does not discover a fallback for an explicit browser path", async () => {
    const captureBrowserScreenshot = vi.fn(async () => undefined);
    const dependencies = createDependencies({
      access: vi.fn(async (path) => {
        if (path === "/usr/bin/google-chrome") {
          return;
        }
        throw new Error("missing");
      }),
      which: vi.fn(async (command) =>
        command === "google-chrome" ? "/usr/bin/google-chrome" : undefined
      ),
      captureBrowserScreenshot,
    });

    await expect(
      captureScreenshot(
        {
          url: "https://example.com",
          width: 800,
          height: 600,
          browser: "auto",
          browserPath: "/missing/chromium",
        },
        dependencies
      )
    ).rejects.toMatchObject({
      checked: ["/missing/chromium"],
    });
    expect(captureBrowserScreenshot).not.toHaveBeenCalled();
  });
});

describe("OCR installation", () => {
  test("does not install Tesseract when already available", async () => {
    const dependencies = createDependencies({
      which: vi.fn(async (command) =>
        command === "tesseract" ? "/usr/bin/tesseract" : undefined
      ),
    });

    await expect(installTesseractForOcr(dependencies)).resolves.toEqual({
      installed: false,
      alreadyAvailable: true,
      command: undefined,
      tesseractPath: "/usr/bin/tesseract",
      installUrl: tesseractInstallUrl,
      warnings: [],
    });
    expect(dependencies.installCommand).not.toHaveBeenCalled();
  });

  test("installs Tesseract and verifies availability", async () => {
    let installed = false;
    const dependencies = createDependencies({
      which: vi.fn(async (command) => {
        if (command === "apt" || command === "sudo") {
          return `/usr/bin/${command}`;
        }
        if (command === "tesseract" && installed) {
          return "/usr/bin/tesseract";
        }
        return undefined;
      }),
      installCommand: vi.fn(async () => {
        installed = true;
      }),
    });

    await expect(installTesseractForOcr(dependencies)).resolves.toEqual({
      installed: true,
      alreadyAvailable: false,
      command: "sudo apt install -y tesseract-ocr",
      tesseractPath: "/usr/bin/tesseract",
      installUrl: tesseractInstallUrl,
      warnings: [],
    });
    expect(dependencies.installCommand).toHaveBeenCalledWith("sudo", [
      "apt",
      "install",
      "-y",
      "tesseract-ocr",
    ]);
  });

  test("returns actionable result when Tesseract cannot be installed automatically", async () => {
    const dependencies = createDependencies({
      which: vi.fn(async () => undefined),
    });

    await expect(installTesseractForOcr(dependencies)).resolves.toEqual({
      installed: false,
      alreadyAvailable: false,
      command: undefined,
      tesseractPath: undefined,
      installUrl: tesseractInstallUrl,
      warnings: ["ocr_install_unavailable_on_this_system"],
    });
  });
});

test("formats actionable browser installation guidance", () => {
  expect(getNoBrowserFoundMessage(["/usr/bin/chromium"])).toContain(
    "No supported Chromium browser was found."
  );
  expect(getNoBrowserFoundMessage(["/usr/bin/chromium"])).toContain(
    "https://www.chromium.org/getting-involved/download-chromium/"
  );
  expect(getNoBrowserFoundMessage(["/usr/bin/chromium"])).toContain(
    "--browser-path"
  );
  expect(getNoBrowserFoundMessage(["/usr/bin/chromium"])).toContain(
    "WEBSTUDIO_BROWSER_PATH"
  );
});

describe("captureScreenshot", () => {
  test("deducts failed browser startup time from one-shot fallback attempts", async () => {
    let now = 0;
    const captureBrowserScreenshot = vi.fn(async ({ browserPath }) => {
      if (browserPath === "/usr/bin/chromium") {
        now += 400;
        throw new BrowserStartupError("Chromium startup timed out.");
      }
      return undefined;
    });
    const dependencies = createDependencies({
      now: () => now,
      which: vi.fn(async (command) =>
        command === "chromium"
          ? "/usr/bin/chromium"
          : command === "google-chrome"
            ? "/usr/bin/google-chrome"
            : undefined
      ),
      captureBrowserScreenshot,
    });

    await captureScreenshot(
      {
        url: "https://example.com",
        width: 800,
        height: 600,
        browser: "auto",
        timeout: 1000,
      },
      dependencies
    );

    expect(
      captureBrowserScreenshot.mock.calls.map(([options]) => options.timeout)
    ).toEqual([1000, 600]);
  });

  test("does not try another browser after the one-shot timeout budget expires", async () => {
    let now = 0;
    const captureBrowserScreenshot = vi.fn(async () => {
      now += 1000;
      throw new BrowserStartupError("Chromium startup timed out.");
    });
    const dependencies = createDependencies({
      now: () => now,
      which: vi.fn(async (command) =>
        command === "chromium"
          ? "/usr/bin/chromium"
          : command === "google-chrome"
            ? "/usr/bin/google-chrome"
            : undefined
      ),
      captureBrowserScreenshot,
    });

    await expect(
      captureScreenshot(
        {
          url: "https://example.com",
          width: 800,
          height: 600,
          browser: "auto",
          timeout: 1000,
        },
        dependencies
      )
    ).rejects.toMatchObject({
      code: "SCREENSHOT_TIMEOUT",
      message: "Screenshot capture did not finish within 1000ms.",
    });
    expect(captureBrowserScreenshot).toHaveBeenCalledOnce();
  });

  test("falls back when the preferred browser fails during startup", async () => {
    const captureBrowserScreenshot = vi.fn(async ({ browserPath }) => {
      if (browserPath === "/usr/bin/chromium") {
        throw new BrowserStartupError("Chromium exited with signal SIGABRT.");
      }
      return undefined;
    });
    const dependencies = createDependencies({
      which: vi.fn(async (command) => {
        if (command === "chromium") {
          return "/usr/bin/chromium";
        }
        if (command === "google-chrome") {
          return "/usr/bin/google-chrome";
        }
      }),
      captureBrowserScreenshot,
    });

    await expect(
      captureScreenshot(
        {
          url: "https://example.com",
          width: 800,
          height: 600,
          browser: "auto",
        },
        dependencies
      )
    ).resolves.toMatchObject({
      browser: { path: "/usr/bin/google-chrome" },
    });
    expect(captureBrowserScreenshot).toHaveBeenCalledTimes(2);
  });

  test("captures with browser readiness defaults", async () => {
    const captureBrowserScreenshot = vi.fn(async () => ({
      navigation: genericNavigation,
      viewportWidth: 1440,
      viewportHeight: 900,
      contentWidth: 1440,
      contentHeight: 1200,
      horizontalOverflow: false,
      images: [],
      resources: [],
    }));
    const output = `${tmpdir()}/webstudio-screenshot-123.png`;
    const dependencies = createDependencies({
      which: vi.fn(async (command) =>
        command === "chromium" ? "/usr/bin/chromium" : undefined
      ),
      captureBrowserScreenshot,
    });

    await expect(
      captureScreenshot(
        {
          url: "https://example.com",
          width: 1440,
          height: 900,
          browser: "auto",
        },
        dependencies
      )
    ).resolves.toMatchObject({
      output: expect.stringContaining("webstudio-screenshot-123.png"),
      browser: { path: "/usr/bin/chromium", browser: "chromium" },
      viewport: { width: 1440, height: 900 },
      fullPage: false,
      elapsedMs: 0,
      warnings: [],
      navigation: webstudioNavigation,
      layout: {
        navigation: webstudioNavigation,
        viewportWidth: 1440,
        viewportHeight: 900,
        contentWidth: 1440,
        contentHeight: 1200,
        horizontalOverflow: false,
        images: [],
        resources: [],
      },
    });
    expect(captureBrowserScreenshot).toHaveBeenCalledWith({
      browserPath: "/usr/bin/chromium",
      output,
      width: 1440,
      height: 900,
      fullPage: undefined,
      format: undefined,
      httpCredentials: undefined,
      includeContrastMetrics: undefined,
      includeImageMetrics: undefined,
      includeResourceMetrics: undefined,
      instanceIdAttribute: "data-ws-id",
      pageMetadata: {
        rootMarkerAttribute: "data-ws-project",
        idAttribute: "data-ws-project",
        versionAttribute: "data-ws-version",
      },
      quality: undefined,
      scale: undefined,
      url: "https://example.com",
      uid: 1000,
      waitUntil: "load",
      waitForSelector: undefined,
      waitForFonts: undefined,
      waitForTimeout: 250,
      timeout: 30000,
      reportedTimeout: 30000,
      startupTimeout: 10000,
    });
    expect(dependencies.mkdir).toHaveBeenCalledWith(tmpdir(), {
      recursive: true,
    });
  });

  test("passes explicit readiness options to browser capture", async () => {
    const captureBrowserScreenshot = vi.fn(async () => undefined);
    const dependencies = createDependencies({
      which: vi.fn(async (command) =>
        command === "chromium" ? "/usr/bin/chromium" : undefined
      ),
      captureBrowserScreenshot,
    });

    await captureScreenshot(
      {
        url: "https://example.com",
        width: 1440,
        height: 900,
        browser: "auto",
        waitUntil: "networkidle",
        waitForSelector: "#ready",
        waitForWebGL: "#hero",
        waitForFonts: false,
        waitForTimeout: 500,
        timeout: 10_000,
      },
      dependencies
    );

    expect(captureBrowserScreenshot).toHaveBeenCalledWith(
      expect.objectContaining({
        waitUntil: "networkidle",
        waitForSelector: "#ready",
        waitForWebGL: "#hero",
        waitForFonts: false,
        waitForTimeout: 500,
        timeout: 10_000,
      })
    );
  });

  test("passes full page option to browser capture", async () => {
    const captureBrowserScreenshot = vi.fn(async () => undefined);
    const dependencies = createDependencies({
      which: vi.fn(async (command) =>
        command === "chromium" ? "/usr/bin/chromium" : undefined
      ),
      captureBrowserScreenshot,
    });

    await expect(
      captureScreenshot(
        {
          url: "https://example.com",
          width: 1440,
          height: 900,
          fullPage: true,
          browser: "auto",
        },
        dependencies
      )
    ).resolves.toMatchObject({
      fullPage: true,
    });

    expect(captureBrowserScreenshot).toHaveBeenCalledWith(
      expect.objectContaining({
        fullPage: true,
      })
    );
  });

  test("creates the output directory before launching the browser", async () => {
    const mkdir = vi.fn(async () => undefined);
    const dependencies = createDependencies({
      which: vi.fn(async (command) =>
        command === "chromium" ? "/usr/bin/chromium" : undefined
      ),
      mkdir,
    });

    await captureScreenshot(
      {
        url: "https://example.com",
        output: "nested/current.png",
        width: 1440,
        height: 900,
        browser: "auto",
      },
      dependencies
    );

    expect(mkdir).toHaveBeenCalledWith(expect.stringContaining("nested"), {
      recursive: true,
    });
  });

  test("rejects an empty screenshot artifact", async () => {
    const dependencies = createDependencies({
      which: vi.fn(async (command) =>
        command === "chromium" ? "/usr/bin/chromium" : undefined
      ),
      readArtifactByte: vi.fn(async () => 0),
      captureBrowserScreenshot: vi.fn(async () => ({
        viewportWidth: 1440,
        viewportHeight: 900,
        contentWidth: 1440,
        contentHeight: 900,
        horizontalOverflow: false,
        images: [],
        resources: [],
      })),
    });

    await expect(
      captureScreenshot(
        {
          url: "https://example.com",
          output: "empty.png",
          width: 1440,
          height: 900,
          browser: "auto",
        },
        dependencies
      )
    ).rejects.toThrow("Screenshot artifact is empty");
  });
});

test("maps page metadata from reusable capture sessions", async () => {
  const genericLayout = {
    navigation: genericNavigation,
    viewportWidth: 800,
    viewportHeight: 600,
    contentWidth: 800,
    contentHeight: 600,
    horizontalOverflow: false,
  };
  const browserSession = {
    capture: vi.fn(async () => genericLayout),
    capturePage: vi.fn(async () => [genericLayout]),
    close: vi.fn(async () => undefined),
  };
  const dependencies = createDependencies({
    which: vi.fn(async (command) =>
      command === "chromium" ? "/usr/bin/chromium" : undefined
    ),
    createBrowserScreenshotSession: vi.fn(async () => browserSession),
  });
  const session = createScreenshotCaptureSession(dependencies);

  const [capture] = await session.capturePage([
    {
      url: "https://example.com",
      output: "page.png",
      width: 800,
      height: 600,
      browser: "auto",
    },
  ]);

  expect(capture?.navigation).toEqual(webstudioNavigation);
  expect(capture?.layout.navigation).toEqual(capture?.navigation);
  await session.close();
});

test("deducts browser startup elapsed time from capture timeout budget and reports startup timeout stage", async () => {
  let currentTime = 1_000;
  const layout = {
    viewportWidth: 800,
    viewportHeight: 600,
    contentWidth: 800,
    contentHeight: 600,
    horizontalOverflow: false,
  };
  const capture = vi.fn(async () => layout);
  const capturePage = vi.fn(async () => [layout]);
  const browserSession = {
    capture,
    capturePage,
    close: vi.fn(async () => undefined),
  };

  const coldSession = createScreenshotCaptureSession(
    createDependencies({
      now: () => currentTime,
      which: vi.fn(async (command) =>
        command === "chromium" ? "/usr/bin/chromium" : undefined
      ),
      createBrowserScreenshotSession: vi.fn(async () => {
        currentTime += 400;
        return browserSession;
      }),
    })
  );
  await coldSession.capture({
    url: "https://example.com",
    output: "page.png",
    width: 800,
    height: 600,
    browser: "auto",
    timeout: 1_000,
  });
  expect(capture).toHaveBeenCalledWith(
    expect.objectContaining({ timeout: 600, reportedTimeout: 1_000 })
  );
  await coldSession.close();

  const batchSession = createScreenshotCaptureSession(
    createDependencies({
      now: () => currentTime,
      which: vi.fn(async (command) =>
        command === "chromium" ? "/usr/bin/chromium" : undefined
      ),
      createBrowserScreenshotSession: vi.fn(async () => {
        currentTime += 300;
        return browserSession;
      }),
    })
  );
  await batchSession.capturePage([
    {
      url: "https://example.com",
      output: "page.png",
      width: 800,
      height: 600,
      browser: "auto",
      timeout: 1_000,
    },
  ]);
  expect(capturePage).toHaveBeenCalledWith([
    expect.objectContaining({ timeout: 700, reportedTimeout: 1_000 }),
  ]);
  await batchSession.close();

  capturePage.mockResolvedValue([layout, layout, layout]);
  const multiPageSession = createScreenshotCaptureSession(
    createDependencies({
      now: () => currentTime,
      which: vi.fn(async (command) =>
        command === "chromium" ? "/usr/bin/chromium" : undefined
      ),
      createBrowserScreenshotSession: vi.fn(async () => {
        currentTime += 300;
        return browserSession;
      }),
    })
  );
  await multiPageSession.capturePage([
    {
      url: "https://example.com/one",
      output: "one.png",
      width: 800,
      height: 600,
      browser: "auto",
      timeout: 1_000,
    },
    {
      url: "https://example.com/two",
      output: "two.png",
      width: 800,
      height: 600,
      browser: "auto",
      timeout: 1_000,
    },
    {
      url: "https://example.com/one",
      output: "one-again.png",
      width: 800,
      height: 600,
      browser: "auto",
      timeout: 1_000,
    },
  ]);
  expect(capturePage).toHaveBeenLastCalledWith([
    expect.objectContaining({ timeout: 700, reportedTimeout: 1_000 }),
    expect.objectContaining({ timeout: 1_000, reportedTimeout: 1_000 }),
    expect.objectContaining({ timeout: 1_000, reportedTimeout: 1_000 }),
  ]);
  await multiPageSession.close();

  const exhaustedSession = createScreenshotCaptureSession(
    createDependencies({
      now: () => currentTime,
      which: vi.fn(async (command) =>
        command === "chromium" ? "/usr/bin/chromium" : undefined
      ),
      createBrowserScreenshotSession: vi.fn(async () => {
        currentTime += 1_200;
        return browserSession;
      }),
    })
  );
  await expect(
    exhaustedSession.capture({
      url: "https://example.com",
      output: "page.png",
      width: 800,
      height: 600,
      browser: "auto",
      timeout: 1_000,
    })
  ).rejects.toMatchObject({
    code: "SCREENSHOT_TIMEOUT",
    message: "Screenshot capture did not finish within 1000ms.",
  });
  await exhaustedSession.close();

  currentTime = 2_000;
  const defaultTimeoutSession = createScreenshotCaptureSession(
    createDependencies({
      now: () => currentTime,
      which: vi.fn(async (command) =>
        command === "chromium" ? "/usr/bin/chromium" : undefined
      ),
      createBrowserScreenshotSession: vi.fn(async () => {
        currentTime += 400;
        return browserSession;
      }),
    })
  );
  await defaultTimeoutSession.capture({
    url: "https://example.com",
    output: "page.png",
    width: 800,
    height: 600,
    browser: "auto",
  });
  expect(capture).toHaveBeenLastCalledWith(
    expect.objectContaining({ timeout: 29_600 })
  );
  await defaultTimeoutSession.close();

  currentTime = 3_000;
  const createFormBrowserSession = vi.fn(async () => {
    currentTime += 400;
    return { ...browserSession, submitForm };
  });
  const submitForm = vi.fn(async () => ({
    status: "submitted" as const,
    results: [],
    errors: [],
    exchanges: [],
    pageUrl: "https://example.com",
    correlationId: "test",
  }));
  const formSession = createScreenshotCaptureSession(
    createDependencies({
      now: () => currentTime,
      which: vi.fn(async (command) =>
        command === "chromium" ? "/usr/bin/chromium" : undefined
      ),
      createBrowserScreenshotSession: createFormBrowserSession,
    })
  );
  await formSession.submitForm({
    url: "https://example.com",
    selector: "form",
    values: [],
    timeout: 1_000,
    reportedTimeout: 2_000,
    browser: "auto",
  });
  expect(createFormBrowserSession).toHaveBeenCalledWith(
    expect.objectContaining({ reportedTimeout: 2_000 }),
    expect.anything()
  );
  expect(submitForm).toHaveBeenCalledWith(
    expect.objectContaining({ timeout: 600, reportedTimeout: 2_000 })
  );
  await formSession.close();
});

test("reports the original timeout after a reusable capture budget expires", async () => {
  let now = 0;
  const layout = {
    viewportWidth: 800,
    viewportHeight: 600,
    contentWidth: 800,
    contentHeight: 600,
    horizontalOverflow: false,
  };
  const browserSession = {
    capture: vi.fn(async () => layout),
    capturePage: vi.fn(async () => [layout]),
    close: vi.fn(async () => undefined),
  };
  const dependencies = createDependencies({
    now: () => now,
    which: vi.fn(async (command) =>
      command === "chromium" ? "/usr/bin/chromium" : undefined
    ),
    createBrowserScreenshotSession: vi.fn(async () => browserSession),
    readArtifactByte: vi.fn(async () => 1),
  });
  const session = createScreenshotCaptureSession(dependencies);
  const options = {
    url: "https://example.com",
    output: "page.png",
    width: 800,
    height: 600,
    browser: "auto" as const,
    timeout: 100,
  };
  await session.capture(options);

  now = 1_000;
  dependencies.now = vi
    .fn()
    .mockReturnValueOnce(now)
    .mockReturnValueOnce(now + 101);
  await expect(
    session.capture({ ...options, reportedTimeout: 200 })
  ).rejects.toMatchObject({
    code: "SCREENSHOT_TIMEOUT",
    message: "Screenshot capture did not finish within 200ms.",
  });
  await session.close();
});

test("reports Form submission timeout after browser startup", async () => {
  let now = 0;
  const layout = {
    viewportWidth: 800,
    viewportHeight: 600,
    contentWidth: 800,
    contentHeight: 600,
    horizontalOverflow: false,
  };
  const browserSession = {
    capture: vi.fn(async () => layout),
    capturePage: vi.fn(async () => [layout]),
    submitForm: vi.fn(async () => ({
      status: "submitted" as const,
      results: [],
      errors: [],
      exchanges: [],
      pageUrl: "https://example.com",
      correlationId: "test",
    })),
    close: vi.fn(async () => undefined),
  };
  const dependencies = createDependencies({
    now: () => now,
    which: vi.fn(async (command) =>
      command === "chromium" ? "/usr/bin/chromium" : undefined
    ),
    createBrowserScreenshotSession: vi.fn(async () => {
      now += 1_001;
      return browserSession;
    }),
  });
  const session = createScreenshotCaptureSession(dependencies);

  await expect(
    session.submitForm({
      url: "https://example.com",
      selector: "form",
      values: [],
      timeout: 1_000,
      browser: "auto",
    })
  ).rejects.toMatchObject({
    code: "SCREENSHOT_TIMEOUT",
    message: "Preview Form submission did not finish within 1000ms.",
  });
  await session.close();
});

test("reports Form timeout when browser fallback exhausts the startup budget", async () => {
  let now = 0;
  const createBrowserScreenshotSession = vi.fn(async () => {
    now += 1_001;
    throw new BrowserStartupError("Chromium startup timed out.");
  });
  const dependencies = createDependencies({
    now: () => now,
    which: vi.fn(async (command) =>
      command === "chromium"
        ? "/usr/bin/chromium"
        : command === "google-chrome"
          ? "/usr/bin/google-chrome"
          : undefined
    ),
    createBrowserScreenshotSession,
  });
  const session = createScreenshotCaptureSession(dependencies);

  await expect(
    session.submitForm({
      url: "https://example.com",
      selector: "form",
      values: [],
      timeout: 1_000,
      reportedTimeout: 2_000,
      browser: "auto",
    })
  ).rejects.toMatchObject({
    code: "SCREENSHOT_TIMEOUT",
    message: "Preview Form submission did not finish within 2000ms.",
  });
  expect(createBrowserScreenshotSession).toHaveBeenCalledOnce();
  await session.close();
});

test("reports failed browser startup without relaunching the same executable", async () => {
  const spawnBrowser = vi.fn(() => ({
    kill: vi.fn(() => true),
    once: vi.fn((event: string, listener: (error: Error) => void) => {
      if (event === "error") {
        setTimeout(() => listener(new Error("spawn failed")), 0);
      }
    }),
  }));
  const dependencies = createDependencies({
    access: vi.fn(async (path) => {
      if (path === "/usr/bin/chromium") {
        return;
      }
      throw new Error("missing");
    }),
    which: vi.fn(async (command) =>
      command === "chromium" ? "/usr/bin/chromium" : undefined
    ),
    spawnBrowser: spawnBrowser as never,
  });
  const session = createScreenshotCaptureSession(dependencies);
  const options = {
    url: "https://example.com",
    width: 800,
    height: 600,
    browser: "auto" as const,
    timeout: 100,
  };

  await expect(session.capture(options)).rejects.toMatchObject({
    code: "BROWSER_STARTUP_FAILED",
    message: expect.stringContaining("/usr/bin/chromium"),
  });
  await expect(session.capture(options)).rejects.toMatchObject({
    code: "BROWSER_STARTUP_FAILED",
    message: expect.stringContaining("/usr/bin/chromium"),
  });
  await session.close();
  expect(spawnBrowser).toHaveBeenCalledTimes(2);
});

test.each(["capture", "capturePage"] as const)(
  "falls back for %s when the preferred browser exits during startup",
  async (method) => {
    const browserSession = {
      capture: vi.fn(),
      capturePage: vi.fn(async () => [
        {
          navigation: genericNavigation,
          viewportWidth: 800,
          viewportHeight: 600,
          contentWidth: 800,
          contentHeight: 600,
          horizontalOverflow: false,
        },
      ]),
      close: vi.fn(async () => undefined),
    };
    const createBrowserScreenshotSession = vi.fn(async (options) => {
      if (options.browserPath === "/usr/bin/chromium") {
        throw new BrowserStartupError(
          "Browser exited before its DevTools endpoint became ready (signal SIGABRT)."
        );
      }
      return browserSession;
    });
    const dependencies = createDiscoveredBrowserDependencies({
      createBrowserScreenshotSession,
    });
    const session = createScreenshotCaptureSession(dependencies);

    const options = {
      url: "https://example.com",
      width: 800,
      height: 600,
      browser: "auto" as const,
    };
    const result =
      method === "capture"
        ? await session.capture(options)
        : (await session.capturePage([options]))[0];

    expect(result.browser.path).toBe(chromePath);
    expect(createBrowserScreenshotSession).toHaveBeenCalledTimes(2);
    await session.close();
  }
);

test("counts failed browser startup time against the reusable capture timeout", async () => {
  let now = 0;
  const browserSession = {
    capture: vi.fn(async () => ({
      navigation: genericNavigation,
      viewportWidth: 800,
      viewportHeight: 600,
      contentWidth: 800,
      contentHeight: 600,
      horizontalOverflow: false,
    })),
    capturePage: vi.fn(async () => []),
    close: vi.fn(async () => undefined),
  };
  const createBrowserScreenshotSession = vi.fn(async (options) => {
    if (options.browserPath === chromiumPath) {
      now += 400;
      throw new BrowserStartupError("Chromium startup timed out.");
    }
    return browserSession;
  });
  const dependencies = createDiscoveredBrowserDependencies({
    now: () => now,
    createBrowserScreenshotSession,
  });
  const session = createScreenshotCaptureSession(dependencies);

  await session.capture({
    url: "https://example.com",
    width: 800,
    height: 600,
    browser: "auto",
    timeout: 1000,
  });

  expect(
    createBrowserScreenshotSession.mock.calls.map(
      ([options]) => options.timeout
    )
  ).toEqual([1000, 600]);
  expect(browserSession.capture).toHaveBeenCalledWith(
    expect.objectContaining({ timeout: 600 })
  );
  await session.close();
});

test("does not start a fallback browser for an explicit browser path", async () => {
  const createBrowserScreenshotSession = vi.fn(async () => {
    throw new BrowserStartupError("Chromium exited with signal SIGABRT.", {
      processExit: { signal: "SIGABRT" },
      diagnostic: {
        stage: "browser-startup",
        reason: "browser_ipc_permission_denied",
        message: "The operating system denied browser IPC or socket access.",
      },
    });
  });
  const dependencies = createDependencies({
    which: vi.fn(async (command) =>
      command === "google-chrome" ? "/usr/bin/google-chrome" : undefined
    ),
    createBrowserScreenshotSession,
  });
  const session = createScreenshotCaptureSession(dependencies);

  await expect(
    session.capture({
      url: "https://example.com",
      width: 800,
      height: 600,
      browser: "auto",
      browserPath: "/usr/bin/chromium",
    })
  ).rejects.toMatchObject({
    code: "BROWSER_STARTUP_FAILED",
    processExit: { signal: "SIGABRT" },
    message: expect.stringContaining("/usr/bin/chromium"),
    diagnostic: {
      stage: "browser-startup",
      reason: "browser_ipc_permission_denied",
    },
    issues: [
      {
        code: "browser_ipc_permission_denied",
        constraint: "stage:browser-startup",
      },
    ],
  });
  expect(createBrowserScreenshotSession).toHaveBeenCalledTimes(1);
  await session.close();
});

test("reports how to recover when a selected browser fails during startup", async () => {
  const bravePath = "/usr/bin/brave-browser";
  const dependencies = createDependencies({
    access: vi.fn(async (path) => {
      if (path === bravePath) {
        return;
      }
      throw new Error("missing");
    }),
    which: vi.fn(async (command) =>
      command === "brave-browser" ? bravePath : undefined
    ),
    createBrowserScreenshotSession: vi.fn(async () => {
      throw new BrowserStartupError(
        "Browser exited before its DevTools endpoint became ready (signal SIGABRT)."
      );
    }),
  });
  const session = createScreenshotCaptureSession(dependencies);

  await expect(
    session.capture({
      url: "https://example.com",
      width: 800,
      height: 600,
      browser: "brave",
    })
  ).rejects.toMatchObject({
    code: "BROWSER_STARTUP_FAILED",
    message: expect.stringContaining('Retry with browser: "auto"'),
  });
  await session.close();
});

test("reports every browser that failed during startup", async () => {
  const createBrowserScreenshotSession = vi.fn(async (options) => {
    throw new BrowserStartupError(
      `Startup timed out for ${options.browserPath}`
    );
  });
  const dependencies = createDiscoveredBrowserDependencies({
    createBrowserScreenshotSession,
  });
  const session = createScreenshotCaptureSession(dependencies);

  await expect(
    session.capture({
      url: "https://example.com",
      width: 800,
      height: 600,
      browser: "auto",
    })
  ).rejects.toMatchObject({
    code: "BROWSER_STARTUP_FAILED",
    message: getBrowserStartupFailureMessage(
      (path) => `Startup timed out for ${path}`
    ),
  });
  expect(createBrowserScreenshotSession).toHaveBeenCalledTimes(2);
  await session.close();
});

test("reports concurrent browser startup failures once per executable", async () => {
  const createBrowserScreenshotSession = vi.fn(async (options) => {
    throw new BrowserStartupError(`Startup failed for ${options.browserPath}`);
  });
  const dependencies = createDiscoveredBrowserDependencies({
    createBrowserScreenshotSession,
  });
  const session = createScreenshotCaptureSession(dependencies);
  const options = {
    url: "https://example.com",
    width: 800,
    height: 600,
    browser: "auto" as const,
  };

  const results = await Promise.allSettled([
    session.capture(options),
    session.capture(options),
  ]);
  const messages = results.map((result) =>
    result.status === "rejected" && result.reason instanceof Error
      ? result.reason.message
      : undefined
  );
  const failureMessage = getBrowserStartupFailureMessage(
    (path) => `Startup failed for ${path}`
  );
  expect(messages).toEqual([failureMessage, failureMessage]);
  expect(createBrowserScreenshotSession).toHaveBeenCalledTimes(2);
  await session.close();
});

test("does not create a browser session after cleanup during discovery", async () => {
  let resolveBrowser: ((path: string) => void) | undefined;
  const browserPath = new Promise<string>((resolve) => {
    resolveBrowser = resolve;
  });
  const createBrowserScreenshotSession = vi.fn();
  const dependencies = createDependencies({
    which: vi.fn(async (command) =>
      command === "chromium" ? await browserPath : undefined
    ),
    createBrowserScreenshotSession,
  });
  const session = createScreenshotCaptureSession(dependencies);
  const capture = session.capture({
    url: "https://example.com",
    width: 800,
    height: 600,
    browser: "auto",
  });

  await session.close();
  resolveBrowser?.("/usr/bin/chromium");

  await expect(capture).rejects.toThrow(
    "Screenshot capture session is closed."
  );
  await expect(
    session.capture({
      url: "https://example.com",
      width: 800,
      height: 600,
      browser: "auto",
    })
  ).rejects.toThrow("Screenshot capture session is closed.");
  expect(createBrowserScreenshotSession).not.toHaveBeenCalled();
});

describe("browser installation", () => {
  test("does not offer install in json, mcp, ci, or non-interactive contexts", () => {
    expect(
      shouldOfferBrowserInstall({
        isInteractive: true,
        isJson: true,
        isMcp: false,
        env: {},
      })
    ).toBe(false);
    expect(
      shouldOfferBrowserInstall({
        isInteractive: true,
        isJson: false,
        isMcp: true,
        env: {},
      })
    ).toBe(false);
    expect(
      shouldOfferBrowserInstall({
        isInteractive: true,
        isJson: false,
        isMcp: false,
        env: { CI: "true" },
      })
    ).toBe(false);
    expect(
      shouldOfferBrowserInstall({
        isInteractive: false,
        isJson: false,
        isMcp: false,
        env: {},
      })
    ).toBe(false);
  });

  test("returns platform install command for Chromium", async () => {
    const dependencies = createDependencies({
      which: vi.fn(async (command) =>
        command === "apt" || command === "sudo"
          ? `/usr/bin/${command}`
          : undefined
      ),
    });

    await expect(getChromiumInstallCommand(dependencies)).resolves.toEqual({
      command: "sudo",
      args: ["apt", "install", "-y", "chromium"],
      label: "sudo apt install -y chromium",
    });
  });

  test("does not offer Linux install command without sudo for non-root users", async () => {
    const dependencies = createDependencies({
      which: vi.fn(async (command) =>
        command === "apt" ? "/usr/bin/apt" : undefined
      ),
    });

    await expect(getChromiumInstallCommand(dependencies)).resolves.toBe(
      undefined
    );
  });

  test("uses root apt command without sudo", async () => {
    const dependencies = createDependencies({
      getuid: vi.fn(() => 0),
      which: vi.fn(async (command) =>
        command === "apt" ? "/usr/bin/apt" : undefined
      ),
    });

    await expect(getChromiumInstallCommand(dependencies)).resolves.toEqual({
      command: "apt",
      args: ["install", "-y", "chromium"],
      label: "apt install -y chromium",
    });
  });

  test("uses apt-get when apt is unavailable", async () => {
    const dependencies = createDependencies({
      which: vi.fn(async (command) => {
        if (command === "sudo") {
          return "/usr/bin/sudo";
        }
        if (command === "apt-get") {
          return "/usr/bin/apt-get";
        }
        return undefined;
      }),
    });

    await expect(getChromiumInstallCommand(dependencies)).resolves.toEqual({
      command: "sudo",
      args: ["apt-get", "install", "-y", "chromium"],
      label: "sudo apt-get install -y chromium",
    });
  });

  test("uses Homebrew install command on macOS", async () => {
    const dependencies = createDependencies({
      platform: "darwin",
      which: vi.fn(async (command) =>
        command === "brew" ? "/opt/homebrew/bin/brew" : undefined
      ),
    });

    await expect(getChromiumInstallCommand(dependencies)).resolves.toEqual({
      command: "brew",
      args: ["install", "--cask", "chromium"],
      label: "brew install --cask chromium",
    });
  });

  test("installs Chromium after confirmation and retries capture", async () => {
    let installed = false;
    const installCommand = vi.fn(async () => {
      installed = true;
    });
    const captureBrowserScreenshot = vi.fn(async () => undefined);
    const dependencies = createDependencies({
      access: vi.fn(async (path) => {
        if (path.startsWith("/usr/bin/") && installed === false) {
          throw new Error("missing");
        }
      }),
      which: vi.fn(async (command) => {
        if (command === "apt") {
          return "/usr/bin/apt";
        }
        if (command === "sudo") {
          return "/usr/bin/sudo";
        }
        if (command === "chromium") {
          return "/usr/bin/chromium";
        }
        return undefined;
      }),
      captureBrowserScreenshot,
      installCommand,
    });
    const confirmInstall = vi.fn(async () => true);

    await expect(
      captureScreenshotWithBrowserInstall(
        {
          url: "https://example.com",
          width: 1440,
          height: 900,
          browser: "auto",
          isJson: false,
          isMcp: false,
          isInteractive: true,
          confirmInstall,
        },
        dependencies
      )
    ).resolves.toMatchObject({
      browser: { path: "/usr/bin/chromium" },
    });
    expect(confirmInstall).toHaveBeenCalledOnce();
    expect(installCommand).toHaveBeenCalledWith("sudo", [
      "apt",
      "install",
      "-y",
      "chromium",
    ]);
    expect(captureBrowserScreenshot).toHaveBeenCalledWith(
      expect.objectContaining({
        browserPath: "/usr/bin/chromium",
        url: "https://example.com",
      })
    );
  });

  test("keeps original browser-not-found error when install is declined", async () => {
    const dependencies = createDependencies({
      access: vi.fn(async () => {
        throw new Error("missing");
      }),
      which: vi.fn(async (command) => {
        if (command === "apt") {
          return "/usr/bin/apt";
        }
        if (command === "sudo") {
          return "/usr/bin/sudo";
        }
        return undefined;
      }),
    });

    await expect(
      captureScreenshotWithBrowserInstall(
        {
          url: "https://example.com",
          width: 1440,
          height: 900,
          browser: "auto",
          isJson: false,
          isMcp: false,
          isInteractive: true,
          confirmInstall: vi.fn(async () => false),
        },
        dependencies
      )
    ).rejects.toBeInstanceOf(BrowserNotFoundError);
    expect(dependencies.installCommand).not.toHaveBeenCalled();
  });

  test("propagates install confirmation errors", async () => {
    const expectedError = new Error("cancelled");
    const dependencies = createDependencies({
      access: vi.fn(async () => {
        throw new Error("missing");
      }),
      which: vi.fn(async (command) => {
        if (command === "apt") {
          return "/usr/bin/apt";
        }
        if (command === "sudo") {
          return "/usr/bin/sudo";
        }
        return undefined;
      }),
    });

    await expect(
      captureScreenshotWithBrowserInstall(
        {
          url: "https://example.com",
          width: 1440,
          height: 900,
          browser: "auto",
          isJson: false,
          isMcp: false,
          isInteractive: true,
          confirmInstall: vi.fn(async () => {
            throw expectedError;
          }),
        },
        dependencies
      )
    ).rejects.toBe(expectedError);
  });

  test("rethrows browser not found when install is not allowed", async () => {
    const dependencies = createDependencies({
      access: vi.fn(async () => {
        throw new Error("missing");
      }),
    });

    await expect(
      captureScreenshotWithBrowserInstall(
        {
          url: "https://example.com",
          width: 1440,
          height: 900,
          browser: "auto",
          isJson: true,
          isMcp: false,
          isInteractive: true,
          confirmInstall: vi.fn(async () => true),
        },
        dependencies
      )
    ).rejects.toBeInstanceOf(BrowserNotFoundError);
  });

  test("reports unavailable browser auto-install separately", async () => {
    const dependencies = createDependencies({
      access: vi.fn(async () => {
        throw new Error("missing");
      }),
      which: vi.fn(async () => undefined),
    });

    await expect(
      captureScreenshotWithBrowserInstall(
        {
          url: "https://example.com",
          width: 1440,
          height: 900,
          browser: "auto",
          isJson: false,
          isMcp: false,
          isInteractive: true,
          confirmInstall: vi.fn(async () => true),
        },
        dependencies
      )
    ).rejects.toBeInstanceOf(BrowserInstallUnavailableError);
    expect(dependencies.installCommand).not.toHaveBeenCalled();
  });

  test("rethrows browser not found when install succeeds but rediscovery fails", async () => {
    const dependencies = createDependencies({
      access: vi.fn(async () => {
        throw new Error("missing");
      }),
      which: vi.fn(async (command) => {
        if (command === "apt") {
          return "/usr/bin/apt";
        }
        if (command === "sudo") {
          return "/usr/bin/sudo";
        }
        if (command === "chromium") {
          return "/usr/bin/chromium";
        }
        return undefined;
      }),
    });

    await expect(
      captureScreenshotWithBrowserInstall(
        {
          url: "https://example.com",
          width: 1440,
          height: 900,
          browser: "auto",
          isJson: false,
          isMcp: false,
          isInteractive: true,
          confirmInstall: vi.fn(async () => true),
        },
        dependencies
      )
    ).rejects.toBeInstanceOf(BrowserNotFoundError);
    expect(dependencies.installCommand).toHaveBeenCalledWith("sudo", [
      "apt",
      "install",
      "-y",
      "chromium",
    ]);
  });
});
