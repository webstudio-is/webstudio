import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { AnimateText } from "./animate-text";
import { StaggerAnimation } from "./stagger-animation";

test("text and stagger helpers consume the public slidingWindow prop", () => {
  for (const element of [
    createElement(AnimateText, { slidingWindow: 2, children: "Text" }),
    createElement(StaggerAnimation, { slidingWindow: 2, children: "Card" }),
  ]) {
    const html = renderToStaticMarkup(element);
    expect(html).not.toContain("slidingwindow");
    expect(html).not.toContain("slidingWindow");
  }
});

test("animation helpers still consume the legacy charWindow prop", () => {
  for (const element of [
    createElement(AnimateText, { charWindow: 2, children: "Text" }),
    createElement(StaggerAnimation, { charWindow: 2, children: "Card" }),
  ]) {
    const html = renderToStaticMarkup(element);
    expect(html).not.toContain("charWindow");
    expect(html).not.toContain("charwindow");
  }
});
