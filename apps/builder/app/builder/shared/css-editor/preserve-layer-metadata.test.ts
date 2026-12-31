import { describe, expect, test } from "vitest";
import { parseStyleInput } from "./parse-style-input";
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

  test("does not clobber CSS-wide animation-name keywords with hidden layers when parsed via parseStyleInput", () => {
    const stored = new Map([
      [
        "animation-name" as const,
        {
          type: "layers" as const,
          value: [
            { type: "unparsed" as const, value: "a" },
            { type: "unparsed" as const, value: "b", hidden: true },
          ],
        },
      ],
    ]);
    for (const keyword of [
      "inherit",
      "initial",
      "unset",
      "revert",
      "revert-layer",
    ]) {
      const edited = parseStyleInput(
        `animation-name: ${keyword}`,
        new Map()
      ).styleMap;
      const preserved = preserveLayerMetadata(stored, new Map(), edited);
      expect(preserved.get("animation-name"), keyword).toEqual(
        edited.get("animation-name")
      );
    }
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

  test("preserves hidden uploaded-asset background-image and box-shadow layers when all stored layers are hidden", () => {
    const hiddenAsset = {
      type: "image" as const,
      value: { type: "asset" as const, value: "asset-1" },
      hidden: true,
    };
    const stored = new Map([
      [
        "background-image" as const,
        {
          type: "layers" as const,
          value: [hiddenAsset],
        },
      ],
    ]);
    const initiallyParsed = parseStyleInput(
      "background-image: none",
      new Map()
    ).styleMap;
    const edited = parseStyleInput(
      "background-image: linear-gradient(red, blue)",
      new Map()
    ).styleMap;

    const preserved = preserveLayerMetadata(stored, initiallyParsed, edited);
    const editedBg = edited.get("background-image");
    expect(preserved.get("background-image")).toEqual({
      type: "layers",
      value: [
        hiddenAsset,
        ...(editedBg?.type === "layers" ? editedBg.value : [editedBg!]),
      ],
    });
  });

  test("preserves hidden box-shadow and text-shadow layers across none formatting and edits", () => {
    const hiddenBoxShadow = {
      type: "shadow" as const,
      position: "outset" as const,
      offsetX: { type: "unit" as const, value: 0, unit: "px" as const },
      offsetY: { type: "unit" as const, value: 4, unit: "px" as const },
      blur: { type: "unit" as const, value: 8, unit: "px" as const },
      color: { type: "keyword" as const, value: "black" },
      hidden: true,
    };
    const hiddenTextShadow = {
      type: "shadow" as const,
      position: "outset" as const,
      offsetX: { type: "unit" as const, value: 1, unit: "px" as const },
      offsetY: { type: "unit" as const, value: 2, unit: "px" as const },
      color: { type: "keyword" as const, value: "red" },
      hidden: true,
    };

    const storedAllHidden = new Map([
      [
        "box-shadow" as const,
        { type: "layers" as const, value: [hiddenBoxShadow] },
      ],
      [
        "text-shadow" as const,
        { type: "layers" as const, value: [hiddenTextShadow] },
      ],
    ]);
    const initialNone = parseStyleInput(
      "box-shadow: none; text-shadow: none;",
      new Map()
    ).styleMap;

    // Leaving shadows as `none` while editing another property keeps hidden layers without a stray `none` layer
    const editedUnchanged = parseStyleInput(
      "box-shadow: none; text-shadow: none; color: blue;",
      new Map()
    ).styleMap;
    const preservedUnchanged = preserveLayerMetadata(
      storedAllHidden,
      initialNone,
      editedUnchanged
    );
    expect(preservedUnchanged.get("box-shadow")).toEqual({
      type: "layers",
      value: [hiddenBoxShadow],
    });
    expect(preservedUnchanged.get("text-shadow")).toEqual({
      type: "layers",
      value: [hiddenTextShadow],
    });

    // Adding a visible shadow when all stored layers were hidden preserves hidden layers alongside the new one
    const editedWithNew = parseStyleInput(
      "box-shadow: 0 2px 4px blue; text-shadow: 0 1px green;",
      new Map()
    ).styleMap;
    const preservedWithNew = preserveLayerMetadata(
      storedAllHidden,
      initialNone,
      editedWithNew
    );
    const parsedNewBox = editedWithNew.get("box-shadow");
    const parsedNewText = editedWithNew.get("text-shadow");
    expect(preservedWithNew.get("box-shadow")).toEqual({
      type: "layers",
      value: [
        hiddenBoxShadow,
        ...(parsedNewBox?.type === "layers" ? parsedNewBox.value : []),
      ],
    });
    expect(preservedWithNew.get("text-shadow")).toEqual({
      type: "layers",
      value: [
        hiddenTextShadow,
        ...(parsedNewText?.type === "layers" ? parsedNewText.value : []),
      ],
    });

    // Editing a mixed visible+hidden shadow to `none` keeps only the hidden layer (no invalid `none` sibling)
    const visibleShadow = {
      type: "shadow" as const,
      position: "outset" as const,
      offsetX: { type: "unit" as const, value: 0, unit: "px" as const },
      offsetY: { type: "unit" as const, value: 1, unit: "px" as const },
      color: { type: "keyword" as const, value: "blue" },
    };
    const storedMixed = new Map([
      [
        "box-shadow" as const,
        { type: "layers" as const, value: [visibleShadow, hiddenBoxShadow] },
      ],
      [
        "text-shadow" as const,
        { type: "layers" as const, value: [visibleShadow, hiddenTextShadow] },
      ],
    ]);
    const initialMixed = parseStyleInput(
      "box-shadow: 0 1px blue; text-shadow: 0 1px blue;",
      new Map()
    ).styleMap;
    const preservedMixedNone = preserveLayerMetadata(
      storedMixed,
      initialMixed,
      initialNone
    );
    expect(preservedMixedNone.get("box-shadow")).toEqual({
      type: "layers",
      value: [hiddenBoxShadow],
    });
    expect(preservedMixedNone.get("text-shadow")).toEqual({
      type: "layers",
      value: [hiddenTextShadow],
    });
  });

  test("does not wrap non-LayerValueItem edited values inside layers when all stored layers are hidden", () => {
    const hiddenLayer = {
      type: "keyword" as const,
      value: "none",
      hidden: true,
    };
    const stored = new Map([
      [
        "background-image" as const,
        { type: "layers" as const, value: [hiddenLayer] },
      ],
    ]);
    const nonLayerValues = [
      { type: "fontFamily" as const, value: ["Inter"] },
      { type: "guaranteedInvalid" as const },
      { type: "unset" as const, value: "" as const },
      { type: "keyframes" as const, value: [] },
    ];
    for (const editedValue of nonLayerValues) {
      const preserved = preserveLayerMetadata(
        stored,
        new Map(),
        new Map([["background-image", editedValue]])
      );
      expect(preserved.get("background-image")).toEqual(editedValue);
    }
  });
});
