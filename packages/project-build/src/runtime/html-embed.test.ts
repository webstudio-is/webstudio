import { describe, expect, test } from "vitest";
import { validateHtmlEmbedCode } from "./html-embed";

describe("validateHtmlEmbedCode", () => {
  test.each([
    "<div><span>Label</span></div>",
    '<svg xmlns="http://www.w3.org/2000/svg"><path /></svg>',
    "<input />",
    "<meta />",
    '<svg viewBox="0 0 24 24"><linearGradient id="paint"><stop offset="0%" stop-color="#fff" /></linearGradient><path fill="url(#paint)" d="M0 0h24v24H0z" /></svg>',
    "<!-- note --><template><span>Tom &amp; Jerry</span></template>",
    '<section></section attribute="value">',
    "<table><tr><td>ok</td></tr></table>",
    "<pre>\n  indented</pre>",
    "<pre>&#10;indented</pre>",
    "<textarea>\nhello</textarea>",
    "<textarea>&#10;hello</textarea>",
    "<textarea>\n</textarea>",
    "<svg><g><path /></g></svg>",
    "<table><div>moved</div></table>",
    "body { color: red; }",
    'a::before { content: "<span>"; }',
    "<template><svg><template></template></svg></template>",
    "<template><p>First<p>Second</template>",
    '<meta name="a" name="b">',
    '<noscript><img src="/p" /></noscript>',
    "a".repeat(50_000),
  ])("accepts non-blocking HTML Embed code: %s", (value) => {
    expect(validateHtmlEmbedCode(value)).toBeUndefined();
  });

  test.each([
    ["<div><span></div>", "<div><span></span></div>"],
    ["<div></script></div>", "<div></div>"],
    ["<pre>\n<div></script></div></pre>", "<pre><div></div></pre>"],
    ["<svg><g></script><path /></g></svg>", "<svg><g><path></path></g></svg>"],
    ["<a", "<a></a>"],
    ["<div><a", "<div><a></a></div>"],
    ["<input", "<input>"],
    ["<table><div>unclosed</table>", "<div>unclosed</div><table></table>"],
    ["<svg><path></svg>", "<svg><path></path></svg>"],
    [
      "<template><div><span>unclosed</div></template>",
      "<template><div><span>unclosed</span></div></template>",
    ],
  ])(
    "blocks structurally invalid HTML Embed code %s with autofix",
    (value, expected) => {
      expect(validateHtmlEmbedCode(value)).toEqual({
        message: "Entered HTML has a validation error.",
        value,
        expected,
      });
    }
  );

  test.each([
    "<a href=",
    '<a href="/destination',
    "<div><a href=",
    "</a",
    `${"x".repeat(49_998)}<a`,
  ])(
    "blocks structurally invalid HTML Embed code without unsafe autofix: %s",
    (value) => {
      expect(validateHtmlEmbedCode(value)).toEqual({
        message: "Entered HTML has a validation error.",
        value,
      });
    }
  );

  test("enforces the 50,000-character HTML Embed limit without destructive autofix", () => {
    for (const value of ["a".repeat(50_001), " ".repeat(50_001)]) {
      expect(validateHtmlEmbedCode(value)).toEqual({
        message: "The HTML Embed code exceeds 50000 character limit.",
        value,
      });
    }
  });
});
