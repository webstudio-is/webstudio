/* eslint-disable @typescript-eslint/ban-ts-comment */

import {
  Links,
  Meta,
  Outlet,
  type ShouldRevalidateFunctionArgs,
  useMatches,
} from "@remix-run/react";
import type {
  HeadersFunction,
  LoaderFunctionArgs,
} from "@remix-run/server-runtime";
import { registerThemeRuntimeApi } from "@webstudio-is/sdk/theme-runtime";
import {
  redirectRequest,
  shouldCheckRedirectsOnNavigation,
} from "./redirect-url";
// @todo think about how to make __generated__ typeable
// @ts-ignore
import {
  CustomCode,
  activeTheme,
  projectId,
  projectVersion,
  lastPublished,
} from "./__generated__/_index";
// @ts-ignore
import { redirects } from "./__generated__/$resources.redirects";
// @ts-ignore
import { hasRedirects } from "./__generated__/$resources.has-redirects";

if (typeof window !== "undefined") {
  registerThemeRuntimeApi();
}

export const loader = ({ request }: LoaderFunctionArgs) => {
  const redirectResponse = redirectRequest(request, redirects);
  if (redirectResponse !== undefined) {
    return redirectResponse;
  }

  return null;
};

export const shouldRevalidate = ({
  currentUrl,
  nextUrl,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) =>
  defaultShouldRevalidate ||
  (hasRedirects && shouldCheckRedirectsOnNavigation(currentUrl, nextUrl));

export const headers: HeadersFunction = ({ errorHeaders }) => {
  if (errorHeaders) {
    return errorHeaders;
  }

  return {};
};

const Root = () => {
  // Get language from matches
  const matches = useMatches();

  const lastMatchWithLanguage = matches.findLast((match) => {
    // @ts-ignore
    const language = match?.data?.pageMeta?.language;
    return language != null;
  });

  // @ts-ignore
  const lang = lastMatchWithLanguage?.data?.pageMeta?.language ?? "en";

  return (
    <html
      lang={lang}
      data-theme={activeTheme}
      data-ws-project={projectId}
      data-ws-version={projectVersion}
      data-ws-last-published={lastPublished}
    >
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <Meta />
        <Links />
        <CustomCode />
      </head>
      <Outlet />
    </html>
  );
};

export default Root;
