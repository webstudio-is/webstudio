import { isProtectedResourceReentry } from "@webstudio-is/sdk/protected-resource-fetch";
import { type ComponentProps, memo, useMemo } from "react";
import {
  type ServerRuntimeMetaFunction as MetaFunction,
  type LinksFunction,
  type LinkDescriptor,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
  type HeadersFunction,
  json,
  redirect,
} from "@remix-run/server-runtime";
import { useLoaderData } from "@remix-run/react";
import {
  isLocalResource,
  loadResources,
  cachedFetch,
  getSystemSearch,
} from "@webstudio-is/sdk/runtime";
import {
  handleManagedFormSubmission,
  handleDeprecatedWebhookFormSubmission,
  getManagedFormFailure,
  readFormDataWithLimit,
  type ManagedFormResponse,
} from "@webstudio-is/sdk/form/server";
import {
  managedFormRequestParamName,
  formIdFieldName,
  managedFormIdFieldName,
} from "@webstudio-is/sdk/form";
import { authenticateRequest } from "@webstudio-is/wsauth";
import {
  ReactSdkContext,
  PageSettingsMeta,
  PageSettingsTitle,
  PageSettingsCanonicalLink,
} from "@webstudio-is/react-sdk/runtime";
import {
  projectId,
  projectDomain,
  Page,
  siteName,
  favIconAsset,
  pageFontAssets,
  pageBackgroundImageAssets,
  breakpoints,
} from "../__generated__/[another-page]._index";
import {
  getResources,
  getManagedFormSubmissions,
  getManagedFormResourceGraph,
  getPageMeta,
  getRemixParams,
  contactEmail,
} from "../__generated__/[another-page]._index.server";
import * as constants from "../constants.mjs";
import css from "../__generated__/index.css?url";
import { sitemap } from "../__generated__/$resources.sitemap.xml";
import { authRoutes } from "../__generated__/$resources.wsauth.server";
import { UnauthorizedPage } from "../__generated__/$resources.unauthorized";
import {
  getUnauthorizedPageMeta,
  getUnauthorizedResources,
} from "../__generated__/$resources.unauthorized.server";
import { createGeneratedAssetResourceFetch } from "../__generated__/$resources.asset-query-runtime";
import {
  createManagedFormEmailSender,
  createManagedFormResourceFetch,
  validateManagedFormEmail,
} from "../__generated__/$resources.managed-form-fetch.server";
import { assetUrlsByPath } from "../__generated__/$resources.assets";

const authenticateProductionRequest = (request: Request) => {
  const host =
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    "";

  const requestHost = host.split(":")[0];
  if (
    projectDomain !== undefined &&
    (requestHost === projectDomain ||
      requestHost.startsWith(`${projectDomain}.`))
  ) {
    return;
  }

  return authenticateRequest(request, authRoutes);
};

const customFetch: typeof fetch = (input, init) => {
  if (typeof input !== "string") {
    return cachedFetch(projectId, input, init);
  }

  if (isLocalResource(input, "sitemap.xml")) {
    // @todo: dynamic import sitemap ???
    const response = new Response(JSON.stringify(sitemap));
    response.headers.set("content-type", "application/json; charset=utf-8");
    return Promise.resolve(response);
  }

  if (isLocalResource(input, "current-date")) {
    const now = new Date();
    // Normalize to midnight UTC to prevent hydration mismatches
    const startOfDay = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
    );
    const data = {
      iso: startOfDay.toISOString(),
      year: startOfDay.getUTCFullYear(),
      month: startOfDay.getUTCMonth() + 1, // 1-12 instead of 0-11
      day: startOfDay.getUTCDate(),
      timestamp: startOfDay.getTime(),
    };
    const response = new Response(JSON.stringify(data));
    response.headers.set("content-type", "application/json; charset=utf-8");
    return Promise.resolve(response);
  }

  return cachedFetch(projectId, input, init);
};

export const loader = async (arg: LoaderFunctionArgs) => {
  // Node exports have no Worker entrypoint guard; stop requests through aliases here.
  if (isProtectedResourceReentry(arg.request, projectId)) {
    throw new Response(null, { status: 508 });
  }

  let authRoute: ReturnType<typeof authenticateProductionRequest>;
  let wwwAuthenticate: string | undefined;
  let activeResources = getResources;
  let activePageMeta = getPageMeta;
  try {
    authRoute = authenticateProductionRequest(arg.request);
  } catch (error) {
    const header =
      error instanceof Response && error.status === 401
        ? error.headers.get("WWW-Authenticate")
        : null;
    if (
      header !== null &&
      getUnauthorizedResources !== undefined &&
      getUnauthorizedPageMeta !== undefined
    ) {
      wwwAuthenticate = header;
      activeResources = getUnauthorizedResources;
      activePageMeta = getUnauthorizedPageMeta;
    } else {
      throw error;
    }
  }
  const unauthorized = wwwAuthenticate !== undefined;

  const url = new URL(arg.request.url);
  const host =
    arg.request.headers.get("x-forwarded-host") ||
    arg.request.headers.get("host") ||
    "";
  url.host = host;
  url.protocol = "https";

  const params = unauthorized ? {} : getRemixParams(arg.params);
  const system = {
    params,
    ...getSystemSearch(url.searchParams),
    origin: url.origin,
    pathname: url.pathname,
  };

  const generatedFetch = await createGeneratedAssetResourceFetch({
    request: arg.request,
    context: arg.context,
    fallback: customFetch,
  });
  const resources = await loadResources(
    generatedFetch,
    activeResources({ system }).data,
    url,
    { signal: arg.request.signal }
  );
  Object.assign(
    resources,
    await loadResources(
      generatedFetch,
      activeResources({ system, resources }).contentData ?? new Map(),
      url,
      { signal: arg.request.signal }
    )
  );
  const pageMeta = activePageMeta({ system, resources });

  if (unauthorized === false && pageMeta.redirect) {
    const status =
      pageMeta.status === 301 || pageMeta.status === 302
        ? pageMeta.status
        : 302;
    return redirect(pageMeta.redirect, status);
  }

  // typecheck
  arg.context.EXCLUDE_FROM_SEARCH satisfies boolean;

  if (arg.context.EXCLUDE_FROM_SEARCH) {
    pageMeta.excludePageFromSearch = arg.context.EXCLUDE_FROM_SEARCH;
  }

  return json(
    {
      host,
      url: url.href,
      system,
      resources,
      pageMeta,
      unauthorized,
    },
    // No way for current information to change, so add cache for 10 minutes
    // In case of CRM Data, this should be set to 0
    {
      status: unauthorized ? 401 : pageMeta.status,
      headers: {
        "Cache-Control":
          authRoute === undefined && unauthorized === false
            ? "public, max-age=600"
            : "private, no-store",
        ...(wwwAuthenticate !== undefined && {
          "WWW-Authenticate": wwwAuthenticate,
        }),
      },
    }
  );
};

export const headers: HeadersFunction = ({ errorHeaders, loaderHeaders }) => {
  if (errorHeaders) {
    return errorHeaders;
  }
  const wwwAuthenticate = loaderHeaders.get("WWW-Authenticate");
  const cacheControl = loaderHeaders.get("Cache-Control");
  if (wwwAuthenticate !== null || cacheControl === "private, no-store") {
    return {
      "Cache-Control": cacheControl ?? "private, no-store",
      ...(wwwAuthenticate !== null && {
        "WWW-Authenticate": wwwAuthenticate,
      }),
    };
  }

  return {
    "Cache-Control": "public, max-age=0, must-revalidate",
  };
};

export const meta: MetaFunction<typeof loader> = ({ data }) => {
  const metas: ReturnType<MetaFunction> = [];
  if (data === undefined) {
    return metas;
  }

  const origin = `https://${data.host}`;

  if (siteName) {
    metas.push({
      "script:ld+json": {
        "@context": "https://schema.org",
        "@type": "WebSite",
        name: siteName,
        url: origin,
      },
    });
  }

  return metas;
};

export const links: LinksFunction = () => {
  const result: LinkDescriptor[] = [];

  result.push({
    rel: "stylesheet",
    href: css,
  });

  if (favIconAsset) {
    result.push({
      rel: "icon",
      href: constants.imageLoader({
        src: `${constants.assetBaseUrl}${favIconAsset}`,
        // width,height must be multiple of 48 https://developers.google.com/search/docs/appearance/favicon-in-search
        width: 144,
        height: 144,
        fit: "pad",
        quality: 100,
        format: "auto",
      }),
      type: undefined,
    });
  }

  for (const asset of pageFontAssets) {
    result.push({
      rel: "preload",
      href: `${constants.assetBaseUrl}${asset}`,
      as: "font",
      crossOrigin: "anonymous",
    });
  }

  for (const backgroundImageAsset of pageBackgroundImageAssets) {
    result.push({
      rel: "preload",
      href: `${constants.assetBaseUrl}${backgroundImageAsset}`,
      as: "image",
    });
  }

  return result;
};

const getRequestHost = (request: Request): string =>
  request.headers.get("x-forwarded-host") || request.headers.get("host") || "";

export const action = async ({
  request,
  context,
  params,
}: ActionFunctionArgs): Promise<
  { success: true } | { success: false; errors: string[] } | ManagedFormResponse
> => {
  if (isProtectedResourceReentry(request, projectId)) {
    throw new Response(null, { status: 508 });
  }

  authenticateProductionRequest(request);

  let isManagedFormRequest = false;
  try {
    const url = new URL(request.url);
    isManagedFormRequest =
      url.searchParams.get(managedFormRequestParamName) === "1";
    url.searchParams.delete(managedFormRequestParamName);
    if (!isManagedFormRequest) {
      url.host = getRequestHost(request);
    }
    const formData = await readFormDataWithLimit(request);

    const system = {
      params: getRemixParams(params ?? {}),
      ...getSystemSearch(url.searchParams),
      origin: url.origin,
      pathname: url.pathname,
    };

    const managedFormIds = formData.getAll(managedFormIdFieldName);
    if (!isManagedFormRequest && managedFormIds.length > 0) {
      throw new Error("Invalid Form submission");
    }
    const protectedFetch = createManagedFormResourceFetch({
      request,
      context,
      projectDomain,
    });
    if (isManagedFormRequest) {
      // Reject deprecated Webhook Form IDs on the new Form submission path.
      if (managedFormIds.length !== 1 || formData.has(formIdFieldName)) {
        throw new Error("Invalid Form submission");
      }
      return await handleManagedFormSubmission({
        request,
        formData,
        url,
        system,
        configuration: (id) => getManagedFormSubmissions().get(id),
        getGraph: (id, values) => getManagedFormResourceGraph(id, values),
        createEmailSender: (data) =>
          createManagedFormEmailSender({ context, formData: data, projectId }),
        validateEmail: validateManagedFormEmail,
        resourceFetch: protectedFetch,
        validateDestination: protectedFetch.validateDestination,
        trustedIp:
          typeof context === "object" &&
          context !== null &&
          "cloudflare" in context
            ? (request.headers.get("cf-connecting-ip") ?? undefined)
            : undefined,
      });
    }

    // Compatibility path for saved, deprecated Webhook Forms.
    return await handleDeprecatedWebhookFormSubmission({
      request,
      formData,
      url,
      resources: getResources({ system }),
      contactEmail,
      resourceFetch: protectedFetch,
      dependencyFetch: await createGeneratedAssetResourceFetch({
        request,
        context,
        fallback: customFetch,
      }),
      createEmailSender: (data) =>
        createManagedFormEmailSender({ context, formData: data, projectId }),
      validateEmail: validateManagedFormEmail,
    });
  } catch (error) {
    console.error(error);

    if (isManagedFormRequest) {
      return getManagedFormFailure(
        error instanceof Error ? error.message : "Unknown error"
      );
    }
    return {
      success: false,
      errors: [error instanceof Error ? error.message : "Unknown error"],
    };
  }
};

const PageBoundary = memo(
  ({
    url,
    system,
    unauthorized,
  }: ComponentProps<typeof Page> & { url: string; unauthorized: boolean }) => {
    if (unauthorized) {
      return UnauthorizedPage === undefined ? null : (
        <UnauthorizedPage key={url} system={system} />
      );
    }
    // Use the URL as the key to force scripts in HTML Embed to reload on dynamic pages
    return <Page key={url} system={system} />;
  },
  // React Router can rerender the current route while the next route loaders are
  // still pending. Keep the generated page out of that pending-navigation render
  // path, but let URL changes remount it.
  (prevProps, nextProps) =>
    prevProps.url === nextProps.url &&
    prevProps.unauthorized === nextProps.unauthorized
);

const Outlet = () => {
  const { system, resources, url, pageMeta, host, unauthorized } =
    useLoaderData<typeof loader>();
  const canonicalUrl = `${system.origin}${system.pathname}`;
  const sdkContext = useMemo(
    () => ({
      ...constants,
      assetUrlsByPath,
      resources,
      breakpoints,
      onError: console.error,
    }),
    [resources]
  );

  return (
    <ReactSdkContext.Provider value={sdkContext}>
      <PageBoundary url={url} system={system} unauthorized={unauthorized} />
      <PageSettingsMeta
        url={canonicalUrl}
        pageMeta={pageMeta}
        host={host}
        siteName={siteName}
        imageLoader={constants.imageLoader}
        assetBaseUrl={constants.assetBaseUrl}
      />
      <PageSettingsTitle>{pageMeta.title}</PageSettingsTitle>
      {pageMeta.status !== 404 && unauthorized === false && (
        <PageSettingsCanonicalLink href={canonicalUrl} />
      )}
    </ReactSdkContext.Provider>
  );
};

export default Outlet;
