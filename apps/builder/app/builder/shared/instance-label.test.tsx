import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { expect, test } from "vitest";
import { ShaderIcon } from "@webstudio-is/icons";
import { componentMetas } from "@webstudio-is/sdk-components-registry/metas";
import source from "../../../../../packages/icons/icons/shader.svg?raw";
import { InstanceIcon } from "./instance-label";

const pixels = async (svg: SVGSVGElement, size: number) => {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.style.color = svg.style.color || getComputedStyle(svg).color;
  copy.setAttribute("width", String(size));
  copy.setAttribute("height", String(size));
  const image = new Image();
  image.src =
    "data:image/svg+xml," +
    encodeURIComponent(new XMLSerializer().serializeToString(copy));
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d")!;
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, size, size).data;
};

test("repeated Shader icons match the source in light and dark colors", async ({
  onTestFinished,
}) => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  onTestFinished(() => {
    act(() => root.unmount());
    container.remove();
  });
  const shader = componentMetas.get("Shader")!;
  const themes = ["black", "white"];
  act(() =>
    root.render(
      themes.map((color) => (
        <div key={color} style={{ color }}>
          <InstanceIcon instance={{ component: "Shader" }} icon={shader.icon} />
          <ShaderIcon />
        </div>
      ))
    )
  );
  const original = new DOMParser()
    .parseFromString(source, "image/svg+xml")
    .querySelector("svg")!;
  const icons = container.querySelectorAll("svg");
  expect(icons).toHaveLength(4);
  for (const [index, icon] of icons.entries()) {
    original.style.color = themes[Math.floor(index / 2)];
    const expected = await pixels(original, 16);
    const actual = await pixels(icon, 16);
    expect(expected.some((value) => value > 0)).toBe(true);
    expect(actual).toEqual(expected);
  }
  const ids = [...container.querySelectorAll("[id]")].map((node) => node.id);
  expect(new Set(ids).size).toBe(ids.length);
});
