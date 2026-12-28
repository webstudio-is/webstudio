import { expect, test } from "vitest";
import * as metas from "./metas";

test("places Alt immediately after Source for components that show both", () => {
  for (const [component, meta] of Object.entries(metas)) {
    const names: readonly string[] = meta.initialProps ?? [];
    if (names.includes("src") && names.includes("alt")) {
      expect(names.indexOf("alt"), component).toBe(names.indexOf("src") + 1);
    }
  }
});

test("starts Lottie settings with Source and Alt", () => {
  expect(metas.Lottie.initialProps?.slice(0, 2)).toEqual(["src", "alt"]);
});
