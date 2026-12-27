import {
  readBoundedBytes,
  readableStreamToAsyncIterable,
} from "@webstudio-is/content-engine/byte-stream";
import { readProjectAssetContent } from "@webstudio-is/http-client";
import {
  type ComponentSource,
  UnsupportedComponentSourceError,
} from "@webstudio-is/project-build/mcp";
import {
  assetContentDescriptorHeader,
  parseAssetContentDescriptor,
} from "@webstudio-is/protocol/asset-resource-api";
import {
  getDeniedResourceHostnames,
  type ProtectedResourceFetch,
} from "@webstudio-is/sdk/protected-resource-fetch";
import { createNodeProtectedResourceFetch } from "@webstudio-is/sdk/protected-resource-fetch-node";
import type { ApiConnection } from "../api-connection";
import { CliError } from "../errors";
import { getStableErrorCode } from "../error-codes";

const readers = new Map([
  [
    "Lottie",
    async (file: Blob, signal: AbortSignal, animationId?: string) =>
      (await import("./lottie/lottie-options")).readLottieOptions(
        file,
        signal,
        animationId
      ),
  ],
]);

export const createComponentOptionsResolver =
  (
    connection: ApiConnection,
    {
      request = fetch,
      external = createNodeProtectedResourceFetch({
        deniedHostnames: getDeniedResourceHostnames([
          new URL(connection.origin).hostname,
        ]),
      }),
    }: { request?: typeof fetch; external?: ProtectedResourceFetch } = {}
  ) =>
  async (component: string, source: ComponentSource, signal?: AbortSignal) => {
    const read = readers.get(component);
    if (!read) {
      throw new UnsupportedComponentSourceError();
    }
    const timeout = AbortSignal.timeout(10_000);
    const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    try {
      if ("url" in source) {
        const response = await external(source.url, { signal: requestSignal });
        if (!response.ok) {
          throw new Error();
        }
        return await read(
          await response.blob(),
          requestSignal,
          source.animationId
        );
      }
      const response = await readProjectAssetContent({
        ...connection,
        assetId: source.assetId,
        request: (url, init) =>
          request(url, { ...init, signal: requestSignal }),
      });
      try {
        const asset = parseAssetContentDescriptor(
          response.headers.get(assetContentDescriptorHeader)
        );
        if (
          asset.id !== source.assetId ||
          asset.projectId !== connection.projectId ||
          !Number.isSafeInteger(asset.size) ||
          !response.body
        ) {
          throw new Error();
        }
        // Use this project's authenticated upload size, including self-hosted limits.
        const bytes = await readBoundedBytes(
          readableStreamToAsyncIterable(response.body),
          asset.size
        );
        if (bytes.byteLength !== asset.size) {
          throw new Error();
        }
        return await read(new Blob([bytes]), requestSignal, source.animationId);
      } finally {
        if (!response.bodyUsed) {
          await response.body?.cancel();
        }
      }
    } catch (error) {
      if (getStableErrorCode(error) === "RESPONSE_TOO_LARGE") {
        throw new CliError("COMPONENT_SOURCE_TOO_LARGE", "");
      }
      throw new CliError("COMPONENT_SOURCE_UNAVAILABLE", "");
    }
  };
