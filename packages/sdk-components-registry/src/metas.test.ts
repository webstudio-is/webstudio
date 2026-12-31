import { expect, test } from "vitest";
import { componentMetas } from "./metas";
import { animationComponentNamespace } from "./shared";

test("registers playback controls on each player and keeps Timeline on Video Animation", () => {
  expect(componentMetas.get("Video")?.props).toMatchObject({
    progress: { type: "number" },
    paused: { type: "boolean" },
  });
  expect(componentMetas.get("Lottie")?.props).toMatchObject({
    progress: { type: "number" },
    isPaused: { type: "boolean" },
    animationId: { control: "select" },
    inputs: { control: "object" },
    slots: { control: "object" },
  });
  expect(componentMetas.get("Rive")?.props).toMatchObject({
    modelProperties: { control: "object" },
    stateMachineInputs: { control: "object" },
  });
  expect(componentMetas.get("Shader")?.props).toMatchObject({
    frame: { type: "number" },
    parameterOverrides: { control: "object" },
  });
  for (const name of ["Video", "Lottie", "Rive", "Shader"]) {
    const props = componentMetas.get(name)!.props!;
    for (const field of ["group", "animation", "timeline"]) {
      expect(props).not.toHaveProperty(field);
    }
  }
  expect(
    componentMetas.get(`${animationComponentNamespace}:VideoAnimation`)
  ).toMatchObject({
    deprecated: true,
    props: { timeline: { type: "boolean" } },
  });
});
