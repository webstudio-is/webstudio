import { expect, test } from "vitest";
import {
  getCommitProperties,
  getModifierProperties,
} from "./input-popover-utils";

test.each([
  { shiftKey: true, altKey: false },
  { shiftKey: false, altKey: true },
])("arrow keys keep the selected sides with %o", (keys) => {
  const selected = ["padding-top", "padding-bottom"] as const;
  expect(
    getCommitProperties("padding-top", [...selected], {
      type: "delta",
      ...keys,
    })
  ).toEqual(selected);
  expect(
    getCommitProperties("padding-top", ["padding-top"], {
      type: "delta",
      ...keys,
    })
  ).toEqual(["padding-top"]);
});

test.each([
  [
    "padding-top",
    ["padding-top", "padding-bottom"],
    ["padding-top", "padding-right", "padding-bottom", "padding-left"],
  ],
  [
    "margin-left",
    ["margin-right", "margin-left"],
    ["margin-top", "margin-right", "margin-bottom", "margin-left"],
  ],
  ["right", ["left", "right"], ["top", "right", "bottom", "left"]],
] as const)(
  "selects only the requested sides for %s",
  (property, opposite, all) => {
    expect(
      getModifierProperties(property, { altKey: false, shiftKey: false })
    ).toEqual([property]);
    expect(
      getCommitProperties(property, [property], {
        type: "enter",
        altKey: true,
        shiftKey: false,
      })
    ).toEqual(opposite);
    expect(
      getCommitProperties(property, [property], {
        type: "enter",
        altKey: false,
        shiftKey: true,
      })
    ).toEqual(all);
    expect(
      getModifierProperties(property, { altKey: true, shiftKey: true })
    ).toEqual(all);
  }
);
