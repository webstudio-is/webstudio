import {
  createContext,
  type ReactNode,
  useContext,
  useMemo,
  useSyncExternalStore,
} from "react";
import type { ImageLoader, VideoLoader } from "@webstudio-is/image";
import type { GlobalKeyframesMap, PropMeta } from "@webstudio-is/sdk";
import {
  createJsonStringifyProxy,
  isPlainObject,
  type RuntimeBreakpoint,
} from "@webstudio-is/sdk/runtime";

export type PropOptions = Record<
  string,
  {
    options: string[];
    value?: string;
    description?: string;
    hidden?: boolean;
    properties?: Record<string, PropMeta>;
  }
>;

export type Params = {
  /** Canvas components can supply select options discovered after loading their source. */
  setPropOptions?: (selector: string, options: PropOptions | undefined) => void;
  /**
   * When rendering a published version, there is no renderer defined.
   * - canvas is the builder canvas in dev mode
   * - preview is the preview mode in builder
   */
  renderer?: "canvas" | "preview";
  /**
   * Safe mode prevents external JavaScript execution in HTML embeds.
   * When enabled, all HTML embeds act as if "run scripts on canvas" is false,
   * regardless of their actual settings.
   */
  isSafeMode?: boolean;
  /**
   * Base url or base path for any asset with ending slash.
   * Used to load assets like fonts or images in styles
   * Concatinated with "name".
   *
   * For example
   * /s/uploads/
   * /asset/file/
   * https://assets-dev.webstudio.is/
   * https://assets.webstudio.is/
   */
  assetBaseUrl: string;
  /** Runtime URLs keyed by their root-relative path in the Assets panel. */
  assetUrlsByPath?: Readonly<Record<string, string>>;
};

export const defaultReactSdkContext: Params & {
  imageLoader: ImageLoader;
  videoLoader?: VideoLoader;
  // resources need to be any to support accessing unknown fields without extra checks
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  resources: Record<string, any>;
  breakpoints: RuntimeBreakpoint[];
  keyframes?: GlobalKeyframesMap;
  onError: (error: unknown) => void;
} = {
  assetBaseUrl: "/",
  imageLoader: ({ src }) => src,
  videoLoader: ({ src }) => src,
  resources: {},
  breakpoints: [],
  keyframes: {},
  onError: (error) => {
    console.error(error);
  },
};

export const ReactSdkContext = createContext(defaultReactSdkContext);

export const useResource = (name: string) => {
  const { resources } = useContext(ReactSdkContext);
  const resource = resources[name];

  const resourceMemozied = useMemo(
    () =>
      isPlainObject(resource) ? createJsonStringifyProxy(resource) : resource,
    [resource]
  );

  return resourceMemozied;
};

export const renderText = (value: unknown) => {
  return typeof value === "string" || typeof value === "number"
    ? value
    : Array.isArray(value)
      ? value.join(",")
      : "";
};

const emptySubscribe = () => () => {};

export const useIsServer = () => {
  // https://tkdodo.eu/blog/avoiding-hydration-mismatches-with-use-sync-external-store
  return useSyncExternalStore(
    emptySubscribe,
    () => false,
    () => true
  );
};

export const ClientOnly = ({
  fallback,
  children,
}: {
  fallback?: ReactNode;
  children: ReactNode;
}) => {
  const isServer = useIsServer();
  if (isServer) {
    return fallback;
  }
  return children;
};
