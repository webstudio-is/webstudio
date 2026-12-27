import { expect, test, vi } from "vitest";
import { strToU8, zipSync } from "fflate";
import { createProjectSessionMcpCore } from "@webstudio-is/project-build/mcp";
import {
  assetContentDescriptorHeader,
  serializeAssetContentDescriptor,
} from "@webstudio-is/protocol/asset-resource-api";
import { createProtectedResourceFetch } from "@webstudio-is/sdk/protected-resource-fetch";
import { readLottieOptions } from "./lottie/lottie-options";
import { createComponentOptionsResolver } from "./mcp-component-options";

const json = JSON.stringify({
  v: "5.7.4",
  fr: 30,
  ip: 0,
  op: 30,
  w: 32,
  h: 32,
  assets: [],
  layers: [],
});
const archive = new Uint8Array(
  zipSync({
    "manifest.json": strToU8(
      JSON.stringify({
        version: "2",
        animations: [{ id: "first" }, { id: "second" }],
        initial: { animation: "second" },
      })
    ),
    "a/first.json": strToU8(json),
    "a/second.json": strToU8(json),
  })
);
const connection = {
  projectId: "project",
  origin: "https://builder.example",
  authToken: "fixture",
};
const projectResponse = (projectId = "project") =>
  new Response(archive, {
    headers: {
      [assetContentDescriptorHeader]: serializeAssetContentDescriptor({
        id: "asset",
        projectId,
        name: "file.lottie",
        format: "lottie",
        type: "file",
        size: archive.byteLength,
        createdAt: "2026-01-01T00:00:00.000Z",
      }),
    },
  });
const inspect = (
  source: unknown,
  dependencies?: Parameters<typeof createComponentOptionsResolver>[1],
  component = "Lottie"
) =>
  createProjectSessionMcpCore({
    operations: [],
    createProjectSession: () => {
      throw new Error("Unexpected session access");
    },
    executeOperation: async () => {
      throw new Error("Unexpected project change");
    },
    resolveComponentOptions: createComponentOptionsResolver(
      connection,
      dependencies
    ),
  }).callTool({ name: "components.get", input: { component, source } });

const choices = {
  props: {
    animationId: {
      control: "select",
      options: ["first", "second"],
      defaultValue: "second",
    },
  },
};

test("discovers project animation choices through MCP and verifies the returned asset identity", async () => {
  const request = vi.fn<typeof fetch>(async () => projectResponse());
  const result = await inspect({ assetId: "asset" }, { request });
  expect(result.structuredContent.data).toMatchObject(choices);
  const [url, init] = request.mock.calls[0];
  expect(new URL(String(url)).origin).toBe(connection.origin);
  expect(new Headers(init?.headers).get("x-auth-token")).toBe(
    connection.authToken
  );
  expect(init?.redirect).toBe("error");
  request.mockResolvedValueOnce(projectResponse("other"));
  await expect(
    inspect({ assetId: "asset" }, { request })
  ).rejects.toMatchObject({ code: "COMPONENT_SOURCE_UNAVAILABLE" });
});

test("discovers linked animations through protected redirects without project credentials", async () => {
  const hops: string[] = [];
  const external = createProtectedResourceFetch({
    deniedHostnames: ["builder.example"],
    transport: async ({ url, headers, signal }) => {
      hops.push(url.hostname);
      expect([...headers]).toEqual([]);
      expect(signal.aborted).toBe(false);
      return {
        response:
          hops.length === 1
            ? Response.redirect("https://cdn.example/file")
            : new Response(archive),
      };
    },
  });
  const result = await inspect(
    { url: "https://public.example/file" },
    { external }
  );
  expect(result.structuredContent.data).toMatchObject(choices);
  expect(hops).toEqual(["public.example", "cdn.example"]);
});

test("reports Auto's player for the requested archive animation through MCP", async () => {
  const incompatible = JSON.stringify({ ...JSON.parse(json), v: "99.0.0" });
  const file = zipSync({
    "manifest.json": strToU8(
      JSON.stringify({
        version: "2",
        animations: [{ id: "first" }, { id: "second" }],
      })
    ),
    "a/first.json": strToU8(json),
    "a/second.json": strToU8(incompatible),
  });
  const external = createProtectedResourceFetch({
    deniedHostnames: [],
    transport: async () => ({ response: new Response(file) }),
  });
  for (const [animationId, selected] of [
    ["first", "Selected: Lightweight."],
    ["second", "Selected: Full."],
  ] as const) {
    const result = await inspect(
      { url: "https://public.example/file", animationId },
      { external }
    );
    expect(result.structuredContent.data).toMatchObject({
      props: { player: { description: expect.stringContaining(selected) } },
    });
  }
});

test("does not fetch unrecognized components or ambiguous sources", async () => {
  const request = vi.fn<typeof fetch>();
  await expect(
    inspect({ assetId: "asset" }, { request }, "Box")
  ).rejects.toMatchObject({ code: "UNSUPPORTED_COMPONENT_SOURCE" });
  await expect(
    inspect(
      { assetId: "asset", url: "https://public.example/file" },
      { request }
    )
  ).rejects.toMatchObject({ name: "ZodError" });
  expect(request).not.toHaveBeenCalled();
});

test("rejects restricted destinations, denied redirects, and invalid files", async () => {
  await expect(inspect({ url: "http://127.0.0.1/file" })).rejects.toMatchObject(
    { code: "COMPONENT_SOURCE_UNAVAILABLE" }
  );
  const source = { url: "https://public.example/file" };
  const external = createProtectedResourceFetch({
    deniedHostnames: ["builder.example"],
    transport: async () => ({
      response: Response.redirect("https://builder.example/file"),
    }),
  });
  await expect(inspect(source, { external })).rejects.toMatchObject({
    code: "COMPONENT_SOURCE_UNAVAILABLE",
  });
  for (const body of ["invalid", archive.slice(0, 40)]) {
    const invalid = createProtectedResourceFetch({
      deniedHostnames: [],
      transport: async () => ({ response: new Response(body) }),
    });
    await expect(inspect(source, { external: invalid })).rejects.toMatchObject({
      code: "COMPONENT_SOURCE_UNAVAILABLE",
    });
  }
});

test("keeps static and JSON metadata independent of loaded archive choices", async () => {
  const request = vi.fn<typeof fetch>(async () => projectResponse());
  const external = createProtectedResourceFetch({
    deniedHostnames: [],
    transport: async () => ({ response: new Response(json) }),
  });
  const result = await inspect({ assetId: "asset" }, { request });
  expect(result.structuredContent.data).toMatchObject(choices);
  for (const source of [
    undefined,
    { url: "https://public.example/file.json" },
  ]) {
    const { structuredContent } = await inspect(source, { request, external });
    expect(structuredContent.data).toMatchObject({
      props: { animationId: { options: [] } },
    });
  }
  expect(request).toHaveBeenCalledOnce();
});

test("rejects incomplete upload responses and propagates the external reader's size limit", async () => {
  const request = vi.fn<typeof fetch>(
    async () =>
      new Response(archive.slice(1), { headers: projectResponse().headers })
  );
  await expect(
    inspect({ assetId: "asset" }, { request })
  ).rejects.toMatchObject({ code: "COMPONENT_SOURCE_UNAVAILABLE" });
  const external = createProtectedResourceFetch({
    deniedHostnames: [],
    transport: async () => ({
      response: new Response(new Uint8Array(1024 * 1024 + 1), {
        headers: { "content-length": "1" },
      }),
    }),
  });
  await expect(
    inspect({ url: "https://public.example/file" }, { external })
  ).rejects.toMatchObject({ code: "COMPONENT_SOURCE_TOO_LARGE" });
});

test("cancels the player worker and leaves subsequent archive reads independent", async () => {
  const controller = new AbortController();
  const file = new Blob([archive]);
  const reading = readLottieOptions(file, controller.signal);
  controller.abort();
  await expect(reading).rejects.toThrow();
  await expect(
    readLottieOptions(file, AbortSignal.timeout(10000))
  ).resolves.toMatchObject({ animationId: { value: "second" } });
});
