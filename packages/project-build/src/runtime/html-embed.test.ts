import { describe, expect, test } from "vitest";
import { validateHtmlEmbedCode } from "./html-embed";
import { inspectHtmlFragment } from "./html-fragment";

describe("validateHtmlEmbedCode", () => {
  test("accepts html that serializes without repairs", () => {
    expect(validateHtmlEmbedCode("<div><span>Label</span></div>")).toBe(
      undefined
    );
  });

  test("accepts self-closing svg elements", () => {
    expect(
      validateHtmlEmbedCode(
        '<svg xmlns="http://www.w3.org/2000/svg"><path /></svg>'
      )
    ).toBeUndefined();
  });

  test.each(["<input />", "<meta />"])(
    "accepts self-closing html void element: %s",
    (value) => {
      expect(validateHtmlEmbedCode(value)).toBeUndefined();
    }
  );

  test("accepts svg syntax that the html serializer normalizes", () => {
    expect(
      validateHtmlEmbedCode(
        '<svg viewBox="0 0 24 24"><linearGradient id="paint"><stop offset="0%" stop-color="#fff" /></linearGradient><path fill="url(#paint)" d="M0 0h24v24H0z" /></svg>'
      )
    ).toBeUndefined();
  });

  test("accepts parser-preserved comments, entities, and template content", () => {
    expect(
      validateHtmlEmbedCode(
        "<!-- note --><template><span>Tom &amp; Jerry</span></template>"
      )
    ).toBeUndefined();
  });

  test("reports html parser errors with autofix output", () => {
    expect(
      validateHtmlEmbedCode('<section></section attribute="value">')
    ).toEqual({
      message: "Entered HTML has a validation error.",
      value: '<section></section attribute="value">',
      expected: "<section></section>",
    });
  });

  test("reports repaired html with autofix output", () => {
    expect(validateHtmlEmbedCode("<div><span></div>")).toEqual({
      message: "Entered HTML has a validation error.",
      value: "<div><span></div>",
      expected: "<div><span></span></div>",
    });
  });

  test("reports html moved outside of a table by the parser", () => {
    const value = "<table><div>moved</div></table>";
    expect(validateHtmlEmbedCode(value)).toEqual({
      message: "Entered HTML has a validation error.",
      value,
      expected: "<div>moved</div><table></table>",
    });
  });

  test("reports invalid select children rewritten by the parser", () => {
    const value = "<select><div>discarded</div></select>";
    expect(validateHtmlEmbedCode(value)).toEqual({
      message: "Entered HTML has a validation error.",
      value,
      expected: "<select>discarded</select>",
    });
  });

  test("reports an unclosed SVG child", () => {
    const value = "<svg><path></svg>";
    expect(validateHtmlEmbedCode(value)).toEqual({
      message: "Entered HTML has a validation error.",
      value,
      expected: "<svg><path></path></svg>",
    });
  });

  test("enforces the html embed size limit", () => {
    expect(validateHtmlEmbedCode("a".repeat(50_000))).toBeUndefined();
    const value = "a".repeat(50_001);
    expect(validateHtmlEmbedCode(value)).toEqual({
      message: "The HTML Embed code exceeds 50000 character limit.",
      value,
      expected: "",
    });
  });

  test("handles SVG template inside HTML template without throwing", () => {
    expect(
      validateHtmlEmbedCode(
        "<template><svg><template></template></svg></template>"
      )
    ).toBeUndefined();
  });

  test("shares fragment parsing while keeping HtmlEmbed strict preservation separate from context-parameterized structural checks", () => {
    const optionalEndTag = "<template><p>First<p>Second</template>";
    const duplicateAttr = '<meta name="a" name="b">';
    const balancedDiv = "<div>Hello</div>";
    const metaPixel = '<noscript><img src="/p" /></noscript>';
    const unclosedSpan = "<template><div><span>unclosed</div></template>";

    // HtmlEmbed remains strict on omitted optional tags and duplicate attributes,
    // while accepting balanced body elements and Meta Pixel noscript markup.
    expect(validateHtmlEmbedCode(optionalEndTag)).toEqual({
      message: "Entered HTML has a validation error.",
      value: optionalEndTag,
      expected: "<template><p>First</p><p>Second</p></template>",
    });
    expect(validateHtmlEmbedCode(duplicateAttr)).toEqual({
      message: "Entered HTML has a validation error.",
      value: duplicateAttr,
      expected: '<meta name="a">',
    });
    expect(validateHtmlEmbedCode(balancedDiv)).toBeUndefined();
    expect(validateHtmlEmbedCode(metaPixel)).toBeUndefined();

    // Shared inspector parameterized by context: balanced body elements never
    // become structural errors in either context; head context only reports
    // disallowedHeadTagNames for warning-only diagnostics.
    expect(inspectHtmlFragment(balancedDiv, { context: "body" })).toMatchObject(
      {
        hasStructuralError: false,
        disallowedHeadTagNames: [],
      }
    );
    expect(
      inspectHtmlFragment(balancedDiv, {
        context: "head",
        scriptingEnabled: false,
      })
    ).toMatchObject({
      hasStructuralError: false,
      disallowedHeadTagNames: ["div"],
    });
    expect(
      inspectHtmlFragment(metaPixel, {
        context: "head",
        scriptingEnabled: false,
      })
    ).toMatchObject({
      hasStructuralError: false,
      disallowedHeadTagNames: [],
    });

    expect(
      inspectHtmlFragment(optionalEndTag, {
        context: "head",
        scriptingEnabled: false,
      }).hasStructuralError
    ).toBe(false);
    expect(
      inspectHtmlFragment(duplicateAttr, {
        context: "head",
        scriptingEnabled: false,
      }).hasStructuralError
    ).toBe(false);
    expect(
      inspectHtmlFragment(unclosedSpan, {
        context: "body",
      }).hasStructuralError
    ).toBe(true);
    expect(
      inspectHtmlFragment(unclosedSpan, {
        context: "head",
        scriptingEnabled: false,
      }).hasStructuralError
    ).toBe(true);

    // Unclosed foreign SVG elements block, while self-closed SVG elements pass.
    const unclosedSvg = "<template><svg><path></svg></template>";
    const selfClosedSvg = "<template><svg><path /></svg></template>";
    expect(
      inspectHtmlFragment(unclosedSvg, { context: "body" }).hasStructuralError
    ).toBe(true);
    expect(
      inspectHtmlFragment(unclosedSvg, {
        context: "head",
        scriptingEnabled: false,
      }).hasStructuralError
    ).toBe(true);
    expect(
      inspectHtmlFragment(selfClosedSvg, {
        context: "head",
        scriptingEnabled: false,
      })
    ).toMatchObject({
      hasStructuralError: false,
      disallowedHeadTagNames: [],
    });

    // Balanced foster-parented markup stays non-blocking for structural head
    // validation (warning-only), while HtmlEmbed still requires preservation.
    const fosterParented = "<table><div>moved</div></table>";
    expect(
      inspectHtmlFragment(fosterParented, {
        context: "head",
        scriptingEnabled: false,
      })
    ).toMatchObject({
      hasStructuralError: false,
      disallowedHeadTagNames: ["div", "table"],
    });
    expect(
      inspectHtmlFragment("<table><div>unclosed</table>", {
        context: "head",
        scriptingEnabled: false,
      }).hasStructuralError
    ).toBe(true);
  });
});
