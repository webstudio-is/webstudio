import { readFile } from "node:fs/promises";
import { expect, test, vi } from "vitest";
import { strToU8, zipSync } from "fflate";
import { createProjectSessionMcpCore } from "@webstudio-is/project-build/mcp";
import {
  assetContentDescriptorHeader,
  serializeAssetContentDescriptor,
} from "@webstudio-is/protocol/asset-resource-api";
import { createProtectedResourceFetch } from "@webstudio-is/sdk/protected-resource-fetch";
import { readComponentOptions } from "./component-options-worker";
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
const createComponentMcp = (
  dependencies?: Parameters<typeof createComponentOptionsResolver>[1]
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
  });

const inspect = (
  source: unknown,
  dependencies?: Parameters<typeof createComponentOptionsResolver>[1],
  component = "Lottie"
) =>
  createComponentMcp(dependencies).callTool({
    name: "components.get",
    input: { component, source },
  });

const choices = {
  props: {
    animationId: {
      control: "select",
      options: ["first", "second"],
      defaultValue: "second",
    },
  },
};

const riveFile = async (name: string) =>
  new Blob([
    Uint8Array.from(
      await readFile(
        new URL(
          `../../../sdk-components-react/src/fixtures/rive/${name}.riv`,
          import.meta.url
        )
      )
    ),
  ]);

test("reads only numbers exposed on the selected Rive artboard", async () => {
  const file = await riveFile("data_binding_test_2");
  const read = (selection?: string) =>
    readComponentOptions({
      file,
      component: "rive",
      selection,
      signal: AbortSignal.timeout(10000),
    });
  const result = await read();
  expect(result).toMatchObject({
    artboard: {
      options: ["artboard-1", "artboard-3", "artboard-2"],
      value: "artboard-1",
    },
    number: { options: ["map-range-num", "num"] },
  });
  expect(await read("artboard-3")).toMatchObject({
    number: { options: ["wrong-pad-type"] },
  });
  expect(await read("removed")).toMatchObject({
    number: { options: [] },
    stateMachine: { options: [] },
  });
});

test("reports nested Rive numbers by their full runtime path", async () => {
  const file = await riveFile("library_view_model_test");
  const result = await readComponentOptions({
    file,
    component: "rive",
    signal: AbortSignal.timeout(10000),
  });
  expect(result?.number.options).toEqual(["vm2inhost/vm1invm2/size"]);
});

test("exposes nested Rive model properties through public MCP", async () => {
  const file = await riveFile("library_view_model_test");
  const external = createProtectedResourceFetch({
    deniedHostnames: [],
    transport: async () => ({ response: new Response(file) }),
  });
  const result = await inspect(
    { url: "https://public.example/file.riv", artboard: "host_artboard" },
    { external },
    "Rive"
  );
  expect(result.structuredContent.data).toMatchObject({
    sourceOptions: {
      modelProperties: {
        properties: {
          vm2inhost: {
            properties: {
              vm1invm2: {
                properties: {
                  size: { type: "number", control: "number" },
                },
              },
            },
          },
        },
      },
    },
  });
});

test("discovers legacy Rive state machines without a View Model and rejects unreadable files", async () => {
  const inspectFile = (file: Blob) =>
    readComponentOptions({
      file,
      component: "rive",
      signal: AbortSignal.timeout(10000),
    });
  expect(
    await inspectFile(await riveFile("multiple_state_machines"))
  ).toMatchObject({
    stateMachine: { options: ["four", "three", "two", "one"] },
    number: { options: [] },
  });
  await expect(inspectFile(new Blob(["invalid"]))).rejects.toThrow();
});

test("reports a Rive file with missing external assets through MCP", async () => {
  const file = await riveFile("out_of_band");
  const external = createProtectedResourceFetch({
    deniedHostnames: [],
    transport: async () => ({ response: new Response(file) }),
  });
  await expect(
    inspect({ url: "https://public.example/file.riv" }, { external }, "Rive")
  ).rejects.toMatchObject({ code: "COMPONENT_SOURCE_UNAVAILABLE" });
});

test("exposes the selected Rive artboard's number and machine options through public MCP", async () => {
  const file = await riveFile("data_binding_test_2");
  const external = createProtectedResourceFetch({
    deniedHostnames: [],
    transport: async () => ({ response: new Response(file) }),
  });
  const result = await inspect(
    { url: "https://public.example/file.riv", artboard: "artboard-3" },
    { external },
    "Rive"
  );
  expect(result.structuredContent.data).toMatchObject({
    found: true,
    sourceOptions: {
      modelProperties: {
        properties: {
          "wrong-pad-type": { type: "number", control: "number" },
          "bool-prop": { type: "boolean", control: "boolean" },
          "pad-string": { type: "string", control: "text" },
        },
      },
      stateMachineInputs: { properties: expect.any(Object) },
    },
    props: {
      artboard: {
        options: ["artboard-1", "artboard-3", "artboard-2"],
        defaultValue: "artboard-3",
      },
      modelProperties: { control: "object" },
      stateMachineInputs: { control: "object" },
      stateMachine: { options: ["State Machine 1"] },
    },
  });
});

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
  const reading = readComponentOptions({
    file,
    component: "lottie",
    signal: controller.signal,
  });
  controller.abort();
  await expect(reading).rejects.toThrow();
  await expect(
    readComponentOptions({
      file,
      component: "lottie",
      signal: AbortSignal.timeout(10000),
    })
  ).resolves.toMatchObject({ animationId: { value: "second" } });
});

test("expanding attributes preserves source settings without echoing the source", async () => {
  const mcp = createComponentMcp({
    external: createProtectedResourceFetch({
      deniedHostnames: [],
      transport: async () => ({ response: new Response(archive) }),
    }),
  });
  for (const input of [
    {
      component: "Lottie",
      source: {
        url: "https://public.example/file.lottie",
        stateMachine: "None",
      },
    },
    { component: "Shader", source: { shader: "Swirl" } },
  ]) {
    const result = await mcp.callTool({ name: "components.get", input });
    const { props, moreAttributes } = result.structuredContent.data as {
      props: Record<string, unknown>;
      moreAttributes: { tool: string; mergeIntoInput: Record<string, unknown> };
    };
    expect(moreAttributes).toEqual({
      tool: "components.get",
      mergeIntoInput: { includeAttributes: true },
    });
    const full = await mcp.callTool({
      name: moreAttributes.tool,
      input: { ...input, ...moreAttributes.mergeIntoInput },
    });
    expect(full.structuredContent.data).toMatchObject({
      props: { ...props, "aria-label": { type: "string" } },
    });
  }
});

test("discovers dotLottie state machines and typed inputs through MCP", async () => {
  const file = zipSync({
    "manifest.json": strToU8(
      JSON.stringify({
        version: "2",
        animations: [{ id: "first" }],
        stateMachines: [{ id: "toggle" }, { id: "other" }],
        initial: { stateMachine: "toggle" },
      })
    ),
    "a/first.json": strToU8(json),
    "s/toggle.json": strToU8(
      JSON.stringify({
        initial: "start",
        states: [{ type: "PlaybackState", name: "start", animation: "first" }],
        inputs: [
          { name: "pressed", type: "Event" },
          { name: "enabled", type: "Boolean", value: true },
          { name: "level", type: "Numeric", value: 5 },
          { name: "title", type: "String", value: "test" },
        ],
      })
    ),
  });
  const external = createProtectedResourceFetch({
    deniedHostnames: [],
    transport: async () => ({ response: new Response(file) }),
  });
  const url = "https://public.example/file.lottie";
  const result = await inspect({ url, stateMachine: "Auto" }, { external });
  expect(result.structuredContent.data).toMatchObject({
    props: {
      stateMachine: {
        control: "select",
        options: ["None", "Auto", "toggle", "other"],
        defaultValue: "Auto",
      },
      inputs: {
        control: "object",
        properties: {
          pressed: { type: "boolean" },
          enabled: { type: "boolean" },
          level: { type: "number" },
          title: { type: "string" },
        },
      },
      player: { description: expect.stringContaining("Selected: Full.") },
    },
  });
  const legacy = await inspect({ url }, { external });
  expect(legacy.structuredContent.data).toMatchObject({
    props: {
      stateMachine: { defaultValue: "None" },
      inputs: { hidden: true, properties: {} },
      player: {
        description: expect.stringContaining("Selected: Lightweight."),
      },
    },
  });
});

test("inspects legacy Rive input types for the selected machine through public MCP", async () => {
  const file = await riveFile("runtime_nested_inputs");
  const external = createProtectedResourceFetch({
    deniedHostnames: [],
    transport: async () => ({ response: new Response(file) }),
  });
  const result = await inspect(
    {
      url: "https://public.example/file.riv",
      artboard: "CircleOuter",
      stateMachine: "CircleStateMachine",
    },
    { external },
    "Rive"
  );
  expect(result.structuredContent.data).toMatchObject({
    sourceOptions: {
      stateMachineInputs: {
        properties: {
          CircleOuterNumber: { type: "number", control: "number" },
          CircleOuterState: { type: "boolean", control: "boolean" },
          CircleOuterTrigger: { type: "boolean", control: "boolean" },
        },
      },
      stateMachineTrigger: { options: ["CircleOuterTrigger"] },
      modelProperties: { properties: {} },
    },
  });
  const missing = await inspect(
    {
      url: "https://public.example/file.riv",
      artboard: "CircleOuter",
      stateMachine: "missing",
    },
    { external },
    "Rive"
  );
  expect(missing.structuredContent.data).toMatchObject({
    sourceOptions: { stateMachine: { value: "missing" } },
  });
  expect(
    (
      missing.structuredContent.data as {
        sourceOptions: { stateMachineInputs: { properties: object } };
      }
    ).sourceOptions.stateMachineInputs.properties
  ).toEqual({});
});

test("discovers typed Shader inputs without loading images or running a renderer", async () => {
  const source = {
    parameters: JSON.stringify({
      u_image: "//example.org/image.png",
      u_colors: ["red", "green"],
      u_fit: "contain",
      u_shape: { value: "circle", options: { circle: 1, diamond: 3 } },
      u_enabled: true,
      u_scale: 1,
    }),
  };
  const result = await inspect(source, {}, "Shader");
  expect(result.structuredContent.data).toMatchObject({
    props: {
      parameterOverrides: {
        properties: {
          u_image: { control: "file" },
          "u_colors[1]": { control: "color" },
          u_fit: { control: "select", options: ["none", "contain", "cover"] },
          u_shape: { control: "select", options: ["circle", "diamond"] },
          u_enabled: { control: "boolean" },
          u_scale: { control: "number" },
        },
      },
    },
  });
  await expect(
    inspect({ parameters: '{"u_time":1}' }, {}, "Shader")
  ).rejects.toMatchObject({ code: "COMPONENT_SOURCE_UNAVAILABLE" });
});

test("discovers the built-in shader's real inputs without a renderer", async () => {
  const result = await inspect({ shader: "Dithering" }, {}, "Shader");
  expect(result.structuredContent.data).toMatchObject({
    props: {
      parameterOverrides: {
        properties: {
          u_pxSize: {
            control: "number",
            description: expect.any(String),
            increment: 0.1,
          },
          u_shape: {
            control: "select",
            options: expect.arrayContaining(["warp"]),
          },
          u_colorBack: { control: "color" },
        },
      },
    },
  });
  const swirl = await inspect({ shader: "Swirl" }, {}, "Shader");
  expect(swirl.structuredContent.data).toMatchObject({
    props: {
      speed: { defaultValue: 0.32 },
      parameterOverrides: {
        properties: {
          u_bandCount: { min: 0, step: 1 },
          u_noise: { min: 0, max: 1, percent: true },
        },
      },
    },
  });
  await expect(
    inspect({ shader: "unknown" }, {}, "Shader")
  ).rejects.toMatchObject({ code: "COMPONENT_SOURCE_UNAVAILABLE" });
});

test("discovers built-in Shader palette stops up to the effect's limit", async () => {
  const shader = "God Rays";
  const colors = ["red", "green", "blue", "white", "black"];
  const inspectPalette = (u_colors: string[]) =>
    inspect({ shader, parameterOverrides: { u_colors } }, {}, "Shader");
  const result = await inspectPalette(colors);
  expect(result.structuredContent.data).toMatchObject({
    props: {
      parameterOverrides: {
        properties: {
          "u_colors[4]": { control: "color", defaultValue: "black" },
        },
      },
    },
  });
  const oversized = await inspectPalette([...colors, "purple"]);
  const preset = await inspect({ shader }, {}, "Shader");
  expect(oversized.structuredContent.data).toEqual(
    preset.structuredContent.data
  );
});
