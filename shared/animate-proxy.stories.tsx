import { parseCssValue } from "@webstudio-is/css-data";
import { __testing__ } from "../animate-text";
import { AnimateChildren } from "../animate-children";
import { AnimateProxy } from "./animate-proxy";
import { TextAnimationProgress } from "./text-animation-progress";
import { Box, StorySection } from "@webstudio-is/design-system";

const DEBUG = false;

export default {
  title: "Animate proxy",
};

const loremIpsum =
  "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat. Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur. Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.";

export const InOut = {
  parameters: {
    layout: "fullscreen",
  },

  render() {
    const children = (
      <div>
        <h1>Animated Heading</h1>
        <p>
          This is text with <strong>bold</strong> and <em>emphasized</em>{" "}
          content, even a <a href="#">link</a> inside.
        </p>
        <p>
          Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do
          eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad
          minim veniam, quis nostrud exercitation ullamco laboris nisi ut
        </p>
        <p>
          Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do
          eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad
          minim veniam, quis nostrud exercitation ullamco laboris nisi ut
        </p>
      </div>
    );

    return (
      <StorySection title="In Out">
        <Box css={{ width: "400px", marginLeft: "auto", marginRight: "auto" }}>
          <p style={{ opacity: 0.5 }}>
            {loremIpsum} {loremIpsum} {loremIpsum}
          </p>
          <p style={{ opacity: 0.5 }}>
            {loremIpsum} {loremIpsum} {loremIpsum}
          </p>

          <AnimateChildren
            debug={DEBUG}
            action={{
              type: "view",
              animations: [
                {
                  name: "Fade In",
                  timing: {
                    fill: "both",
                    rangeStart: [
                      "contain",
                      { type: "unit", value: 0, unit: "%" },
                    ],
                    rangeEnd: [
                      "contain",
                      { type: "unit", value: 100, unit: "%" },
                    ],
                  },
                  keyframes: [
                    {
                      offset: 0,
                      styles: {
                        opacity: parseCssValue("opacity", "0"),
                        scale: parseCssValue("scale", "5 5"),
                      },
                    },
                  ],
                },
              ],
            }}
          >
            {DEBUG ? (
              children
            ) : (
              <AnimateProxy>
                {($progress, _, getStylesAt) => (
                  <TextAnimationProgress
                    $progress={$progress}
                    splitBy={__testing__.split.char}
                    getStylesAt={getStylesAt}
                    slidingWindow={100}
                    easing="easeInQuart"
                  >
                    {children}
                  </TextAnimationProgress>
                )}
              </AnimateProxy>
            )}
          </AnimateChildren>

          <p style={{ opacity: 0.5 }}>{loremIpsum}</p>

          <AnimateChildren
            debug={DEBUG}
            action={{
              type: "view",
              animations: [
                {
                  name: "Fade In",
                  timing: {
                    fill: "both",
                    rangeStart: [
                      "contain",
                      { type: "unit", value: 0, unit: "%" },
                    ],
                    rangeEnd: [
                      "contain",
                      { type: "unit", value: 100, unit: "%" },
                    ],
                  },
                  keyframes: [
                    {
                      offset: 1,
                      styles: {
                        opacity: parseCssValue("opacity", "0"),
                        scale: parseCssValue("scale", "5 5"),
                      },
                    },
                  ],
                },
              ],
            }}
          >
            {DEBUG ? (
              children
            ) : (
              <AnimateProxy>
                {($progress, _, getStylesAt) => (
                  <TextAnimationProgress
                    $progress={$progress}
                    splitBy={__testing__.split.char}
                    getStylesAt={getStylesAt}
                    slidingWindow={50}
                    easing="easeInQuart"
                  >
                    {children}
                  </TextAnimationProgress>
                )}
              </AnimateProxy>
            )}
          </AnimateChildren>

          <p style={{ opacity: 0.5 }}>
            {loremIpsum} {loremIpsum} {loremIpsum} {loremIpsum} {loremIpsum}
          </p>
        </Box>
      </StorySection>
    );
  },
};

export const MinDebug = {
  parameters: {
    layout: "fullscreen",
  },

  render() {
    const children = (
      <div>
        <h1>ABCDEF</h1>
      </div>
    );

    return (
      <StorySection title="Min Debug">
        <Box css={{ width: "400px", marginLeft: "auto", marginRight: "auto" }}>
          <p style={{ opacity: 0.5 }}>
            {loremIpsum} {loremIpsum} {loremIpsum}
          </p>
          <p style={{ opacity: 0.5 }}>{loremIpsum}</p>

          <AnimateChildren
            debug={false}
            action={{
              type: "view",
              animations: [
                {
                  name: "Fade In",
                  timing: {
                    easing: "linear",
                    fill: "backwards",
                    rangeStart: [
                      "contain",
                      { type: "unit", value: 0, unit: "%" },
                    ],
                    rangeEnd: [
                      "contain",
                      { type: "unit", value: 50, unit: "%" },
                    ],
                  },
                  keyframes: [
                    {
                      offset: 0,
                      styles: {
                        opacity: parseCssValue("opacity", "0"),
                        translate: {
                          type: "unparsed",
                          value: "-100px 0px",
                        },
                      },
                    },
                  ],
                },
              ],
            }}
          >
            <h1>HI</h1>
            <AnimateProxy>
              {($progress, _, getStylesAt) => (
                <TextAnimationProgress
                  splitBy={__testing__.split.char}
                  $progress={$progress}
                  getStylesAt={getStylesAt}
                  slidingWindow={5}
                  easing="linear"
                >
                  {children}
                </TextAnimationProgress>
              )}
            </AnimateProxy>
          </AnimateChildren>
          <p style={{ opacity: 0.5 }}>
            {loremIpsum} {loremIpsum} {loremIpsum}
          </p>
          <p style={{ opacity: 0.5 }}>
            {loremIpsum} {loremIpsum} {loremIpsum}
          </p>
          <p style={{ opacity: 0.5 }}>
            {loremIpsum} {loremIpsum} {loremIpsum}
          </p>
          <p style={{ opacity: 0.5 }}>
            {loremIpsum} {loremIpsum} {loremIpsum}
          </p>
        </Box>
      </StorySection>
    );
  },
};
