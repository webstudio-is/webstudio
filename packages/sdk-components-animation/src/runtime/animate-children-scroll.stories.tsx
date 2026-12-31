import { parseCssValue } from "@webstudio-is/css-data";
import { Box, Grid, StorySection, styled } from "@webstudio-is/design-system";
import { AnimateChildren } from "./animate-children";

const DEBUG = false;

const H1 = styled("h1");
const Img = styled("img");

const heroImage = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="3000" height="107">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#2a4a6a"/>
      <stop offset="50%" stop-color="#4a7a9a"/>
      <stop offset="100%" stop-color="#6aaaca"/>
    </linearGradient></defs>
    <rect width="3000" height="107" fill="url(#g)"/>
  </svg>`
)}`;

export default {
  title: "Scroll animations",
};

export const InOut = {
  parameters: {
    layout: "fullscreen",
  },

  render() {
    return (
      <StorySection title="In Out">
        <Box>
          <AnimateChildren
            debug={DEBUG}
            action={{
              type: "scroll",
              animations: [
                {
                  timing: {
                    fill: "backwards",
                    rangeStart: [
                      "start",
                      { type: "unit", value: 0, unit: "%" },
                    ],
                    rangeEnd: [
                      "start",
                      { type: "unit", value: 200, unit: "px" },
                    ],
                  },
                  keyframes: [
                    {
                      offset: 0,
                      styles: {
                        transform: parseCssValue(
                          "transform",
                          "translate(0, -120px)"
                        ),
                        opacity: parseCssValue("opacity", "0.2"),
                      },
                    },
                  ],
                },
                {
                  timing: {
                    fill: "forwards",
                    rangeStart: [
                      "end",
                      { type: "unit", value: 50, unit: "vh" },
                    ],
                    rangeEnd: ["end", { type: "unit", value: 0, unit: "%" }],
                  },
                  keyframes: [
                    {
                      offset: 1,
                      styles: {
                        transform: parseCssValue(
                          "transform",
                          "translate(0, 120px)"
                        ),
                        opacity: parseCssValue("opacity", "0.0"),
                      },
                    },
                  ],
                },
              ],
            }}
          >
            <H1
              css={{
                position: "fixed",
                width: "100%",
                textAlign: "center",
                top: "80px",
                margin: 0,
                padding: 0,
                "&:hover": {
                  color: "red",
                  transform: "scale(1.1)",
                },
              }}
            >
              HELLO WORLD
            </H1>
          </AnimateChildren>
          <Box css={{ height: "200px", backgroundColor: "#eee", p: 4 }}>
            Start scrolling, and when the current box scrolls out, the “HELLO
            WORLD” header will finish animation
          </Box>
          <Box css={{ height: "200vh" }}></Box>
          <Box css={{ height: "200px", backgroundColor: "#eee", p: 4 }}>
            When you see this box, the “HELLO WORLD” header will fly out.
          </Box>
        </Box>{" "}
      </StorySection>
    );
  },
};

export const ClosestProgress = {
  parameters: {
    layout: "fullscreen",
  },

  render() {
    return (
      <StorySection title="Closest Progress">
        <Box css={{ position: "relative" }}>
          <Box css={{ overflowX: "scroll", height: "400px" }}>
            <Box css={{ width: "4000px" }}>
              Scroll right, see progress.
              <br />
              Here, "source: closest" is used because the nearest scrollable
              <a href="https://developer.mozilla.org/en-US/docs/Web/CSS/Containing_block">
                containing block
              </a>{" "}
              ancestor of the progress indicator is document.scrollingElement.
              More details{" "}
              <a href="https://scroll-driven-animations.style/demos/horizontal-carousel/css/">
                here
              </a>
              .
            </Box>
            <AnimateChildren
              debug={DEBUG}
              action={{
                type: "scroll",
                source: "closest",
                axis: "inline",
                animations: [
                  {
                    timing: {
                      fill: "both",
                    },
                    keyframes: [
                      {
                        offset: 0,
                        styles: {
                          transform: parseCssValue("transform", "scale(0, 1)"),
                        },
                      },
                    ],
                  },
                ],
              }}
            >
              <Box
                css={{
                  position: "absolute",
                  width: "100%",
                  height: "10px",
                  top: 0,
                  left: 0,
                  backgroundColor: "red",
                  transformOrigin: "top left",
                }}
              ></Box>
            </AnimateChildren>
          </Box>
        </Box>
      </StorySection>
    );
  },
};

export const Photo = {
  parameters: {
    layout: "fullscreen",
  },

  render() {
    return (
      <StorySection title="Photo">
        <Grid>
          <AnimateChildren
            debug={DEBUG}
            action={{
              type: "scroll",

              animations: [
                {
                  timing: {
                    fill: "backwards",
                    rangeEnd: [
                      "start",
                      { type: "unit", value: 150, unit: "vh" },
                    ],
                  },
                  keyframes: [
                    {
                      offset: 0,
                      styles: {
                        objectPosition: parseCssValue(
                          "object-position",
                          "50% 50%"
                        ),
                        //height: parseCssValue("height", "130vh"),
                        aspectRatio: parseCssValue("aspect-ratio", "0.5"),
                      },
                    },
                  ],
                },
              ],
            }}
          >
            <Img
              css={{
                position: "fixed",
                top: 0,
                maxWidth: "100%",
                width: "100%",
                objectPosition: "50% 100%",
                minHeight: "60px",
                aspectRatio: "28",
                objectFit: "cover",
              }}
              src={heroImage}
            />
          </AnimateChildren>

          <AnimateChildren
            debug={DEBUG}
            action={{
              type: "scroll",

              animations: [
                {
                  timing: {
                    fill: "backwards",
                    rangeEnd: [
                      "start",
                      { type: "unit", value: 130, unit: "vh" },
                    ],
                  },
                  keyframes: [
                    {
                      offset: 0,
                      styles: {
                        transform: {
                          type: "unparsed",
                          value: "translate(0, min(50vw, 50vh)) scale(1.1)",
                        } /*parseCssValue(
                        "transform",
                        "translate(0, min(50vw, 50vh)) scale(1.1)"
                      )*/,
                        opacity: parseCssValue("opacity", "1"),
                      },
                    },
                  ],
                },
              ],
            }}
          >
            <H1
              css={{
                position: "fixed",
                width: "100%",
                textAlign: "center",
                top: "-40px",
                opacity: 0,
                margin: 0,
                padding: 0,
                color: "white",
                zIndex: 1,
              }}
            >
              Hello, little elephants!
            </H1>
          </AnimateChildren>

          <AnimateChildren
            debug={DEBUG}
            action={{
              type: "scroll",

              animations: [
                {
                  timing: {
                    fill: "backwards",
                    rangeStart: [
                      "start",
                      { type: "unit", value: 130, unit: "vh" },
                    ],
                    rangeEnd: [
                      "start",
                      { type: "unit", value: 150, unit: "vh" },
                    ],
                  },
                  keyframes: [
                    {
                      offset: 0,
                      styles: {
                        transform: parseCssValue(
                          "transform",
                          "translate(0, 140px)"
                        ),
                        opacity: parseCssValue("opacity", "0"),
                      },
                    },
                    {
                      offset: 0.00001,
                      styles: {
                        opacity: parseCssValue("opacity", "1"),
                      },
                    },
                  ],
                },
              ],
            }}
          >
            <H1
              css={{
                position: "fixed",
                width: "100%",
                textAlign: "center",
                top: "10px",
                margin: 0,
                padding: 0,
                color: "white",
                zIndex: 1,
              }}
            >
              Bye, little elephants!
            </H1>
          </AnimateChildren>

          <Box css={{ height: "500vh" }}></Box>
        </Grid>
      </StorySection>
    );
  },
};
