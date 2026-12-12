import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { createTRPCProxyClient, httpBatchLink } from "@trpc/client";
import { expect, test } from "vitest";
import {
  getProjectCustomCodeValidation,
  type ProjectCustomCodeIssue,
} from "@webstudio-is/project-build/runtime";
import type { AppRouter } from "~/services/trcp-router.server";
import { queryServerPublishValidation } from "./publish-validation-issues";

const queryMockBadRequest = async ({
  localCode,
  serverMessage,
  serverIssues,
}: {
  localCode: string;
  serverMessage: string;
  serverIssues: ProjectCustomCodeIssue[];
}) => {
  const server = createServer((_req: IncomingMessage, res: ServerResponse) => {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify([
        {
          error: {
            message: serverMessage,
            code: -32600,
            data: {
              code: "BAD_REQUEST",
              httpStatus: 400,
              path: "build.validatePublish",
              issues: serverIssues,
            },
          },
        },
      ])
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const client = createTRPCProxyClient<AppRouter>({
    links: [httpBatchLink({ url: `http://127.0.0.1:${port}/trpc` })],
  });
  try {
    return await queryServerPublishValidation({
      audit: getProjectCustomCodeValidation(localCode).findings,
      customCode: localCode,
      query: () =>
        client.build.validatePublish.query({
          projectId: "project-1",
          target: "staging",
          domains: ["example"],
        }),
    });
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  }
};

test.each([
  [
    "unclosed style tag",
    "<style>body { color: red; }",
    "Cannot publish: Different server parser wording",
  ],
  [
    "unclosed script tag",
    "<script>console.log(1);",
    "Cannot publish: Different malformed HTML wording",
  ],
])(
  "matches HTTP 400 server custom-code rejections by stable issue identity (%s)",
  async (_label, customCode, serverMessage) => {
    const result = await queryMockBadRequest({
      localCode: customCode,
      serverMessage,
      serverIssues: getProjectCustomCodeValidation(customCode).issues,
    });
    expect(result).toEqual({ matchedAuditError: true });
  }
);

test.each([
  [
    "saved and local malformed HTML inputs differ",
    "<style>body { color: red; }",
    "<script>console.log(1);",
  ],
  [
    "local custom code only has non-blocking CSS warnings",
    "<style>body { color }</style>",
    "<style>body { color: red; }",
  ],
])(
  "rethrows HTTP 400 server custom-code rejection when %s",
  async (_label, localCode, savedServerCode) => {
    await expect(
      queryMockBadRequest({
        localCode,
        serverMessage: "Cannot publish: Entered HTML has a validation error.",
        serverIssues: getProjectCustomCodeValidation(savedServerCode).issues,
      })
    ).rejects.toThrow("Cannot publish: Entered HTML has a validation error.");
  }
);
