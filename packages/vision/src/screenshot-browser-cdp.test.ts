import { runInNewContext } from "node:vm";
import { Buffer } from "node:buffer";
import { expect, test, vi } from "vitest";
import {
  captureBrowserScreenshot,
  createBrowserScreenshotSession,
  type BrowserScreenshotDependencies,
} from "./browser";

class FakeBrowserStderr {
  readonly listeners: Array<(chunk: unknown) => void> = [];
  on = (_event: string, listener: (chunk: unknown) => void) => {
    this.listeners.push(listener);
    return this;
  };
  emit = (chunk: unknown) => {
    for (const listener of this.listeners) {
      listener(chunk);
    }
  };
}

class FakeBrowserProcess {
  readonly listeners = new Map<
    string,
    Array<(value?: unknown, signal?: unknown) => void>
  >();
  readonly stderr = new FakeBrowserStderr();
  kill = vi.fn((_signal?: NodeJS.Signals | number) => {
    this.emit("exit", 0);
    return true;
  });
  once = vi.fn((event: string, listener: (value?: unknown) => void) => {
    const listeners = this.listeners.get(event) ?? [];
    listeners.push(listener);
    this.listeners.set(event, listeners);
    return this;
  });
  emit = (event: string, value?: unknown, signal?: unknown) => {
    const listeners = this.listeners.get(event) ?? [];
    this.listeners.delete(event);
    for (const listener of listeners) {
      listener(value, signal);
    }
  };
}

class FakeWebSocket {
  readonly sentMethods: string[] = [];
  webglStatus: boolean | string = true;
  readonly sentMessages: Array<{
    id: number;
    method: string;
    params?: Record<string, unknown>;
  }> = [];
  readonly listeners = new Map<
    string,
    Array<(event: { data?: string }) => void>
  >();
  readonly status: number;
  readonly finalUrl?: string;
  readonly subframeStatus?: number;
  readonly readinessWidths?: number[];
  readonly lifecycleFrames: string[];
  readonly pendingFonts: boolean;
  readonly runtimeErrorScenario?:
    | "console-error"
    | "exception-error"
    | "exception-error-with-late-safe-path"
    | "stale-outgoing-error"
    | "hash-navigation-error";
  readonly exceptionUrl?: string;
  private navigationCount = 0;
  imageInspectionFinished = false;
  screenshotStartedBeforeImageInspectionFinished = false;
  private currentUrl = "about:blank";

  constructor(
    status = 200,
    finalUrl?: string,
    subframeStatus?: number,
    readinessWidths?: number[],
    lifecycleFrames = ["main"],
    pendingFonts = false,
    runtimeErrorScenario?: FakeWebSocket["runtimeErrorScenario"],
    exceptionUrl?: string
  ) {
    this.status = status;
    this.finalUrl = finalUrl;
    this.subframeStatus = subframeStatus;
    this.readinessWidths = readinessWidths;
    this.lifecycleFrames = lifecycleFrames;
    this.pendingFonts = pendingFonts;
    this.runtimeErrorScenario = runtimeErrorScenario;
    this.exceptionUrl = exceptionUrl;
    setTimeout(() => this.emit("open"), 0);
  }

  addEventListener = (
    event: string,
    listener: (event: { data?: string }) => void
  ) => {
    const listeners = this.listeners.get(event) ?? [];
    listeners.push(listener);
    this.listeners.set(event, listeners);
  };

  close = vi.fn();

  send = (data: string) => {
    const message = JSON.parse(data) as {
      id: number;
      method: string;
      params?: Record<string, unknown>;
    };
    this.sentMessages.push(message);
    this.sentMethods.push(message.method);
    const respond = (result: unknown = {}) => {
      this.emit("message", {
        data: JSON.stringify({ id: message.id, result }),
      });
    };
    if (
      message.method === "Runtime.evaluate" &&
      typeof message.params?.expression === "string" &&
      message.params.expression.includes("rootMarkerPresent")
    ) {
      if (
        this.pendingFonts &&
        message.params.expression.includes("document.fonts?.ready")
      ) {
        return;
      }
      const hasPageMetadata = message.params.expression.includes(
        '"rootMarkerAttribute":"data-site"'
      );
      setTimeout(
        () =>
          respond({
            result: {
              value: {
                documentReadyState: "complete",
                ...(hasPageMetadata
                  ? {
                      pageMetadata: {
                        rootMarkerPresent: true,
                        id: "site",
                        version: 2,
                      },
                    }
                  : {}),
                width: this.readinessWidths?.shift() ?? 813,
                height: 2346,
              },
            },
          }),
        0
      );
      return;
    }
    if (
      message.method === "Runtime.evaluate" &&
      typeof message.params?.expression === "string" &&
      message.params.expression.includes("Array.from(document.fonts)")
    ) {
      setTimeout(() => respond({ result: { value: ["Test Font"] } }), 0);
      return;
    }
    if (
      message.method === "Runtime.evaluate" &&
      message.params?.expression === "window.location.href"
    ) {
      setTimeout(() => respond({ result: { value: this.currentUrl } }), 0);
      return;
    }
    if (
      message.method === "Runtime.evaluate" &&
      typeof message.params?.expression === "string" &&
      message.params.expression.includes("document.documentElement.scrollWidth")
    ) {
      setTimeout(
        () =>
          respond({
            result: {
              value: {
                scrollWidth: 813,
                scrollHeight: 2346,
                horizontalOverflowSuppressed: true,
                documentType: "text/html",
              },
            },
          }),
        0
      );
      return;
    }
    if (
      message.method === "Runtime.evaluate" &&
      typeof message.params?.expression === "string" &&
      message.params.expression.includes("parseOpaqueRgb")
    ) {
      setTimeout(
        () =>
          respond({
            result: {
              value: [
                {
                  instanceId: "hero-title",
                  tagName: "h1",
                  foreground: "rgb(120, 120, 120)",
                  background: "rgb(255, 255, 255)",
                  ratio: 4.42,
                  requiredRatio: 4.5,
                  fontSize: 16,
                  fontWeight: 400,
                },
              ],
            },
          }),
        0
      );
      return;
    }
    if (
      message.method === "Runtime.evaluate" &&
      typeof message.params?.expression === "string" &&
      message.params.expression.includes("const overlapLimit")
    ) {
      setTimeout(
        () =>
          respond({
            result: {
              value: {
                total: 2,
                sampled: 2,
                truncated: false,
                elements: [
                  {
                    instanceId: "hero",
                    tagName: "section",
                    x: 0,
                    y: 0,
                    width: 800,
                    height: 600,
                    visible: true,
                    clippedX: false,
                    clippedY: true,
                    overlapsWith: ["overlay"],
                  },
                  {
                    instanceId: "overlay",
                    tagName: "div",
                    x: 0,
                    y: 0,
                    width: 100,
                    height: 100,
                    visible: false,
                    hiddenReason: "display",
                    clippedX: false,
                    clippedY: false,
                    overlapsWith: [],
                  },
                ],
              },
            },
          }),
        0
      );
      return;
    }
    if (
      message.method === "Runtime.evaluate" &&
      typeof message.params?.expression === "string" &&
      message.params.expression.includes("__webstudioWebGLReady")
    ) {
      setTimeout(() => respond({ result: { value: this.webglStatus } }), 0);
      return;
    }
    if (
      message.method === "Runtime.evaluate" &&
      typeof message.params?.expression === "string" &&
      message.params.expression.includes("document.querySelector")
    ) {
      setTimeout(() => respond({ result: { value: true } }), 0);
      return;
    }
    if (
      message.method === "Runtime.evaluate" &&
      typeof message.params?.expression === "string" &&
      message.params.expression.includes(
        'performance.getEntriesByType("resource")'
      )
    ) {
      setTimeout(
        () =>
          respond({
            result: {
              value: [
                {
                  pathname: "/styles.css",
                  initiatorType: "link",
                  transferSize: 12000,
                  encodedBodySize: 11000,
                  decodedBodySize: 40000,
                  duration: 25,
                  renderBlockingStatus: "blocking",
                },
                {
                  pathname: "/fonts/brand.ttf",
                  initiatorType: "css",
                  transferSize: 80000,
                  encodedBodySize: 79000,
                  decodedBodySize: 79000,
                  duration: 40,
                },
              ],
            },
          }),
        0
      );
      return;
    }
    if (
      message.method === "Runtime.evaluate" &&
      typeof message.params?.expression === "string" &&
      message.params.expression.includes("Array.from(document.images")
    ) {
      setTimeout(() => {
        this.imageInspectionFinished = true;
        respond({
          result: {
            value: [
              {
                instanceId: "hero-image",
                sourcePathname: "/assets/hero.png",
                loading: "eager",
                complete: true,
                naturalWidth: 2400,
                naturalHeight: 1600,
                selectedSourceWidth: 1200,
                selectedSourceHeight: 800,
                renderedWidth: 600,
                renderedHeight: 400,
                top: 1000,
              },
            ],
          },
        });
      }, 0);
      return;
    }
    if (message.method === "Page.captureScreenshot") {
      this.screenshotStartedBeforeImageInspectionFinished =
        this.imageInspectionFinished === false;
      setTimeout(
        () =>
          respond({
            data: Buffer.from("fake-png").toString("base64"),
          }),
        0
      );
      return;
    }
    if (message.method === "Page.getLayoutMetrics") {
      setTimeout(
        () =>
          respond({
            cssContentSize: {
              x: 0,
              y: 0,
              width: 812.4,
              height: 2345.6,
            },
            cssLayoutViewport: {
              clientWidth: 800,
              clientHeight: 600,
            },
          }),
        0
      );
      return;
    }
    setTimeout(() => {
      const navigationNumber = this.navigationCount + 1;
      const sameDocumentNavigation =
        message.method === "Page.navigate" &&
        this.runtimeErrorScenario === "hash-navigation-error" &&
        navigationNumber === 2;
      respond(
        message.method === "Page.navigate"
          ? sameDocumentNavigation
            ? { frameId: "main" }
            : { frameId: "main", loaderId: "main-loader" }
          : {}
      );
      if (message.method === "Page.navigate") {
        this.navigationCount = navigationNumber;
        const executionContextId = navigationNumber;
        if (!sameDocumentNavigation) {
          this.emit("message", {
            data: JSON.stringify({
              method: "Runtime.executionContextCreated",
              params: {
                context: {
                  id: executionContextId,
                  auxData: { frameId: "main", isDefault: true },
                },
              },
            }),
          });
        }
        const requestedUrl = String(message.params?.url);
        this.currentUrl = this.finalUrl ?? requestedUrl;
        if (this.currentUrl !== requestedUrl) {
          this.emit("message", {
            data: JSON.stringify({
              method: "Network.requestWillBeSent",
              params: {
                type: "Document",
                frameId: "main",
                redirectResponse: { url: requestedUrl },
              },
            }),
          });
        }
        this.emit("message", {
          data: JSON.stringify({
            method: "Network.responseReceived",
            params: {
              type: "Document",
              frameId: "main",
              response: {
                url: this.currentUrl,
                status: this.status,
                statusText: this.status === 404 ? "Not Found" : "OK",
                mimeType: "text/html",
              },
            },
          }),
        });
        if (this.subframeStatus !== undefined) {
          this.emit("message", {
            data: JSON.stringify({
              method: "Network.responseReceived",
              params: {
                type: "Document",
                frameId: "child",
                response: {
                  url: "https://embed.example/frame",
                  status: this.subframeStatus,
                  statusText: "Forbidden",
                  mimeType: "text/html",
                },
              },
            }),
          });
        }
        const shouldLogError =
          this.runtimeErrorScenario === "console-error" ||
          this.runtimeErrorScenario === "exception-error" ||
          this.runtimeErrorScenario === "exception-error-with-late-safe-path" ||
          ((this.runtimeErrorScenario === "stale-outgoing-error" ||
            sameDocumentNavigation) &&
            navigationNumber === 2);
        if (shouldLogError) {
          const isException = this.runtimeErrorScenario !== "console-error";
          const urls =
            this.runtimeErrorScenario === "exception-error-with-late-safe-path"
              ? [
                  "https://example.com/private/customer-123.js",
                  "https://example.com/assets/app.js?token=private",
                ]
              : [
                  this.exceptionUrl ??
                    "https://user:pass@example.com/assets/exception.js?token=private#fragment",
                ];
          for (const url of urls) {
            this.emit("message", {
              data: JSON.stringify({
                method: isException
                  ? "Runtime.exceptionThrown"
                  : "Runtime.consoleAPICalled",
                params: isException
                  ? {
                      exceptionDetails: {
                        executionContextId:
                          this.runtimeErrorScenario === "exception-error"
                            ? executionContextId
                            : 1,
                        url,
                        lineNumber: 6,
                      },
                    }
                  : { type: "error", executionContextId },
              }),
            });
          }
        }
        for (const frameId of sameDocumentNavigation
          ? []
          : this.lifecycleFrames) {
          this.emit("message", {
            data: JSON.stringify({
              method: "Page.lifecycleEvent",
              params: {
                name: "networkIdle",
                frameId,
                loaderId:
                  frameId === "main" ? "main-loader" : `${frameId}-loader`,
              },
            }),
          });
        }
      }
    }, 0);
  };

  emit = (event: string, payload: { data?: string } = {}) => {
    for (const listener of this.listeners.get(event) ?? []) {
      listener(payload);
    }
  };
}

class HangingWebSocket extends FakeWebSocket {
  send = () => {
    this.sentMethods.push("unanswered");
  };
}

class ClosingWebSocket extends FakeWebSocket {
  send = () => {
    setTimeout(() => this.emit("close"), 0);
  };
}

class DelayedNavigationWebSocket extends FakeWebSocket {
  constructor() {
    super();
    const send = this.send;
    this.send = (data) => {
      const message = JSON.parse(data) as {
        method: string;
        params?: { url?: string };
      };
      if (
        message.method === "Page.navigate" &&
        message.params?.url?.endsWith("/two")
      ) {
        setTimeout(() => send.call(this, data), 180);
        return;
      }
      send.call(this, data);
    };
  }
}

class CrashingWebSocket extends FakeWebSocket {
  readonly #browserProcess: FakeBrowserProcess;
  readonly #delayMs: number;
  #crashed = false;

  constructor(browserProcess: FakeBrowserProcess, delayMs = 0) {
    super();
    this.#browserProcess = browserProcess;
    this.#delayMs = delayMs;
  }

  send = () => {
    if (this.#crashed === false) {
      this.#crashed = true;
      setTimeout(() => this.#browserProcess.emit("exit", 1), this.#delayMs);
    }
  };
}

class NeverOpeningWebSocket {
  readonly listeners = new Map<
    string,
    Array<(event: { data?: string }) => void>
  >();
  addEventListener = (
    event: string,
    listener: (event: { data?: string }) => void
  ) => {
    const listeners = this.listeners.get(event) ?? [];
    listeners.push(listener);
    this.listeners.set(event, listeners);
  };
  close = vi.fn();
  send = vi.fn();
}

class NavigationErrorWebSocket extends FakeWebSocket {
  send = (data: string) => {
    const message = JSON.parse(data) as {
      id: number;
      method: string;
      params?: Record<string, unknown>;
    };
    this.sentMethods.push(message.method);
    if (message.method === "Page.navigate") {
      setTimeout(
        () =>
          this.emit("message", {
            data: JSON.stringify({
              id: message.id,
              result: { errorText: "Cannot navigate to invalid URL" },
            }),
          }),
        0
      );
      return;
    }
    setTimeout(
      () =>
        this.emit("message", {
          data: JSON.stringify({ id: message.id, result: {} }),
        }),
      0
    );
  };
}

const createDependencies = ({
  browserProcess = new FakeBrowserProcess(),
  socket = new FakeWebSocket(),
  fetch,
}: {
  browserProcess?: FakeBrowserProcess;
  socket?: FakeWebSocket;
  fetch?: BrowserScreenshotDependencies["fetch"];
} = {}): BrowserScreenshotDependencies => {
  const defaultFetch = vi.fn(async (url: string) => ({
    json: async () =>
      url.includes("/json/new?")
        ? {
            id: "target-1",
            type: "page",
            webSocketDebuggerUrl: "ws://127.0.0.1:9222/page/created",
          }
        : {},
  })) as unknown as typeof globalThis.fetch;
  return {
    platform: process.platform,
    spawnBrowser: vi.fn(
      () => browserProcess
    ) as unknown as BrowserScreenshotDependencies["spawnBrowser"],
    mkdtemp: vi.fn(
      async () => "/tmp/vision-browser-test"
    ) as unknown as BrowserScreenshotDependencies["mkdtemp"],
    readFile: vi.fn(
      async () => "9222\n/devtools/browser/1\n"
    ) as unknown as BrowserScreenshotDependencies["readFile"],
    writeFile: vi.fn(async () => undefined),
    rm: vi.fn(async () => undefined),
    fetch: fetch ?? defaultFetch,
    createWebSocket: vi.fn(() => socket as unknown as WebSocket),
  };
};

test("captures through DevTools with lifecycle and selector waits", async () => {
  const browserProcess = new FakeBrowserProcess();
  const socket = new FakeWebSocket();
  const dependencies = createDependencies({ browserProcess, socket });

  await captureBrowserScreenshot(
    {
      url: "https://example.com",
      output: "/tmp/current.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      uid: 1000,
      disableSandbox: true,
      waitUntil: "networkidle",
      waitForSelector: "#ready",
      pageMetadata: {
        rootMarkerAttribute: "data-site",
        idAttribute: "data-site",
        versionAttribute: "data-site-version",
      },
      instanceIdAttribute: "data-instance-id",
      waitForTimeout: 0,
      timeout: 1000,
    },
    dependencies
  );

  expect(dependencies.spawnBrowser).toHaveBeenCalledWith(
    "/usr/bin/chromium",
    expect.arrayContaining([
      "--headless=new",
      "--disable-gpu",
      "--disable-background-timer-throttling",
      "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding",
      "--remote-debugging-port=0",
      "--user-data-dir=/tmp/vision-browser-test",
      "--window-size=800,600",
      "--no-sandbox",
      "about:blank",
    ])
  );
  expect(dependencies.fetch).toHaveBeenCalledWith(
    "http://127.0.0.1:9222/json/new?about:blank",
    { method: "PUT" }
  );
  expect(dependencies.createWebSocket).toHaveBeenCalledWith(
    "ws://127.0.0.1:9222/page/created"
  );
  expect(socket.sentMethods).toEqual(
    expect.arrayContaining([
      "Page.enable",
      "Runtime.enable",
      "Page.setLifecycleEventsEnabled",
      "Emulation.setDeviceMetricsOverride",
      "Page.navigate",
      "Runtime.evaluate",
      "Page.captureScreenshot",
    ])
  );
  expect(
    socket.sentMessages.some(
      (message) =>
        message.method === "Runtime.evaluate" &&
        String(message.params?.expression).includes(
          '"rootMarkerAttribute":"data-site"'
        )
    )
  ).toBe(true);
  expect(dependencies.writeFile).toHaveBeenCalledWith(
    "/tmp/current.png",
    Buffer.from("fake-png")
  );
  expect(socket.close).toHaveBeenCalled();
  expect(browserProcess.kill).toHaveBeenCalled();
  expect(dependencies.rm).toHaveBeenCalledWith("/tmp/vision-browser-test", {
    recursive: true,
    force: true,
  });
});

test("observes WebGL before scripts run and only captures after the target draws", async () => {
  const socket = new FakeWebSocket();
  const dependencies = createDependencies({
    browserProcess: new FakeBrowserProcess(),
    socket,
  });
  await captureBrowserScreenshot(
    {
      url: "https://example.com/#other",
      output: "/tmp/current.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle",
      waitForWebGL: "#hero",
      waitForTimeout: 0,
      timeout: 1000,
    },
    dependencies
  );
  expect(vi.mocked(dependencies.spawnBrowser).mock.calls[0][1]).not.toContain(
    "--disable-gpu"
  );
  const start = socket.sentMethods.indexOf(
    "Page.addScriptToEvaluateOnNewDocument"
  );
  expect(start).toBeGreaterThan(-1);
  expect(start).toBeLessThan(socket.sentMethods.indexOf("Page.navigate"));
  const wait = socket.sentMessages.findIndex(
    (message) =>
      message.method === "Runtime.evaluate" &&
      String(message.params?.expression).includes("#hero")
  );
  expect(wait).toBeGreaterThan(start);
  expect(wait).toBeLessThan(
    socket.sentMethods.indexOf("Page.captureScreenshot")
  );

  expect(
    socket.sentMessages.some((message) =>
      String(message.params?.expression).includes("location.hash.slice(1)")
    )
  ).toBe(false);

  // Run the two scripts as sent to Chromium. A linked program alone must
  // never qualify, and another getContext call must not lose a paused frame.
  const target = { contains: () => true, scrollIntoView: vi.fn() };
  let framebuffer: object | null = {};
  let program: object | null = {};
  const createContext = () => ({
    drawArrays: vi.fn(),
    drawElements: vi.fn(),
    DRAW_FRAMEBUFFER_BINDING: 1,
    CURRENT_PROGRAM: 2,
    getParameter: (key: number) => (key === 1 ? framebuffer : program),
    getProgramParameter: () => true,
    getError: () => 0,
    NO_ERROR: 0,
    isContextLost: () => false,
  });
  const gl = createContext();
  class Canvas {
    clientWidth = 100;
    clientHeight = 100;
    context: typeof gl | null;
    constructor(context: typeof gl | null) {
      this.context = context;
    }
    closest(selector: string) {
      return selector === "#hero" ? target : null;
    }
    getContext(_type: string) {
      return this.context;
    }
  }
  const page = {
    window: {},
    HTMLCanvasElement: Canvas,
    document: { querySelector: () => target },
  };
  runInNewContext(String(socket.sentMessages[start].params?.source), page);
  const ready = () =>
    runInNewContext(String(socket.sentMessages[wait].params?.expression), page);
  expect(ready()).toBe(false);
  expect(target.scrollIntoView).toHaveBeenCalled();
  new Canvas(null).getContext("webgl2");
  expect(ready()).toBe("WEBGL_UNAVAILABLE");
  const canvas = new Canvas(gl);
  canvas.getContext("webgl2");
  expect(ready()).toBe(false);
  gl.drawArrays(4, 0, 0);
  expect(ready()).toBe(false);
  gl.drawArrays(4, 0, 6);
  expect.soft(ready()).toBe(false);
  framebuffer = null;
  gl.drawArrays(4, 0, 6);
  program = null;
  canvas.getContext("webgl2");
  expect.soft(ready()).toBe(true);
  gl.isContextLost = () => true;
  expect(ready()).toBe("WEBGL_RENDER_FAILED");
  program = {};
  const unlinked = createContext();
  unlinked.getProgramParameter = () => false;
  new Canvas(unlinked).getContext("webgl2");
  unlinked.drawElements(4, 6, 0, 0);
  expect(ready()).toBe("WEBGL_RENDER_FAILED");
  const wrapped = createContext();
  wrapped.getError = vi.fn().mockReturnValueOnce(1282).mockReturnValue(0);
  const originalElements = wrapped.drawElements;
  new Canvas(wrapped).getContext("webgl2");
  const observed = wrapped.drawArrays;
  const appDraw = vi.fn((...args: number[]) => observed(...args));
  wrapped.drawArrays = appDraw;
  wrapped.drawArrays(4, 0, 6);
  expect.soft(wrapped.getError()).toBe(1282);
  expect.soft(wrapped.drawArrays).toBe(appDraw);
  expect.soft(wrapped.drawElements).toBe(originalElements);
  program = null;
  appDraw(4, 0, 6);
  expect(ready()).toBe(true);
});

test.each([
  [
    "WEBGL_UNAVAILABLE",
    "WebGL2 is unavailable. Try a Chrome or Chromium browser with hardware acceleration enabled.",
  ],
  [
    "WEBGL_RENDER_FAILED",
    "The WebGL canvas failed to render. Check the shader code and inputs.",
  ],
  [false, undefined],
] as const)(
  "does not save a blank screenshot on WebGL status %s",
  async (status, message) => {
    const socket = new FakeWebSocket();
    socket.webglStatus = status;
    const browserProcess = new FakeBrowserProcess();
    const dependencies = createDependencies({ browserProcess, socket });
    const promise = captureBrowserScreenshot(
      {
        url: "https://example.com",
        output: "/tmp/current.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "networkidle",
        waitForWebGL: "#hero",
        waitForTimeout: 0,
        timeout: 300,
      },
      dependencies
    );
    await expect(promise).rejects.toMatchObject(
      status
        ? {
            code: status,
            message,
            issues: [{ code: status, path: ["waitForWebGL"], message }],
          }
        : { code: "SCREENSHOT_TIMEOUT" }
    );
    expect(dependencies.writeFile).not.toHaveBeenCalled();
    expect(socket.close).toHaveBeenCalled();
    expect(browserProcess.kill).toHaveBeenCalled();
  }
);

test("rejects changes to the session GPU setting and mixed WebGL selectors in one batch", async () => {
  const dependencies = createDependencies();
  const options = {
    url: "https://example.com",
    output: "/tmp/current.png",
    width: 800,
    height: 600,
    browserPath: "/usr/bin/chromium",
    waitUntil: "networkidle" as const,
    waitForWebGL: "#hero",
    waitForTimeout: 0,
    timeout: 1000,
  };
  const session = await createBrowserScreenshotSession(options, dependencies);
  try {
    const expected = { code: "WEBGL_CAPTURE_CONFIG_MISMATCH" };
    await expect
      .soft(session.capture({ ...options, waitForWebGL: undefined }))
      .rejects.toMatchObject(expected);
    await expect
      .soft(
        session.capturePage([options, { ...options, waitForWebGL: "#other" }])
      )
      .rejects.toMatchObject(expected);
    expect(dependencies.writeFile).not.toHaveBeenCalled();
  } finally {
    await session.close();
  }
});

test("reports capture timeout when startup consumes the direct capture budget", async () => {
  let devToolsPortReady = false;
  let firstCall = true;
  const dateNow = vi.spyOn(Date, "now").mockImplementation(() => {
    if (firstCall) {
      firstCall = false;
      return 0;
    }
    return devToolsPortReady ? 100 : 20;
  });
  const dependencies = createDependencies();
  vi.mocked(dependencies.readFile).mockImplementation(async () => {
    devToolsPortReady = true;
    return "9222\n/devtools/browser/1\n";
  });

  try {
    await expect(
      captureBrowserScreenshot(
        {
          url: "https://example.com",
          output: "/tmp/current.png",
          width: 800,
          height: 600,
          browserPath: "/usr/bin/chromium",
          waitUntil: "load",
          waitForTimeout: 0,
          timeout: 100,
        },
        dependencies
      )
    ).rejects.toMatchObject({
      code: "SCREENSHOT_TIMEOUT",
      message: "Screenshot capture did not finish within 100ms.",
    });
  } finally {
    dateNow.mockRestore();
  }
});

test("deducts one-shot browser startup from the screenshot timeout", async () => {
  vi.useFakeTimers();
  try {
    const dependencies = createDependencies();
    dependencies.createWebSocket = vi.fn(
      () => new FakeWebSocket() as unknown as WebSocket
    );
    dependencies.mkdtemp = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      return "/tmp/vision-browser-test";
    }) as unknown as BrowserScreenshotDependencies["mkdtemp"];

    const capture = captureBrowserScreenshot(
      {
        url: "https://example.com",
        output: "/tmp/current.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        uid: 1000,
        waitUntil: "networkidle",
        waitForTimeout: 180,
        timeout: 200,
        startupTimeout: 100,
      },
      dependencies
    );
    const result = capture.then(
      () => undefined,
      (error: unknown) => error
    );
    await vi.advanceTimersByTimeAsync(200);
    const error = await result;
    expect(error).toMatchObject({ code: "SCREENSHOT_TIMEOUT" });
    expect((error as Error).message).toBe(
      "Page post-load wait did not finish within 200ms."
    );
    expect(dependencies.writeFile).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

test("reports the original timeout when one-shot startup exhausts a reduced budget", async () => {
  vi.useFakeTimers();
  try {
    const dependencies = createDependencies();
    vi.mocked(dependencies.readFile).mockRejectedValue(
      Object.assign(new Error("not ready"), { code: "ENOENT" })
    );
    const capture = captureBrowserScreenshot(
      {
        url: "https://example.com",
        output: "/tmp/current.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "load",
        waitForTimeout: 0,
        timeout: 50,
        reportedTimeout: 200,
        startupTimeout: 50,
      },
      dependencies
    );
    const rejection = expect(capture).rejects.toMatchObject({
      code: "SCREENSHOT_TIMEOUT",
      message: "Browser DevTools endpoint was not created within 200ms.",
    });
    await vi.advanceTimersByTimeAsync(50);
    await rejection;
  } finally {
    vi.useRealTimers();
  }
});

test("reports the original timeout when fragment scrolling exceeds the remaining budget", async () => {
  vi.useFakeTimers();
  try {
    const socket = new FakeWebSocket();
    const send = socket.send;
    socket.send = (data: string) => {
      const message = JSON.parse(data) as {
        method: string;
        params?: { expression?: string };
      };
      if (
        message.method === "Runtime.evaluate" &&
        message.params?.expression?.includes("location.hash.slice(1)")
      ) {
        socket.sentMethods.push("unanswered-fragment-scroll");
        return;
      }
      send(data);
    };
    const dependencies = createDependencies({ socket });
    const options = {
      url: "https://example.com/article#section",
      output: "/tmp/current.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle" as const,
      waitForTimeout: 0,
      timeout: 150,
      reportedTimeout: 200,
      startupTimeout: 100,
    };
    const session = await createBrowserScreenshotSession(options, dependencies);
    const capture = session.capture(options);
    const result = capture.then(
      () => undefined,
      (error: unknown) => error
    );

    await vi.advanceTimersByTimeAsync(150);
    const error = await result;
    expect(error).toMatchObject({ code: "SCREENSHOT_TIMEOUT" });
    expect((error as Error).message).toBe(
      "Page fragment target could not be scrolled into view within 200ms."
    );
    await session.close();
  } finally {
    vi.useRealTimers();
  }
});

test("scrolls to the URL fragment after the page settles", async () => {
  const socket = new FakeWebSocket();
  const dependencies = createDependencies({ socket });

  await captureBrowserScreenshot(
    {
      url: "https://example.com/article#section-2",
      output: "/tmp/current.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle",
      waitForTimeout: 0,
      timeout: 1000,
    },
    dependencies
  );

  const scrollIndex = socket.sentMessages.findIndex(
    (message) =>
      message.method === "Runtime.evaluate" &&
      String(message.params?.expression).includes("location.hash.slice(1)")
  );
  const screenshotIndex = socket.sentMessages.findIndex(
    (message) => message.method === "Page.captureScreenshot"
  );

  expect(scrollIndex).toBeGreaterThan(-1);
  expect(scrollIndex).toBeLessThan(screenshotIndex);
  const expression = String(
    socket.sentMessages[scrollIndex]?.params?.expression
  );
  expect(expression).toContain('scrollIntoView({ behavior: "instant" })');

  // Verify empty runtime location.hash returns false without querying or scrolling.
  const runScrollExpression = new Function(
    "location",
    "document",
    `return ${expression};`
  ) as (
    location: { hash: string },
    document: {
      getElementById: (id: string) => unknown;
      getElementsByName: (name: string) => unknown[];
    }
  ) => boolean;
  const scrollIntoView = vi.fn();
  const getElementById = vi.fn(() => ({ scrollIntoView }));
  const getElementsByName = vi.fn(() => [{ localName: "a", scrollIntoView }]);
  expect(
    runScrollExpression({ hash: "" }, { getElementById, getElementsByName })
  ).toBe(false);
  expect(
    runScrollExpression({ hash: "#" }, { getElementById, getElementsByName })
  ).toBe(false);
  expect(getElementById).not.toHaveBeenCalled();
  expect(getElementsByName).not.toHaveBeenCalled();
  expect(scrollIntoView).not.toHaveBeenCalled();

  expect(
    runScrollExpression(
      { hash: "#section-2" },
      { getElementById, getElementsByName }
    )
  ).toBe(true);
  expect(getElementById).toHaveBeenCalledWith("section-2");
  expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "instant" });
});

test("skips URL fragment scrolling for full-page captures and URLs without a fragment", async () => {
  for (const options of [
    {
      url: "https://example.com/article#section-2",
      fullPage: true,
    },
    {
      url: "https://example.com/article",
      fullPage: false,
    },
    {
      url: "https://example.com/article#",
      fullPage: false,
    },
  ]) {
    const socket = new FakeWebSocket();
    const dependencies = createDependencies({ socket });

    await captureBrowserScreenshot(
      {
        ...options,
        output: "/tmp/current.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "networkidle",
        waitForTimeout: 0,
        timeout: 1000,
      },
      dependencies
    );

    const scrollMessage = socket.sentMessages.find(
      (message) =>
        message.method === "Runtime.evaluate" &&
        String(message.params?.expression).includes("location.hash.slice(1)")
    );
    expect(scrollMessage).toBeUndefined();
  }
});

test("enforces one shared timeout budget across navigation, readiness, and screenshot stages", async () => {
  vi.useFakeTimers();
  try {
    const dependencies = createDependencies();
    dependencies.createWebSocket = vi.fn(() => {
      const socket = new FakeWebSocket();
      const originalSend = socket.send;
      socket.send = (data: string) => {
        const message = JSON.parse(data) as { id: number; method: string };
        if (message.method === "Page.navigate") {
          setTimeout(() => originalSend(data), 120);
          return;
        }
        if (message.method === "Page.captureScreenshot") {
          setTimeout(() => originalSend(data), 150);
          return;
        }
        originalSend(data);
      };
      return socket as unknown as WebSocket;
    });

    let settled:
      | { status: "resolved" | "rejected"; value: unknown }
      | undefined;
    const capturePromise = captureBrowserScreenshot(
      {
        url: "https://example.com/long-article",
        output: "/tmp/current.png",
        width: 1440,
        height: 900,
        fullPage: true,
        browserPath: "/usr/bin/chromium",
        waitUntil: "networkidle",
        waitForTimeout: 0,
        timeout: 200,
      },
      dependencies
    ).then(
      (value) => {
        settled = { status: "resolved", value };
      },
      (value: unknown) => {
        settled = { status: "rejected", value };
      }
    );

    await vi.advanceTimersByTimeAsync(200);
    expect(settled).toEqual({
      status: "rejected",
      value: expect.objectContaining({
        code: "SCREENSHOT_TIMEOUT",
        message:
          "Browser command Page.captureScreenshot did not finish within 200ms.",
      }),
    });
    await capturePromise;
  } finally {
    vi.useRealTimers();
  }
});

test("includes browser startup in the screenshot timeout budget", async () => {
  vi.useFakeTimers();
  try {
    const dependencies = createDependencies();
    vi.mocked(dependencies.mkdtemp).mockImplementation(async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 100));
      return "/tmp/vision-browser-test";
    });

    const capture = captureBrowserScreenshot(
      {
        url: "https://example.com",
        output: "/tmp/current.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "load",
        waitForTimeout: 0,
        timeout: 100,
      },
      dependencies
    );
    const rejection = expect(capture).rejects.toMatchObject({
      code: "SCREENSHOT_TIMEOUT",
      message: "Browser startup did not finish within 100ms.",
    });
    await vi.advanceTimersByTimeAsync(100);
    await rejection;
    expect(dependencies.spawnBrowser).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

test("shares one timeout budget across resized viewports of the same page", async () => {
  vi.useFakeTimers();
  try {
    const dependencies = createDependencies();
    let captureCount = 0;
    dependencies.createWebSocket = vi.fn(() => {
      const socket = new FakeWebSocket();
      const originalSend = socket.send;
      socket.send = (data: string) => {
        const message = JSON.parse(data) as { id: number; method: string };
        if (message.method === "Page.captureScreenshot") {
          captureCount += 1;
          setTimeout(() => originalSend(data), captureCount === 1 ? 110 : 120);
          return;
        }
        originalSend(data);
      };
      return socket as unknown as WebSocket;
    });
    const baseOptions = {
      url: "https://example.com/responsive",
      output: "/tmp/desktop.png",
      width: 1440,
      height: 900,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle" as const,
      waitForTimeout: 0,
      timeout: 200,
    };

    const sessionPromise = createBrowserScreenshotSession(
      baseOptions,
      dependencies
    );
    await vi.advanceTimersByTimeAsync(0);
    const session = await sessionPromise;
    try {
      let settled:
        | { status: "resolved" | "rejected"; value: unknown }
        | undefined;
      const pending = session
        .capturePage([
          baseOptions,
          {
            ...baseOptions,
            output: "/tmp/mobile.png",
            width: 390,
            height: 844,
          },
        ])
        .then(
          (value) => {
            settled = { status: "resolved", value };
          },
          (value: unknown) => {
            settled = { status: "rejected", value };
          }
        );

      await vi.advanceTimersByTimeAsync(200);
      expect(settled).toEqual({
        status: "rejected",
        value: expect.objectContaining({
          code: "SCREENSHOT_TIMEOUT",
          message:
            "Browser command Page.captureScreenshot did not finish within 200ms.",
        }),
      });
      await pending;
    } finally {
      await session.close();
    }
  } finally {
    vi.useRealTimers();
  }
});

test("preserves a successful capture when Windows profile cleanup stays busy", async () => {
  const browserProcess = new FakeBrowserProcess();
  const socket = new FakeWebSocket();
  const cleanupError = Object.assign(new Error("profile journal is busy"), {
    code: "EBUSY",
  });
  const dependencies = createDependencies({ browserProcess, socket });
  vi.mocked(dependencies.rm).mockRejectedValue(cleanupError);

  await expect(
    captureBrowserScreenshot(
      {
        url: "https://example.com",
        output: "/tmp/current.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "networkidle",
        waitForTimeout: 0,
        timeout: 1000,
      },
      dependencies
    )
  ).resolves.toMatchObject({
    viewportWidth: 800,
    viewportHeight: 600,
  });
  expect(dependencies.rm).toHaveBeenCalledWith(
    expect.any(String),
    expect.objectContaining({ maxRetries: 3, retryDelay: 50 })
  );
  expect(browserProcess.kill).toHaveBeenCalledOnce();
});

test("ignores lifecycle readiness from child frames", async () => {
  vi.useFakeTimers();
  try {
    const socket = new FakeWebSocket(200, undefined, undefined, undefined, [
      "child",
    ]);
    const capture = captureBrowserScreenshot(
      {
        url: "https://example.com",
        output: "/tmp/current.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "networkidle",
        waitForTimeout: 0,
        timeout: 1000,
      },
      createDependencies({ socket })
    );
    const result = capture.then(
      () => undefined,
      (error: unknown) => error
    );
    await vi.advanceTimersByTimeAsync(1000);
    expect(await result).toMatchObject({
      code: "SCREENSHOT_TIMEOUT",
      message: expect.stringContaining("Page did not reach networkidle"),
    });
  } finally {
    vi.useRealTimers();
  }
});

test("does not replay a form after an ambiguous browser failure", async () => {
  const socket = new FakeWebSocket();
  const send = socket.send;
  let submitCalls = 0;
  socket.send = (data: string) => {
    const message = JSON.parse(data) as {
      id: number;
      method: string;
      params?: { expression?: string };
    };
    if (
      message.method === "Runtime.evaluate" &&
      message.params?.expression?.includes(":scope > fieldset[disabled]")
    ) {
      setTimeout(
        () =>
          socket.emit("message", {
            data: JSON.stringify({
              id: message.id,
              result: {
                result: {
                  value: {
                    ready: true,
                    pageUrl: "http://127.0.0.1:5173/contact",
                  },
                },
              },
            }),
          }),
        0
      );
      return;
    }
    if (
      message.method === "Runtime.evaluate" &&
      message.params?.expression?.includes("requestSubmit")
    ) {
      submitCalls += 1;
      setTimeout(
        () =>
          socket.emit("message", {
            data: JSON.stringify({
              id: message.id,
              error: { message: "Browser connection lost" },
            }),
          }),
        0
      );
      return;
    }
    send(data);
    if (message.method === "Page.navigate") {
      setTimeout(
        () =>
          socket.emit("message", {
            data: JSON.stringify({
              method: "Page.lifecycleEvent",
              params: {
                name: "load",
                frameId: "main",
                loaderId: "main-loader",
              },
            }),
          }),
        1
      );
    }
  };
  const session = await createBrowserScreenshotSession(
    {
      url: "http://127.0.0.1:5173/contact",
      output: "/tmp/form.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "load",
      waitForTimeout: 0,
      timeout: 1000,
    },
    createDependencies({ socket })
  );

  const result = await session.submitForm!({
    url: "http://127.0.0.1:5173/contact",
    selector: "form",
    values: [{ name: "email", value: "me@example.com" }],
    timeout: 1000,
  });
  expect(result).toMatchObject({
    status: "unknown",
    correlationId: expect.any(String),
  });
  expect(submitCalls).toBe(1);
  await session.close();
});

const createFormSubmissionSocket = (
  initialUrl: string,
  observe: () => { pageUrl: string; formState: string; busy?: boolean },
  preSubmitFormState: string | null = "initial",
  navigationOnSubmit: "main" | "child" | false = false,
  navigationUrl = initialUrl,
  loadDelayMs = 1
) => {
  const socket = new FakeWebSocket(200, initialUrl);
  const send = socket.send;
  socket.send = (data: string) => {
    const message = JSON.parse(data) as {
      id: number;
      method: string;
      params?: { expression?: string };
    };
    const respond = (value: unknown) =>
      setTimeout(
        () =>
          socket.emit("message", {
            data: JSON.stringify({
              id: message.id,
              result: { result: { value } },
            }),
          }),
        0
      );
    if (message.method === "Runtime.evaluate") {
      const expression = message.params?.expression ?? "";
      if (expression.includes(":scope > fieldset[disabled]")) {
        respond({ ready: true, pageUrl: initialUrl });
        return;
      }
      if (expression.includes("requestSubmit")) {
        respond({ status: "dispatched", errors: [], preSubmitFormState });
        if (navigationOnSubmit) {
          setTimeout(
            () =>
              socket.emit("message", {
                data: JSON.stringify({
                  method: "Page.navigatedWithinDocument",
                  params: {
                    url: navigationUrl,
                    frameId: navigationOnSubmit === "main" ? "main" : "child",
                  },
                }),
              }),
            1
          );
        }
        return;
      }
      if (expression.includes("aria-busy")) {
        respond(observe());
        return;
      }
    }
    send(data);
    if (message.method === "Page.navigate") {
      setTimeout(
        () =>
          socket.emit("message", {
            data: JSON.stringify({
              method: "Page.lifecycleEvent",
              params: {
                name: "load",
                frameId: "main",
                loaderId: "main-loader",
              },
            }),
          }),
        loadDelayMs
      );
    }
  };
  return socket;
};

const createFormBrowserSession = (socket: FakeWebSocket) =>
  createBrowserScreenshotSession(
    {
      url: "http://127.0.0.1:5173/contact",
      output: "/tmp/form.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "load",
      waitForTimeout: 0,
      timeout: 30_000,
    },
    createDependencies({ socket })
  );

test("reports the original timeout while waiting for Form navigation", async () => {
  vi.useFakeTimers();
  let session: Awaited<ReturnType<typeof createFormBrowserSession>> | undefined;
  try {
    const socket = createFormSubmissionSocket(
      "http://127.0.0.1:5173/contact",
      () => ({
        pageUrl: "http://127.0.0.1:5173/contact",
        formState: "initial",
      }),
      "initial",
      false,
      undefined,
      100
    );
    session = await createFormBrowserSession(socket);
    const submit = session.submitForm!({
      url: "http://127.0.0.1:5173/contact",
      selector: "form",
      values: [],
      timeout: 50,
      reportedTimeout: 200,
    });
    const rejection = expect(submit).rejects.toMatchObject({
      code: "SCREENSHOT_TIMEOUT",
      message: "Page did not reach load within 200ms.",
    });
    await vi.advanceTimersByTimeAsync(50);
    await rejection;
  } finally {
    await session?.close();
    vi.useRealTimers();
  }
});

const createManagedFormSocket = ({
  body = JSON.stringify({ results: [{ status: 201, resourceId: "action" }] }),
  base64Encoded = false,
  bodyDelay = 0,
  unreadable = false,
  navigationGap = false,
  fastRedirect = false,
  interceptedBodyUnreadable = false,
  interceptedChild = false,
  unrelated,
}: {
  body?: string;
  base64Encoded?: boolean;
  bodyDelay?: number;
  unreadable?: boolean;
  navigationGap?: boolean | "stalled";
  fastRedirect?: boolean;
  interceptedBodyUnreadable?: boolean;
  interceptedChild?: boolean;
  unrelated?: { method: string; url: string; frameId: string };
} = {}) => {
  const url = "http://127.0.0.1:5173/contact";
  const socket = createFormSubmissionSocket(url, () => ({
    pageUrl: "http://127.0.0.1:5173/thanks?token=private-query#private-hash",
    formState: "initial",
    busy: false,
  }));
  const counters = {
    submissions: 0,
    reads: [] as string[],
    lateReads: 0,
    gaps: 0,
    interceptedReads: 0,
    continuedResponses: 0,
  };
  const emit = (method: string, params: unknown) =>
    socket.emit("message", { data: JSON.stringify({ method, params }) });
  const send = socket.send;
  let navigated = false;
  socket.send = (data) => {
    const message = JSON.parse(data) as {
      id: number;
      method: string;
      params?: { expression?: string; requestId?: string };
    };
    if (message.method === "Network.getResponseBody") {
      counters.reads.push(message.params!.requestId!);
      const tooLate = navigated;
      counters.lateReads += Number(tooLate);
      setTimeout(
        () =>
          socket.emit("message", {
            data: JSON.stringify({
              id: message.id,
              ...(tooLate || unreadable
                ? { error: { code: -32000, message: "Body unavailable" } }
                : { result: { body, base64Encoded } }),
            }),
          }),
        bodyDelay
      );
      return;
    }
    if (message.method === "Fetch.getResponseBody") {
      counters.interceptedReads += 1;
      setTimeout(
        () =>
          socket.emit("message", {
            data: JSON.stringify({
              id: message.id,
              ...(interceptedBodyUnreadable
                ? { error: { code: -32000, message: "Body unavailable" } }
                : {
                    result: {
                      body:
                        message.params?.requestId === "intercepted-child"
                          ? JSON.stringify({ results: [{ status: 418 }] })
                          : body,
                      base64Encoded,
                    },
                  }),
            }),
          }),
        0
      );
      return;
    }
    if (message.method === "Fetch.continueResponse") {
      counters.continuedResponses += 1;
      send(data);
      setTimeout(() => {
        navigated = true;
        emit("Page.frameNavigated", {
          frame: { id: "main", url: "http://127.0.0.1:5173/thanks" },
        });
      }, 0);
      return;
    }
    if (
      navigationGap &&
      message.method === "Runtime.evaluate" &&
      message.params?.expression?.includes("aria-busy") &&
      (counters.gaps++ === 0 || navigationGap === "stalled")
    ) {
      setTimeout(
        () =>
          socket.emit("message", {
            data: JSON.stringify({
              id: message.id,
              error: {
                code: -32000,
                message: "Execution context was destroyed",
              },
            }),
          }),
        0
      );
      return;
    }
    send(data);
    if (
      message.method === "Runtime.evaluate" &&
      message.params?.expression?.includes("form.requestSubmit(")
    ) {
      counters.submissions += 1;
      setTimeout(() => {
        if (unrelated) {
          emit("Network.requestWillBeSent", {
            requestId: "unrelated",
            frameId: unrelated.frameId,
            request: unrelated,
          });
          emit("Network.responseReceived", {
            requestId: "unrelated",
            frameId: unrelated.frameId,
            type: "Fetch",
            response: { status: 200, url: unrelated.url },
          });
          emit("Network.loadingFinished", { requestId: "unrelated" });
        }
        emit("Network.requestWillBeSent", {
          requestId: "managed",
          frameId: "main",
          request: {
            method: "POST",
            url: "http://127.0.0.1:5173/__ws-form/contact",
          },
        });
        emit("Network.responseReceived", {
          requestId: "managed",
          frameId: "main",
          type: "XHR",
          response: {
            status: 200,
            url: "http://127.0.0.1:5173/__ws-form/contact?token=private-query",
          },
        });
        if (unrelated) {
          emit("Network.requestWillBeSent", {
            requestId: "unrelated",
            frameId: unrelated.frameId,
            request: unrelated,
          });
          emit("Network.responseReceived", {
            requestId: "unrelated",
            frameId: unrelated.frameId,
            type: "Fetch",
            response: { status: 200, url: unrelated.url },
          });
          emit("Network.loadingFinished", { requestId: "unrelated" });
        }
        if (fastRedirect) {
          emit("Fetch.requestPaused", {
            requestId: "intercepted-managed",
            networkId: "managed",
            frameId: "main",
            responseStatusCode: 200,
            request: {
              method: "POST",
              url: "http://127.0.0.1:5173/__ws-form/contact",
            },
          });
          if (interceptedChild) {
            emit("Network.requestWillBeSent", {
              requestId: "child",
              frameId: "child",
              request: {
                method: "POST",
                url: "http://127.0.0.1:5173/__ws-form/contact",
              },
            });
            emit("Fetch.requestPaused", {
              requestId: "intercepted-child",
              networkId: "child",
              frameId: "child",
              responseStatusCode: 200,
              request: {
                method: "POST",
                url: "http://127.0.0.1:5173/__ws-form/contact",
              },
            });
          }
        } else {
          emit("Network.loadingFinished", { requestId: "managed" });
          navigated = true;
          emit("Page.frameNavigated", {
            frame: { id: "main", url: "http://127.0.0.1:5173/thanks" },
          });
        }
      }, 5);
    }
  };
  return { socket, counters };
};

test.each([false, true])(
  "captures a completed managed response before navigation (base64: %s)",
  async (base64Encoded) => {
    const summary = {
      results: [
        {
          status: 201,
          resourceId: "action",
          resourceName: "Receiver",
          body: "private-body",
          headers: { authorization: "private-header" },
        },
      ],
      errors: [
        {
          status: 503,
          resourceName: "Receipt",
          message: "private-error",
          body: "private-error-body",
        },
      ],
    };
    const json = JSON.stringify(summary);
    const { socket, counters } = createManagedFormSocket({
      body: base64Encoded ? Buffer.from(json).toString("base64") : json,
      base64Encoded,
      bodyDelay: 200,
    });
    const session = await createFormBrowserSession(socket);
    try {
      const result = await session.submitForm!({
        url: "http://127.0.0.1:5173/contact",
        selector: "form",
        values: [{ name: "email", value: "private-value" }],
        timeout: 1000,
      });
      expect(counters).toMatchObject({
        submissions: 1,
        reads: ["managed"],
        lateReads: 0,
      });
      expect(result).toMatchObject({
        status: "submitted",
        results: [
          { status: 201, resourceId: "action", resourceName: "Receiver" },
        ],
        errors: [{ status: 503, name: "Receipt" }],
      });
      expect(JSON.stringify(result)).not.toContain("private-");
    } finally {
      await session.close();
    }
  }
);

test("captures managed Form results before a fast redirect discards the network body", async () => {
  const { socket, counters } = createManagedFormSocket({ fastRedirect: true });
  const session = await createFormBrowserSession(socket);
  try {
    const result = await session.submitForm!({
      url: "http://127.0.0.1:5173/contact",
      selector: "form",
      values: [],
      timeout: 1000,
    });
    expect(result).toMatchObject({
      status: "submitted",
      results: [{ status: 201, resourceId: "action" }],
    });
    expect(counters).toMatchObject({
      submissions: 1,
      interceptedReads: 1,
      continuedResponses: 1,
      reads: [],
    });
  } finally {
    await session.close();
  }
});

test("ignores an intercepted child-frame Form response", async () => {
  const { socket, counters } = createManagedFormSocket({
    fastRedirect: true,
    interceptedChild: true,
  });
  const session = await createFormBrowserSession(socket);
  try {
    const result = await session.submitForm!({
      url: "http://127.0.0.1:5173/contact",
      selector: "form",
      values: [],
      timeout: 1000,
    });
    expect(result.results).toEqual([{ status: 201, resourceId: "action" }]);
    expect(counters.interceptedReads).toBe(1);
    expect(counters.continuedResponses).toBe(2);
  } finally {
    await session.close();
  }
});

test("continues a fast redirect when its intercepted response body cannot be read", async () => {
  const { socket, counters } = createManagedFormSocket({
    fastRedirect: true,
    interceptedBodyUnreadable: true,
  });
  const session = await createFormBrowserSession(socket);
  try {
    const result = await session.submitForm!({
      url: "http://127.0.0.1:5173/contact",
      selector: "form",
      values: [],
      timeout: 1000,
    });
    expect(result.status).toBe("submitted");
    expect(result.results).toEqual([]);
    expect(counters).toMatchObject({
      submissions: 1,
      interceptedReads: 1,
      continuedResponses: 1,
    });
  } finally {
    await session.close();
  }
});

test("continues observing across a navigation execution-context gap without replaying the Form", async () => {
  const { socket, counters } = createManagedFormSocket({ navigationGap: true });
  const session = await createFormBrowserSession(socket);
  try {
    const result = await session.submitForm!({
      url: "http://127.0.0.1:5173/contact",
      selector: "form",
      values: [],
      timeout: 1000,
    });
    expect(result).toMatchObject({
      status: "submitted",
      pageUrl: "http://127.0.0.1:5173/thanks",
      results: [{ status: 201, resourceId: "action" }],
    });
    expect(counters.submissions).toBe(1);
    expect(counters.gaps).toBe(2);
  } finally {
    await session.close();
  }
});

test("keeps an unobservable navigation outcome unknown without replaying the Form", async () => {
  const { socket, counters } = createManagedFormSocket({
    navigationGap: "stalled",
  });
  const session = await createFormBrowserSession(socket);
  try {
    const result = await session.submitForm!({
      url: "http://127.0.0.1:5173/contact",
      selector: "form",
      values: [],
      timeout: 280,
    });
    expect(result.status).toBe("unknown");
    expect(counters.submissions).toBe(1);
  } finally {
    await session.close();
  }
});

test.each([
  {
    method: "GET",
    url: "http://127.0.0.1:5173/__ws-form/contact",
    frameId: "main",
  },
  {
    method: "POST",
    url: "https://other.example/__ws-form/contact",
    frameId: "main",
  },
  {
    method: "POST",
    url: "http://127.0.0.1:5173/__ws-form-other",
    frameId: "main",
  },
  {
    method: "POST",
    url: "http://127.0.0.1:5173/__ws-form/other",
    frameId: "main",
  },
  {
    method: "POST",
    url: "http://127.0.0.1:5173/__ws-form/contact",
    frameId: "child",
  },
])(
  "ignores unrelated managed-looking responses: $method $url $frameId",
  async (unrelated) => {
    const { socket, counters } = createManagedFormSocket({ unrelated });
    const session = await createFormBrowserSession(socket);
    try {
      const result = await session.submitForm!({
        url: "http://127.0.0.1:5173/contact",
        selector: "form",
        values: [],
        timeout: 1000,
      });
      expect(result.results).toEqual([{ status: 201, resourceId: "action" }]);
      expect(counters.reads).toEqual(["managed"]);
      expect(counters.submissions).toBe(1);
    } finally {
      await session.close();
    }
  }
);

test.each([999_999, 1_000_000])(
  "keeps the managed response body limit at %i characters",
  async (length) => {
    const body = JSON.stringify({ results: [{ status: 201 }] }).padEnd(
      length,
      " "
    );
    const { socket, counters } = createManagedFormSocket({ body });
    const session = await createFormBrowserSession(socket);
    try {
      const result = await session.submitForm!({
        url: "http://127.0.0.1:5173/contact",
        selector: "form",
        values: [],
        timeout: 1000,
      });
      expect(result.status).toBe("submitted");
      expect(result.results).toEqual(
        length < 1_000_000 ? [{ status: 201 }] : []
      );
      expect(counters).toMatchObject({
        submissions: 1,
        reads: ["managed"],
        lateReads: 0,
      });
    } finally {
      await session.close();
    }
  }
);

test("bounds result and error lists and drops invalid entries and sensitive response fields", async () => {
  const entries = Array.from({ length: 101 }, (_, index) => ({
    status: index,
    resourceId: "action",
    resourceName: "Receiver",
    body: "private-body",
    message: "private-message",
  }));
  const { socket, counters } = createManagedFormSocket({
    body: JSON.stringify({
      results: [null, {}, ...entries],
      errors: [null, ...entries],
    }),
  });
  const session = await createFormBrowserSession(socket);
  try {
    const result = await session.submitForm!({
      url: "http://127.0.0.1:5173/contact",
      selector: "form",
      values: [],
      timeout: 1000,
    });
    expect(result.results).toHaveLength(98);
    expect(result.results.at(-1)?.status).toBe(97);
    expect(result.errors).toHaveLength(99);
    expect(result.errors.at(-1)?.status).toBe(98);
    expect(JSON.stringify(result)).not.toContain("private-");
    expect(counters).toMatchObject({
      submissions: 1,
      reads: ["managed"],
      lateReads: 0,
    });
  } finally {
    await session.close();
  }
});

test.each([{ body: "not JSON" }, { unreadable: true }, { bodyDelay: 2000 }])(
  "preserves the observed outcome when response capture fails: %j",
  async (options) => {
    const { socket, counters } = createManagedFormSocket(options);
    const session = await createFormBrowserSession(socket);
    try {
      const result = await session.submitForm!({
        url: "http://127.0.0.1:5173/contact",
        selector: "form",
        values: [],
        timeout: 300,
      });
      expect(result).toMatchObject({
        status: "submitted",
        results: [],
        errors: [],
        pageUrl: "http://127.0.0.1:5173/thanks",
      });
      expect(counters).toMatchObject({
        submissions: 1,
        reads: ["managed"],
        lateReads: 0,
      });
      expect(socket.close).toHaveBeenCalledOnce();
    } finally {
      await session.close();
    }
  }
);

test("initial route canonicalization is not reported as a form redirect", async () => {
  const canonicalUrl = "http://127.0.0.1:5173/contact/";
  let observations = 0;
  const socket = createFormSubmissionSocket(canonicalUrl, () => ({
    pageUrl: canonicalUrl,
    formState: "success",
    busy: ++observations < 3,
  }));
  const session = await createFormBrowserSession(socket);
  try {
    const result = await session.submitForm!({
      url: "http://127.0.0.1:5173/contact",
      selector: "form",
      values: [],
      timeout: 30_000,
    });
    expect(result).toMatchObject({
      status: "submitted",
      formState: "success",
      pageUrl: canonicalUrl,
    });
    expect(result.redirect).toBeUndefined();
    expect(observations).toBe(3);
  } finally {
    await session.close();
  }
});

test("reports query-only navigation without exposing query values", async () => {
  const url = "http://127.0.0.1:5173/contact";
  const socket = createFormSubmissionSocket(url, () => ({
    pageUrl: `${url}?tag=one&tag=two&token=secret`,
    formState: "initial",
    busy: false,
  }));
  const session = await createFormBrowserSession(socket);
  try {
    const result = await session.submitForm!({
      url,
      selector: "form",
      values: [],
      timeout: 30_000,
    });
    expect(result).toMatchObject({
      status: "submitted",
      pageUrl: url,
      redirect: url,
    });
    expect(JSON.stringify(result)).not.toContain("secret");
  } finally {
    await session.close();
  }
});

test("reports a redirect when navigation arrives before the new page can be read", async () => {
  const url = "http://127.0.0.1:5173/contact";
  const socket = createFormSubmissionSocket(
    url,
    () => ({ pageUrl: url, formState: "initial", busy: false }),
    "initial",
    "main",
    `${url}?token=secret`
  );
  const session = await createFormBrowserSession(socket);
  try {
    const result = await session.submitForm!({
      url,
      selector: "form",
      values: [],
      timeout: 1000,
    });
    expect(result).toMatchObject({
      status: "submitted",
      pageUrl: url,
      redirect: url,
    });
    expect(JSON.stringify(result)).not.toContain("secret");
  } finally {
    await session.close();
  }
});

test("recognizes submission navigation even when URL stays the same", async () => {
  const url = "http://127.0.0.1:5173/contact";
  const socket = createFormSubmissionSocket(
    url,
    () => ({ pageUrl: url, formState: "initial", busy: false }),
    "initial",
    "main"
  );
  const session = await createFormBrowserSession(socket);
  try {
    const result = await session.submitForm!({
      url,
      selector: "form",
      values: [],
      timeout: 1000,
    });
    expect(result).toMatchObject({ status: "submitted", formState: "initial" });
    expect(result.redirect).toBeUndefined();
  } finally {
    await session.close();
  }
});

test("ignores child-frame navigation when the Form stays idle", async () => {
  const url = "http://127.0.0.1:5173/contact";
  const socket = createFormSubmissionSocket(
    url,
    () => ({ pageUrl: url, formState: "initial", busy: false }),
    "initial",
    "child"
  );
  const session = await createFormBrowserSession(socket);
  try {
    const result = await session.submitForm!({
      url,
      selector: "form",
      values: [],
      timeout: 300,
    });
    expect(result.status).toBe("unknown");
  } finally {
    await session.close();
  }
});

test("recognizes a synchronous terminal error caused by submission", async () => {
  const url = "http://127.0.0.1:5173/contact";
  const socket = createFormSubmissionSocket(url, () => ({
    pageUrl: url,
    formState: "error",
    busy: false,
  }));
  const session = await createFormBrowserSession(socket);
  try {
    const result = await session.submitForm!({
      url,
      selector: "form",
      values: [],
      timeout: 30_000,
    });
    expect(result).toMatchObject({ status: "submitted", formState: "error" });
  } finally {
    await session.close();
  }
});

test("does not accept an authored terminal state present before submission", async () => {
  const url = "http://127.0.0.1:5173/contact";
  let clock: ReturnType<typeof vi.spyOn> | undefined;
  const socket = createFormSubmissionSocket(
    url,
    () => {
      clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 31_000);
      return { pageUrl: url, formState: "error", busy: false };
    },
    "error"
  );
  const session = await createFormBrowserSession(socket);
  try {
    const result = await session.submitForm!({
      url,
      selector: "form",
      values: [],
      timeout: 30_000,
    });
    expect(result).toMatchObject({ status: "unknown", formState: "error" });
  } finally {
    clock?.mockRestore();
    await session.close();
  }
});

test("keeps observing beyond ten seconds when the caller timeout allows it", async () => {
  let observations = 0;
  let clock: ReturnType<typeof vi.spyOn> | undefined;
  const url = "http://127.0.0.1:5173/contact";
  const socket = createFormSubmissionSocket(url, () => {
    observations += 1;
    if (observations === 1) {
      const later = Date.now() + 11_000;
      clock = vi.spyOn(Date, "now").mockReturnValue(later);
      return { pageUrl: url, formState: "initial", busy: true };
    }
    return { pageUrl: url, formState: "success", busy: false };
  });
  const session = await createFormBrowserSession(socket);
  try {
    const result = await session.submitForm!({
      url,
      selector: "form",
      values: [],
      timeout: 30_000,
    });
    expect(result).toMatchObject({ status: "submitted", formState: "success" });
    expect(observations).toBe(2);
  } finally {
    clock?.mockRestore();
    await session.close();
  }
});

test("returns unknown when the caller observation deadline expires", async () => {
  let clock: ReturnType<typeof vi.spyOn> | undefined;
  const url = "http://127.0.0.1:5173/contact";
  const socket = createFormSubmissionSocket(url, () => {
    const later = Date.now() + 31_000;
    clock = vi.spyOn(Date, "now").mockReturnValue(later);
    return { pageUrl: url, formState: "initial" };
  });
  const session = await createFormBrowserSession(socket);
  try {
    const result = await session.submitForm!({
      url,
      selector: "form",
      values: [],
      timeout: 30_000,
    });
    expect(result).toMatchObject({ status: "unknown", formState: "initial" });
  } finally {
    clock?.mockRestore();
    await session.close();
  }
});

test("reuses one browser process across screenshot captures", async () => {
  const browserProcess = new FakeBrowserProcess();
  const dependencies = createDependencies({ browserProcess });
  vi.mocked(dependencies.createWebSocket)
    .mockImplementationOnce(() => new FakeWebSocket() as unknown as WebSocket)
    .mockImplementationOnce(() => new FakeWebSocket() as unknown as WebSocket);
  const session = await createBrowserScreenshotSession(
    {
      url: "https://example.com/one",
      output: "/tmp/one.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle",
      waitForTimeout: 0,
      timeout: 1000,
    },
    dependencies
  );

  await session.capture({
    url: "https://example.com/one",
    output: "/tmp/one.png",
    width: 800,
    height: 600,
    browserPath: "/usr/bin/chromium",
    waitUntil: "networkidle",
    waitForTimeout: 0,
    timeout: 1000,
  });
  await session.capture({
    url: "https://example.com/two",
    output: "/tmp/two.png",
    width: 390,
    height: 844,
    browserPath: "/usr/bin/chromium",
    waitUntil: "networkidle",
    waitForTimeout: 0,
    timeout: 1000,
  });

  expect(dependencies.spawnBrowser).toHaveBeenCalledOnce();
  expect(dependencies.createWebSocket).toHaveBeenCalledTimes(2);
  expect(dependencies.fetch).toHaveBeenCalledWith(
    "http://127.0.0.1:9222/json/close/target-1"
  );
  expect(browserProcess.kill).not.toHaveBeenCalled();

  await session.close();

  expect(browserProcess.kill).toHaveBeenCalledOnce();
});

test("uses HTTP credentials for navigation without exposing them in results", async () => {
  const socket = new FakeWebSocket();
  const result = await captureBrowserScreenshot(
    {
      url: "http://127.0.0.1:5173/blog",
      httpCredentials: { username: "editor", password: "secret phrase" },
      output: "/tmp/authenticated.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle",
      waitForTimeout: 0,
      timeout: 1000,
    },
    createDependencies({ socket })
  );

  expect(
    socket.sentMessages.find((message) => message.method === "Page.navigate")
      ?.params?.url
  ).toBe("http://editor:secret%20phrase@127.0.0.1:5173/blog");
  expect(result.navigation).toMatchObject({
    requestedUrl: "http://127.0.0.1:5173/blog",
    finalUrl: "http://127.0.0.1:5173/blog",
  });
  expect(JSON.stringify(result)).not.toContain("secret");
});

test("navigates once while resizing one page through multiple viewports", async () => {
  const socket = new FakeWebSocket();
  const dependencies = createDependencies({ socket });
  const baseOptions = {
    url: "https://example.com/responsive",
    browserPath: "/usr/bin/chromium",
    includeImageMetrics: true,
    includeElementGeometry: false,
    waitUntil: "networkidle" as const,
    waitForTimeout: 0,
    timeout: 1000,
  };
  const session = await createBrowserScreenshotSession(
    {
      ...baseOptions,
      output: "/tmp/mobile.png",
      width: 375,
      height: 812,
      prepareExpression: "window.renderStory('mobile')",
      finalizeExpression: "window.finishStory('mobile')",
    },
    dependencies
  );

  const layouts = await session.capturePage([
    {
      ...baseOptions,
      output: "/tmp/mobile.png",
      width: 375,
      height: 812,
      prepareExpression: "window.renderStory('mobile')",
      finalizeExpression: "window.finishStory('mobile')",
    },
    {
      ...baseOptions,
      output: "/tmp/desktop.png",
      width: 1440,
      height: 900,
      prepareExpression: "window.renderStory('desktop')",
      finalizeExpression: "window.finishStory('desktop')",
    },
  ]);

  expect(layouts).toHaveLength(2);
  expect(layouts).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        timings: expect.objectContaining({ wallMs: expect.any(Number) }),
      }),
    ])
  );
  expect(
    socket.sentMessages.filter((message) => message.method === "Page.navigate")
  ).toHaveLength(1);
  expect(
    socket.sentMessages.filter(
      (message) => message.method === "Emulation.setFocusEmulationEnabled"
    )
  ).toEqual([expect.objectContaining({ params: { enabled: true } })]);
  expect(
    socket.sentMessages
      .filter(
        (message) => message.method === "Emulation.setDeviceMetricsOverride"
      )
      .map((message) => message.params?.width)
  ).toEqual([375, 1440]);
  expect(dependencies.createWebSocket).toHaveBeenCalledOnce();
  expect(dependencies.writeFile).toHaveBeenCalledTimes(2);
  expect(
    layouts.every(({ elementGeometry }) => elementGeometry === undefined)
  ).toBe(true);
  expect(
    socket.sentMessages
      .filter(
        (message) =>
          message.method === "Runtime.evaluate" &&
          String(message.params?.expression).startsWith("window.renderStory")
      )
      .map((message) => message.params?.expression)
  ).toEqual(["window.renderStory('mobile')", "window.renderStory('desktop')"]);
  expect(
    socket.sentMessages
      .filter(
        (message) =>
          message.method === "Runtime.evaluate" &&
          String(message.params?.expression).startsWith("window.finishStory")
      )
      .map((message) => message.params?.expression)
  ).toEqual(["window.finishStory('mobile')", "window.finishStory('desktop')"]);
  expect(
    socket.sentMessages.some(
      (message) =>
        message.method === "Runtime.evaluate" &&
        String(message.params?.expression).includes(
          "__visionImageDimensionCache"
        )
    )
  ).toBe(true);

  await session.close();
});

test("reuses one target while navigating and resizing multiple pages", async () => {
  const socket = new FakeWebSocket();
  const dependencies = createDependencies({ socket });
  const baseOptions = {
    browserPath: "/usr/bin/chromium",
    waitUntil: "networkidle" as const,
    waitForTimeout: 0,
    timeout: 1000,
  };
  const session = await createBrowserScreenshotSession(
    {
      ...baseOptions,
      url: "https://example.com/one",
      output: "/tmp/one-mobile.webp",
      width: 375,
      height: 812,
    },
    dependencies
  );

  const layouts = await session.capturePage([
    {
      ...baseOptions,
      url: "https://example.com/one",
      output: "/tmp/one-mobile.webp",
      width: 375,
      height: 812,
    },
    {
      ...baseOptions,
      url: "https://example.com/one",
      output: "/tmp/one-desktop.webp",
      width: 1440,
      height: 900,
    },
    {
      ...baseOptions,
      url: "https://example.com/two",
      output: "/tmp/two-mobile.webp",
      width: 375,
      height: 812,
    },
    {
      ...baseOptions,
      url: "https://example.com/two",
      output: "/tmp/two-desktop.webp",
      width: 1440,
      height: 900,
    },
  ]);

  expect(layouts).toHaveLength(4);
  expect(
    socket.sentMessages
      .filter((message) => message.method === "Page.navigate")
      .map((message) => message.params?.url)
  ).toEqual(["https://example.com/one", "https://example.com/two"]);
  expect(
    socket.sentMessages
      .filter(
        (message) => message.method === "Emulation.setDeviceMetricsOverride"
      )
      .map((message) => message.params?.width)
  ).toEqual([375, 1440, 375, 1440]);
  expect(dependencies.createWebSocket).toHaveBeenCalledOnce();
  expect(dependencies.writeFile).toHaveBeenCalledTimes(4);

  await session.close();
});

test("validates empty page batches and rejects them after session close", async () => {
  const session = await createBrowserScreenshotSession(
    {
      url: "https://example.com",
      output: "/tmp/current.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle",
      waitForTimeout: 0,
      timeout: 1000,
    },
    createDependencies()
  );

  await expect(session.capturePage([], { concurrency: 0 })).rejects.toThrow(
    "Screenshot concurrency must be a positive integer."
  );
  await expect(session.capturePage([])).resolves.toEqual([]);
  await session.close();
  await expect(session.capturePage([])).rejects.toThrow(
    "Browser screenshot session was closed."
  );
});

test("gives each new URL in a page batch its own timeout budget", async () => {
  vi.useFakeTimers();
  let session:
    | Awaited<ReturnType<typeof createBrowserScreenshotSession>>
    | undefined;
  try {
    const socket = new DelayedNavigationWebSocket();
    const dependencies = createDependencies({ socket });
    session = await createBrowserScreenshotSession(
      {
        url: "https://example.com/one",
        output: "/tmp/one.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "networkidle",
        waitForTimeout: 0,
        timeout: 100,
      },
      dependencies
    );

    const capture = session.capturePage([
      {
        url: "https://example.com/one",
        output: "/tmp/one.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "networkidle",
        waitForTimeout: 0,
        timeout: 100,
      },
      {
        url: "https://example.com/two",
        output: "/tmp/two.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "networkidle",
        waitForTimeout: 0,
        timeout: 400,
      },
    ]);
    const result = expect(capture).resolves.toHaveLength(2);
    await vi.advanceTimersByTimeAsync(400);
    await result;
  } finally {
    await session?.close();
    vi.useRealTimers();
  }
});

test("keeps batch restart startup bounded by a page startup timeout", async () => {
  vi.useFakeTimers();
  let session:
    | Awaited<ReturnType<typeof createBrowserScreenshotSession>>
    | undefined;
  try {
    const browserProcess = new FakeBrowserProcess();
    const dependencies = createDependencies({ browserProcess });
    vi.mocked(dependencies.rm).mockImplementationOnce(
      async () => await new Promise<void>((resolve) => setTimeout(resolve, 200))
    );
    vi.mocked(dependencies.mkdtemp)
      .mockResolvedValueOnce("/tmp/vision-browser-first")
      .mockImplementationOnce(
        async () =>
          await new Promise<string>((resolve) =>
            setTimeout(() => resolve("/tmp/vision-browser-second"), 250)
          )
      );
    vi.mocked(dependencies.createWebSocket).mockImplementationOnce(
      () => new CrashingWebSocket(browserProcess) as unknown as WebSocket
    );
    session = await createBrowserScreenshotSession(
      {
        url: "https://example.com/one",
        output: "/tmp/one.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "networkidle",
        waitForTimeout: 0,
        timeout: 1000,
        startupTimeout: 100,
      },
      dependencies
    );
    const capture = session.capturePage([
      {
        url: "https://example.com/one",
        output: "/tmp/one.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "networkidle",
        waitForTimeout: 0,
        timeout: 100,
      },
      {
        url: "https://example.com/two",
        output: "/tmp/two.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "networkidle",
        waitForTimeout: 0,
        timeout: 400,
      },
    ]);
    const rejection = expect(capture).rejects.toMatchObject({
      code: "SCREENSHOT_TIMEOUT",
      message: "Browser startup did not finish within 400ms.",
    });
    await vi.advanceTimersByTimeAsync(500);
    await rejection;
    expect(dependencies.spawnBrowser).toHaveBeenCalledOnce();
  } finally {
    await session?.close();
    vi.useRealTimers();
  }
});

test("reports cleanup as the active restart phase when a capture times out", async () => {
  vi.useFakeTimers();
  let session:
    | Awaited<ReturnType<typeof createBrowserScreenshotSession>>
    | undefined;
  try {
    const browserProcess = new FakeBrowserProcess();
    const dependencies = createDependencies({ browserProcess });
    vi.mocked(dependencies.rm).mockImplementationOnce(
      async () => await new Promise<void>((resolve) => setTimeout(resolve, 500))
    );
    vi.mocked(dependencies.createWebSocket).mockImplementationOnce(
      () => new CrashingWebSocket(browserProcess) as unknown as WebSocket
    );
    session = await createBrowserScreenshotSession(
      {
        url: "https://example.com",
        output: "/tmp/current.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "networkidle",
        waitForTimeout: 0,
        timeout: 1_000,
        startupTimeout: 500,
      },
      dependencies
    );
    const capture = session.capture({
      url: "https://example.com",
      output: "/tmp/current.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle",
      waitForTimeout: 0,
      timeout: 100,
      startupTimeout: 500,
      reportedTimeout: 777,
    });
    const rejection = expect(capture).rejects.toMatchObject({
      code: "SCREENSHOT_TIMEOUT",
      message: "Browser process cleanup did not finish within 777ms.",
    });
    await vi.advanceTimersByTimeAsync(100);
    await rejection;
    const close = session.close();
    await vi.advanceTimersByTimeAsync(500);
    await close;
  } finally {
    await session?.close();
    vi.useRealTimers();
  }
});

test("does not start a staggered capture after the browser exits", async () => {
  vi.useFakeTimers();
  let session:
    | Awaited<ReturnType<typeof createBrowserScreenshotSession>>
    | undefined;
  try {
    const firstProcess = new FakeBrowserProcess();
    const secondProcess = new FakeBrowserProcess();
    const dependencies = createDependencies();
    vi.mocked(dependencies.spawnBrowser)
      .mockReturnValueOnce(firstProcess as never)
      .mockReturnValueOnce(secondProcess as never);
    vi.mocked(dependencies.createWebSocket)
      .mockImplementationOnce(
        () => new CrashingWebSocket(firstProcess) as unknown as WebSocket
      )
      .mockImplementation(() => new FakeWebSocket() as unknown as WebSocket);
    const options = {
      output: "/tmp/page.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle" as const,
      waitForTimeout: 0,
      timeout: 1_000,
    };
    session = await createBrowserScreenshotSession(
      { ...options, url: "https://example.com/initial" },
      dependencies
    );
    const capture = session.capturePage(
      [
        { ...options, url: "https://example.com/one" },
        { ...options, url: "https://example.com/two" },
      ],
      { concurrency: 2, staggerMs: 100 }
    );
    await vi.advanceTimersByTimeAsync(1_100);
    await expect(capture).resolves.toHaveLength(2);
    const pageTargetRequests = vi
      .mocked(dependencies.fetch)
      .mock.calls.filter(
        ([url]) => typeof url === "string" && url.includes("/json/new?")
      );
    expect(pageTargetRequests).toHaveLength(3);
    expect(dependencies.writeFile).toHaveBeenCalledTimes(2);
  } finally {
    await session?.close();
    vi.useRealTimers();
  }
});

test("does not start a staggered capture after the session closes", async () => {
  vi.useFakeTimers();
  let session:
    | Awaited<ReturnType<typeof createBrowserScreenshotSession>>
    | undefined;
  try {
    const browserProcess = new FakeBrowserProcess();
    const dependencies = createDependencies({ browserProcess });
    vi.mocked(dependencies.createWebSocket).mockImplementation(
      () => new FakeWebSocket() as unknown as WebSocket
    );
    const options = {
      output: "/tmp/page.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle" as const,
      waitForTimeout: 0,
      timeout: 1_000,
    };
    session = await createBrowserScreenshotSession(
      { ...options, url: "https://example.com/initial" },
      dependencies
    );
    const capture = session.capturePage(
      [
        { ...options, url: "https://example.com/one" },
        { ...options, url: "https://example.com/two" },
      ],
      { concurrency: 2, staggerMs: 500 }
    );
    await vi.advanceTimersByTimeAsync(0);
    const close = session.close();
    const rejection = expect(capture).rejects.toMatchObject({
      code: "BROWSER_SESSION_CLOSED",
    });
    await close;
    await rejection;
    await vi.advanceTimersByTimeAsync(32);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(500);
    const pageTargetRequests = vi
      .mocked(dependencies.fetch)
      .mock.calls.filter(
        ([url]) => typeof url === "string" && url.includes("/json/new?")
      );
    expect(pageTargetRequests).toHaveLength(1);
  } finally {
    await session?.close();
    vi.useRealTimers();
  }
});

test("cancels delayed groups when another viewport fails", async () => {
  vi.useFakeTimers();
  let session:
    | Awaited<ReturnType<typeof createBrowserScreenshotSession>>
    | undefined;
  try {
    const dependencies = createDependencies();
    const options = {
      output: "/tmp/page.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "load" as const,
      waitForTimeout: 0,
      timeout: 50,
      reportedTimeout: 150,
    };
    session = await createBrowserScreenshotSession(
      { ...options, url: "https://example.com/initial" },
      dependencies
    );
    const capture = session.capturePage(
      [
        { ...options, url: "https://example.com/one" },
        { ...options, url: "https://example.com/two" },
      ],
      { concurrency: 2, staggerMs: 200 }
    );
    const rejection = expect(capture).rejects.toMatchObject({
      code: "SCREENSHOT_TIMEOUT",
    });
    await vi.advanceTimersByTimeAsync(50);
    await rejection;
    expect(vi.getTimerCount()).toBe(0);
    const pageTargetRequests = vi
      .mocked(dependencies.fetch)
      .mock.calls.filter(
        ([url]) => typeof url === "string" && url.includes("/json/new?")
      );
    expect(pageTargetRequests).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(
      vi
        .mocked(dependencies.fetch)
        .mock.calls.filter(
          ([url]) => typeof url === "string" && url.includes("/json/new?")
        )
    ).toHaveLength(1);
  } finally {
    await session?.close();
    vi.useRealTimers();
  }
});

test("reports the full batch timeout when staggered capture exceeds its budget", async () => {
  vi.useFakeTimers();
  let session:
    | Awaited<ReturnType<typeof createBrowserScreenshotSession>>
    | undefined;
  try {
    const firstProcess = new FakeBrowserProcess();
    const secondProcess = new FakeBrowserProcess();
    const dependencies = createDependencies();
    vi.mocked(dependencies.rm).mockImplementationOnce(
      async () => await new Promise<void>((resolve) => setTimeout(resolve, 150))
    );
    vi.mocked(dependencies.spawnBrowser)
      .mockReturnValueOnce(firstProcess as never)
      .mockReturnValueOnce(secondProcess as never);
    vi.mocked(dependencies.createWebSocket)
      .mockImplementationOnce(
        () => new CrashingWebSocket(firstProcess) as unknown as WebSocket
      )
      .mockImplementation(() => new FakeWebSocket() as unknown as WebSocket);
    session = await createBrowserScreenshotSession(
      {
        url: "https://example.com/initial",
        output: "/tmp/initial.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "networkidle",
        waitForTimeout: 0,
        timeout: 1_000,
      },
      dependencies
    );
    const capture = session.capturePage(
      [
        {
          url: "https://example.com/one",
          output: "/tmp/one.png",
          width: 800,
          height: 600,
          browserPath: "/usr/bin/chromium",
          waitUntil: "networkidle",
          waitForTimeout: 0,
          timeout: 100,
          reportedTimeout: 1_000,
        },
        {
          url: "https://example.com/two",
          output: "/tmp/two.png",
          width: 800,
          height: 600,
          browserPath: "/usr/bin/chromium",
          waitUntil: "networkidle",
          waitForTimeout: 0,
          timeout: 100,
          reportedTimeout: 1_000,
        },
      ],
      { concurrency: 2, staggerMs: 100 }
    );
    const rejection = expect(capture).rejects.toMatchObject({
      code: "SCREENSHOT_TIMEOUT",
      message: "Screenshot capture did not finish within 1100ms.",
    });
    await vi.advanceTimersByTimeAsync(200);
    await rejection;
  } finally {
    await session?.close();
    vi.useRealTimers();
  }
});

test("does not start a restart after the capture deadline expires", async () => {
  vi.useFakeTimers();
  let session:
    | Awaited<ReturnType<typeof createBrowserScreenshotSession>>
    | undefined;
  try {
    const browserProcess = new FakeBrowserProcess();
    const dependencies = createDependencies({ browserProcess });
    vi.mocked(dependencies.createWebSocket).mockImplementationOnce(
      () => new CrashingWebSocket(browserProcess, 10) as unknown as WebSocket
    );
    session = await createBrowserScreenshotSession(
      {
        url: "https://example.com",
        output: "/tmp/current.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "networkidle",
        waitForTimeout: 0,
        timeout: 1000,
      },
      dependencies
    );
    const capture = session.capture({
      url: "https://example.com",
      output: "/tmp/current.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle",
      waitForTimeout: 0,
      timeout: 10,
    });
    const rejection = expect(capture).rejects.toMatchObject({
      code: "SCREENSHOT_TIMEOUT",
    });

    await vi.advanceTimersByTimeAsync(10);
    await rejection;
    expect(dependencies.mkdtemp).toHaveBeenCalledOnce();
    expect(dependencies.spawnBrowser).toHaveBeenCalledOnce();
  } finally {
    await session?.close();
    vi.useRealTimers();
  }
});

test("shares one restart across captures with different remaining budgets", async () => {
  vi.useFakeTimers();
  let session:
    | Awaited<ReturnType<typeof createBrowserScreenshotSession>>
    | undefined;
  try {
    const browserProcess = new FakeBrowserProcess();
    const dependencies = createDependencies({ browserProcess });
    vi.mocked(dependencies.mkdtemp)
      .mockResolvedValueOnce("/tmp/vision-browser-first")
      .mockImplementation(async () => {
        await new Promise<void>((resolve) => setTimeout(resolve, 150));
        return "/tmp/vision-browser-second";
      });
    vi.mocked(dependencies.createWebSocket)
      .mockImplementationOnce(
        () => new CrashingWebSocket(browserProcess, 10) as unknown as WebSocket
      )
      .mockImplementation(() => new FakeWebSocket() as unknown as WebSocket);
    session = await createBrowserScreenshotSession(
      {
        url: "https://example.com",
        output: "/tmp/initial.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "networkidle",
        waitForTimeout: 0,
        timeout: 400,
        startupTimeout: 200,
      },
      dependencies
    );

    const shortCapture = session
      .capture({
        url: "https://example.com/short",
        output: "/tmp/short.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "networkidle",
        waitForTimeout: 0,
        timeout: 100,
        startupTimeout: 100,
      })
      .then(
        () => undefined,
        (error: unknown) => error
      );
    await vi.advanceTimersByTimeAsync(10);
    expect(dependencies.mkdtemp).toHaveBeenCalledTimes(2);
    const longCapture = session.capture({
      url: "https://example.com/long",
      output: "/tmp/long.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle",
      waitForTimeout: 0,
      timeout: 1000,
      startupTimeout: 1000,
    });

    await vi.advanceTimersByTimeAsync(100);
    await expect(shortCapture).resolves.toMatchObject({
      code: "SCREENSHOT_TIMEOUT",
      message: "Browser startup did not finish within 100ms.",
    });
    await vi.advanceTimersByTimeAsync(100);
    await expect(longCapture).resolves.toMatchObject({
      viewportWidth: 800,
      viewportHeight: 600,
    });
    expect(dependencies.mkdtemp).toHaveBeenCalledTimes(2);
    expect(dependencies.spawnBrowser).toHaveBeenCalledTimes(2);
  } finally {
    await session?.close();
    vi.useRealTimers();
  }
});

test("does not retry a failed shared restart for a waiter with a larger startup timeout", async () => {
  vi.useFakeTimers();
  let session:
    | Awaited<ReturnType<typeof createBrowserScreenshotSession>>
    | undefined;
  try {
    const browserProcess = new FakeBrowserProcess();
    const dependencies = createDependencies({ browserProcess });
    vi.mocked(dependencies.mkdtemp)
      .mockResolvedValueOnce("/tmp/vision-browser-first")
      .mockImplementation(async () => {
        await new Promise<void>((resolve) => setTimeout(resolve, 350));
        return "/tmp/vision-browser-second";
      });
    vi.mocked(dependencies.createWebSocket)
      .mockImplementationOnce(
        () => new CrashingWebSocket(browserProcess, 10) as unknown as WebSocket
      )
      .mockImplementation(() => new FakeWebSocket() as unknown as WebSocket);
    session = await createBrowserScreenshotSession(
      {
        url: "https://example.com",
        output: "/tmp/initial.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "networkidle",
        waitForTimeout: 0,
        timeout: 400,
        startupTimeout: 200,
      },
      dependencies
    );

    const firstCapture = session.capture({
      url: "https://example.com/first",
      output: "/tmp/first.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle",
      waitForTimeout: 0,
      timeout: 1_000,
      startupTimeout: 200,
    });
    await vi.advanceTimersByTimeAsync(10);
    expect(dependencies.mkdtemp).toHaveBeenCalledTimes(2);
    const waiterCapture = session.capture({
      url: "https://example.com/waiter",
      output: "/tmp/waiter.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle",
      waitForTimeout: 0,
      timeout: 1_000,
      startupTimeout: 1_000,
    });
    const firstResult = expect(firstCapture).rejects.toMatchObject({
      code: "SCREENSHOT_TIMEOUT",
      message: "Browser startup did not finish within 200ms.",
    });
    const waiterResult = expect(waiterCapture).rejects.toMatchObject({
      code: "SCREENSHOT_TIMEOUT",
      message: "Browser startup did not finish within 200ms.",
    });

    await vi.advanceTimersByTimeAsync(200);
    await Promise.all([firstResult, waiterResult]);
    expect(dependencies.mkdtemp).toHaveBeenCalledTimes(2);
    expect(dependencies.spawnBrowser).toHaveBeenCalledOnce();
  } finally {
    await session?.close();
    vi.useRealTimers();
  }
});

test("reports the shared restart startup cap to a late caller", async () => {
  vi.useFakeTimers();
  let session:
    | Awaited<ReturnType<typeof createBrowserScreenshotSession>>
    | undefined;
  try {
    const browserProcess = new FakeBrowserProcess();
    const dependencies = createDependencies({ browserProcess });
    vi.mocked(dependencies.mkdtemp)
      .mockResolvedValueOnce("/tmp/vision-browser-first")
      .mockImplementationOnce(
        async () =>
          await new Promise<string>((resolve) =>
            setTimeout(() => resolve("/tmp/vision-browser-second"), 450)
          )
      );
    vi.mocked(dependencies.createWebSocket).mockImplementationOnce(
      () => new CrashingWebSocket(browserProcess, 10) as unknown as WebSocket
    );
    session = await createBrowserScreenshotSession(
      {
        url: "https://example.com",
        output: "/tmp/initial.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "networkidle",
        waitForTimeout: 0,
        timeout: 500,
        startupTimeout: 100,
      },
      dependencies
    );

    const firstCapture = session.capture({
      url: "https://example.com/first",
      output: "/tmp/first.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle",
      waitForTimeout: 0,
      timeout: 1_000,
      startupTimeout: 400,
    });
    await vi.advanceTimersByTimeAsync(200);
    const lateCapture = session.capture({
      url: "https://example.com/late",
      output: "/tmp/late.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle",
      waitForTimeout: 0,
      timeout: 300,
      startupTimeout: 200,
      reportedTimeout: 1_000,
    });
    const firstResult = expect(firstCapture).rejects.toMatchObject({
      code: "SCREENSHOT_TIMEOUT",
      message: "Browser startup did not finish within 400ms.",
    });
    const lateResult = expect(lateCapture).rejects.toMatchObject({
      code: "SCREENSHOT_TIMEOUT",
      message: "Browser startup did not finish within 400ms.",
    });
    await vi.advanceTimersByTimeAsync(210);
    await Promise.all([firstResult, lateResult]);
  } finally {
    await session?.close();
    vi.useRealTimers();
  }
});

test("reports the caller timeout when a shared restart and caller deadline coincide", async () => {
  vi.useFakeTimers();
  let session:
    | Awaited<ReturnType<typeof createBrowserScreenshotSession>>
    | undefined;
  try {
    const browserProcess = new FakeBrowserProcess();
    const dependencies = createDependencies({ browserProcess });
    vi.mocked(dependencies.mkdtemp)
      .mockResolvedValueOnce("/tmp/vision-browser-first")
      .mockImplementationOnce(
        async () =>
          await new Promise<string>((resolve) =>
            setTimeout(() => resolve("/tmp/vision-browser-second"), 300)
          )
      );
    vi.mocked(dependencies.createWebSocket).mockImplementationOnce(
      () => new CrashingWebSocket(browserProcess, 10) as unknown as WebSocket
    );
    session = await createBrowserScreenshotSession(
      {
        url: "https://example.com",
        output: "/tmp/initial.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "networkidle",
        waitForTimeout: 0,
        timeout: 500,
        startupTimeout: 100,
      },
      dependencies
    );
    const firstCapture = session.capture({
      url: "https://example.com/first",
      output: "/tmp/first.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle",
      waitForTimeout: 0,
      timeout: 1_000,
      startupTimeout: 200,
    });
    await vi.advanceTimersByTimeAsync(110);
    const lateCapture = session.capture({
      url: "https://example.com/late",
      output: "/tmp/late.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle",
      waitForTimeout: 0,
      timeout: 100,
      startupTimeout: 200,
      reportedTimeout: 1_000,
    });
    const firstResult = expect(firstCapture).rejects.toMatchObject({
      code: "SCREENSHOT_TIMEOUT",
      message: "Browser startup did not finish within 200ms.",
    });
    const lateResult = expect(lateCapture).rejects.toMatchObject({
      code: "SCREENSHOT_TIMEOUT",
      message: "Browser startup did not finish within 1000ms.",
    });
    await vi.advanceTimersByTimeAsync(100);
    await Promise.all([firstResult, lateResult]);
    expect(dependencies.mkdtemp).toHaveBeenCalledTimes(2);
  } finally {
    await session?.close();
    vi.useRealTimers();
  }
});

test("aborts all callers waiting on a shared restart when the session closes", async () => {
  vi.useFakeTimers();
  let session:
    | Awaited<ReturnType<typeof createBrowserScreenshotSession>>
    | undefined;
  try {
    const browserProcess = new FakeBrowserProcess();
    const dependencies = createDependencies({ browserProcess });
    vi.mocked(dependencies.readFile)
      .mockImplementationOnce(async () => "9222\n/devtools/browser/1\n")
      .mockImplementationOnce(async () => await new Promise<string>(() => {}));
    vi.mocked(dependencies.createWebSocket).mockImplementationOnce(
      () => new CrashingWebSocket(browserProcess, 10) as unknown as WebSocket
    );
    const options = {
      url: "https://example.com",
      output: "/tmp/current.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle" as const,
      waitForTimeout: 0,
      timeout: 1_000,
      startupTimeout: 500,
    };
    session = await createBrowserScreenshotSession(options, dependencies);
    const firstCapture = session.capture(options);
    await vi.advanceTimersByTimeAsync(10);
    const waiterCapture = session.capture({
      ...options,
      url: "https://example.com/waiter",
      output: "/tmp/waiter.png",
    });
    const firstResult = expect(firstCapture).rejects.toMatchObject({
      code: "BROWSER_SESSION_CLOSED",
      message: "Browser screenshot session was closed.",
    });
    const waiterResult = expect(waiterCapture).rejects.toMatchObject({
      code: "BROWSER_SESSION_CLOSED",
      message: "Browser screenshot session was closed.",
    });

    await vi.advanceTimersByTimeAsync(10);
    expect(dependencies.readFile).toHaveBeenCalledTimes(2);
    const close = session.close();
    await Promise.all([firstResult, waiterResult, close]);
  } finally {
    await session?.close();
    vi.useRealTimers();
  }
});

test("restarts the shared browser once after an unexpected exit", async () => {
  const firstProcess = new FakeBrowserProcess();
  const secondProcess = new FakeBrowserProcess();
  const dependencies = createDependencies();
  vi.mocked(dependencies.spawnBrowser)
    .mockReturnValueOnce(
      firstProcess as unknown as ReturnType<
        BrowserScreenshotDependencies["spawnBrowser"]
      >
    )
    .mockReturnValueOnce(
      secondProcess as unknown as ReturnType<
        BrowserScreenshotDependencies["spawnBrowser"]
      >
    );
  vi.mocked(dependencies.createWebSocket)
    .mockImplementationOnce(
      () => new CrashingWebSocket(firstProcess) as unknown as WebSocket
    )
    .mockImplementationOnce(() => new FakeWebSocket() as unknown as WebSocket);
  const options = {
    url: "https://example.com",
    output: "/tmp/restarted.png",
    width: 800,
    height: 600,
    browserPath: "/usr/bin/chromium",
    waitUntil: "networkidle" as const,
    waitForTimeout: 0,
    timeout: 1000,
  };
  const session = await createBrowserScreenshotSession(options, dependencies);

  await expect(session.capture(options)).resolves.toMatchObject({
    viewportWidth: 800,
    viewportHeight: 600,
  });

  expect(dependencies.spawnBrowser).toHaveBeenCalledTimes(2);
  expect(dependencies.rm).toHaveBeenCalledTimes(1);

  await session.close();

  expect(secondProcess.kill).toHaveBeenCalledOnce();
  expect(dependencies.rm).toHaveBeenCalledTimes(2);
});

test("uses the current capture timeout when restarting a reusable browser", async () => {
  vi.useFakeTimers();
  let session:
    | Awaited<ReturnType<typeof createBrowserScreenshotSession>>
    | undefined;
  try {
    const firstProcess = new FakeBrowserProcess();
    const secondProcess = new FakeBrowserProcess();
    const dependencies = createDependencies();
    let resolveRestartDirectory: (directory: string) => void = () => undefined;
    const restartDirectory = new Promise<string>((resolve) => {
      resolveRestartDirectory = resolve;
    });
    vi.mocked(dependencies.mkdtemp)
      .mockResolvedValueOnce("/tmp/vision-browser-first")
      .mockReturnValueOnce(restartDirectory);
    vi.mocked(dependencies.spawnBrowser)
      .mockReturnValueOnce(firstProcess as never)
      .mockReturnValueOnce(secondProcess as never);
    vi.mocked(dependencies.createWebSocket)
      .mockImplementationOnce(
        () => new CrashingWebSocket(firstProcess) as unknown as WebSocket
      )
      .mockImplementationOnce(
        () => new FakeWebSocket() as unknown as WebSocket
      );
    const initialOptions = {
      url: "https://example.com",
      output: "/tmp/restarted.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle" as const,
      waitForTimeout: 0,
      timeout: 400,
      startupTimeout: 200,
      disableSandbox: true,
    };
    session = await createBrowserScreenshotSession(
      initialOptions,
      dependencies
    );

    const capture = session.capture({
      ...initialOptions,
      timeout: 1000,
      startupTimeout: 600,
      disableSandbox: undefined,
    });
    const result = expect(capture).resolves.toMatchObject({
      viewportWidth: 800,
      viewportHeight: 600,
    });
    await vi.advanceTimersByTimeAsync(10);
    expect(dependencies.mkdtemp).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(250);
    resolveRestartDirectory("/tmp/vision-browser-second");
    await vi.advanceTimersByTimeAsync(100);
    await result;

    expect(dependencies.spawnBrowser).toHaveBeenCalledTimes(2);
    expect(vi.mocked(dependencies.spawnBrowser).mock.calls[1]?.[1]).toContain(
      "--no-sandbox"
    );
  } finally {
    await session?.close();
    vi.useRealTimers();
  }
});

test("keeps restart and retry capture within one timeout budget", async () => {
  vi.useFakeTimers();
  let session:
    | Awaited<ReturnType<typeof createBrowserScreenshotSession>>
    | undefined;
  try {
    const firstProcess = new FakeBrowserProcess();
    const secondProcess = new FakeBrowserProcess();
    const dependencies = createDependencies();
    vi.mocked(dependencies.spawnBrowser)
      .mockReturnValueOnce(firstProcess as never)
      .mockReturnValueOnce(secondProcess as never);
    vi.mocked(dependencies.createWebSocket)
      .mockImplementationOnce(
        () => new CrashingWebSocket(firstProcess, 120) as unknown as WebSocket
      )
      .mockImplementationOnce(
        () => new HangingWebSocket() as unknown as WebSocket
      );
    session = await createBrowserScreenshotSession(
      {
        url: "https://example.com",
        output: "/tmp/restarted.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "networkidle",
        waitForTimeout: 0,
        timeout: 1000,
        startupTimeout: 1000,
      },
      dependencies
    );
    let failure: unknown;
    const capture = session
      .capture({
        url: "https://example.com",
        output: "/tmp/restarted.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "networkidle",
        waitForTimeout: 0,
        timeout: 200,
        startupTimeout: 200,
      })
      .catch((error: unknown) => {
        failure = error;
      });

    await vi.advanceTimersByTimeAsync(200);
    expect(failure).toMatchObject({ code: "SCREENSHOT_TIMEOUT" });
    expect((failure as Error).message).toBe(
      "Browser command Page.enable did not finish within 200ms."
    );
    await capture;
  } finally {
    await session?.close();
    vi.useRealTimers();
  }
});

test("preserves the DevTools timeout detail when a restarted browser fails to start", async () => {
  vi.useFakeTimers();
  let session:
    | Awaited<ReturnType<typeof createBrowserScreenshotSession>>
    | undefined;
  try {
    const firstProcess = new FakeBrowserProcess();
    const secondProcess = new FakeBrowserProcess();
    const dependencies = createDependencies();
    vi.mocked(dependencies.spawnBrowser)
      .mockReturnValueOnce(firstProcess as never)
      .mockReturnValueOnce(secondProcess as never);
    vi.mocked(dependencies.readFile)
      .mockResolvedValueOnce("9222\n/devtools/browser/1\n")
      .mockRejectedValue(new Error("DevTools port is not ready"));
    const options = {
      url: "https://example.com",
      output: "/tmp/restarted.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle" as const,
      waitForTimeout: 0,
    };
    session = await createBrowserScreenshotSession(
      { ...options, timeout: 1_000, startupTimeout: 100 },
      dependencies
    );
    firstProcess.emit("exit", 1);
    const firstCapture = session
      .capture({ ...options, timeout: 200, startupTimeout: 200 })
      .catch((error: unknown) => error);
    const waiterCapture = session
      .capture({
        ...options,
        url: "https://example.com/waiter",
        output: "/tmp/waiter.png",
        timeout: 500,
        startupTimeout: 500,
      })
      .catch((error: unknown) => error);

    await vi.advanceTimersByTimeAsync(200);

    await expect(firstCapture).resolves.toMatchObject({
      code: "SCREENSHOT_TIMEOUT",
      message: "Browser DevTools endpoint was not created within 200ms.",
    });
    await expect(waiterCapture).resolves.toMatchObject({
      code: "SCREENSHOT_TIMEOUT",
      message: "Browser DevTools endpoint was not created within 200ms.",
    });
    expect(dependencies.spawnBrowser).toHaveBeenCalledTimes(2);
  } finally {
    await session?.close();
    vi.useRealTimers();
  }
});

test("restarts a responsive capture when the DevTools connection closes", async () => {
  const firstProcess = new FakeBrowserProcess();
  const secondProcess = new FakeBrowserProcess();
  let recoveredSocket: FakeWebSocket | undefined;
  const dependencies = createDependencies();
  vi.mocked(dependencies.spawnBrowser)
    .mockReturnValueOnce(firstProcess as never)
    .mockReturnValueOnce(secondProcess as never);
  vi.mocked(dependencies.createWebSocket)
    .mockImplementationOnce(
      () => new ClosingWebSocket() as unknown as WebSocket
    )
    .mockImplementationOnce(() => {
      recoveredSocket = new FakeWebSocket();
      return recoveredSocket as unknown as WebSocket;
    });
  const options = {
    url: "https://example.com/responsive",
    output: "/tmp/mobile.png",
    width: 375,
    height: 812,
    browserPath: "/usr/bin/chromium",
    waitUntil: "networkidle" as const,
    waitForTimeout: 0,
    timeout: 1000,
  };
  const session = await createBrowserScreenshotSession(options, dependencies);

  await expect(
    session.capturePage([
      options,
      { ...options, output: "/tmp/desktop.png", width: 1440, height: 900 },
    ])
  ).resolves.toHaveLength(2);

  expect(dependencies.spawnBrowser).toHaveBeenCalledTimes(2);
  expect(firstProcess.kill).toHaveBeenCalledOnce();
  expect(dependencies.writeFile).toHaveBeenCalledTimes(2);
  expect(
    recoveredSocket?.sentMessages
      .filter(
        (message) => message.method === "Emulation.setDeviceMetricsOverride"
      )
      .map((message) => message.params?.width)
  ).toEqual([375, 1440]);

  await session.close();

  expect(secondProcess.kill).toHaveBeenCalledOnce();
});

test("retries a browser restart after a transient startup failure", async () => {
  const firstProcess = new FakeBrowserProcess();
  const secondProcess = new FakeBrowserProcess();
  const dependencies = createDependencies();
  vi.mocked(dependencies.mkdtemp)
    .mockResolvedValueOnce("/tmp/vision-browser-first")
    .mockRejectedValueOnce(new Error("Temporary directory unavailable"))
    .mockResolvedValueOnce("/tmp/vision-browser-second");
  vi.mocked(dependencies.spawnBrowser)
    .mockReturnValueOnce(firstProcess as never)
    .mockReturnValueOnce(secondProcess as never);
  vi.mocked(dependencies.createWebSocket)
    .mockImplementationOnce(
      () => new CrashingWebSocket(firstProcess) as unknown as WebSocket
    )
    .mockImplementationOnce(() => new FakeWebSocket() as unknown as WebSocket);
  const options = {
    url: "https://example.com",
    output: "/tmp/restarted.png",
    width: 800,
    height: 600,
    browserPath: "/usr/bin/chromium",
    waitUntil: "networkidle" as const,
    waitForTimeout: 0,
    timeout: 1000,
  };
  const session = await createBrowserScreenshotSession(options, dependencies);

  await expect(session.capture(options)).rejects.toThrow(
    "Temporary directory unavailable"
  );
  await expect(session.capture(options)).resolves.toMatchObject({
    viewportWidth: 800,
    viewportHeight: 600,
  });
  await session.close();

  expect(dependencies.mkdtemp).toHaveBeenCalledTimes(3);
  expect(secondProcess.kill).toHaveBeenCalledOnce();
});

test("aborts a browser restart during session cleanup", async () => {
  const firstProcess = new FakeBrowserProcess();
  const secondProcess = new FakeBrowserProcess();
  const dependencies = createDependencies();
  let resolveRestartDirectory: (directory: string) => void = () => undefined;
  const restartDirectory = new Promise<string>((resolve) => {
    resolveRestartDirectory = resolve;
  });
  vi.mocked(dependencies.mkdtemp)
    .mockResolvedValueOnce("/tmp/vision-browser-first")
    .mockReturnValueOnce(restartDirectory);
  vi.mocked(dependencies.spawnBrowser)
    .mockReturnValueOnce(firstProcess as never)
    .mockReturnValueOnce(secondProcess as never);
  vi.mocked(dependencies.createWebSocket).mockImplementationOnce(
    () => new CrashingWebSocket(firstProcess) as unknown as WebSocket
  );
  const options = {
    url: "https://example.com",
    output: "/tmp/restarted.png",
    width: 800,
    height: 600,
    browserPath: "/usr/bin/chromium",
    waitUntil: "networkidle" as const,
    waitForTimeout: 0,
    timeout: 1000,
  };
  const session = await createBrowserScreenshotSession(options, dependencies);

  const capture = session.capture(options);
  await vi.waitFor(() => {
    expect(dependencies.mkdtemp).toHaveBeenCalledTimes(2);
  });
  const close = session.close();
  await expect(capture).rejects.toThrow(
    "Browser screenshot session was closed."
  );
  await close;
  resolveRestartDirectory("/tmp/vision-browser-second");
  await vi.waitFor(() => {
    expect(dependencies.rm).toHaveBeenCalledWith("/tmp/vision-browser-second", {
      recursive: true,
      force: true,
    });
  });
  expect(secondProcess.kill).not.toHaveBeenCalled();
});

test("aborts the fallback startup when the session closes during DevTools polling", async () => {
  const firstProcess = new FakeBrowserProcess();
  const failedRestartProcess = new FakeBrowserProcess();
  const fallbackProcess = new FakeBrowserProcess();
  const dependencies = Object.assign(createDependencies(), {
    platform: "linux" as const,
  });
  vi.mocked(dependencies.spawnBrowser)
    .mockReturnValueOnce(firstProcess as never)
    .mockImplementationOnce(() => {
      setTimeout(() => failedRestartProcess.emit("exit", 21), 0);
      return failedRestartProcess as never;
    })
    .mockReturnValueOnce(fallbackProcess as never);
  vi.mocked(dependencies.readFile)
    .mockResolvedValueOnce("9222\n/devtools/browser/1\n")
    .mockImplementation(async () => await new Promise(() => undefined));
  vi.mocked(dependencies.createWebSocket).mockImplementationOnce(
    () => new CrashingWebSocket(firstProcess) as unknown as WebSocket
  );
  const options = {
    url: "https://example.com",
    output: "/tmp/restarted.png",
    width: 800,
    height: 600,
    browserPath: "/usr/bin/chromium",
    waitUntil: "networkidle" as const,
    waitForTimeout: 0,
    timeout: 1_000,
  };
  const session = await createBrowserScreenshotSession(options, dependencies);
  const capture = session.capture(options);
  await vi.waitFor(() => {
    expect(dependencies.spawnBrowser).toHaveBeenCalledTimes(3);
  });

  const close = session.close();
  await expect(capture).rejects.toMatchObject({
    code: "BROWSER_SESSION_CLOSED",
  });
  await close;
  expect(fallbackProcess.kill).toHaveBeenCalledOnce();
});

test("reports session closure when spawn cleanup finishes after session close", async () => {
  vi.useFakeTimers();
  let session:
    | Awaited<ReturnType<typeof createBrowserScreenshotSession>>
    | undefined;
  try {
    const firstProcess = new FakeBrowserProcess();
    const dependencies = createDependencies({ browserProcess: firstProcess });
    vi.mocked(dependencies.spawnBrowser)
      .mockReturnValueOnce(firstProcess as never)
      .mockImplementationOnce(() => {
        throw Object.assign(new Error("spawn failed"), { code: "ENOENT" });
      });
    vi.mocked(dependencies.createWebSocket).mockImplementationOnce(
      () => new CrashingWebSocket(firstProcess) as unknown as WebSocket
    );
    vi.mocked(dependencies.rm)
      .mockResolvedValueOnce(undefined)
      .mockImplementationOnce(
        async () =>
          await new Promise<void>((resolve) => setTimeout(resolve, 100))
      );
    const options = {
      url: "https://example.com",
      output: "/tmp/current.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle" as const,
      waitForTimeout: 0,
      timeout: 1_000,
    };
    session = await createBrowserScreenshotSession(options, dependencies);
    const capture = session.capture(options);
    const captureResult = expect(capture).rejects.toMatchObject({
      code: "BROWSER_SESSION_CLOSED",
    });
    await vi.advanceTimersByTimeAsync(10);
    expect(dependencies.spawnBrowser).toHaveBeenCalledTimes(2);
    const close = session.close();
    await vi.advanceTimersByTimeAsync(100);
    await Promise.all([captureResult, close]);
  } finally {
    await session?.close();
    vi.useRealTimers();
  }
});

test("stops DevTools polling when a read does not finish before startup timeout", async () => {
  vi.useFakeTimers();
  try {
    const dependencies = createDependencies();
    vi.mocked(dependencies.readFile).mockImplementation(
      async () => await new Promise(() => undefined)
    );
    const startup = createBrowserScreenshotSession(
      {
        url: "https://example.com",
        output: "/tmp/current.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "load",
        waitForTimeout: 0,
        timeout: 100,
      },
      dependencies
    );
    const rejection = expect(startup).rejects.toMatchObject({
      code: "SCREENSHOT_TIMEOUT",
      message: "Browser DevTools endpoint was not created within 100ms.",
    });
    await vi.advanceTimersByTimeAsync(100);
    await rejection;
    expect(dependencies.readFile).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

test("stops DevTools polling after each early browser exit", async () => {
  vi.useFakeTimers();
  try {
    let readsAtCleanup = 0;
    const dependencies = Object.assign(createDependencies(), {
      platform: "win32" as const,
    });
    vi.mocked(dependencies.spawnBrowser).mockImplementation(() => {
      const browserProcess = new FakeBrowserProcess();
      setTimeout(() => browserProcess.emit("exit", 21), 0);
      return browserProcess as never;
    });
    vi.mocked(dependencies.readFile).mockRejectedValue(
      Object.assign(new Error("not found"), { code: "ENOENT" })
    );
    vi.mocked(dependencies.rm).mockImplementation(async () => {
      readsAtCleanup = vi.mocked(dependencies.readFile).mock.calls.length;
      await new Promise<void>((resolve) => setTimeout(resolve, 100));
    });
    const startup = createBrowserScreenshotSession(
      {
        url: "https://example.com",
        output: "/tmp/current.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "load",
        waitForTimeout: 0,
        timeout: 1_000,
      },
      dependencies
    );
    const rejection = expect(startup).rejects.toMatchObject({
      code: "BROWSER_STARTUP_FAILED",
      processExit: { code: 21 },
      message: expect.stringContaining("exit code 21"),
    });
    await vi.advanceTimersByTimeAsync(1_000);
    await rejection;
    expect(readsAtCleanup).toBeGreaterThan(0);
    expect(dependencies.readFile).toHaveBeenCalledTimes(readsAtCleanup);
    await vi.advanceTimersByTimeAsync(100);
    expect(dependencies.readFile).toHaveBeenCalledTimes(readsAtCleanup);
  } finally {
    vi.useRealTimers();
  }
});

test("stops DevTools polling when a session closes during a missing-port retry", async () => {
  vi.useFakeTimers();
  let session:
    | Awaited<ReturnType<typeof createBrowserScreenshotSession>>
    | undefined;
  try {
    const dependencies = createDependencies();
    vi.mocked(dependencies.readFile)
      .mockResolvedValueOnce("9222\n/devtools/browser/1\n")
      .mockRejectedValue(
        Object.assign(new Error("not found"), { code: "ENOENT" })
      );
    const options = {
      url: "https://example.com",
      output: "/tmp/current.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "load" as const,
      waitForTimeout: 0,
      timeout: 1_000,
    };
    session = await createBrowserScreenshotSession(options, dependencies);
    const browserProcess = vi.mocked(dependencies.spawnBrowser).mock.results[0]
      ?.value as FakeBrowserProcess;
    browserProcess.emit("exit", 21);
    const capture = session.capture(options);
    await vi.advanceTimersByTimeAsync(0);
    expect(dependencies.spawnBrowser).toHaveBeenCalledTimes(2);
    expect(dependencies.readFile).toHaveBeenCalledTimes(2);

    const close = session.close();
    await expect(capture).rejects.toMatchObject({
      code: "BROWSER_SESSION_CLOSED",
    });
    await close;
    await vi.advanceTimersByTimeAsync(200);
    expect(dependencies.readFile).toHaveBeenCalledTimes(2);
  } finally {
    await session?.close();
    vi.useRealTimers();
  }
});

test("removes the browser profile when spawning throws", async () => {
  const dependencies = createDependencies();
  vi.mocked(dependencies.spawnBrowser).mockImplementationOnce(() => {
    throw new Error("Browser spawn failed");
  });

  await expect(
    createBrowserScreenshotSession(
      {
        url: "https://example.com",
        output: "/tmp/current.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "load",
        waitForTimeout: 0,
        timeout: 1000,
      },
      dependencies
    )
  ).rejects.toMatchObject({
    code: "BROWSER_STARTUP_FAILED",
    message: "Browser spawn failed",
  });
  expect(dependencies.rm).toHaveBeenCalledWith("/tmp/vision-browser-test", {
    recursive: true,
    force: true,
  });
});

test("closes a DevTools socket that does not open before the deadline", async () => {
  vi.useFakeTimers();
  try {
    const socket = new NeverOpeningWebSocket();
    const dependencies = createDependencies();
    dependencies.createWebSocket = vi.fn(() => socket as unknown as WebSocket);

    const capture = captureBrowserScreenshot(
      {
        url: "https://example.com",
        output: "/tmp/current.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "load",
        waitForTimeout: 0,
        timeout: 10,
      },
      dependencies
    );
    const rejection = expect(capture).rejects.toMatchObject({
      code: "SCREENSHOT_TIMEOUT",
      message: "Browser DevTools connection did not open within 10ms.",
    });
    await vi.advanceTimersByTimeAsync(10);
    await rejection;
    expect(socket.close).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

test("retries browser startup before capturing a viewport batch", async () => {
  const failedBrowser = new FakeBrowserProcess();
  const activeBrowser = new FakeBrowserProcess();
  const dependencies = createDependencies();
  vi.mocked(dependencies.spawnBrowser)
    .mockImplementationOnce(() => {
      setTimeout(() => failedBrowser.emit("exit", 21), 0);
      return failedBrowser as never;
    })
    .mockImplementationOnce(() => activeBrowser as never);
  vi.mocked(dependencies.readFile)
    .mockImplementationOnce(async () => await new Promise(() => undefined))
    .mockResolvedValue("9222\n/devtools/browser/1\n");
  dependencies.createWebSocket = vi.fn(
    () => new FakeWebSocket() as unknown as WebSocket
  );
  const options = {
    url: "https://example.com",
    output: "/tmp/current.png",
    width: 800,
    height: 600,
    browserPath: "/usr/bin/chromium",
    waitUntil: "networkidle" as const,
    waitForTimeout: 0,
    timeout: 1000,
  };

  const session = await createBrowserScreenshotSession(options, dependencies);
  await session.capturePage([
    options,
    { ...options, output: "/tmp/mobile.png", width: 375 },
    { ...options, output: "/tmp/tablet.png", width: 768 },
    { ...options, output: "/tmp/desktop.png", width: 1440 },
  ]);
  await session.close();

  expect(dependencies.spawnBrowser).toHaveBeenCalledTimes(2);
  expect(dependencies.writeFile).toHaveBeenCalledTimes(4);
});

test("reports browser startup exit diagnostics without local paths", async () => {
  const dependencies = createDependencies();
  vi.mocked(dependencies.spawnBrowser).mockImplementation(() => {
    const browserProcess = new FakeBrowserProcess();
    setTimeout(() => {
      browserProcess.stderr.emit(
        "socket() failed: Operation not permitted at /Users/example/private?authToken=secret"
      );
      browserProcess.emit("exit", 21);
    }, 0);
    return browserProcess as never;
  });
  vi.mocked(dependencies.readFile).mockImplementation(
    async () => await new Promise(() => undefined)
  );
  const options = {
    url: "https://example.com",
    output: "/tmp/current.png",
    width: 800,
    height: 600,
    browserPath: "/Users/example/Applications/Chromium",
    waitUntil: "networkidle" as const,
    waitForTimeout: 0,
    timeout: 1000,
  };
  let startupError: unknown;
  try {
    await createBrowserScreenshotSession(options, dependencies);
  } catch (error) {
    startupError = error;
  }

  expect(startupError).toMatchObject({
    code: "BROWSER_STARTUP_FAILED",
    processExit: { code: 21 },
    message:
      "Browser exited before its DevTools endpoint became ready (exit code 21). The operating system denied browser IPC or socket access. Check the browser installation or provide a supported Chromium executable.",
    diagnostic: {
      stage: "browser-startup",
      reason: "browser_ipc_permission_denied",
    },
    issues: [
      {
        code: "browser_ipc_permission_denied",
        path: [],
        constraint: "stage:browser-startup",
      },
    ],
  });
  expect(JSON.stringify(startupError)).not.toContain("/Users/example/private");
  expect(JSON.stringify(startupError)).not.toContain("secret");
});

test("keeps a browser startup signal as structured diagnostics", async () => {
  const dependencies = createDependencies();
  vi.mocked(dependencies.spawnBrowser).mockImplementation(() => {
    const browserProcess = new FakeBrowserProcess();
    setTimeout(() => browserProcess.emit("exit", undefined, "SIGABRT"), 0);
    return browserProcess as never;
  });
  vi.mocked(dependencies.readFile).mockImplementation(
    async () => await new Promise(() => undefined)
  );

  await expect(
    createBrowserScreenshotSession(
      {
        url: "https://example.com",
        output: "/tmp/current.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "networkidle",
        waitForTimeout: 0,
        timeout: 100,
      },
      dependencies
    )
  ).rejects.toMatchObject({
    code: "BROWSER_STARTUP_FAILED",
    processExit: { signal: "SIGABRT" },
  });
});

test("retries Linux browser startup without /dev/shm after an abort", async () => {
  const dependencies = Object.assign(createDependencies(), {
    platform: "linux" as const,
  });
  vi.mocked(dependencies.spawnBrowser)
    .mockImplementationOnce(() => {
      const browserProcess = new FakeBrowserProcess();
      setTimeout(() => browserProcess.emit("exit", undefined, "SIGABRT"), 0);
      return browserProcess as never;
    })
    .mockImplementationOnce(() => new FakeBrowserProcess() as never);
  vi.mocked(dependencies.readFile)
    .mockImplementationOnce(async () => await new Promise(() => undefined))
    .mockResolvedValue("9222\n/devtools/browser/1\n");

  const session = await createBrowserScreenshotSession(
    {
      url: "https://example.com",
      output: "/tmp/current.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "load",
      waitForTimeout: 0,
      timeout: 1000,
    },
    dependencies
  );

  expect(dependencies.spawnBrowser).toHaveBeenCalledTimes(2);
  expect(vi.mocked(dependencies.spawnBrowser).mock.calls[0]?.[1]).not.toContain(
    "--disable-dev-shm-usage"
  );
  expect(vi.mocked(dependencies.spawnBrowser).mock.calls[1]?.[1]).toContain(
    "--disable-dev-shm-usage"
  );
  await session.close();
});

test("does not restart a browser session after cleanup", async () => {
  const dependencies = createDependencies();
  const options = {
    url: "https://example.com",
    output: "/tmp/closed.png",
    width: 800,
    height: 600,
    browserPath: "/usr/bin/chromium",
    waitUntil: "networkidle" as const,
    waitForTimeout: 0,
    timeout: 1000,
  };
  const session = await createBrowserScreenshotSession(options, dependencies);

  await session.close();

  await expect(session.capture(options)).rejects.toThrow(
    "Browser screenshot session was closed."
  );
  expect(dependencies.spawnBrowser).toHaveBeenCalledOnce();
});

test("captures full page and returns DevTools layout metrics", async () => {
  const browserProcess = new FakeBrowserProcess();
  const socket = new FakeWebSocket();
  const dependencies = createDependencies({ browserProcess, socket });

  const layout = await captureBrowserScreenshot(
    {
      url: "https://example.com",
      output: "/tmp/full-page.png",
      width: 800,
      height: 600,
      fullPage: true,
      includeImageMetrics: true,
      includeResourceMetrics: true,
      includeContrastMetrics: true,
      pageMetadata: {
        rootMarkerAttribute: "data-site",
        idAttribute: "data-site",
        versionAttribute: "data-site-version",
      },
      instanceIdAttribute: "data-instance-id",
      browserPath: "/usr/bin/chromium",
      uid: 1000,
      waitUntil: "networkidle",
      waitForTimeout: 0,
      timeout: 1000,
    },
    dependencies
  );

  expect(layout).toEqual({
    navigation: {
      requestedUrl: "https://example.com",
      finalUrl: "https://example.com",
      status: 200,
      statusText: "OK",
      mimeType: "text/html",
      redirects: [],
      documentReadyState: "complete",
      pageMetadata: {
        rootMarkerPresent: true,
        id: "site",
        version: 2,
      },
      layoutStable: true,
    },
    documentType: "text/html",
    viewportWidth: 800,
    viewportHeight: 600,
    contentWidth: 813,
    contentHeight: 2346,
    horizontalOverflow: false,
    elementGeometry: {
      total: 2,
      sampled: 2,
      truncated: false,
      elements: [
        {
          instanceId: "hero",
          tagName: "section",
          x: 0,
          y: 0,
          width: 800,
          height: 600,
          visible: true,
          clippedX: false,
          clippedY: true,
          overlapsWith: ["overlay"],
        },
        {
          instanceId: "overlay",
          tagName: "div",
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          visible: false,
          hiddenReason: "display",
          clippedX: false,
          clippedY: false,
          overlapsWith: [],
        },
      ],
    },
    images: [
      {
        instanceId: "hero-image",
        sourcePathname: "/assets/hero.png",
        loading: "eager",
        complete: true,
        naturalWidth: 2400,
        naturalHeight: 1600,
        selectedSourceWidth: 1200,
        selectedSourceHeight: 800,
        renderedWidth: 600,
        renderedHeight: 400,
        top: 1000,
      },
    ],
    resources: [
      {
        pathname: "/styles.css",
        initiatorType: "link",
        transferSize: 12000,
        encodedBodySize: 11000,
        decodedBodySize: 40000,
        duration: 25,
        renderBlockingStatus: "blocking",
      },
      {
        pathname: "/fonts/brand.ttf",
        initiatorType: "css",
        transferSize: 80000,
        encodedBodySize: 79000,
        decodedBodySize: 79000,
        duration: 40,
      },
    ],
    contrasts: [
      {
        instanceId: "hero-title",
        tagName: "h1",
        foreground: "rgb(120, 120, 120)",
        background: "rgb(255, 255, 255)",
        ratio: 4.42,
        requiredRatio: 4.5,
        fontSize: 16,
        fontWeight: 400,
      },
    ],
    timings: {
      wallMs: expect.any(Number),
      targetSetupMs: expect.any(Number),
      navigationMs: expect.any(Number),
      readinessMs: expect.any(Number),
      imageInspectionMs: expect.any(Number),
      resourceInspectionMs: expect.any(Number),
      screenshotMs: expect.any(Number),
      artifactWriteMs: expect.any(Number),
      targetCleanupMs: expect.any(Number),
    },
  });

  expect(socket.sentMethods).toEqual(
    expect.arrayContaining(["Page.getLayoutMetrics", "Page.captureScreenshot"])
  );
  expect(socket.screenshotStartedBeforeImageInspectionFinished).toBe(true);
  const inspectionExpressions = socket.sentMessages.flatMap((message) =>
    message.method === "Runtime.evaluate" &&
    typeof message.params?.expression === "string" &&
    (message.params.expression.includes("const overlapLimit") ||
      message.params.expression.includes("const parseOpaqueRgb"))
      ? [message.params.expression]
      : []
  );
  expect(inspectionExpressions).toHaveLength(2);
  expect(inspectionExpressions).toEqual([
    expect.stringContaining("CSS.escape(instanceIdAttribute)"),
    expect.stringContaining("CSS.escape(instanceIdAttribute)"),
  ]);
  expect(inspectionExpressions.join("\n")).not.toContain(
    'document.querySelectorAll("*")'
  );
  expect(
    socket.sentMessages.find(
      (message) => message.method === "Page.captureScreenshot"
    )?.params
  ).toEqual({
    format: "png",
    captureBeyondViewport: true,
    optimizeForSpeed: true,
    clip: {
      x: 0,
      y: 0,
      width: 813,
      height: 2346,
      scale: 1,
    },
  });
});

test("returns final URL, redirects, and HTTP error status", async () => {
  const layout = await captureBrowserScreenshot(
    {
      url: "https://example.com/old",
      output: "/tmp/not-found.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle",
      waitForTimeout: 0,
      timeout: 1000,
    },
    createDependencies({
      socket: new FakeWebSocket(404, "https://example.com/missing"),
    })
  );

  expect(layout.navigation).toEqual({
    requestedUrl: "https://example.com/old",
    finalUrl: "https://example.com/missing",
    status: 404,
    statusText: "Not Found",
    mimeType: "text/html",
    redirects: ["https://example.com/old"],
    documentReadyState: "complete",
    layoutStable: true,
  });
});

test("does not treat console.error as an uncaught page exception", async () => {
  const layout = await captureBrowserScreenshot(
    {
      url: "https://example.com",
      output: "/tmp/react-error.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle",
      waitForTimeout: 0,
      timeout: 1000,
    },
    createDependencies({
      socket: new FakeWebSocket(
        200,
        undefined,
        undefined,
        undefined,
        ["main"],
        false,
        "console-error"
      ),
    })
  );

  expect(layout.navigation?.javascriptErrorPresent).toBeUndefined();
  expect(layout.navigation).not.toHaveProperty("javascriptErrorLocation");
});

test("reports a page exception script path and one-based line without its URL query", async () => {
  const layout = await captureBrowserScreenshot(
    {
      url: "https://example.com",
      output: "/tmp/page-exception.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle",
      waitForTimeout: 0,
      timeout: 1000,
    },
    createDependencies({
      socket: new FakeWebSocket(
        200,
        undefined,
        undefined,
        undefined,
        ["main"],
        false,
        "exception-error"
      ),
    })
  );

  expect(layout.navigation?.javascriptErrorPresent).toBe(true);
  expect(layout.navigation?.javascriptErrorLocation).toEqual({
    pathname: "/assets/exception.js",
    line: 7,
  });
  expect(JSON.stringify(layout.navigation)).not.toContain("token=private");
  expect(JSON.stringify(layout.navigation)).not.toContain("user:pass");
  expect(JSON.stringify(layout.navigation)).not.toContain("fragment");
});

test("prefers a safe script path over an earlier line-only error", async () => {
  const layout = await captureBrowserScreenshot(
    {
      url: "https://example.com",
      output: "/tmp/page-exception.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle",
      waitForTimeout: 0,
      timeout: 1000,
    },
    createDependencies({
      socket: new FakeWebSocket(
        200,
        undefined,
        undefined,
        undefined,
        ["main"],
        false,
        "exception-error-with-late-safe-path"
      ),
    })
  );

  expect(layout.navigation?.javascriptErrorLocation).toEqual({
    pathname: "/assets/app.js",
    line: 7,
  });
});

test.each([
  "https://example.com/private/customer-123.js?token=private",
  "https://example.com/assets/data.json",
])("omits a non-script path from page exception results: %s", async (url) => {
  const layout = await captureBrowserScreenshot(
    {
      url: "https://example.com",
      output: "/tmp/private-exception.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle",
      waitForTimeout: 0,
      timeout: 1000,
    },
    createDependencies({
      socket: new FakeWebSocket(
        200,
        undefined,
        undefined,
        undefined,
        ["main"],
        false,
        "exception-error",
        url
      ),
    })
  );

  expect(layout.navigation?.javascriptErrorPresent).toBe(true);
  expect(layout.navigation?.javascriptErrorLocation).toEqual({ line: 7 });
  expect(JSON.stringify(layout.navigation)).not.toContain(
    new URL(url).pathname
  );
});

test("does not attribute an outgoing page error to the next route", async () => {
  const options = {
    url: "https://example.com/one",
    output: "/tmp/one.png",
    width: 800,
    height: 600,
    browserPath: "/usr/bin/chromium",
    waitUntil: "networkidle" as const,
    waitForTimeout: 0,
    timeout: 1000,
  };
  const session = await createBrowserScreenshotSession(
    options,
    createDependencies({
      socket: new FakeWebSocket(
        200,
        undefined,
        undefined,
        undefined,
        ["main"],
        false,
        "stale-outgoing-error"
      ),
    })
  );

  const layouts = await session.capturePage([
    options,
    {
      ...options,
      url: "https://example.com/two",
      output: "/tmp/two.png",
    },
  ]);

  expect(
    layouts.map(({ navigation }) => navigation?.javascriptErrorPresent)
  ).toEqual([undefined, undefined]);
  expect(
    layouts.map(({ navigation }) => navigation?.javascriptErrorLocation)
  ).toEqual([undefined, undefined]);
  await session.close();
});

test("keeps tracking the document context across hash navigations", async () => {
  const options = {
    url: "https://example.com/one",
    output: "/tmp/one.png",
    width: 800,
    height: 600,
    browserPath: "/usr/bin/chromium",
    waitUntil: "networkidle" as const,
    waitForTimeout: 0,
    timeout: 1000,
  };
  const session = await createBrowserScreenshotSession(
    options,
    createDependencies({
      socket: new FakeWebSocket(
        200,
        undefined,
        undefined,
        undefined,
        ["main"],
        false,
        "hash-navigation-error"
      ),
    })
  );

  const layouts = await session.capturePage([
    options,
    {
      ...options,
      url: "https://example.com/one#section",
      output: "/tmp/one-hash.png",
    },
  ]);

  expect(
    layouts.map(({ navigation }) => navigation?.javascriptErrorPresent)
  ).toEqual([undefined, true]);
  expect(layouts[1]?.navigation?.javascriptErrorLocation).toEqual({
    pathname: "/assets/exception.js",
    line: 7,
  });
  await session.close();
});

test("ignores child-frame document responses when reporting navigation", async () => {
  const layout = await captureBrowserScreenshot(
    {
      url: "https://example.com/page",
      output: "/tmp/page-with-blocked-embed.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle",
      waitForTimeout: 0,
      timeout: 1000,
    },
    createDependencies({
      socket: new FakeWebSocket(200, undefined, 403),
    })
  );

  expect(layout.navigation).toMatchObject({
    requestedUrl: "https://example.com/page",
    finalUrl: "https://example.com/page",
    status: 200,
    statusText: "OK",
    redirects: [],
  });
});

test("waits for two stable layout samples after a late shift", async () => {
  const layout = await captureBrowserScreenshot(
    {
      url: "https://example.com/page",
      output: "/tmp/page-after-layout-shift.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle",
      waitForTimeout: 0,
      timeout: 1000,
    },
    createDependencies({
      socket: new FakeWebSocket(200, undefined, undefined, [812, 813, 813]),
    })
  );

  expect(layout.navigation?.layoutStable).toBe(true);
});

test("can capture stable layout without waiting for pending fonts", async () => {
  const socket = new FakeWebSocket(
    200,
    undefined,
    undefined,
    undefined,
    ["main"],
    true
  );
  const layout = await captureBrowserScreenshot(
    {
      url: "https://example.com/page",
      output: "/tmp/page-with-pending-font.png",
      width: 800,
      height: 600,
      browserPath: "/usr/bin/chromium",
      waitUntil: "networkidle",
      waitForFonts: false,
      waitForTimeout: 0,
      timeout: 1000,
    },
    createDependencies({ socket })
  );

  expect(layout.navigation?.layoutStable).toBe(true);
  expect(socket.sentMethods).toContain("Page.captureScreenshot");
});

test("reports a font that blocks screenshot readiness", async () => {
  vi.useFakeTimers();
  try {
    const socket = new FakeWebSocket(
      200,
      undefined,
      undefined,
      undefined,
      ["main"],
      true
    );
    const capture = captureBrowserScreenshot(
      {
        url: "https://example.com/page",
        output: "/tmp/page-with-pending-font.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "networkidle",
        waitForTimeout: 0,
        timeout: 500,
      },
      createDependencies({ socket })
    );
    const rejection = expect(capture).rejects.toThrow(
      "loading fonts: Test Font"
    );
    await vi.advanceTimersByTimeAsync(500);
    await rejection;
  } finally {
    vi.useRealTimers();
  }
});

test("times out when browser DevTools commands stop responding", async () => {
  vi.useFakeTimers();
  try {
    const browserProcess = new FakeBrowserProcess();
    const socket = new HangingWebSocket();
    const dependencies = createDependencies({ browserProcess, socket });

    const capture = captureBrowserScreenshot(
      {
        url: "https://example.com",
        output: "/tmp/current.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "load",
        waitForTimeout: 0,
        timeout: 10,
      },
      dependencies
    );
    const rejection = expect(capture).rejects.toMatchObject({
      code: "SCREENSHOT_TIMEOUT",
      message: "Browser command Page.enable did not finish within 10ms.",
    });
    await vi.advanceTimersByTimeAsync(10);
    await rejection;

    expect(browserProcess.kill).toHaveBeenCalled();
    expect(dependencies.rm).toHaveBeenCalledWith("/tmp/vision-browser-test", {
      recursive: true,
      force: true,
    });
  } finally {
    vi.useRealTimers();
  }
});

test("rejects after the DevTools socket closes twice", async () => {
  const firstProcess = new FakeBrowserProcess();
  const secondProcess = new FakeBrowserProcess();
  const dependencies = createDependencies();
  vi.mocked(dependencies.spawnBrowser)
    .mockReturnValueOnce(firstProcess as never)
    .mockReturnValueOnce(secondProcess as never);
  vi.mocked(dependencies.createWebSocket)
    .mockImplementationOnce(
      () => new ClosingWebSocket() as unknown as WebSocket
    )
    .mockImplementationOnce(
      () => new ClosingWebSocket() as unknown as WebSocket
    );

  await expect(
    captureBrowserScreenshot(
      {
        url: "https://example.com",
        output: "/tmp/current.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "load",
        waitForTimeout: 0,
        timeout: 1000,
      },
      dependencies
    )
  ).rejects.toMatchObject({
    code: "BROWSER_SESSION_CLOSED",
    issues: [
      {
        code: "browser_devtools_connection_closed",
        constraint: "devtools_connection_available",
      },
    ],
  });

  expect(dependencies.spawnBrowser).toHaveBeenCalledTimes(2);
  expect(firstProcess.kill).toHaveBeenCalledOnce();
  expect(secondProcess.kill).toHaveBeenCalledOnce();
});

test("times out when browser page target creation does not respond", async () => {
  vi.useFakeTimers();
  try {
    const browserProcess = new FakeBrowserProcess();
    const dependencies = createDependencies({
      browserProcess,
      fetch: vi.fn(
        async () => await new Promise<Response>(() => undefined)
      ) as unknown as BrowserScreenshotDependencies["fetch"],
    });

    const capture = captureBrowserScreenshot(
      {
        url: "https://example.com",
        output: "/tmp/current.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "load",
        waitForTimeout: 0,
        timeout: 10,
      },
      dependencies
    );
    const rejection = expect(capture).rejects.toMatchObject({
      code: "SCREENSHOT_TIMEOUT",
      message: "Browser page target could not be created within 10ms.",
    });
    await vi.advanceTimersByTimeAsync(10);
    await rejection;

    expect(browserProcess.kill).toHaveBeenCalled();
    expect(dependencies.rm).toHaveBeenCalledWith("/tmp/vision-browser-test", {
      recursive: true,
      force: true,
    });
  } finally {
    vi.useRealTimers();
  }
});

test("stops polling when the browser DevTools port is not created", async () => {
  vi.useFakeTimers();
  try {
    const browserProcess = new FakeBrowserProcess();
    const dependencies = createDependencies({ browserProcess });
    vi.mocked(dependencies.readFile).mockRejectedValue(
      Object.assign(new Error("not ready"), { code: "ENOENT" })
    );

    const capture = captureBrowserScreenshot(
      {
        url: "https://example.com",
        output: "/tmp/current.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "load",
        waitForTimeout: 0,
        timeout: 10,
      },
      dependencies
    );
    const rejection = expect(capture).rejects.toMatchObject({
      code: "SCREENSHOT_TIMEOUT",
      message: "Browser DevTools endpoint was not created within 10ms.",
    });
    await vi.advanceTimersByTimeAsync(10);
    await rejection;

    const callsAfterTimeout = vi.mocked(dependencies.readFile).mock.calls
      .length;
    await vi.advanceTimersByTimeAsync(75);
    expect(dependencies.readFile).toHaveBeenCalledTimes(callsAfterTimeout);
    expect(browserProcess.kill).toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

test("uses a separate browser startup timeout", async () => {
  vi.useFakeTimers();
  try {
    const browserProcess = new FakeBrowserProcess();
    const dependencies = createDependencies({ browserProcess });
    vi.mocked(dependencies.readFile).mockRejectedValue(
      Object.assign(new Error("not ready"), { code: "ENOENT" })
    );

    const session = createBrowserScreenshotSession(
      {
        url: "https://example.com",
        output: "/tmp/current.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "load",
        waitForTimeout: 0,
        timeout: 100,
        startupTimeout: 5,
      },
      dependencies
    );
    const rejection = expect(session).rejects.toMatchObject({
      code: "BROWSER_STARTUP_FAILED",
      message: "Browser DevTools endpoint was not created within 5ms.",
    });
    await vi.advanceTimersByTimeAsync(5);
    await rejection;
  } finally {
    vi.useRealTimers();
  }
});

test("reports the startup cap when browser profile creation uses it all", async () => {
  vi.useFakeTimers();
  try {
    const dependencies = createDependencies();
    vi.mocked(dependencies.mkdtemp).mockImplementation(async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 10));
      return "/tmp/vision-browser-test";
    });
    const session = createBrowserScreenshotSession(
      {
        url: "https://example.com",
        output: "/tmp/current.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "load",
        waitForTimeout: 0,
        timeout: 100,
        startupTimeout: 5,
      },
      dependencies
    );
    const rejection = expect(session).rejects.toMatchObject({
      code: "BROWSER_STARTUP_FAILED",
      message: "Browser startup did not finish within 5ms.",
    });

    await vi.advanceTimersByTimeAsync(5);
    await rejection;
    expect(dependencies.spawnBrowser).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5);
    expect(dependencies.rm).toHaveBeenCalledWith("/tmp/vision-browser-test", {
      recursive: true,
      force: true,
    });
  } finally {
    vi.useRealTimers();
  }
});

test("shares the startup deadline across recovery from an early browser exit", async () => {
  vi.useFakeTimers();
  try {
    const firstProcess = new FakeBrowserProcess();
    const dependencies = createDependencies();
    vi.mocked(dependencies.spawnBrowser).mockImplementation(() => {
      setTimeout(() => firstProcess.emit("exit", 1), 80);
      return firstProcess as never;
    });
    vi.mocked(dependencies.readFile).mockRejectedValue(
      Object.assign(new Error("not ready"), { code: "ENOENT" })
    );
    vi.mocked(dependencies.mkdtemp)
      .mockResolvedValueOnce("/tmp/vision-browser-first")
      .mockImplementationOnce(async () => {
        await new Promise<void>((resolve) => setTimeout(resolve, 50));
        return "/tmp/vision-browser-second";
      });
    const session = createBrowserScreenshotSession(
      {
        url: "https://example.com",
        output: "/tmp/current.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "load",
        waitForTimeout: 0,
        timeout: 100,
        reportedTimeout: 200,
        startupTimeout: 100,
      },
      dependencies
    );
    const rejection = expect(session).rejects.toMatchObject({
      code: "SCREENSHOT_TIMEOUT",
      message: "Browser startup did not finish within 200ms.",
    });

    await vi.advanceTimersByTimeAsync(100);
    await rejection;
    expect(dependencies.spawnBrowser).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(50);
  } finally {
    vi.useRealTimers();
  }
});

test("does not wait indefinitely for a failed browser startup to exit", async () => {
  const browserProcess = new FakeBrowserProcess();
  browserProcess.kill.mockImplementation((signal) => {
    if (signal === "SIGKILL") {
      browserProcess.emit("exit", null);
    }
    return true;
  });
  const dependencies = createDependencies({ browserProcess });
  vi.mocked(dependencies.readFile).mockRejectedValue(
    Object.assign(new Error("not ready"), { code: "ENOENT" })
  );

  const result = await Promise.race([
    captureBrowserScreenshot(
      {
        url: "https://example.com",
        output: "/tmp/current.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "load",
        waitForTimeout: 0,
        timeout: 10,
      },
      dependencies
    ).then(
      () => "resolved",
      (error: unknown) =>
        error instanceof Error ? error.message : String(error)
    ),
    new Promise<string>((resolve) => {
      setTimeout(() => resolve("startup cleanup hung"), 100).unref();
    }),
  ]);

  expect(result).toContain(
    "Browser DevTools endpoint was not created within 10ms."
  );
  expect(dependencies.rm).toHaveBeenCalledWith("/tmp/vision-browser-test", {
    recursive: true,
    force: true,
  });
  expect(browserProcess.kill).toHaveBeenNthCalledWith(1);
  expect(browserProcess.kill).toHaveBeenNthCalledWith(2, "SIGKILL");
});

test("does not wait indefinitely for a page target to close", async () => {
  const fetch = vi.fn(async (url: string) => {
    if (url.includes("/json/new?")) {
      return {
        json: async () => ({
          id: "target-1",
          type: "page",
          webSocketDebuggerUrl: "ws://127.0.0.1:9222/page/created",
        }),
      } as Response;
    }
    return await new Promise<Response>(() => undefined);
  }) as unknown as BrowserScreenshotDependencies["fetch"];
  const dependencies = createDependencies({ fetch });

  const result = await Promise.race([
    captureBrowserScreenshot(
      {
        url: "https://example.com",
        output: "/tmp/current.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "networkidle",
        waitForTimeout: 0,
        timeout: 1000,
      },
      dependencies
    ).then(() => "captured"),
    new Promise<string>((resolve) => {
      setTimeout(() => resolve("target cleanup hung"), 2000).unref();
    }),
  ]);

  expect(result).toBe("captured");
});

test("reports browser navigation errors directly", async () => {
  const browserProcess = new FakeBrowserProcess();
  const socket = new NavigationErrorWebSocket();
  const dependencies = createDependencies({ browserProcess, socket });

  await expect(
    captureBrowserScreenshot(
      {
        url: "invalid-url",
        output: "/tmp/current.png",
        width: 800,
        height: 600,
        browserPath: "/usr/bin/chromium",
        waitUntil: "load",
        waitForTimeout: 0,
        timeout: 1000,
      },
      dependencies
    )
  ).rejects.toThrow(
    "Browser navigation failed: Cannot navigate to invalid URL"
  );

  expect(browserProcess.kill).toHaveBeenCalled();
  expect(dependencies.rm).toHaveBeenCalledWith("/tmp/vision-browser-test", {
    recursive: true,
    force: true,
  });
});
