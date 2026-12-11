import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { createTRPCProxyClient, httpBatchLink } from "@trpc/client";
import { expect, test } from "vitest";
import { getProjectCustomCodeValidation } from "@webstudio-is/project-build/runtime";
import type { AppRouter } from "~/services/trcp-router.server";
import { queryServerPublishValidation } from "./publish-validation-issues";

const startTrpcServer = async (
  handler: (req: IncomingMessage, res: ServerResponse) => void
) => {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const client = createTRPCProxyClient<AppRouter>({
    links: [
      httpBatchLink({
        url: `http://127.0.0.1:${port}/trpc`,
      }),
    ],
  });
  return {
    client,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve()))
      ),
  };
};

test("matches HTTP 400 server custom-code rejections by stable issue identity regardless of parser message text", async () => {
  const customCode =
    "<style>body { color }</style><script>const x = ;</script>";
  const localValidation = getProjectCustomCodeValidation(customCode);
  const { client, close } = await startTrpcServer((_req, res) => {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify([
        {
          error: {
            message: "Cannot publish: Different server parser wording",
            code: -32600,
            data: {
              code: "BAD_REQUEST",
              httpStatus: 400,
              path: "build.validatePublish",
              issues: localValidation.issues,
            },
          },
        },
      ])
    );
  });

  try {
    const result = await queryServerPublishValidation({
      audit: localValidation.findings,
      customCode,
      query: () =>
        client.build.validatePublish.query({
          projectId: "project-1",
          target: "staging",
          domains: ["example"],
        }),
    });
    expect(result).toEqual({ matchedAuditError: true });
  } finally {
    await close();
  }
});

test("matches HTTP 400 malformed HTML custom-code rejections by stable issue identity", async () => {
  const customCode = "<style>body { color: red; }";
  const localValidation = getProjectCustomCodeValidation(customCode);
  const { client, close } = await startTrpcServer((_req, res) => {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify([
        {
          error: {
            message: "Cannot publish: Different malformed HTML wording",
            code: -32600,
            data: {
              code: "BAD_REQUEST",
              httpStatus: 400,
              path: "build.validatePublish",
              issues: localValidation.issues,
            },
          },
        },
      ])
    );
  });

  try {
    const result = await queryServerPublishValidation({
      audit: localValidation.findings,
      customCode,
      query: () =>
        client.build.validatePublish.query({
          projectId: "project-1",
          target: "staging",
          domains: ["example"],
        }),
    });
    expect(result).toEqual({ matchedAuditError: true });
  } finally {
    await close();
  }
});

test("rethrows HTTP 400 server custom-code rejection when saved server finding differs from local project-custom-code finding", async () => {
  const localCode = "<script>const x = ;</script>";
  const savedServerCode = "<style>body { color: red; }";
  const localValidation = getProjectCustomCodeValidation(localCode);
  const serverValidation = getProjectCustomCodeValidation(savedServerCode);
  const { client, close } = await startTrpcServer((_req, res) => {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify([
        {
          error: {
            message: "Cannot publish: Entered HTML has a validation error.",
            code: -32600,
            data: {
              code: "BAD_REQUEST",
              httpStatus: 400,
              path: "build.validatePublish",
              issues: serverValidation.issues,
            },
          },
        },
      ])
    );
  });

  try {
    await expect(
      queryServerPublishValidation({
        audit: localValidation.findings,
        customCode: localCode,
        query: () =>
          client.build.validatePublish.query({
            projectId: "project-1",
            target: "staging",
            domains: ["example"],
          }),
      })
    ).rejects.toThrow("Cannot publish: Entered HTML has a validation error.");
  } finally {
    await close();
  }
});

test("rethrows HTTP 400 server custom-code rejection when saved and local inputs differ for the same script occurrence", async () => {
  const localCode = "<script>const a = ;</script>";
  const savedServerCode = "<script>const b = ;</script>";
  const localValidation = getProjectCustomCodeValidation(localCode);
  const serverValidation = getProjectCustomCodeValidation(savedServerCode);
  const { client, close } = await startTrpcServer((_req, res) => {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify([
        {
          error: {
            message: "Cannot publish: Unexpected token",
            code: -32600,
            data: {
              code: "BAD_REQUEST",
              httpStatus: 400,
              path: "build.validatePublish",
              issues: serverValidation.issues,
            },
          },
        },
      ])
    );
  });

  try {
    await expect(
      queryServerPublishValidation({
        audit: localValidation.findings,
        customCode: localCode,
        query: () =>
          client.build.validatePublish.query({
            projectId: "project-1",
            target: "staging",
            domains: ["example"],
          }),
      })
    ).rejects.toThrow("Cannot publish: Unexpected token");
  } finally {
    await close();
  }
});

test("rethrows HTTP 400 server custom-code rejection when server reports additional findings", async () => {
  const localCode = "<script>const a = ;</script>";
  const savedServerCode =
    "<script>const a = ;</script><script>const b = ;</script>";
  const localValidation = getProjectCustomCodeValidation(localCode);
  const serverValidation = getProjectCustomCodeValidation(savedServerCode);
  const { client, close } = await startTrpcServer((_req, res) => {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify([
        {
          error: {
            message: "Cannot publish: Unexpected token",
            code: -32600,
            data: {
              code: "BAD_REQUEST",
              httpStatus: 400,
              path: "build.validatePublish",
              issues: serverValidation.issues,
            },
          },
        },
      ])
    );
  });

  try {
    await expect(
      queryServerPublishValidation({
        audit: localValidation.findings,
        customCode: localCode,
        query: () =>
          client.build.validatePublish.query({
            projectId: "project-1",
            target: "staging",
            domains: ["example"],
          }),
      })
    ).rejects.toThrow("Cannot publish: Unexpected token");
  } finally {
    await close();
  }
});

test("rethrows unmatched HTTP 400 server custom-code rejections when local audit passed", async () => {
  const localCode = "<style>body { color }</style>";
  const localValidation = getProjectCustomCodeValidation(localCode);
  const serverValidation = getProjectCustomCodeValidation(
    "<script>const x = ;</script>"
  );
  const { client, close } = await startTrpcServer((_req, res) => {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify([
        {
          error: {
            message: "Cannot publish: Unexpected token",
            code: -32600,
            data: {
              code: "BAD_REQUEST",
              httpStatus: 400,
              path: "build.validatePublish",
              issues: serverValidation.issues,
            },
          },
        },
      ])
    );
  });

  try {
    await expect(
      queryServerPublishValidation({
        audit: localValidation.findings,
        customCode: localCode,
        query: () =>
          client.build.validatePublish.query({
            projectId: "project-1",
            target: "staging",
            domains: ["example"],
          }),
      })
    ).rejects.toThrow("Cannot publish: Unexpected token");
  } finally {
    await close();
  }
});
