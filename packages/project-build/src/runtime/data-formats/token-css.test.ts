import { expect, test } from "vitest";
import { breakpoint as breakpointSchema } from "@webstudio-is/sdk";
import { copyDesignToken } from "../token-transfer";
import {
  parseTagStyleTransferData,
  parseTokenTransferData,
  serializeTokenCss,
} from "./token-css";

test("Tag style clipboard data accepts only a supported tag and its CSS selector", () => {
  expect(
    parseTagStyleTransferData(
      '/* @webstudio/tag-style-css/v1 "not-a-tag" */\n.ws-tag-style { color: red; }'
    ).valid
  ).toBe(false);
  expect(
    parseTagStyleTransferData(
      '/* @webstudio/tag-style-css/v1 "button" */\n.ws-token { color: red; }'
    ).valid
  ).toBe(false);
  expect(
    parseTagStyleTransferData(
      '/* @webstudio/tag-style-css/v1 "button" */\n.ws-tag-style p { color: red; }'
    ).valid
  ).toBe(true);
});

test("Tag style clipboard data accepts one nested tag with a state", () => {
  const parsed = parseTagStyleTransferData(
    '/* @webstudio/tag-style-css/v1 "button" */\n.ws-tag-style h2:hover { color: red; }'
  );
  expect(parsed.valid).toBe(true);
  if (parsed.valid) {
    expect(parsed.data.fragment.styles).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ state: " h2:hover", property: "color" }),
      ])
    );
  }
});

test("keeps tag styles separate from root declarations and keyframes in media blocks", () => {
  const pragma = '/* @webstudio/tag-style-css/v1 "button" */';
  const parsed = parseTagStyleTransferData(`${pragma}
@media (min-width: 600px) {
  :root { --duration: 1s; }
  .ws-tag-style { animation-name: pulse; }
  @keyframes pulse { from { opacity: 0; } to { opacity: 1; } }
}`);
  expect(parsed.valid).toBe(true);
  if (parsed.valid) {
    expect(
      parsed.data.fragment.styles.map((s) => [s.property, s.styleSourceId])
    ).toEqual([
      ["--duration", "clipboard-root"],
      ["animationName", "tag-style:button"],
      ["@keyframes pulse", "clipboard-root"],
    ]);
  }
  for (const css of [
    ":root, .ws-tag-style { --duration: 1s; }",
    "@media all { @media (min-width: 600px) { .ws-tag-style { color: red; } } }",
    ".ws-tag-style { @media all { @keyframes pulse { to { opacity: 1; } } } }",
  ]) {
    expect(parseTagStyleTransferData(pragma + css).valid, css).toBe(false);
  }
});

test("reads a CSS token with variables, states, breakpoints, images, and fonts", () => {
  const parsed = parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
@font-face {
  font-family: "Example";
  font-style: normal;
  font-weight: 100 900;
  src: url("https://builder.example.com/cgi/asset/example.woff2") format("woff2");
}
:root { --brand: #e0e0e0; }
.ws-token { color: var(--brand); background-image: url("https://builder.example.com/cgi/image/image.png?format=raw"); font-family: Example; }
.ws-token:hover { color: red; }
@media (max-width: 600px) { .ws-token { color: blue; } }
`);
  expect(parsed.valid).toBe(true);
  if (parsed.valid === false) {
    return;
  }
  expect(parsed.data.sourceOrigin).toBe("https://builder.example.com");
  expect(parsed.data.fragment.styleSources[0]).toMatchObject({
    name: "Button",
  });
  expect(parsed.data.fragment.breakpoints).toEqual(
    expect.arrayContaining([expect.objectContaining({ maxWidth: 600 })])
  );
  expect(parsed.data.fragment.styles).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ state: ":hover", property: "color" }),
      expect.objectContaining({ property: "--brand" }),
    ])
  );
  expect(parsed.data.fragment.assets).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ type: "font", name: "example.woff2" }),
      expect.objectContaining({ type: "image", name: "image.png" }),
    ])
  );
});

test("rejects unsupported token CSS while keeping ordinary CSS pasteable", () => {
  expect(parseTokenTransferData(".button { color: red; }")).toEqual({
    owned: false,
    valid: false,
  });
  expect(
    parseTokenTransferData(
      '/* @webstudio/token-css/v1 "Button" */ .other { color: red; }'
    )
  ).toEqual({
    owned: true,
    valid: false,
  });
});

test("does not claim the removed JSON token format", () => {
  expect(parseTokenTransferData('{"@webstudio/token/v0.1":{}}')).toEqual({
    owned: false,
    valid: false,
  });
});

test("keeps token attribute and descendant states", () => {
  const parsed = parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
.ws-token[disabled] { opacity: .5; }
.ws-token > svg { fill: red; }
`);
  expect(parsed.valid).toBe(true);
  if (parsed.valid === false) {
    return;
  }
  expect(parsed.data.fragment.styles.map((style) => style.state)).toEqual([
    "[disabled]",
    ">svg",
  ]);
});

test("keeps complete functional and compound token states", () => {
  const parsed = parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
.ws-token:nth-child(2) { color: red; }
.ws-token:hover:focus { color: blue; }
`);
  expect(parsed.valid).toBe(true);
  if (parsed.valid) {
    expect(parsed.data.fragment.styles.map((style) => style.state)).toEqual([
      ":nth-child(2)",
      ":hover:focus",
    ]);
  }
});

test("keeps conditional root variables and variable-backed shorthands", () => {
  const parsed = parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
:root { --space: 10px; }
:root:hover { --space: 20px; }
.ws-token { padding: var(--space); }
`);
  expect(parsed.valid).toBe(true);
  if (parsed.valid) {
    expect(parsed.data.fragment.styles).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ property: "--space", state: ":hover" }),
        expect.objectContaining({ property: "paddingTop" }),
        expect.objectContaining({ property: "paddingRight" }),
        expect.objectContaining({ property: "paddingBottom" }),
        expect.objectContaining({ property: "paddingLeft" }),
      ])
    );
  }
});

test("keeps same-rule variable references in token shorthands", () => {
  const parsed = parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
.ws-token { --space: 10px; padding: var(--space); }
@media (max-width: 600px) { .ws-token { --space: 20px; } }
`);
  expect(parsed.valid).toBe(true);
  if (parsed.valid) {
    expect(
      parsed.data.fragment.styles.find(
        (style) => style.property === "paddingTop"
      )?.value
    ).toEqual({ type: "unparsed", value: "var(--space)" });
  }
});

test("keeps variable references in mixed token shorthands", () => {
  const parsed = parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
.ws-token { --width: 2px; outline: var(--width) solid red; }
@media (max-width: 600px) { .ws-token { --width: 4px; } }
`);
  expect(parsed.valid).toBe(true);
  if (parsed.valid) {
    expect(
      parsed.data.fragment.styles.find(
        (style) => style.property === "outlineWidth"
      )?.value
    ).toEqual({ type: "unparsed", value: "var(--width)" });
  }
});

test("keeps fallback variables in mixed token shorthands", () => {
  const parsed = parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
.ws-token { outline: var(--width, 2px) solid red; }
`);
  expect(parsed.valid).toBe(true);
  if (parsed.valid) {
    expect(
      parsed.data.fragment.styles.find(
        (style) => style.property === "outlineWidth"
      )?.value
    ).toEqual({ type: "unparsed", value: "var(--width, 2px)" });
  }
});

test("keeps token styles at non-pixel width breakpoints", () => {
  const parsed = parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
@media (min-width: 40em) { .ws-token { color: red; } }
`);
  expect(parsed.valid).toBe(true);
  if (parsed.valid) {
    expect(parsed.data.fragment.breakpoints).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ condition: "min-width:40em" }),
      ])
    );
    expect(parsed.data.fragment.styles).toEqual(
      expect.arrayContaining([expect.objectContaining({ property: "color" })])
    );
  }
});

test("keeps referenced keyframes across token-supported media conditions while rejecting unsupported media", () => {
  for (const { query, expectedCondition, expectedMedia } of [
    {
      query: "(min-width: 40em)",
      expectedCondition: "min-width:40em",
      expectedMedia: "@media all and (min-width:40em)",
    },
    {
      query: "(min-width: 40em) and (prefers-reduced-motion: reduce)",
      expectedCondition: "(min-width:40em) and (prefers-reduced-motion:reduce)",
      expectedMedia:
        "@media (min-width:40em) and (prefers-reduced-motion:reduce)",
    },
    {
      query: "(min-width: 600px) and (orientation: landscape)",
      expectedCondition: "(min-width:600px) and (orientation:landscape)",
      expectedMedia: "@media (min-width:600px) and (orientation:landscape)",
    },
    {
      query: "not (prefers-reduced-motion: reduce)",
      expectedCondition: "not (prefers-reduced-motion:reduce)",
      expectedMedia: "@media not (prefers-reduced-motion:reduce)",
    },
    {
      query: "(width >= 40em)",
      expectedCondition: "width>=40em",
      expectedMedia: "@media all and (width>=40em)",
    },
    {
      query: "(width >= 40em) and (prefers-reduced-motion: reduce)",
      expectedCondition: "(width>=40em) and (prefers-reduced-motion:reduce)",
      expectedMedia: "@media (width>=40em) and (prefers-reduced-motion:reduce)",
    },
    {
      query: "(min-width: 600px) or (max-width: 400px)",
      expectedCondition: "(min-width:600px) or (max-width:400px)",
      expectedMedia: "@media (min-width:600px) or (max-width:400px)",
    },
    {
      query: "(min-width: 600px), (orientation: landscape)",
      expectedCondition: "(min-width:600px),(orientation:landscape)",
      expectedMedia: "@media (min-width:600px),(orientation:landscape)",
    },
  ]) {
    const parsed =
      parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
@media ${query} {
  .ws-token { animation-name: pulse; }
  @keyframes pulse { from { opacity: 0; } to { opacity: 1; } }
}
`);
    expect(parsed.valid, query).toBe(true);
    if (parsed.valid) {
      const breakpoint = parsed.data.fragment.breakpoints.find(
        (item) => item.condition === expectedCondition
      );
      expect(breakpoint, query).toBeDefined();
      expect(parsed.data.fragment.styles, query).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            breakpointId: breakpoint?.id,
            property: "animationName",
          }),
          expect.objectContaining({
            breakpointId: breakpoint?.id,
            property: "@keyframes pulse",
          }),
        ])
      );
      const reserialized = serializeTokenCss(parsed.data);
      expect(reserialized, query).toContain(expectedMedia);
      expect(reserialized, query).toContain("@keyframes pulse");
      expect(parseTokenTransferData(reserialized).valid, query).toBe(true);
    }
  }

  for (const unsupported of [
    `/* @webstudio/token-css/v1 "Button" */
@media print {
  .ws-token { animation-name: pulse; }
  @keyframes pulse { from { opacity: 0; } to { opacity: 1; } }
}`,
    `/* @webstudio/token-css/v1 "Button" */
@media not screen and (min-width: 600px) {
  .ws-token { animation-name: pulse; }
  @keyframes pulse { from { opacity: 0; } to { opacity: 1; } }
}`,
  ]) {
    expect(parseTokenTransferData(unsupported), unsupported).toEqual({
      owned: true,
      valid: false,
    });
  }
});

test("keeps range-syntax custom media conditions", () => {
  const parsed = parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
@media (width >= 600px) { .ws-token { color: red; } }
`);
  expect(parsed.valid).toBe(true);
  if (parsed.valid) {
    expect(parsed.data.fragment.breakpoints[1].condition).toContain("width");
    expect(parsed.data.fragment.styles).toEqual(
      expect.arrayContaining([expect.objectContaining({ property: "color" })])
    );
    expect(serializeTokenCss(parsed.data)).toContain(
      "@media all and (width>=600px)"
    );
  }
});

test("keeps combined width and custom media conditions", () => {
  const parsed = parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
@media (min-width: 600px) and (orientation: landscape) {
  .ws-token { color: red; }
}
`);
  expect(parsed.valid).toBe(true);
  if (parsed.valid) {
    expect(parsed.data.fragment.breakpoints).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          condition: "(min-width:600px) and (orientation:landscape)",
        }),
      ])
    );
    expect(parsed.data.fragment.breakpoints[1]).not.toHaveProperty("minWidth");
    expect(serializeTokenCss(parsed.data)).toContain(
      "@media (min-width:600px) and (orientation:landscape)"
    );
  }
});

test("keeps combined custom media conditions", () => {
  const parsed = parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
@media (orientation: landscape) and (hover: hover) {
  .ws-token { color: red; }
}
`);
  expect(parsed.valid).toBe(true);
  if (parsed.valid) {
    expect(parsed.data.fragment.breakpoints[1].condition).toBe(
      "(orientation:landscape) and (hover:hover)"
    );
    expect(serializeTokenCss(parsed.data)).toContain(
      "@media (orientation:landscape) and (hover:hover)"
    );
  }
});

test.each(["prefers-reduced-motion: reduce", "min-width: 600px"])(
  "keeps negated media condition %s",
  (feature) => {
    const parsed =
      parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
@media not (${feature}) {
  .ws-token { color: red; }
}
`);
    expect(parsed.valid).toBe(true);
    if (parsed.valid) {
      const condition = `not (${feature.replace(": ", ":")})`;
      expect(parsed.data.fragment.breakpoints[1].condition).toBe(condition);
      expect(serializeTokenCss(parsed.data)).toContain(`@media ${condition}`);
    }
  }
);

test("keeps boolean operators between width conditions", () => {
  const parsed = parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
@media (min-width: 600px) or (max-width: 400px) {
  .ws-token { color: red; }
}
`);
  expect(parsed.valid).toBe(true);
  if (parsed.valid) {
    expect(parsed.data.fragment.breakpoints[1].condition).toBe(
      "(min-width:600px) or (max-width:400px)"
    );
    expect(serializeTokenCss(parsed.data)).toContain(
      "@media (min-width:600px) or (max-width:400px)"
    );
  }
});

test("allows token shorthands to reference ancestor variables", () => {
  const parsed = parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
.ws-token { padding: var(--space); }
`);
  expect(parsed.valid).toBe(true);
  if (parsed.valid) {
    expect(
      parsed.data.fragment.styles.filter((style) =>
        style.property.startsWith("padding")
      )
    ).toHaveLength(4);
    expect(parsed.data.fragment.styles[0].value).toEqual({
      type: "unparsed",
      value: "var(--space)",
    });
  }
});

test("keeps pseudo-class positions before descendant selectors", () => {
  const parsed = parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
.ws-token:hover > svg { fill: red; }
`);
  expect(parsed.valid).toBe(true);
  if (parsed.valid) {
    expect(parsed.data.fragment.styles[0].state).toBe(":hover>svg");
  }
});

test("absolutizes relative image URLs when copying a pasted token", () => {
  const first = parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
:root { --hero: url(/cgi/image/target.svg?format=raw); }
.ws-token { background-image: var(--hero); }
`);
  expect(first.valid).toBe(true);
  if (first.valid === false) {
    return;
  }
  const copiedAgain = serializeTokenCss({
    ...first.data,
    sourceOrigin: "https://target.example.com",
  });
  const parsedAgain = parseTokenTransferData(copiedAgain);
  expect(parsedAgain.valid).toBe(true);
  if (parsedAgain.valid) {
    expect(parsedAgain.data.sourceOrigin).toBe("https://target.example.com");
    expect(parsedAgain.data.fragment.assets).toEqual([
      expect.objectContaining({ name: "target.svg", type: "image" }),
    ]);
  }
});

test("imports image URLs inside custom properties", () => {
  const parsed = parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
:root { --hero: url("https://builder.example.com/cgi/image/hero.svg?format=raw"); }
.ws-token { background-image: var(--hero); }
`);
  expect(parsed.valid).toBe(true);
  if (parsed.valid) {
    expect(parsed.data.fragment.assets).toEqual([
      expect.objectContaining({ name: "hero.svg", type: "image" }),
    ]);
  }
});

test("discovers image assets inside variable fallbacks", () => {
  const parsed = parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
:root { --hero: var(--missing, url("https://builder.example.com/cgi/image/hero.svg?format=raw")); }
.ws-token { background-image: var(--hero); }
`);
  expect(parsed.valid).toBe(true);
  if (parsed.valid) {
    expect(parsed.data.fragment.assets).toEqual([
      expect.objectContaining({ name: "hero.svg", type: "image" }),
    ]);
  }
});

test("accepts nested parenthesized media conditions in token CSS transfer", () => {
  for (const { query, expectedCondition } of [
    {
      query: "((min-width: 600px) or (max-width: 400px))",
      expectedCondition: "((min-width:600px) or (max-width:400px))",
    },
    {
      query: "(not (prefers-reduced-motion: reduce))",
      expectedCondition: "(not (prefers-reduced-motion:reduce))",
    },
    {
      query:
        "((min-width: 600px) and (orientation: landscape)) or (hover: hover)",
      expectedCondition:
        "((min-width:600px) and (orientation:landscape)) or (hover:hover)",
    },
  ]) {
    const parsed =
      parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
@media ${query} {
  .ws-token { color: red; }
}
`);
    expect(parsed.valid, query).toBe(true);
    if (parsed.valid) {
      expect(parsed.data.fragment.breakpoints, query).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ condition: expectedCondition }),
        ])
      );
      expect(parsed.data.fragment.styles, query).toEqual(
        expect.arrayContaining([expect.objectContaining({ property: "color" })])
      );
      const reserialized = serializeTokenCss(parsed.data);
      expect(parseTokenTransferData(reserialized).valid, query).toBe(true);
    }
  }
});

test("rejects unsupported @media rules consistently without dropping declarations or stripping screen qualifiers", () => {
  for (const unsupported of [
    `/* @webstudio/token-css/v1 "Button" */
@media print { .ws-token { color: red; } }`,
    `/* @webstudio/token-css/v1 "Button" */
@media print and (min-width: 600px) { .ws-token { color: red; } }`,
    `/* @webstudio/token-css/v1 "Button" */
@media print, (min-width: 600px) { .ws-token { color: red; } }`,
    `/* @webstudio/token-css/v1 "Button" */
@media screen { .ws-token { color: red; } }`,
    `/* @webstudio/token-css/v1 "Button" */
@media screen and (min-width: 600px) { .ws-token { color: red; } }`,
    `/* @webstudio/token-css/v1 "Button" */
@media only screen and (min-width: 600px) { .ws-token { color: red; } }`,
    `/* @webstudio/token-css/v1 "Button" */
@media only all and (min-width: 600px) { .ws-token { color: red; } }`,
    `/* @webstudio/token-css/v1 "Button" */
@media not all and (min-width: 600px) { .ws-token { color: red; } }`,
    `/* @webstudio/token-css/v1 "Button" */
@media all, (min-width: 600px) { .ws-token { color: red; } }`,
    `/* @webstudio/token-css/v1 "Button" */
@media { .ws-token { color: red; } }`,
    `/* @webstudio/token-css/v1 "Button" */
@media (width >> 600px) { .ws-token { color: red; } }`,
    `/* @webstudio/token-css/v1 "Button" */
@media (min-width: 600px) and (max-width: 800px) or (hover: hover) { .ws-token { color: red; } }`,
    `/* @webstudio/token-css/v1 "Button" */
@media all and (min-width: 600px) or (max-width: 400px) { .ws-token { color: red; } }`,
    `/* @webstudio/token-css/v1 "Button" */
@media not (prefers-reduced-motion: reduce) and (hover: hover) { .ws-token { color: red; } }`,
    `/* @webstudio/token-css/v1 "Button" */
@media (min-width: 600px), { .ws-token { color: red; } }`,
  ]) {
    expect(parseTokenTransferData(unsupported), unsupported).toEqual({
      owned: true,
      valid: false,
    });
  }

  const baseAll = parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
@media all { .ws-token { color: red; } }
`);
  expect(baseAll.valid).toBe(true);
  if (baseAll.valid) {
    expect(baseAll.data.fragment.breakpoints).toHaveLength(1);
    expect(baseAll.data.fragment.styles).toEqual([
      expect.objectContaining({ property: "color" }),
    ]);
  }

  const qualifiedAll =
    parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
@media ALL and (MIN-WIDTH: 600PX) { .ws-token { color: red; } }
`);
  expect(qualifiedAll.valid).toBe(true);
  if (qualifiedAll.valid) {
    expect(qualifiedAll.data.fragment.breakpoints).toEqual(
      expect.arrayContaining([expect.objectContaining({ minWidth: 600 })])
    );
  }
});

test("validates nested CSS inside token selectors while preserving supported nested @media", () => {
  const nestedTokenMedia =
    parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
.ws-token {
  ; color: red;;
  @media (max-width: 600px) {
    color: blue;
  }
}
`);
  expect(nestedTokenMedia.valid).toBe(true);
  if (nestedTokenMedia.valid) {
    expect(nestedTokenMedia.data.fragment.breakpoints).toEqual(
      expect.arrayContaining([expect.objectContaining({ maxWidth: 600 })])
    );
    expect(nestedTokenMedia.data.fragment.styles).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          breakpointId: "clipboard-base",
          property: "color",
          value: { type: "keyword", value: "red" },
        }),
        expect.objectContaining({
          breakpointId: "(max-width:600px)",
          property: "color",
          value: { type: "keyword", value: "blue" },
        }),
      ])
    );
    const reserialized = serializeTokenCss(nestedTokenMedia.data);
    expect(parseTokenTransferData(reserialized).valid).toBe(true);
  }

  for (const nestedCombined of [
    `/* @webstudio/token-css/v1 "Button" */
@media (min-width: 600px) {
  .ws-token {
    @media (max-width: 800px) {
      color: red;
    }
  }
}`,
    `/* @webstudio/token-css/v1 "Button" */
.ws-token {
  @media (min-width: 600px) {
    @media (max-width: 800px) {
      color: red;
    }
  }
}`,
  ]) {
    const parsed = parseTokenTransferData(nestedCombined);
    expect(parsed.valid, nestedCombined).toBe(true);
    if (parsed.valid) {
      expect(parsed.data.fragment.breakpoints, nestedCombined).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ minWidth: 600, maxWidth: 800 }),
        ])
      );
      expect(parsed.data.fragment.styles, nestedCombined).toEqual([
        expect.objectContaining({
          breakpointId: "(min-width:600px) and (max-width:800px)",
          property: "color",
          value: { type: "keyword", value: "red" },
        }),
      ]);
      const reserialized = serializeTokenCss(parsed.data);
      expect(parseTokenTransferData(reserialized).valid, nestedCombined).toBe(
        true
      );
    }
  }

  const nestedOuterWithAll =
    parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
@media (min-width: 600px) { .ws-token { @media all { color: red; } } }
`);
  expect(nestedOuterWithAll.valid).toBe(true);
  if (nestedOuterWithAll.valid) {
    expect(nestedOuterWithAll.data.fragment.breakpoints).toEqual(
      expect.arrayContaining([expect.objectContaining({ minWidth: 600 })])
    );
  }

  const nestedRootMedia =
    parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
:root {
  --space: 10px;
  @media (max-width: 600px) {
    --space: 20px;
  }
}
.ws-token { padding: var(--space); }
`);
  expect(nestedRootMedia.valid).toBe(true);
  if (nestedRootMedia.valid) {
    expect(nestedRootMedia.data.fragment.breakpoints).toEqual(
      expect.arrayContaining([expect.objectContaining({ maxWidth: 600 })])
    );
    expect(nestedRootMedia.data.fragment.styles).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          breakpointId: "(max-width:600px)",
          property: "--space",
        }),
      ])
    );
  }

  const nestedAll =
    parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
.ws-token { @media all { color: red; } }
`);
  expect(nestedAll.valid).toBe(true);

  for (const unsupported of [
    `/* @webstudio/token-css/v1 "Button" */
@media (min-width: 600px) { @media (max-width: 800px) { .ws-token { color: red; } } }`,
    `/* @webstudio/token-css/v1 "Button" */
.ws-token { @media screen { color: red; } }`,
    `/* @webstudio/token-css/v1 "Button" */
.ws-token { @media print { color: red; } }`,
    `/* @webstudio/token-css/v1 "Button" */
@media (max-width: 600px) { .ws-token { color: blue; } }
.ws-token { @media screen and (max-width: 600px) { background-color: red; } }`,
    `/* @webstudio/token-css/v1 "Button" */
@media (min-width: 600px) { .ws-token { @media (orientation: landscape), (hover: hover) { color: red; } } }`,
    `/* @webstudio/token-css/v1 "Button" */
@media (min-width: 600px) { .ws-token { @media (max-width: 400px) or (hover: hover) { color: red; } } }`,
    `/* @webstudio/token-css/v1 "Button" */
@media (min-width: 600px) { .ws-token { @media not (hover: hover) { color: red; } } }`,
    `/* @webstudio/token-css/v1 "Button" */
.ws-token { @supports (display: grid) { color: red; } }`,
    `/* @webstudio/token-css/v1 "Button" */
.ws-token { @container (min-width: 400px) { color: red; } }`,
    `/* @webstudio/token-css/v1 "Button" */
.ws-token { @layer base { color: red; } }`,
    `/* @webstudio/token-css/v1 "Button" */
.ws-token { @keyframes spin { from { opacity: 0; } to { opacity: 1; } } }`,
    `/* @webstudio/token-css/v1 "Button" */
.ws-token { &:hover { color: red; } }`,
    `/* @webstudio/token-css/v1 "Button" */
.ws-token { .nested { color: red; } }`,
    `/* @webstudio/token-css/v1 "Button" */
.ws-token { > svg { fill: red; } }`,
  ]) {
    expect(parseTokenTransferData(unsupported), unsupported).toEqual({
      owned: true,
      valid: false,
    });
  }
});

test("merges case-variant @media blocks into a single canonical breakpoint for styles and keyframes", () => {
  const parsed = parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
@media (PREFERS-REDUCED-MOTION: REDUCE) {
  .ws-token { color: red; animation-name: pulse; }
}
@media (prefers-reduced-motion: reduce) {
  .ws-token { color: blue; }
  @keyframes pulse { from { opacity: 0; } to { opacity: 1; } }
}
@media (MIN-WIDTH: 40EM) { .ws-token { opacity: 0.5; } }
@media (min-width: 40em) { .ws-token { opacity: 1; } }
@media (WIDTH >= 40EM) { .ws-token { display: block; } }
@media (width >= 40em) { .ws-token { display: flex; } }
`);
  expect(parsed.valid).toBe(true);
  if (parsed.valid) {
    expect(parsed.data.fragment.breakpoints).toEqual([
      { id: "clipboard-base", label: "Base" },
      {
        id: "(prefers-reduced-motion:reduce)",
        label: "(prefers-reduced-motion:reduce)",
        condition: "prefers-reduced-motion:reduce",
      },
      {
        id: "(min-width:40em)",
        label: "(min-width:40em)",
        condition: "min-width:40em",
      },
      {
        id: "(width>=40em)",
        label: "(width>=40em)",
        condition: "width>=40em",
      },
    ]);
    const colorStyles = parsed.data.fragment.styles.filter(
      (style) => style.property === "color"
    );
    expect(colorStyles).toEqual([
      expect.objectContaining({
        breakpointId: "(prefers-reduced-motion:reduce)",
        value: { type: "keyword", value: "blue" },
      }),
    ]);
    expect(parsed.data.fragment.styles).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          breakpointId: "(prefers-reduced-motion:reduce)",
          property: "animationName",
        }),
        expect.objectContaining({
          breakpointId: "(prefers-reduced-motion:reduce)",
          property: "@keyframes pulse",
        }),
      ])
    );
  }
});

test("preserves condition for invalid or non-finite width ranges so breakpoints stay schema-valid", () => {
  for (const { query, expectedCondition } of [
    {
      query: "(min-width: 800px) and (max-width: 600px)",
      expectedCondition: "(min-width:800px) and (max-width:600px)",
    },
    {
      query: "(min-width: 600px) and (max-width: 600px)",
      expectedCondition: "(min-width:600px) and (max-width:600px)",
    },
    {
      query: "(min-width: 1e999px)",
      expectedCondition: "min-width:1e999px",
    },
  ]) {
    const parsed =
      parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
@media ${query} { .ws-token { color: red; } }
`);
    expect(parsed.valid, query).toBe(true);
    if (parsed.valid) {
      const bp = parsed.data.fragment.breakpoints[1];
      expect(bp, query).toMatchObject({ condition: expectedCondition });
      expect(bp, query).not.toHaveProperty("minWidth");
      expect(bp, query).not.toHaveProperty("maxWidth");
      expect(breakpointSchema.safeParse(bp).success, query).toBe(true);
      const reserialized = serializeTokenCss(parsed.data);
      const reparsed = parseTokenTransferData(reserialized);
      expect(reparsed.valid, query).toBe(true);
      if (reparsed.valid) {
        expect(reparsed.data.fragment.breakpoints[1], query).toMatchObject({
          condition: expectedCondition,
        });
      }
    }
  }
});

test("preserves parentheses for boolean media features colliding with standard media types across roundtrips", () => {
  for (const mediaType of ["all", "screen", "print", "speech"]) {
    const parsed =
      parseTokenTransferData(`/* @webstudio/token-css/v1 "Button" */
@media (${mediaType}) { .ws-token { color: red; } }
`);
    expect(parsed.valid, mediaType).toBe(true);
    if (parsed.valid) {
      expect(parsed.data.fragment.breakpoints, mediaType).toEqual([
        { id: "clipboard-base", label: "Base" },
        {
          id: `(${mediaType})`,
          label: `(${mediaType})`,
          condition: `(${mediaType})`,
        },
      ]);
      const reserialized = serializeTokenCss(parsed.data);
      expect(reserialized, mediaType).toContain(`@media (${mediaType})`);
      const reparsed = parseTokenTransferData(reserialized);
      expect(reparsed.valid, mediaType).toBe(true);
      if (reparsed.valid) {
        expect(reparsed.data.fragment.breakpoints, mediaType).toEqual([
          { id: "clipboard-base", label: "Base" },
          {
            id: `(${mediaType})`,
            label: `(${mediaType})`,
            condition: `(${mediaType})`,
          },
        ]);
      }
    }
  }
});

test("escapes token names that contain a CSS comment terminator", () => {
  const copied = copyDesignToken(
    {
      assets: new Map(),
      breakpoints: new Map(),
      styleSources: new Map([
        ["token", { type: "token", id: "token", name: "End */ marker" }],
      ]),
      styleSourceSelections: new Map(),
      styles: new Map(),
    },
    { tokenId: "token" }
  );
  const parsed = parseTokenTransferData(copied.data);
  expect(parsed.valid).toBe(true);
  if (parsed.valid) {
    expect(parsed.data.fragment.styleSources[0]).toMatchObject({
      name: "End */ marker",
    });
  }
});
