import { describe, expect, test } from "vitest";
import { validateHtmlEmbedCode } from "./html-embed";
import { inspectHtmlFragment } from "./html-fragment";
import { getHtmlCodeDiagnostics } from "./html-code-validation";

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

  test("treats recoverable non-structural html parser quirks as warnings with safe autofix", () => {
    const value = '<section></section attribute="value">';
    expect(validateHtmlEmbedCode(value)).toBeUndefined();
    expect(getHtmlCodeDiagnostics(value, { context: "body" })).toEqual([
      {
        finding: {
          ruleId: "project-custom-code",
          severity: "warning",
          message: "Entered HTML has a validation error.",
          location: {},
        },
        from: expect.any(Number),
        to: expect.any(Number),
        autoFix: "<section></section>",
      },
    ]);
  });

  test("reports unclosed nested html tags with autofix output", () => {
    expect(validateHtmlEmbedCode("<div><span></div>")).toEqual({
      message: "Entered HTML has a validation error.",
      value: "<div><span></div>",
      expected: "<div><span></span></div>",
    });
  });

  test.each([
    ["<div></script></div>", 5, 14, "<div></div>"],
    ["<pre>\n<div></script></div></pre>", 11, 20, "<pre><div></div></pre>"],
    [
      "<svg><g></script><path /></g></svg>",
      8,
      17,
      "<svg><g><path></path></g></svg>",
    ],
  ])(
    "blocks nested discarded closing tag in %s with precise source range",
    (value, from, to, expected) => {
      expect(validateHtmlEmbedCode(value)).toEqual({
        message: "Entered HTML has a validation error.",
        value,
        expected,
      });
      for (const context of ["body", "head"] as const) {
        expect(getHtmlCodeDiagnostics(value, { context })).toEqual([
          {
            finding: {
              ruleId: "project-custom-code",
              severity: "error",
              message: "Entered HTML has a validation error.",
              location: {},
            },
            from,
            to,
            autoFix: expected,
          },
        ]);
      }
    }
  );

  test.each([
    "<table><tr><td>ok</td></tr></table>",
    "<pre>\n  indented</pre>",
    "<pre>&#10;indented</pre>",
    "<textarea>\nhello</textarea>",
    "<textarea>&#10;hello</textarea>",
    "<textarea>\n</textarea>",
    "<svg><g><path /></g></svg>",
  ])("accepts valid nested HTML edge case: %s", (value) => {
    expect(validateHtmlEmbedCode(value)).toBeUndefined();
    expect(
      getHtmlCodeDiagnostics(value, { context: "body" }).filter(
        ({ finding }) => finding.severity === "error"
      )
    ).toEqual([]);
  });

  test.each([
    ["<a", "<a></a>"],
    ["<div><a", "<div><a></a></div>"],
    ["<input", "<input>"],
  ])(
    "offers a parser-checked fix for incomplete start tag %s",
    (value, expected) => {
      expect(validateHtmlEmbedCode(value)).toEqual({
        message: "Entered HTML has a validation error.",
        value,
        expected,
      });
      for (const context of ["body", "head"] as const) {
        expect(getHtmlCodeDiagnostics(value, { context })[0]?.autoFix).toBe(
          expected
        );
      }
    }
  );

  test.each([
    { name: "missing attribute value", value: "<a href=" },
    { name: "unclosed attribute value", value: '<a href="/destination' },
    { name: "nested incomplete attribute", value: "<div><a href=" },
    { name: "unmatched closing tag", value: "</a" },
    {
      name: "replacement would exceed the limit",
      value: `${"x".repeat(49_998)}<a`,
    },
  ])("does not offer autofix when $name", ({ value }) => {
    expect(validateHtmlEmbedCode(value)?.expected).toBeUndefined();
    for (const context of ["body", "head"] as const) {
      expect(getHtmlCodeDiagnostics(value, { context })[0]?.autoFix).toBe(
        undefined
      );
    }
  });

  test("allows balanced foster-parented html while blocking unclosed foster-parented tags", () => {
    expect(
      validateHtmlEmbedCode("<table><div>moved</div></table>")
    ).toBeUndefined();
    expect(validateHtmlEmbedCode("<table><div>unclosed</table>")).toEqual({
      message: "Entered HTML has a validation error.",
      value: "<table><div>unclosed</table>",
      expected: "<div>unclosed</div><table></table>",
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

  test("enforces the html embed size limit without exposing a destructive empty autofix", () => {
    expect(validateHtmlEmbedCode("a".repeat(50_000))).toBeUndefined();
    const value = "a".repeat(50_001);
    expect(validateHtmlEmbedCode(value)).toEqual({
      message: "The HTML Embed code exceeds 50000 character limit.",
      value,
    });
    expect(getHtmlCodeDiagnostics(value, { context: "body" })).toEqual([
      {
        finding: {
          ruleId: "project-custom-code",
          severity: "error",
          message: "The HTML Embed code exceeds 50000 character limit.",
          location: {},
        },
        from: 0,
        to: value.length,
      },
    ]);

    const oversizedWhitespace = " ".repeat(50_001);
    expect(validateHtmlEmbedCode(oversizedWhitespace)).toEqual({
      message: "The HTML Embed code exceeds 50000 character limit.",
      value: oversizedWhitespace,
    });
    expect(
      getHtmlCodeDiagnostics(oversizedWhitespace, { context: "body" })
    ).toEqual([
      {
        finding: {
          ruleId: "project-custom-code",
          severity: "error",
          message: "The HTML Embed code exceeds 50000 character limit.",
          location: {},
        },
        from: 0,
        to: oversizedWhitespace.length,
      },
    ]);
  });

  test.each(["body { color: red; }", 'a::before { content: "<span>"; }'])(
    "warns on whole-input bare CSS with safe autofix in both body and head contexts without blocking save: %s",
    (bareCss) => {
      expect(validateHtmlEmbedCode(bareCss)).toBeUndefined();
      for (const context of ["body", "head"] as const) {
        expect(getHtmlCodeDiagnostics(bareCss, { context })).toEqual([
          {
            finding: {
              ruleId: "bare-css-in-custom-code",
              severity: "warning",
              message:
                "Custom code contains CSS outside a <style> tag. Wrap CSS in <style>...</style> so browsers apply it instead of rendering it as text.",
              location: {},
            },
            from: 0,
            to: bareCss.length,
            autoFix: `<style>\n${bareCss}\n</style>`,
          },
        ]);
      }
    }
  );

  test("omits bare-CSS autofix when wrapping in <style> would exceed 50,000 characters", () => {
    const prefix = "body { color: red; } /* ";
    const suffix = " */";
    const maxBareCss = `${prefix}${"a".repeat(
      50_000 - prefix.length - suffix.length
    )}${suffix}`;
    expect(maxBareCss).toHaveLength(50_000);
    expect(validateHtmlEmbedCode(maxBareCss)).toBeUndefined();
    for (const context of ["body", "head"] as const) {
      expect(getHtmlCodeDiagnostics(maxBareCss, { context })).toEqual([
        {
          finding: {
            ruleId: "bare-css-in-custom-code",
            severity: "warning",
            message:
              "Custom code contains CSS outside a <style> tag. Wrap CSS in <style>...</style> so browsers apply it instead of rendering it as text.",
            location: {},
          },
          from: 0,
          to: maxBareCss.length,
        },
      ]);
    }
  });

  test("handles SVG template inside HTML template without throwing", () => {
    expect(
      validateHtmlEmbedCode(
        "<template><svg><template></template></svg></template>"
      )
    ).toBeUndefined();
  });

  test("shares the same blocking policy across body and head contexts, differing only by head-specific warnings", () => {
    const optionalEndTag = "<template><p>First<p>Second</template>";
    const duplicateAttr = '<meta name="a" name="b">';
    const balancedDiv = "<div>Hello</div>";
    const metaPixel = '<noscript><img src="/p" /></noscript>';
    const unclosedSpan = "<template><div><span>unclosed</div></template>";

    // Non-structural quirks and balanced body markup do not block in either context.
    expect(validateHtmlEmbedCode(optionalEndTag)).toBeUndefined();
    expect(validateHtmlEmbedCode(duplicateAttr)).toBeUndefined();
    expect(validateHtmlEmbedCode(balancedDiv)).toBeUndefined();
    expect(validateHtmlEmbedCode(metaPixel)).toBeUndefined();
    expect(validateHtmlEmbedCode(unclosedSpan)).toEqual({
      message: "Entered HTML has a validation error.",
      value: unclosedSpan,
      expected: "<template><div><span>unclosed</span></div></template>",
    });

    expect(getHtmlCodeDiagnostics(duplicateAttr, { context: "body" })).toEqual([
      {
        finding: {
          ruleId: "project-custom-code",
          severity: "warning",
          message: "Entered HTML has a validation error.",
          location: {},
        },
        from: expect.any(Number),
        to: expect.any(Number),
        autoFix: '<meta name="a">',
      },
    ]);

    // Shared inspector parameterized by context: balanced body elements never
    // become structural errors in either context; head context only reports
    // disallowedHeadTags for warning-only diagnostics.
    const bodyBalancedDiv = inspectHtmlFragment(balancedDiv, {
      context: "body",
    });
    expect(bodyBalancedDiv.hasStructuralError).toBe(false);
    expect(bodyBalancedDiv.disallowedHeadTags).toEqual([]);

    const headBalancedDiv = inspectHtmlFragment(balancedDiv, {
      context: "head",
      scriptingEnabled: false,
    });
    expect(headBalancedDiv.hasStructuralError).toBe(false);
    expect(
      headBalancedDiv.disallowedHeadTags.map((tag) => tag.tagName)
    ).toEqual(["div"]);

    const headMetaPixel = inspectHtmlFragment(metaPixel, {
      context: "head",
      scriptingEnabled: false,
    });
    expect(headMetaPixel.hasStructuralError).toBe(false);
    expect(headMetaPixel.disallowedHeadTags).toEqual([]);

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
    const headSelfClosedSvg = inspectHtmlFragment(selfClosedSvg, {
      context: "head",
      scriptingEnabled: false,
    });
    expect(headSelfClosedSvg.hasStructuralError).toBe(false);
    expect(headSelfClosedSvg.disallowedHeadTags).toEqual([]);

    // Balanced foster-parented markup stays non-blocking for structural head
    // validation (warning-only).
    const fosterParented = "<table><div>moved</div></table>";
    const headFosterParented = inspectHtmlFragment(fosterParented, {
      context: "head",
      scriptingEnabled: false,
    });
    expect(headFosterParented.hasStructuralError).toBe(false);
    expect(
      headFosterParented.disallowedHeadTags.map((tag) => tag.tagName)
    ).toEqual(["div", "table"]);
    expect(
      inspectHtmlFragment("<table><div>unclosed</table>", {
        context: "head",
        scriptingEnabled: false,
      }).hasStructuralError
    ).toBe(true);
  });
});
