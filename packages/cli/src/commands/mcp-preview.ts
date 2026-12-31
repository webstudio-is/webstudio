import {
  arePreviewImageDomainsEqual,
  createPreviewController,
  findAvailablePort,
  type PreviewMode,
} from "../preview-server";
import {
  captureScreenshotWithBrowserInstall,
  createScreenshotCaptureSession,
} from "../screenshot";
import { inspectGeneratedBuildMetrics } from "../generated-build-metrics";
import { createExclusiveAsyncRunner, withTimeout } from "../async-utils";
import { getStableErrorCode } from "../error-codes";
import {
  defaultScreenshotTimeout,
  isBrowserSessionClosedError,
  type BrowserFormValue,
  type BrowserFormSubmitResult,
} from "@webstudio-is/vision/browser";
import {
  preparePreviewProject,
  previewDefaultTemplate,
  type PreviewSource,
  validatePreviewServerOptions,
} from "./preview";

type McpPreviewController = Pick<
  ReturnType<typeof createPreviewController>,
  "startAndWait" | "status" | "resolveUrl"
> &
  Partial<
    Pick<ReturnType<typeof createPreviewController>, "canReuse" | "stop">
  >;

type McpPreviewInput = {
  host?: string;
  port?: number;
  source?: PreviewSource;
  imageDomains?: string[];
  mode?: PreviewMode;
};

type CaptureScreenshotInput = Parameters<
  typeof captureScreenshotWithBrowserInstall
>[0];

type McpScreenshotInput = {
  url?: string;
  baseUrl?: string;
  path?: string;
  output?: string;
  host?: string;
  port?: number;
  imageDomains?: string[];
  viewport: { width: number; height: number };
  fullPage?: boolean;
  includeImageMetrics?: boolean;
  includeResourceMetrics?: boolean;
  includeContrastMetrics?: boolean;
  browser?: CaptureScreenshotInput["browser"];
  browserPath?: string;
  waitUntil?: CaptureScreenshotInput["waitUntil"];
  waitForSelector?: string;
  waitForWebGL?: string;
  waitForFonts?: boolean;
  waitForTimeout?: number;
  timeout?: number;
  source?: PreviewSource;
  mode?: PreviewMode;
  format?: "png" | "jpeg" | "webp";
  quality?: number;
  scale?: number;
};

type McpToolProgress = {
  report: (message: string) => void;
};

export type McpPreviewSubmitFormInput = {
  path: string;
  selector: string;
  values: readonly BrowserFormValue[];
  submitter?: string;
  timeout?: number;
};

const getPreparationProgress = (
  progress: McpToolProgress | undefined,
  tool: "screenshot" | "preview.start"
) =>
  progress === undefined
    ? {}
    : {
        reportProgress: (message: string) =>
          progress.report(`tool ${tool} ${message}`),
      };

export const createPreviewFreshness = () => {
  let revision = 0;
  let freshRevision = -1;
  let renderedProjectVersion: number | undefined;
  return {
    markStale() {
      revision += 1;
    },
    isStale: () => freshRevision !== revision,
    capture: () => revision,
    status: () => ({
      stale: freshRevision !== revision,
      ...(renderedProjectVersion === undefined
        ? {}
        : { renderedProjectVersion }),
    }),
    markFresh(capturedRevision: number, projectVersion?: number) {
      if (capturedRevision === revision) {
        freshRevision = revision;
        renderedProjectVersion = projectVersion;
      }
    },
  };
};

type CaptureSessionConfig = Pick<
  CaptureScreenshotInput,
  "browser" | "browserPath"
> & { webgl: boolean };

const getCaptureSessionConfig = (
  input: McpScreenshotInput
): CaptureSessionConfig => ({
  browser: input.browser ?? "auto",
  browserPath: input.browserPath,
  webgl: input.waitForWebGL !== undefined,
});

const isSameCaptureSessionConfig = (
  left: CaptureSessionConfig,
  right: CaptureSessionConfig
) =>
  left.browser === right.browser &&
  left.browserPath === right.browserPath &&
  left.webgl === right.webgl;

const defaultPreviewSource = "session" satisfies PreviewSource;
const defaultSleep = (durationMs: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, durationMs));

export const resolveMcpPreviewInput = async (
  input: McpPreviewInput,
  getAvailablePort: (host?: string) => Promise<number> = findAvailablePort
) => {
  const host = "127.0.0.1";
  return {
    ...input,
    host,
    port: await getAvailablePort(host),
  };
};

const getRunningPreviewTarget = (previewStatus: {
  running: boolean;
  url?: string;
}) => {
  if (previewStatus.running === false || previewStatus.url === undefined) {
    return;
  }
  const previewUrl = new URL(previewStatus.url);
  const defaultPort =
    previewUrl.protocol === "http:"
      ? 80
      : previewUrl.protocol === "https:"
        ? 443
        : undefined;
  const port = previewUrl.port === "" ? defaultPort : Number(previewUrl.port);
  if (port === undefined || Number.isInteger(port) === false || port <= 0) {
    return;
  }
  return { host: previewUrl.hostname, port };
};

export const resolveMcpScreenshotInput = async (
  input: McpScreenshotInput,
  previewStatus: { running: boolean; url?: string },
  {
    getAvailablePort = findAvailablePort,
  }: {
    getAvailablePort?: (host?: string) => Promise<number>;
  } = {}
) => {
  if (input.url !== undefined || input.baseUrl !== undefined) {
    return input;
  }
  const runningPreviewTarget = getRunningPreviewTarget(previewStatus);
  if (runningPreviewTarget !== undefined) {
    return { ...input, ...runningPreviewTarget };
  }
  const host = "127.0.0.1";
  return { ...input, host, port: await getAvailablePort(host) };
};

export const startMcpPreview = async <Result>({
  input,
  startPreview,
  getAvailablePort = findAvailablePort,
  sleep = defaultSleep,
}: {
  input: McpPreviewInput;
  startPreview: (input: McpPreviewInput) => Promise<Result>;
  getAvailablePort?: (host?: string) => Promise<number>;
  sleep?: (durationMs: number) => Promise<void>;
}) => {
  const attempts = 5;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const resolvedInput = await resolveMcpPreviewInput(input, getAvailablePort);
    try {
      return await startPreview(resolvedInput);
    } catch (error) {
      const code = getStableErrorCode(error);
      if (
        attempt === attempts - 1 ||
        (code !== "EADDRINUSE" && code !== "PREVIEW_PORT_IN_USE")
      ) {
        throw error;
      }
      await sleep(500);
    }
  }
  throw new Error("MCP preview did not start.");
};

const createScreenshotTimeoutError = (timeout: number) =>
  Object.assign(
    new Error(`Screenshot capture did not finish within ${timeout}ms.`),
    { code: "SCREENSHOT_TIMEOUT" }
  );
const getPreviewSource = (source: PreviewSource | undefined): PreviewSource =>
  source ?? defaultPreviewSource;

const isManagedSessionPreviewCapture = (input: McpScreenshotInput) =>
  input.url === undefined &&
  input.baseUrl === undefined &&
  getPreviewSource(input.source) !== "local";

const getPreviewTarget = (input: McpPreviewInput) => ({
  source: getPreviewSource(input.source),
  mode: input.mode ?? "iterative",
  host: input.host ?? "127.0.0.1",
  port: input.port ?? 5173,
  imageDomains: input.imageDomains,
});

const isSamePreviewTarget = (
  left: ReturnType<typeof getPreviewTarget>,
  right: ReturnType<typeof getPreviewTarget>
) =>
  left.source === right.source &&
  left.mode === right.mode &&
  left.host === right.host &&
  left.port === right.port &&
  arePreviewImageDomainsEqual(left.imageDomains, right.imageDomains);

const prepareDefaultPreviewProject = (
  source: PreviewSource = defaultPreviewSource,
  prepareSessionDataFile?: () => Promise<void>,
  {
    preserveGeneratedProject = false,
    prepareForIncrementalGeneration = false,
    reportProgress,
  }: {
    preserveGeneratedProject?: boolean;
    prepareForIncrementalGeneration?: boolean;
    reportProgress?: (message: string) => void;
  } = {}
) =>
  preparePreviewProject({
    assets: true,
    template: [...previewDefaultTemplate],
    generate: true,
    source,
    syncIfMissing: true,
    silent: true,
    includeDraftPages: true,
    prepareSessionDataFile,
    preserveGeneratedProject,
    prepareForIncrementalGeneration,
    reportProgress,
  });

export const createMcpPreviewHandlers = ({
  preview,
  isStale = () => true,
  captureFreshness = () => 0,
  markFresh = () => undefined,
  getProjectVersion = () => undefined,
  preparePreview = prepareDefaultPreviewProject,
  prepareSessionDataFile,
  captureScreenshot = captureScreenshotWithBrowserInstall,
  createCaptureSession,
  getHttpCredentials,
  sleep = defaultSleep,
}: {
  preview: McpPreviewController;
  isStale?: () => boolean;
  captureFreshness?: () => number;
  markFresh?: (freshness: number, projectVersion?: number) => void;
  getProjectVersion?: () => number | undefined;
  preparePreview?: typeof prepareDefaultPreviewProject;
  prepareSessionDataFile?: () => Promise<void>;
  captureScreenshot?: typeof captureScreenshotWithBrowserInstall;
  createCaptureSession?: () => Pick<
    ReturnType<typeof createScreenshotCaptureSession>,
    "capture" | "capturePage" | "close"
  > &
    Partial<
      Pick<ReturnType<typeof createScreenshotCaptureSession>, "submitForm">
    >;
  sleep?: (durationMs: number) => Promise<void>;
  getHttpCredentials?: (
    path: string
  ) => { username: string; password: string } | undefined;
}) => {
  let captureSession:
    | (Pick<
        ReturnType<typeof createScreenshotCaptureSession>,
        "capture" | "capturePage" | "close"
      > &
        Partial<
          Pick<ReturnType<typeof createScreenshotCaptureSession>, "submitForm">
        >)
    | undefined;
  let captureSessionConfig: CaptureSessionConfig | undefined;
  let captureSessionClose: Promise<void> | undefined;
  let activeSource: PreviewSource | undefined;
  const runPreviewLifecycle = createExclusiveAsyncRunner();
  const closeCaptureSession = async () => {
    const session = captureSession;
    captureSession = undefined;
    captureSessionConfig = undefined;
    if (session !== undefined) {
      const closePromise = session.close().finally(() => {
        if (captureSessionClose === closePromise) {
          captureSessionClose = undefined;
        }
      });
      captureSessionClose = closePromise;
    }
    await captureSessionClose;
  };
  const captureWithTimeout = async <Result>(
    operation: (
      signal: AbortSignal,
      getRemainingTimeout: (configuredTimeout?: number) => number
    ) => Promise<Result>,
    timeout: number,
    resetSession?: () => Promise<void>
  ) => {
    const controller = new AbortController();
    const deadline = Date.now() + timeout;
    const getRemainingTimeout = (configuredTimeout?: number): number => {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw createScreenshotTimeoutError(timeout);
      }
      return configuredTimeout === undefined
        ? remaining
        : Math.min(configuredTimeout, remaining);
    };
    try {
      return await withTimeout(
        operation(controller.signal, getRemainingTimeout),
        timeout,
        () => {
          const error = createScreenshotTimeoutError(timeout);
          controller.abort(error);
          return error;
        }
      );
    } catch (error) {
      if (resetSession !== undefined) {
        const resetPromise = resetSession().catch(() => undefined);
        if (getStableErrorCode(error) !== "SCREENSHOT_TIMEOUT") {
          await resetPromise;
        }
      }
      throw error;
    }
  };
  const getCaptureSession = async (
    input: McpScreenshotInput,
    signal?: AbortSignal
  ) => {
    if (createCaptureSession === undefined) {
      throw new Error("Reusable screenshot capture is unavailable.");
    }
    await captureSessionClose?.catch(() => undefined);
    signal?.throwIfAborted();
    const nextConfig = getCaptureSessionConfig(input);
    if (
      captureSessionConfig !== undefined &&
      isSameCaptureSessionConfig(captureSessionConfig, nextConfig) === false
    ) {
      await closeCaptureSession();
      signal?.throwIfAborted();
    }
    captureSession ??= createCaptureSession();
    captureSessionConfig = nextConfig;
    return captureSession;
  };
  const captureWithSessionReconnect = async <Result>(
    input: McpScreenshotInput,
    progress: McpToolProgress | undefined,
    capture: (
      session: Awaited<ReturnType<typeof getCaptureSession>>
    ) => Promise<Result>,
    signal: AbortSignal
  ) => {
    try {
      return await capture(await getCaptureSession(input, signal));
    } catch (error) {
      if (isBrowserSessionClosedError(error) === false || signal.aborted) {
        throw error;
      }
      progress?.report("tool screenshot reconnecting browser session");
      await closeCaptureSession().catch(() => undefined);
      signal.throwIfAborted();
      return await capture(await getCaptureSession(input, signal));
    }
  };
  const isPreviewTargetCompatible = (
    input: McpPreviewInput,
    mode: PreviewMode,
    status: ReturnType<McpPreviewController["status"]>
  ) => {
    return (
      preview.canReuse?.({
        host: input.host,
        port: input.port,
        imageDomains: input.imageDomains,
        mode,
      }) ??
      (status.running &&
        status.mode === mode &&
        input.host === undefined &&
        input.port === undefined &&
        input.imageDomains === undefined)
    );
  };
  const rejectBuilderUrl = (value: string) => {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return;
    }
    const isProjectHost =
      url.hostname.startsWith("p-") &&
      (url.hostname.endsWith(".wstd.dev") ||
        url.hostname.endsWith(".apps.webstudio.is"));
    if (isProjectHost) {
      throw Object.assign(
        new Error(
          'This is a Webstudio Builder/share URL, not a generated site. Link the project with webstudio init --link, then capture only the generated site with screenshot { path: "/" }. Do not screenshot the Builder UI.'
        ),
        { code: "BUILDER_URL_IS_NOT_SITE_PREVIEW" }
      );
    }
  };
  const resolveScreenshotUrl = async (
    input: McpScreenshotInput,
    progress?: McpToolProgress
  ) => {
    if (input.url !== undefined) {
      rejectBuilderUrl(input.url);
      return input.url;
    }
    if (input.path === undefined) {
      throw new Error("MCP screenshot requires url or path.");
    }
    if (input.baseUrl !== undefined) {
      rejectBuilderUrl(input.baseUrl);
      return new URL(input.path, input.baseUrl).toString();
    }
    const mode = input.mode ?? "iterative";
    const source = getPreviewSource(input.source);
    const previewStatus = preview.status();
    const targetCompatible = isPreviewTargetCompatible(
      input,
      mode,
      previewStatus
    );
    if (
      previewStatus.running === false ||
      targetCompatible === false ||
      (activeSource !== undefined && activeSource !== source) ||
      isStale()
    ) {
      const canReusePreview = mode === "iterative" && targetCompatible;
      if (canReusePreview === false) {
        await closeCaptureSession();
      }
      validatePreviewServerOptions({
        host: input.host ?? "127.0.0.1",
        port: input.port ?? 5173,
        imageDomains: input.imageDomains,
      });
      progress?.report("tool screenshot preparing generated preview project");
      const freshness = captureFreshness();
      const previewProject = await preparePreview(
        source,
        prepareSessionDataFile,
        {
          preserveGeneratedProject: canReusePreview && mode === "iterative",
          prepareForIncrementalGeneration: mode === "iterative",
          ...getPreparationProgress(progress, "screenshot"),
        }
      );
      const projectVersion = getProjectVersion();
      progress?.report(
        `tool screenshot ${canReusePreview ? "refreshing" : "starting"} ${mode} preview server`
      );
      await preview.startAndWait({
        cwd: previewProject.cwd,
        buildCacheKey: previewProject.buildCacheKey,
        host: input.host,
        port: input.port,
        imageDomains: input.imageDomains,
        mode,
        restart: canReusePreview === false,
      });
      activeSource = source;
      markFresh(freshness, projectVersion);
    }
    return preview.resolveUrl(input.path);
  };
  const getCaptureOptions = (input: McpScreenshotInput, url: string) => ({
    url,
    httpCredentials:
      input.path !== undefined &&
      input.url === undefined &&
      input.baseUrl === undefined
        ? getHttpCredentials?.(input.path)
        : undefined,
    output: input.output,
    width: input.viewport.width,
    height: input.viewport.height,
    fullPage: input.fullPage,
    includeImageMetrics: input.includeImageMetrics,
    includeResourceMetrics: input.includeResourceMetrics,
    includeContrastMetrics: input.includeContrastMetrics,
    browser: input.browser ?? "auto",
    browserPath: input.browserPath,
    waitUntil: input.waitUntil,
    waitForSelector: input.waitForSelector,
    waitForWebGL: input.waitForWebGL,
    waitForFonts: input.waitForFonts,
    waitForTimeout: input.waitForTimeout,
    timeout: input.timeout,
    reportedTimeout: input.timeout ?? defaultScreenshotTimeout,
    format: input.format,
    quality: input.quality,
    scale: input.scale,
  });
  const captureWhileRouteSettles = async <Result>(
    capture: () => Promise<Result>,
    isGeneratedSite: (result: Result) => boolean,
    progress: McpToolProgress | undefined,
    signal: AbortSignal
  ) => {
    let result = await capture();
    signal.throwIfAborted();
    for (let retry = 0; retry < 2 && !isGeneratedSite(result); retry += 1) {
      progress?.report("tool screenshot waiting for refreshed generated route");
      await sleep(1000);
      signal.throwIfAborted();
      result = await capture();
      signal.throwIfAborted();
    }
    return result;
  };
  const assertGeneratedSiteCapture = (
    input: McpScreenshotInput,
    result: Awaited<ReturnType<typeof captureScreenshot>>
  ) => {
    if (input.path === undefined || input.baseUrl !== undefined) {
      return result;
    }
    if (result.navigation?.generatedSiteRootPresent === false) {
      const status = result.navigation.status;
      const routeFailed = status !== undefined && status >= 400;
      const code = routeFailed
        ? "SCREENSHOT_ROUTE_HTTP_ERROR"
        : "SCREENSHOT_NOT_GENERATED_SITE";
      const message = routeFailed
        ? `The generated route returned HTTP ${status} before a Webstudio page could render. Check the preview server output for the route error.`
        : "The requested route did not render a generated Webstudio page. Check the route and preview server output; a screenshot of the home route does not verify this page.";
      throw Object.assign(new Error(message), {
        code,
        issues: [
          {
            code: routeFailed
              ? "screenshot_route_http_error"
              : "generated_site_marker_missing",
            path: [],
            message,
            constraint: routeFailed
              ? `http_status:${status}`
              : "generated_site_identity_present",
          },
        ],
      });
    }
    if (result.navigation?.javascriptErrorPresent === true) {
      const location = result.navigation.javascriptErrorLocation;
      const message = location?.pathname
        ? `The page reported a JavaScript error during screenshot capture at ${location.pathname}:${location.line}.`
        : "The page reported a JavaScript error during screenshot capture.";
      throw Object.assign(new Error(message), {
        code: "SCREENSHOT_JAVASCRIPT_ERROR",
        issues: [
          {
            code: "screenshot_javascript_error",
            path: [],
            message,
            constraint: "javascript_runtime_error",
            ...(location?.pathname === undefined
              ? {}
              : { file: location.pathname }),
            ...(location === undefined ? {} : { line: location.line }),
            ...(result.output === undefined
              ? {}
              : { reference: result.output }),
          },
        ],
      });
    }
    return result;
  };
  const getManagedPreviewMetadata = (input: McpScreenshotInput) =>
    input.path !== undefined && input.baseUrl === undefined
      ? { previewMode: preview.status().mode }
      : {};
  return {
    async submitForm(
      input: McpPreviewSubmitFormInput
    ): Promise<BrowserFormSubmitResult> {
      return await runPreviewLifecycle(async () => {
        const status = preview.status();
        if (!status.running || status.url === undefined || isStale()) {
          throw new Error(
            "Start or refresh this MCP session's Preview before submitting a form."
          );
        }
        const base = new URL(status.url);
        const pathname = input.path.split(/[?#]/, 1)[0] ?? "";
        let decodedPathname: string;
        try {
          decodedPathname = decodeURIComponent(pathname);
        } catch {
          throw new Error("Form path must be a valid Preview path.");
        }
        if (
          base.protocol !== "http:" ||
          !["127.0.0.1", "localhost", "[::1]"].includes(base.hostname) ||
          base.username !== "" ||
          base.password !== "" ||
          !pathname.startsWith("/") ||
          pathname.startsWith("//") ||
          decodedPathname.includes("\\") ||
          decodedPathname.split("/").includes("..")
        ) {
          throw new Error(
            "Form submission requires a path on the session-owned local Preview."
          );
        }
        if (
          input.values.length > 100 ||
          input.selector.length > 500 ||
          (input.submitter?.length ?? 0) > 500
        ) {
          throw new Error("Preview Form submission input exceeds its limits.");
        }
        let totalFileBytes = 0;
        for (const value of input.values) {
          if (value.file !== undefined) {
            const encoded = value.file.base64;
            if (
              encoded.length > 1_400_000 ||
              !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
                encoded
              )
            ) {
              throw new Error(
                "Form file must use bounded base64 data (at most 1 MiB)."
              );
            }
            const bytes = Buffer.from(encoded, "base64").length;
            totalFileBytes += bytes;
            if (bytes > 1_048_576 || totalFileBytes > 5_242_880) {
              throw new Error(
                "Form files may contain at most 1 MiB each and 5 MiB total."
              );
            }
          }
        }
        const url = new URL(input.path, base);
        if (url.origin !== base.origin) {
          throw new Error(
            "Form path must stay on the session-owned local Preview."
          );
        }
        const session = await getCaptureSession({
          viewport: { width: 1280, height: 800 },
          browser: "auto",
          path: input.path,
        });
        try {
          if (session.submitForm === undefined) {
            throw new Error("Browser form submission is unavailable.");
          }
          return await session.submitForm({
            url: url.toString(),
            selector: input.selector,
            values: input.values,
            submitter: input.submitter,
            timeout: input.timeout ?? defaultScreenshotTimeout,
            browser: "auto",
          });
        } catch (error) {
          // The browser reports uncertain outcomes itself after dispatch.
          await closeCaptureSession().catch(() => undefined);
          throw error;
        }
      });
    },
    async startPreview(input: McpPreviewInput, progress?: McpToolProgress) {
      return await runPreviewLifecycle(async () => {
        const mode = input.mode ?? "iterative";
        const source = getPreviewSource(input.source);
        const previewWasStale = isStale();
        const canReusePreview =
          mode === "iterative" &&
          isPreviewTargetCompatible(input, mode, preview.status());
        const restartPreview = canReusePreview === false || previewWasStale;
        if (restartPreview) {
          await closeCaptureSession();
        }
        validatePreviewServerOptions({
          host: input.host ?? "127.0.0.1",
          port: input.port ?? 5173,
          imageDomains: input.imageDomains,
        });
        progress?.report(
          "tool preview.start preparing generated preview project"
        );
        const freshness = captureFreshness();
        const previewProject = await preparePreview(
          source,
          prepareSessionDataFile,
          {
            preserveGeneratedProject: canReusePreview && mode === "iterative",
            prepareForIncrementalGeneration: mode === "iterative",
            ...getPreparationProgress(progress, "preview.start"),
          }
        );
        const projectVersion = getProjectVersion();
        progress?.report(
          `tool preview.start ${canReusePreview ? "refreshing" : "starting"} ${mode} preview server`
        );
        const result = await preview.startAndWait({
          ...input,
          mode,
          cwd: previewProject.cwd,
          buildCacheKey: previewProject.buildCacheKey,
          restart: restartPreview,
        });
        activeSource = source;
        markFresh(freshness, projectVersion);
        return {
          ...result,
          ...(mode === "production"
            ? {
                generatedBuildMetrics: await inspectGeneratedBuildMetrics(
                  previewProject.cwd
                ),
              }
            : {}),
        };
      });
    },
    async captureScreenshot(
      input: McpScreenshotInput,
      progress?: McpToolProgress
    ) {
      return await runPreviewLifecycle(async () => {
        const startedAt = Date.now();
        const url = await resolveScreenshotUrl(input, progress);
        const previewReadyAt = Date.now();
        progress?.report(`tool screenshot capturing ${url}`);
        const captureOptions = getCaptureOptions(input, url);
        const managedCapture = isManagedSessionPreviewCapture(input);
        const timeout = input.timeout ?? defaultScreenshotTimeout;
        const result = await captureWithTimeout(
          async (signal, getRemainingTimeout) => {
            if (managedCapture && createCaptureSession !== undefined) {
              return await captureWithSessionReconnect(
                input,
                progress,
                async (captureSession) =>
                  await captureWhileRouteSettles(
                    () =>
                      captureSession.capture({
                        ...captureOptions,
                        timeout: getRemainingTimeout(captureOptions.timeout),
                      }),
                    (result) =>
                      result.navigation?.generatedSiteRootPresent !== false,
                    progress,
                    signal
                  ),
                signal
              );
            }
            return await captureScreenshot({
              ...captureOptions,
              timeout: getRemainingTimeout(captureOptions.timeout),
              isJson: false,
              isMcp: true,
              isInteractive: false,
              confirmInstall: async () => false,
            });
          },
          timeout,
          managedCapture ? closeCaptureSession : undefined
        );
        const completedAt = Date.now();
        return {
          ...assertGeneratedSiteCapture(input, result),
          ...getManagedPreviewMetadata(input),
          lifecycleTimings: {
            previewRefreshMs: previewReadyAt - startedAt,
            captureMs: completedAt - previewReadyAt,
            totalMs: completedAt - startedAt,
          },
        };
      });
    },
    async capturePageScreenshots(
      inputs: readonly McpScreenshotInput[],
      progress?: McpToolProgress
    ) {
      return await runPreviewLifecycle(async () => {
        const firstInput = inputs[0];
        if (firstInput === undefined) {
          return [];
        }
        const previewTarget = getPreviewTarget(firstInput);
        if (
          createCaptureSession === undefined ||
          inputs.some(
            (input) =>
              isSamePreviewTarget(getPreviewTarget(input), previewTarget) ===
                false ||
              isSameCaptureSessionConfig(
                getCaptureSessionConfig(input),
                getCaptureSessionConfig(firstInput)
              ) === false
          )
        ) {
          throw new Error(
            "Resized screenshot capture requires one generated preview target and browser configuration."
          );
        }
        const startedAt = Date.now();
        const urls: string[] = [];
        for (const input of inputs) {
          urls.push(await resolveScreenshotUrl(input, progress));
        }
        const previewReadyAt = Date.now();
        progress?.report(
          `tool screenshot capturing ${new Set(urls).size} pages across ${inputs.length} viewport widths`
        );
        const pageTimeouts = new Map<string, number>();
        for (const [index, input] of inputs.entries()) {
          const url = urls[index];
          if (url === undefined) {
            throw new Error("Screenshot URL resolution was incomplete.");
          }
          const inputTimeout = input.timeout ?? defaultScreenshotTimeout;
          pageTimeouts.set(
            url,
            Math.max(pageTimeouts.get(url) ?? 0, inputTimeout)
          );
        }
        const timeout = Array.from(pageTimeouts.values()).reduce(
          (total, pageTimeout) => total + pageTimeout,
          0
        );
        const results = await captureWithTimeout(
          async (signal, getRemainingTimeout) => {
            return await captureWithSessionReconnect(
              firstInput,
              progress,
              async (captureSession) => {
                const buildCaptureOptions = () => {
                  const remainingTimeout = getRemainingTimeout(timeout);
                  return inputs.map((input, index) => {
                    const url = urls[index];
                    if (url === undefined) {
                      throw new Error(
                        "Screenshot URL resolution was incomplete."
                      );
                    }
                    const options = getCaptureOptions(input, url);
                    const pageTimeout =
                      pageTimeouts.get(url) ?? defaultScreenshotTimeout;
                    return {
                      ...options,
                      timeout: Math.min(pageTimeout, remainingTimeout),
                      reportedTimeout: pageTimeout,
                    };
                  });
                };
                if (isManagedSessionPreviewCapture(firstInput) === false) {
                  return await captureSession.capturePage(
                    buildCaptureOptions()
                  );
                }
                return await captureWhileRouteSettles(
                  () => captureSession.capturePage(buildCaptureOptions()),
                  (results) =>
                    results.every(
                      (result) =>
                        result.navigation?.generatedSiteRootPresent !== false
                    ),
                  progress,
                  signal
                );
              },
              signal
            );
          },
          timeout,
          closeCaptureSession
        );
        const completedAt = Date.now();
        const lifecycleTimings = {
          previewRefreshMs: previewReadyAt - startedAt,
          captureMs: completedAt - previewReadyAt,
          totalMs: completedAt - startedAt,
        };
        return results.map((result, index) => {
          const input = inputs[index];
          if (input === undefined) {
            throw new Error("Screenshot input was omitted from the batch.");
          }
          return {
            ...assertGeneratedSiteCapture(input, result),
            ...getManagedPreviewMetadata(input),
            lifecycleTimings,
          };
        });
      });
    },
    async stopPreview() {
      return await runPreviewLifecycle(async () => {
        const errors: unknown[] = [];
        try {
          await closeCaptureSession();
        } catch (error) {
          errors.push(error);
        }
        let result;
        try {
          if (preview.stop === undefined) {
            throw new Error(
              "Preview controller cannot stop its owned preview."
            );
          }
          result = await preview.stop();
          activeSource = undefined;
        } catch (error) {
          errors.push(error);
        }
        if (errors.length === 1) {
          throw errors[0];
        }
        if (errors.length > 1) {
          throw new AggregateError(
            errors,
            "Could not clean up screenshot capture or stop the owned preview."
          );
        }
        if (result === undefined) {
          throw new Error(
            "Preview controller did not return its stopped state."
          );
        }
        return result;
      });
    },
  };
};
