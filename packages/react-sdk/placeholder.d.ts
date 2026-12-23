declare module "__CONSTANTS__" {
  import type { ImageLoader, VideoLoader } from "@webstudio-is/image";
  export const assetBaseUrl: string;
  export const imageLoader: ImageLoader;
  export const videoLoader: undefined | VideoLoader;
}

declare module "__CLIENT__" {
  import type {
    GlobalKeyframesMap,
    ResourceRequest,
    System,
  } from "@webstudio-is/sdk";

  export const projectId: string;

  export const projectDomain: string | undefined;

  export const lastPublished: string;

  export const siteName: string;

  export const favIconAsset: string | undefined;

  export const breakpoints: {
    id: string;
    minWidth?: number;
    maxWidth?: number;
    condition?: string;
  }[];

  export const keyframes: GlobalKeyframesMap;

  // Font assets on current page (can be preloaded)
  export const pageFontAssets: string[];

  export const pageBackgroundImageAssets: string[];

  export const CustomCode: () => ReactNode;

  export const Page: (props: { system: System }) => ReactNode;
}

declare module "__SERVER__" {
  import type { PageMeta, System, ResourceRequest } from "@webstudio-is/sdk";
  import type { ResourceRequestGraph } from "@webstudio-is/sdk/runtime";

  export const getResources: (props: {
    system: System;
    resources?: Record<string, any>;
  }) => {
    data: ResourceRequestGraph;
    action: Map<string, { id: string; outputName: string }>;
    contentData?: Map<string, ResourceRequest>;
  };

  export const getManagedFormSubmissions: () => Map<
    string,
    { action: unknown; resourceIds: (string | null)[] }
  >;

  export const getManagedFormResourceGraph: (
    formId: string,
    props: { system: System; formData: unknown; browserInfo: unknown }
  ) => ResourceRequestGraph | undefined;

  export const getPageMeta: (props: {
    system: System;
    resources: Record<string, any>;
  }) => PageMeta;

  type Params = Record<string, string | undefined>;
  export const getRemixParams: ({ ...params }: Params) => Params;

  export const contactEmail: undefined | string;
  export const emailDefaults: {
    sender: string;
    recipients: string;
    subject: string;
    body: string;
    confirmationSubject: string;
    confirmationBody: string;
    confirmationBodyIsDefault: boolean;
  };
}

declare module "__AUTH__" {
  import type { WsAuthRoute } from "@webstudio-is/wsauth";
  export const authRoutes: WsAuthRoute[];
}

declare module "__SITEMAP__" {
  export const sitemap: Array<{
    path: string;
    lastModified: string;
  }>;
}

declare module "__ASSETS__" {
  import type { RuntimeAsset } from "@webstudio-is/sdk";
  export const assets: Record<string, RuntimeAsset>;
  export const assetUrlsByPath: Record<string, string>;
}

declare module "__REDIRECT__" {
  export const url: string;
  export const status: number;
}

declare module "__UNAUTHORIZED_CLIENT__" {
  import type { System } from "@webstudio-is/sdk";
  export const UnauthorizedPage:
    | undefined
    | ((props: { system: System }) => ReactNode);
}

declare module "__UNAUTHORIZED_SERVER__" {
  import type { PageMeta, System, ResourceRequest } from "@webstudio-is/sdk";
  import type { ResourceRequestGraph } from "@webstudio-is/sdk/runtime";

  export const getUnauthorizedResources:
    | undefined
    | ((props: { system: System; resources?: Record<string, any> }) => {
        data: ResourceRequestGraph;
        action: Map<string, { id: string; outputName: string }>;
        contentData?: Map<string, ResourceRequest>;
      });

  export const getUnauthorizedPageMeta:
    | undefined
    | ((props: { system: System; resources: Record<string, any> }) => PageMeta);
}
