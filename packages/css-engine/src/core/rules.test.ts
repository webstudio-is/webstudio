import { describe, expect, test } from "vitest";
import { MediaRule, PlaintextRule } from "./rules";

describe("MediaRule with custom conditions", () => {
  test.each([
    [
      "(prefers-reduced-motion: reduce)",
      "@media (prefers-reduced-motion: reduce)",
    ],
    [
      "(orientation: portrait) or (hover: hover)",
      "@media (orientation: portrait) or (hover: hover)",
    ],
    [
      "(orientation: portrait) and (hover: hover)",
      "@media (orientation: portrait) and (hover: hover)",
    ],
    [
      "not all and (prefers-reduced-motion: reduce)",
      "@media not all and (prefers-reduced-motion: reduce)",
    ],
    [
      "screen and (prefers-reduced-motion: reduce)",
      "@media screen and (prefers-reduced-motion: reduce)",
    ],
  ])("groups media condition %s", (condition, expected) => {
    const mediaRule = new MediaRule("breakpoint", { condition });
    mediaRule.insertRule(new PlaintextRule("  .test { color: red; }"));
    expect(mediaRule.cssText).toContain(expected);
  });

  test("keeps a negated condition grouped for screen media", () => {
    const mediaRule = new MediaRule("breakpoint", {
      mediaType: "screen",
      condition: "not (prefers-reduced-motion: reduce)",
    });
    mediaRule.insertRule(new PlaintextRule("  .test { color: red; }"));
    expect(mediaRule.cssText).toContain(
      "@media screen and (not (prefers-reduced-motion: reduce))"
    );
  });

  test("generates media query with custom condition only", () => {
    const mediaRule = new MediaRule("breakpoint1", {
      condition: "orientation:portrait",
    });
    const plainRule = new PlaintextRule("  .test { color: red; }");
    mediaRule.insertRule(plainRule);

    const css = mediaRule.cssText;
    expect(css).toContain("@media all and (orientation:portrait)");
    expect(css).toContain("color: red");
  });

  test("generates valid media query for legacy bare and-separated conditions", () => {
    const mediaRule = new MediaRule("breakpoint2", {
      condition: "orientation:portrait and hover:hover",
    });
    const plainRule = new PlaintextRule("  .test { color: blue; }");
    mediaRule.insertRule(plainRule);

    const css = mediaRule.cssText;
    expect(css).toContain("@media (orientation:portrait) and (hover:hover)");
    expect(css).not.toContain("(orientation:portrait and hover:hover)");
    expect(css).toContain("color: blue");
  });

  test("generates valid media query for legacy bare and-separated conditions with mediaType", () => {
    const mediaRule = new MediaRule("breakpoint2b", {
      mediaType: "screen",
      condition: "orientation:portrait and hover:hover",
    });
    mediaRule.insertRule(new PlaintextRule("  .test { color: blue; }"));
    expect(mediaRule.cssText).toContain(
      "@media screen and (orientation:portrait) and (hover:hover)"
    );
  });

  test("generates media query with hover condition", () => {
    const mediaRule = new MediaRule("breakpoint3", {
      condition: "hover:hover",
    });
    const plainRule = new PlaintextRule("  .test { cursor: pointer; }");
    mediaRule.insertRule(plainRule);

    const css = mediaRule.cssText;
    expect(css).toContain("@media all and (hover:hover)");
    expect(css).toContain("cursor: pointer");
  });

  test("generates media query with prefers-color-scheme condition", () => {
    const mediaRule = new MediaRule("breakpoint4", {
      condition: "prefers-color-scheme:dark",
    });
    const plainRule = new PlaintextRule("  .test { background: black; }");
    mediaRule.insertRule(plainRule);

    const css = mediaRule.cssText;
    expect(css).toContain("@media all and (prefers-color-scheme:dark)");
    expect(css).toContain("background: black");
  });

  test("prefers condition over width when both present", () => {
    // Note: In practice, condition and minWidth/maxWidth are mutually exclusive
    // (enforced by schema validation). This test verifies the precedence logic only.
    const mediaRule = new MediaRule("breakpoint5", {
      condition: "orientation:portrait",
      minWidth: 768,
    });
    const plainRule = new PlaintextRule("  .test { color: red; }");
    mediaRule.insertRule(plainRule);

    const css = mediaRule.cssText;
    expect(css).toContain("@media all and (orientation:portrait)");
    expect(css).not.toContain("min-width");
  });

  test("generates media query with minWidth when no condition", () => {
    const mediaRule = new MediaRule("breakpoint6", {
      minWidth: 768,
    });
    const plainRule = new PlaintextRule("  .test { color: red; }");
    mediaRule.insertRule(plainRule);

    const css = mediaRule.cssText;
    expect(css).toContain("@media all and (min-width: 768px)");
    expect(css).not.toContain("orientation");
  });

  test("generates media query with maxWidth when no condition", () => {
    const mediaRule = new MediaRule("breakpoint7", {
      maxWidth: 1024,
    });
    const plainRule = new PlaintextRule("  .test { color: green; }");
    mediaRule.insertRule(plainRule);

    const css = mediaRule.cssText;
    expect(css).toContain("@media all and (max-width: 1024px)");
  });

  test("generates base media query when no condition or width", () => {
    const mediaRule = new MediaRule("breakpoint8", {});
    const plainRule = new PlaintextRule("  .test { color: black; }");
    mediaRule.insertRule(plainRule);

    const css = mediaRule.cssText;
    expect(css).toContain("@media all");
    expect(css).not.toContain("min-width");
    expect(css).not.toContain("max-width");
    expect(css).not.toContain("orientation");
  });
});
