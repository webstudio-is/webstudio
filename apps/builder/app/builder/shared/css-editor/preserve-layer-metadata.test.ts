import { describe, expect, test } from "vitest";
import { preserveLayerMetadata } from "./preserve-layer-metadata";

describe("preserveLayerMetadata", () => {
  test("preserves hidden animation-name layers when edited to none", () => {
    const preserved = preserveLayerMetadata(
      new Map([
        [
          "animation-name",
          {
            type: "layers",
            value: [
              { type: "unparsed", value: "a" },
              { type: "unparsed", value: "b", hidden: true },
            ],
          },
        ],
      ]),
      new Map(),
      new Map([["animation-name", { type: "keyword", value: "none" }]])
    );
    expect(preserved.get("animation-name")).toEqual({
      type: "layers",
      value: [{ type: "unparsed", value: "b", hidden: true }],
    });
  });

  test("does not clobber CSS-wide animation-name keywords with hidden layers", () => {
    const preserved = preserveLayerMetadata(
      new Map([
        [
          "animation-name",
          {
            type: "layers",
            value: [
              { type: "unparsed", value: "a" },
              { type: "unparsed", value: "b", hidden: true },
            ],
          },
        ],
      ]),
      new Map(),
      new Map([["animation-name", { type: "keyword", value: "inherit" }]])
    );
    expect(preserved.get("animation-name")).toEqual({
      type: "keyword",
      value: "inherit",
    });
  });

  test("preserves hidden layers on playback animation-* longhands when edited in Advanced CSS", () => {
    const preserved = preserveLayerMetadata(
      new Map([
        [
          "animation-duration",
          {
            type: "layers",
            value: [
              { type: "unit", value: 2, unit: "s" },
              { type: "unit", value: 500, unit: "ms", hidden: true },
            ],
          },
        ],
        [
          "animation-timing-function",
          {
            type: "layers",
            value: [
              { type: "keyword", value: "ease" },
              { type: "keyword", value: "linear", hidden: true },
            ],
          },
        ],
      ]),
      new Map([
        ["animation-duration", { type: "unit", value: 2, unit: "s" }],
        ["animation-timing-function", { type: "keyword", value: "ease" }],
      ]),
      new Map([
        ["animation-duration", { type: "unit", value: 3, unit: "s" }],
        ["animation-timing-function", { type: "keyword", value: "ease-in" }],
      ])
    );
    expect(preserved.get("animation-duration")).toEqual({
      type: "layers",
      value: [
        { type: "unit", value: 3, unit: "s" },
        { type: "unit", value: 500, unit: "ms", hidden: true },
      ],
    });
    expect(preserved.get("animation-timing-function")).toEqual({
      type: "layers",
      value: [
        { type: "keyword", value: "ease-in" },
        { type: "keyword", value: "linear", hidden: true },
      ],
    });
  });

  test("preserves a single non-layers hidden animation-name value", () => {
    const preserved = preserveLayerMetadata(
      new Map([
        [
          "animation-name",
          { type: "unparsed", value: "hiddenAnim", hidden: true },
        ],
      ]),
      new Map(),
      new Map([["animation-name", { type: "unparsed", value: "visibleAnim" }]])
    );
    expect(preserved.get("animation-name")).toEqual({
      type: "layers",
      value: [
        { type: "unparsed", value: "hiddenAnim", hidden: true },
        { type: "unparsed", value: "visibleAnim" },
      ],
    });
  });

  test("does not reinsert hidden animation-name layers when animation-name is deleted", () => {
    const preserved = preserveLayerMetadata(
      new Map([
        [
          "animation-name",
          {
            type: "layers",
            value: [
              { type: "unparsed", value: "a" },
              { type: "unparsed", value: "b", hidden: true },
            ],
          },
        ],
        ["color", { type: "keyword", value: "red" }],
      ]),
      new Map([
        ["animation-name", { type: "unparsed", value: "a" }],
        ["color", { type: "keyword", value: "red" }],
      ]),
      new Map([["color", { type: "keyword", value: "blue" }]])
    );
    expect(preserved.has("animation-name")).toBe(false);
    expect(preserved.get("color")).toEqual({ type: "keyword", value: "blue" });
  });
});
