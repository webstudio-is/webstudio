import { parseCssValue } from "@webstudio-is/css-data";
import { Box, StorySection } from "@webstudio-is/design-system";
import { AnimateChildren } from "./animate-children";

const DEBUG = false;

export default {
  title: "View animations",
};

const loremIpsum =
  "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat. Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur. Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.";

export const ViewAnimations = {
  parameters: {
    layout: "fullscreen",
  },

  render() {
    return (
      <StorySection title="View Animations">
        <Box css={{ width: "400px", marginLeft: "auto", marginRight: "auto" }}>
          {[1, 2, 3, 4, 5].map((i) => (
            <div style={{ display: "contents" }} key={i}>
              <p>
                {loremIpsum} {loremIpsum}
              </p>
              <AnimateChildren
                debug={DEBUG}
                action={{
                  type: "view",
                  animations: [
                    {
                      name: "Fade In",
                      timing: {
                        fill: "backwards",
                        rangeStart: [
                          "entry",
                          { type: "unit", value: 20, unit: "%" },
                        ],
                        rangeEnd: [
                          "entry",
                          { type: "unit", value: 120, unit: "%" },
                        ],
                      },
                      keyframes: [
                        {
                          offset: 0,
                          styles: {
                            transform: parseCssValue(
                              "transform",
                              "scale(0.1, 0.1)"
                            ),
                            opacity: parseCssValue("opacity", "0.2"),
                            backgroundColor: parseCssValue(
                              "background-color",
                              "blue"
                            ),
                          },
                        },
                      ],
                    },
                    {
                      name: "Fade Out",
                      timing: {
                        fill: "forwards",
                        rangeStart: [
                          "exit",
                          { type: "unit", value: -20, unit: "%" },
                        ],
                        rangeEnd: [
                          "exit",
                          { type: "unit", value: 80, unit: "%" },
                        ],
                      },
                      keyframes: [
                        {
                          offset: 1,
                          styles: {
                            transform: parseCssValue(
                              "transform",
                              "scale(0.1, 0.1)"
                            ),
                            opacity: parseCssValue("opacity", "0.2"),
                            backgroundColor: parseCssValue(
                              "background-color",
                              "green"
                            ),
                          },
                        },
                      ],
                    },
                  ],
                }}
              >
                <Box
                  css={{
                    width: "400px",
                    height: "400px",
                    backgroundColor: "red",
                    margin: "auto",
                    willChange: "transform, opacity, background-color",
                  }}
                >
                  HELLO WORLD
                </Box>
              </AnimateChildren>
            </div>
          ))}

          <p>
            {loremIpsum} {loremIpsum} {loremIpsum} {loremIpsum} {loremIpsum}
          </p>
        </Box>
      </StorySection>
    );
  },
};
