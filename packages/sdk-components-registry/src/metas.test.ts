import { expect, test } from "vitest";
import { componentMetas, getAncestorReferenceMeta } from "./metas";

test("resolves animation references only for declared object rows", () => {
  for (const [component, namespace] of [
    ["Lottie", "slots"],
    ["Lottie", "inputs"],
    ["Rive", "modelProperties"],
    ["Rive", "stateMachineInputs"],
  ]) {
    const prefix = namespace + "-a-b_C3-";
    expect(
      getAncestorReferenceMeta(component, prefix + "group")?.selectionProp
    ).toBe(prefix + "animation");
    expect(
      getAncestorReferenceMeta(component, prefix + "group", "nearest")
    ).toBeUndefined();
    expect(getAncestorReferenceMeta(component, "data-x-group")).toBeUndefined();
  }
  expect(getAncestorReferenceMeta("Video", "group")?.selectionProp).toBe(
    "animation"
  );
  expect(getAncestorReferenceMeta("Video", "slots-a-group")).toBeUndefined();
  expect(getAncestorReferenceMeta("Rive", "rive-a-group")).toBeUndefined();
});

test("uses the most specific object declaring both row fields and respects direct props", () => {
  const video = componentMetas.get("Video")!;
  const object = {
    type: "object",
    control: "object",
    required: false,
    properties: {},
  } as const;
  componentMetas.set("Example", {
    ...video,
    props: {
      group: video.props!.group,
      settings: { ...object, rowFields: ["group", "animation"] },
      "settings-other": { ...object, rowFields: ["group"] },
      "settings-a-group": { type: "string", control: "text", required: false },
      "settings-c-animation": {
        type: "string",
        control: "text",
        required: false,
      },
    },
  });
  try {
    expect(
      getAncestorReferenceMeta("Example", "settings-b-group")?.selectionProp
    ).toBe("settings-b-animation");
    expect(
      getAncestorReferenceMeta("Example", "settings-other-b-group")
    ).toBeUndefined();
    expect(
      getAncestorReferenceMeta("Example", "settings-a-group")
    ).toBeUndefined();
    expect(
      getAncestorReferenceMeta("Example", "settings-c-group")
    ).toBeUndefined();
  } finally {
    componentMetas.delete("Example");
  }
});
