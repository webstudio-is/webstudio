import { getDomain } from "tldts";
import { readLimitedBytes, readResourceResponse } from "./resource-response";

/** Transport for visitor-triggered Resource requests. */
export type ProtectedResourceHop = {
  url: URL;
  method: string;
  headers: Headers;
  body: Uint8Array | undefined;
  signal: AbortSignal;
};

export type ProtectedResourceTransport = (
  hop: ProtectedResourceHop
) => Promise<{ response: Response; release?: () => Promise<void> }>;

export type ProtectedResourceFetch = typeof fetch & {
  validateDestination: (url: URL) => void;
};

const redirectStatuses = new Set([301, 302, 303, 307, 308]);
const defaultMaxRedirects = 3;
const maxRequestBytes = 25 * 1024 * 1024;

export const protectedResourceRequestHeader = "x-webstudio-protected-resource";

/** Project identity survives aliases while allowing calls to other projects.
 * This cooperative marker is not a sandbox for untrusted code or proxies that strip it.
 */
export const isProtectedResourceReentry = (
  request: Request,
  projectId: string
) =>
  projectId !== "" &&
  request.headers.get(protectedResourceRequestHeader) === projectId;

/** Domain-wide policy for callers that intentionally restrict an entire zone. */
export const getDeniedResourceHostnames = (
  hostnames: readonly (string | undefined)[]
) =>
  Array.from(
    new Set([
      "webstudio.is",
      "webstudio.io",
      ...hostnames
        .filter((hostname): hostname is string => hostname !== undefined)
        .flatMap((hostname) => [hostname, getDomain(hostname) ?? hostname]),
    ])
  );

/** Deterministic destination policy; connection and redirect checks stay in the transport. */
export const validateProtectedResourceDestination = (
  url: URL,
  deniedHostnames: readonly string[],
  matchSubdomains = true
) => {
  if (
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    url.username !== "" ||
    url.password !== ""
  ) {
    throw new Error(
      "Resource destination must be an HTTP(S) URL without credentials"
    );
  }
  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  for (const denied of deniedHostnames) {
    const domain = denied.toLowerCase().replace(/\.$/, "");
    if (
      domain !== "" &&
      (hostname === domain ||
        (matchSubdomains && hostname.endsWith(`.${domain}`)))
    ) {
      throw new Error("Resource destination is not allowed");
    }
  }
};

/**
 * This policy is only safe with a transport that enforces public network access
 * at connection time. A URL check followed by ambient fetch is insufficient.
 */
export const createProtectedResourceFetch = ({
  transport,
  deniedHostnames,
  matchSubdomains = true,
  maxRedirects = defaultMaxRedirects,
  maxResponseBytes,
}: {
  transport: ProtectedResourceTransport;
  deniedHostnames: readonly string[];
  matchSubdomains?: boolean;
  maxRedirects?: number;
  maxResponseBytes?: number;
}): ProtectedResourceFetch => {
  const validateDestination = (url: URL) =>
    validateProtectedResourceDestination(url, deniedHostnames, matchSubdomains);
  const protectedFetch: typeof fetch = async (input, init) => {
    const original = new Request(input, init);
    let body = await readLimitedBytes(original.body, maxRequestBytes);
    let method = original.method;
    let headers = new Headers(original.headers);
    // The vetted URL controls DNS and TLS routing. A configured Host override
    // could otherwise route the public connection to an internal virtual host.
    headers.delete("host");
    let url = new URL(original.url);
    let redirects = 0;

    while (true) {
      validateDestination(url);
      const { response, release } = await transport({
        url,
        method,
        headers,
        body,
        signal: original.signal,
      });
      try {
        const location = response.headers.get("location");
        if (redirectStatuses.has(response.status) && location !== null) {
          // A cloned response may have an unread peer; do not wait for it.
          response.body?.cancel().catch(() => {});
          if (redirects >= maxRedirects) {
            throw new Error("Resource destination redirected too many times");
          }
          if (
            ((response.status === 301 || response.status === 302) &&
              method === "POST") ||
            (response.status === 303 && method !== "GET" && method !== "HEAD")
          ) {
            method = "GET";
            body = undefined;
            for (const name of [
              "content-encoding",
              "content-language",
              "content-location",
              "content-type",
              "content-length",
            ]) {
              headers.delete(name);
            }
          }
          const next = new URL(location, url);
          validateDestination(next);
          if (next.origin !== url.origin) {
            if ((method !== "GET" && method !== "HEAD") || body !== undefined) {
              throw new Error(
                "Resource destination redirected a submission to another origin"
              );
            }
            // An origin change may be a public URL canonicalization. The new
            // origin must not receive any configured credentials or headers.
            headers = new Headers();
          }
          url = next;
          redirects += 1;
          continue;
        }
        return await readResourceResponse(response, maxResponseBytes);
      } finally {
        await release?.();
      }
    }
  };
  return Object.assign(protectedFetch, { validateDestination });
};

/** Cloudflare's outbound proxy checks the destination at each fetch hop. */
export const createCloudflareProtectedResourceFetch = ({
  projectId,
  ownZoneHostnames,
  publicRouting = false,
  workerFetch = fetch,
}: {
  projectId: string;
  // With global_fetch_strictly_public, supply every site hostname to prevent
  // recursive requests. Without that flag, supply each zone to block origin access.
  ownZoneHostnames: readonly [string, ...string[]];
  // Set true only when the Worker is deployed with global_fetch_strictly_public.
  publicRouting?: boolean;
  workerFetch?: typeof fetch;
}): ProtectedResourceFetch => {
  if (
    ownZoneHostnames.length === 0 ||
    ownZoneHostnames.some((host) => host === "")
  ) {
    throw new Error(
      "Worker zones must be specified for protected Resource requests"
    );
  }
  return createProtectedResourceFetch({
    deniedHostnames: ownZoneHostnames,
    matchSubdomains: !publicRouting,
    transport: async ({ url, method, headers, body, signal }) => {
      const outgoingHeaders = new Headers(headers);
      // The hostname list cannot include every self-hosted alias. Mark each hop
      // so a request routed back to this app is rejected before it runs.
      outgoingHeaders.set(protectedResourceRequestHeader, projectId);
      return {
        response: await workerFetch(url, {
          method,
          headers: outgoingHeaders,
          body: body?.slice().buffer as ArrayBuffer | undefined,
          signal,
          redirect: "manual",
        }),
      };
    },
  });
};
