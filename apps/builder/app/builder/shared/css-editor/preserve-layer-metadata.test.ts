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
});
