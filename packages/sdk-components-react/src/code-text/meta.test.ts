import { expect, test } from "vitest";
import { themeNames } from "@shikijs/themes";
import { bundledLanguagesInfo } from "shiki/langs";
import { meta } from "./meta";

test("exposes code content and language without exposing its design theme", () => {
  expect(meta.deprecated).toBeUndefined();
  expect(meta.initialProps).toEqual(["id", "class", "language", "theme"]);
  expect(meta.contentModel).toEqual({
    category: "instance",
    children: ["text"],
  });
  expect(meta.textContent).toEqual({
    control: "textContent",
    type: "string",
    required: false,
    editor: {
      control: "code",
      languageProp: "language",
    },
  });
  expect(meta.props?.code).toBeUndefined();
  expect(meta.props?.language).toEqual({
    label: "Language",
    description: expect.any(String),
    required: false,
    control: "select",
    type: "string",
    contentMode: true,
    defaultValue: "javascript",
    options: ["plaintext", ...bundledLanguagesInfo.map(({ id }) => id)],
  });
  expect(meta.props?.theme).toEqual({
    label: "Theme",
    description: expect.any(String),
    required: false,
    control: "select",
    type: "string",
    defaultValue: "github-light",
    options: [...themeNames],
  });
  expect(meta.presetStyle?.code).toEqual(
    expect.arrayContaining([
      {
        property: "color",
        value: { type: "var", value: "w-code-text-theme-color" },
      },
      {
        property: "background-color",
        value: {
          type: "var",
          value: "w-code-text-theme-background",
          fallback: { type: "rgb", r: 238, g: 238, b: 238, alpha: 1 },
        },
      },
    ])
  );
});
