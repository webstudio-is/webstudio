import { afterAll, afterEach, expect, test, vi } from "vitest";
import { globalProgress } from "@webstudio-is/design-system";
import {
  createTemplateComponentFixture,
  AssetValue,
  renderTemplate,
} from "@webstudio-is/template";
import type { StyleDecl, WebstudioFragment } from "@webstudio-is/sdk";
import { __testing__ as builderApiTesting } from "../builder-api";
import { denormalizeSrcProps } from "./asset-upload";
import { builderRuntimeContext } from "@webstudio-is/project-build/runtime";

afterAll(builderApiTesting.useLocalApi());

afterEach(() => {
  globalProgress.reset();
});

const Body = createTemplateComponentFixture("Body");
const Box = createTemplateComponentFixture("Box");
const Image = createTemplateComponentFixture("Image");

test("extractSrcProps works well", async () => {
  const data = renderTemplate(
    <Body ws:id="boxA">
      <Image ws:id="imageA" src="https://src-a/"></Image>
      <Box ws:id="boxB">
        <Image ws:id="imageB" src="https://src-b/"></Image>
      </Box>
    </Body>
  );

  const src2AssetId = (src: string) => `${src}asset-id`;

  const uploadImages = async (srcs: string[]) => {
    return new Map(srcs.map((src) => [src, `${src2AssetId(src)}`]));
  };

  const denormalizedData = await denormalizeSrcProps(
    data,
    uploadImages,
    (instanceId, propName) => `${instanceId}:${propName}`
  );

  const assetA = new AssetValue(src2AssetId("https://src-a/"));
  const assetB = new AssetValue(src2AssetId("https://src-b/"));

  const desiredOutcome = renderTemplate(
    <Body ws:id="boxA">
      <Image ws:id="imageA" src={assetA} width={assetA} height={assetA}></Image>
      <Box ws:id="boxB">
        <Image
          ws:id="imageB"
          src={assetB}
          width={assetB}
          height={assetB}
        ></Image>
      </Box>
    </Body>
  );

  expect(denormalizedData.instances).toEqual(desiredOutcome.instances);

  expect(denormalizedData.props).toEqual(desiredOutcome.props);
});

test("it works well with no background-images", async () => {
  const style: StyleDecl = {
    styleSourceId: "uulh2yW_VLZUgzjQ1bUt4",
    breakpointId: "oQzjv7ZBzTiajBs6H03St",
    property: "backgroundImage",
    value: {
      type: "layers",
      value: [
        {
          type: "unparsed",
          value: "linear-gradient(180deg,hsla(0,0.00%,0.00%,0.11),white)",
        },
        {
          type: "image",
          value: {
            type: "url",
            url: "https://s3.amazonaws.com/webflow-prod-assets/667c32290bd6159c18dca9a0/667d0b7769e0cc3754b584f6_IMG_2882%20(1).png",
          },
        },
        {
          type: "image",
          value: {
            type: "url",
            url: "https://s3.amazonaws.com/webflow-prod-assets/667c32290bd6159c18dca9a0/667d0fe180995eadc1534a26_%D0%9F%D1%80%D0%B8%D0%B2%D0%B5%D1%82%20%D0%9C%D0%B8%D1%80%20%3A%20%252F%20.webp",
          },
        },
      ],
    },
  };

  const data: WebstudioFragment = {
    assets: [],
    breakpoints: [],
    children: [],
    dataSources: [],
    instances: [],
    props: [],
    resources: [],
    styles: [style],
    styleSources: [],
    styleSourceSelections: [],
  };

  const src2AssetId = (src: string) => `asset-id::::${src}::::asset-id`;

  const uploadImages = async (srcs: string[]) => {
    return new Map(srcs.map((src) => [src, `${src2AssetId(src)}`]));
  };

  const denormalizedData = await denormalizeSrcProps(
    data,
    uploadImages,
    (instanceId, propName) => `${instanceId}:${propName}`
  );
  const inputUrls = data.styles
    .filter((style) => style.property === "backgroundImage")
    .map((style) => style.value)
    .filter((value) => value.type === "layers")
    .flatMap((layer) => layer.value)
    .filter((value) => value.type === "image")
    .map((value) => value.value)
    .filter((value) => value.type === "url")
    .map((value) => value.url);

  const denormalizedAssetIds = denormalizedData.styles
    .filter((style) => style.property === "backgroundImage")
    .map((style) => style.value)
    .filter((value) => value.type === "layers")
    .flatMap((layer) => layer.value)
    .filter((value) => value.type === "image")
    .map((value) => value.value)
    .filter((value) => value.type === "asset")
    .map((value) => value.value);

  expect(denormalizedAssetIds).toEqual(inputUrls.map(src2AssetId));
});

test("upload raw inception images", async () => {
  const data = renderTemplate(
    <Body ws:id="boxA">
      <Image
        ws:id="imageA"
        src="https://preview.webstudio.ai/cgi/image/dev/5036ed5c3dfce99eaac566a06bc3729620354a364357907a523f1feb2d6fb819.png?width=1024&height=1024&format=auto"
      ></Image>
    </Body>
  );
  const uploadImages = vi.fn(async (srcs: string[]) => {
    return new Map(srcs.map((src) => [src, src]));
  });
  await denormalizeSrcProps(
    data,
    uploadImages,
    (instanceId, propName) => `${instanceId}:${propName}`
  );
  expect(uploadImages).toBeCalledWith(
    [
      "https://preview.webstudio.ai/cgi/image/dev/5036ed5c3dfce99eaac566a06bc3729620354a364357907a523f1feb2d6fb819.png?format=raw",
    ],
    { onProgress: expect.any(Function) }
  );
});

test("uses runtime id generator for generated asset size props by default", async () => {
  const data = renderTemplate(
    <Body ws:id="box">
      <Image ws:id="image" src="https://src/"></Image>
    </Body>
  );
  const uploadImages = async (srcs: string[]) => {
    return new Map(srcs.map((src) => [src, "asset-id"]));
  };
  let nextId = 0;
  const createId = vi
    .spyOn(builderRuntimeContext, "createId")
    .mockImplementation(() => `runtime-id-${++nextId}`);

  try {
    const denormalizedData = await denormalizeSrcProps(data, uploadImages);

    expect(createId).toHaveBeenCalledTimes(2);
    expect(
      denormalizedData.props.filter(
        (prop) => prop.instanceId === "image" && prop.type === "asset"
      )
    ).toEqual([
      expect.objectContaining({ name: "src", value: "asset-id" }),
      expect.objectContaining({ id: "runtime-id-1", name: "width" }),
      expect.objectContaining({ id: "runtime-id-2", name: "height" }),
    ]);
  } finally {
    createId.mockRestore();
  }
});

test("reports global progress while uploading pasted image URLs and resets on failure", async () => {
  const data = renderTemplate(
    <Body ws:id="boxA">
      <Image ws:id="imageA" src="https://src-a/hero.png"></Image>
    </Body>
  );
  let rejectUpload!: (error: Error) => void;
  const uploadImages = vi.fn(
    () =>
      new Promise<Map<string, string>>((_resolve, reject) => {
        rejectUpload = reject;
      })
  );

  const pending = denormalizeSrcProps(data, uploadImages);
  await vi.waitFor(() => {
    expect(uploadImages).toHaveBeenCalledOnce();
  });
  expect(globalProgress.getSnapshot().activeCount).toBe(1);
  expect(globalProgress.getSnapshot().value).toBeGreaterThan(0);

  rejectUpload(new Error("Upload failed"));
  await expect(pending).rejects.toThrow("Upload failed");
  expect(globalProgress.getSnapshot()).toEqual({ value: 0, activeCount: 0 });
});

test("marks global progress as failed when all pasted image URL uploads fail and return an empty map", async () => {
  const data = renderTemplate(
    <Body ws:id="boxA">
      <Image ws:id="imageA" src="https://src-a/missing.png"></Image>
    </Body>
  );
  const seenValues: number[] = [];
  const unsubscribe = globalProgress.subscribe(() => {
    seenValues.push(globalProgress.getSnapshot().value);
  });
  const uploadImages = vi.fn(async () => new Map<string, string>());

  try {
    await denormalizeSrcProps(data, uploadImages);
    expect(globalProgress.getSnapshot()).toEqual({ value: 0, activeCount: 0 });
    expect(seenValues).not.toContain(100);
  } finally {
    unsubscribe();
  }
});

test("forwards global progress through default builderApi.uploadImages", async () => {
  const data = renderTemplate(
    <Body ws:id="boxA">
      <Image ws:id="imageA" src="https://src-a/hero.png"></Image>
    </Body>
  );
  const uploadImages = vi
    .spyOn(builderApiTesting.api, "uploadImages")
    .mockImplementation(async (srcs, options) => {
      options?.onProgress?.(65);
      expect(globalProgress.getSnapshot()).toEqual({
        value: 65,
        activeCount: 1,
      });
      return new Map(srcs.map((src) => [src, "uploaded-id"]));
    });

  try {
    await denormalizeSrcProps(data);
    expect(uploadImages).toHaveBeenCalledWith(["https://src-a/hero.png"], {
      onProgress: expect.any(Function),
    });
    expect(globalProgress.getSnapshot()).toEqual({
      value: 100,
      activeCount: 0,
    });
  } finally {
    uploadImages.mockRestore();
  }
});

test("skips uploadImages when fragment has no image URLs", async () => {
  const data = renderTemplate(
    <Body ws:id="boxA">
      <Box ws:id="boxB"></Box>
    </Body>
  );
  const uploadImages = vi.fn(async () => {
    throw new Error("uploadImages should not be called");
  });

  const denormalizedData = await denormalizeSrcProps(data, uploadImages);

  expect(uploadImages).not.toHaveBeenCalled();
  expect(denormalizedData).toEqual(data);
  expect(globalProgress.getSnapshot()).toEqual({ value: 0, activeCount: 0 });
});
