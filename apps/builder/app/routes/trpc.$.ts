import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import type { ActionFunctionArgs } from "@remix-run/server-runtime";
import { createContext, isServiceAuthorization } from "~/shared/context.server";
import { appRouter } from "~/services/trcp-router.server";
import { preventCrossOriginCookie } from "~/services/no-cross-origin-cookie";
import { getTrpcResponseMeta } from "~/services/trpc-response-meta.server";
import { ensureApiCsrf } from "~/services/api-auth.server";

// Publish validation and batch page-copy asset imports (120s deadline plus
// rollback headroom) need enough time to finish or clean up on Vercel before
// the platform terminates the function invocation.
export const config = { maxDuration: 150 };

const isServiceRequest = (request: Request) => {
  return isServiceAuthorization(request.headers.get("Authorization"));
};

export const action = async ({ request }: ActionFunctionArgs) => {
  if (isServiceRequest(request) === false) {
    // tRPC serves programmatic API calls, never browser document navigations.
    if (request.headers.get("sec-fetch-mode") === "navigate") {
      throw new Response(null, { status: 403, statusText: "Forbidden" });
    }
    preventCrossOriginCookie(request);
    await ensureApiCsrf(request);
  }

  // https://trpc.io/docs/server/adapters/fetch
  const response = await fetchRequestHandler({
    req: request,
    router: appRouter,
    endpoint: "/trpc",
    batching: { enabled: true },
    responseMeta(opts) {
      return getTrpcResponseMeta({
        ...opts,
        isProduction: process.env.NODE_ENV === "production",
      });
    },
    async createContext(opts) {
      return await createContext(opts.req);
    },
  });

  return response;
};

export const loader = action;
