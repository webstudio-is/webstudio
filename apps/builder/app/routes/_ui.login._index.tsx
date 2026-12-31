import {
  type LinksFunction,
  type LoaderFunctionArgs,
  type TypedResponse,
  json,
} from "@remix-run/server-runtime";
import { useLoaderData, type MetaFunction } from "@remix-run/react";
import { findAuthenticatedUser } from "~/services/auth.server";
import env from "~/env/env.server";
import type { LoginProps } from "~/auth/index.client";
import { parsePlansEnv } from "@webstudio-is/plans";
import { useLoginErrorMessage } from "~/shared/session";
import {
  comparePathnames,
  dashboardPath,
  isDashboard,
} from "~/shared/router-utils";
import { returnToCookie } from "~/services/cookie.server";
import { ClientOnly } from "@webstudio-is/react-sdk/runtime";
import { lazy } from "react";
import loginStyles from "~/auth/login.css?url";
import { preventCrossOriginCookie } from "~/services/no-cross-origin-cookie";
import { redirect } from "~/services/no-store-redirect";
import { allowedDestinations } from "~/services/destinations.server";
import { createPrivateNoStoreHeaders } from "~/services/cache-control.server";
export { ErrorBoundary } from "~/shared/error/error-boundary";

export const links: LinksFunction = () => {
  return [
    {
      rel: "stylesheet",
      href: loginStyles,
    },
    {
      rel: "canonical",
      href: "https://apps.webstudio.is/login",
    },
  ];
};

export const meta: MetaFunction<typeof loader> = () => {
  const metas: ReturnType<MetaFunction> = [
    {
      name: "title",
      content: "Webstudio login",
    },
    {
      name: "description",
      content: "Log in to Webstudio to start creating websites.",
    },
    { name: "robots", content: "index, follow" },
  ];

  metas.push({ title: "Webstudio login" });

  return metas;
};

export const loader = async ({
  request,
}: LoaderFunctionArgs): Promise<TypedResponse<LoginProps>> => {
  if (false === isDashboard(request)) {
    throw new Response("Not Found", {
      status: 404,
    });
  }

  preventCrossOriginCookie(request);
  allowedDestinations(request, ["document", "empty"]);
  // CSRF token checks are not necessary for dashboard-only pages.
  // All requests from the builder or canvas app are safeguarded either by preventCrossOriginCookie for fetch requests
  // or by allowedDestinations for iframe requests.

  const user = await findAuthenticatedUser(request);

  const url = new URL(request.url);
  let returnTo = url.searchParams.get("returnTo");

  if (user) {
    returnTo = returnTo ?? dashboardPath();
    // Avoid loops
    if (comparePathnames(returnTo, request.url)) {
      returnTo = dashboardPath();
    }

    throw redirect(returnTo);
  }

  const headers = createPrivateNoStoreHeaders();

  headers.append("Set-Cookie", await returnToCookie.serialize(returnTo));

  return json(
    {
      isSecretLoginEnabled: env.DEV_LOGIN === "true",
      devPlanNames:
        env.DEV_LOGIN === "true" ? [...parsePlansEnv(env.PLANS).keys()] : [],
      isGithubEnabled: Boolean(env.GH_CLIENT_ID && env.GH_CLIENT_SECRET),
      isGoogleEnabled: Boolean(
        env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ),
    },
    { headers }
  );
};

const Login = lazy(async () => {
  const { Login } = await import("~/auth/index.client");
  return { default: Login };
});

const LoginRoute = () => {
  const errorMessage = useLoginErrorMessage();
  const data = useLoaderData<typeof loader>();
  return (
    <ClientOnly>
      <Login {...data} errorMessage={errorMessage} />
    </ClientOnly>
  );
};

export default LoginRoute;
