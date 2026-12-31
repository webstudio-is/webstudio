import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { ReactSdkContext } from "@webstudio-is/react-sdk/runtime";
import { AnimateChildren } from "./animate-children";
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

test("Animation Group renders responsive global keyframes and a no-script reset before hydration", () => {
  const html = renderToStaticMarkup(
    createElement(
      ReactSdkContext.Provider,
      {
        value: {
          imageLoader: ({ src }) => src,
          assetBaseUrl: "/",
          resources: {},
          onError: () => {},
          breakpoints: [{ id: "desktop", minWidth: 1280 }],
          keyframes: {
            fade: [
              [
                "desktop",
                [
                  {
                    offset: 0,
                    styles: {
                      opacity: { type: "unit", unit: "number", value: 0.25 },
                    },
                  },
                ],
              ],
            ],
          },
        },
      },
      createElement(AnimateChildren, {
        action: {
          type: "view",
          animations: [
            {
              keyframeName: "fade",
              keyframes: [],
              timing: { fill: "backwards" },
            },
          ],
        },
      })
    )
  );
  expect(html).toContain("@media (min-width: 1280px)");
  expect(html).toContain("opacity:0.25");
  expect(html).toContain("<noscript><style>");
  expect(html).toContain("animation: none;");
});
