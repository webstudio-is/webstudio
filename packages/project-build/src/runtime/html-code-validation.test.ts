import { describe, expect, test } from "vitest";
import {
  getHtmlCodeBlockingDiagnostic,
  getHtmlCodeDiagnostics,
  getProjectCustomCodeValidation,
} from "./html-code-validation";

describe("html-code-validation", () => {
  test("handles empty, whitespace, and 50,000-character boundaries in both body and head contexts", () => {
    for (const empty of [undefined, "", "   \n\t  "]) {
      expect(getHtmlCodeDiagnostics(empty, { context: "body" })).toEqual([]);
      expect(getHtmlCodeDiagnostics(empty, { context: "head" })).toEqual([]);
    }

    const maxValid = `<!-- ${"a".repeat(50_000 - 9)} -->`;
    expect(maxValid).toHaveLength(50_000);
    expect(getHtmlCodeDiagnostics(maxValid, { context: "body" })).toEqual([]);
    expect(getHtmlCodeDiagnostics(maxValid, { context: "head" })).toEqual([]);
    expect(getProjectCustomCodeValidation(maxValid)).toEqual({
      findings: [],
      issues: [],
    });

    const seenHashes = new Set<string>();
    for (const oversized of [
      `<!-- ${"a".repeat(50_001 - 9)} -->`,
      " ".repeat(50_001),
    ]) {
      expect(oversized).toHaveLength(50_001);
      expect(getHtmlCodeDiagnostics(oversized, { context: "body" })).toEqual([
        {
          finding: {
            ruleId: "project-custom-code",
            severity: "error",
            message: "The HTML Embed code exceeds 50000 character limit.",
            location: {},
          },
          from: 0,
          to: oversized.length,
        },
      ]);
      expect(getHtmlCodeDiagnostics(oversized, { context: "head" })).toEqual([
        {
          finding: {
            ruleId: "project-custom-code",
            severity: "error",
            message: "Custom code exceeds 50,000 characters.",
            location: {},
          },
          from: 0,
          to: oversized.length,
        },
      ]);
      const validation = getProjectCustomCodeValidation(oversized);
      expect(validation).toEqual({
        findings: [
          {
            ruleId: "project-custom-code",
            severity: "error",
            message: "Custom code exceeds 50,000 characters.",
            location: {},
          },
        ],
        issues: [
          {
            type: "projectCustomCode",
            code: "project-custom-code",
            id: "max-length",
            inputHash: expect.stringMatching(/^v1:50001:[0-9a-f]{16}$/),
          },
        ],
      });
      // Input hash is deterministic for the same input and distinct across inputs.
      expect(
        getProjectCustomCodeValidation(oversized).issues[0]?.inputHash
      ).toBe(validation.issues[0]?.inputHash);
      seenHashes.add(validation.issues[0]!.inputHash);
    }
    expect(seenHashes.size).toBe(2);
    expect(
      getProjectCustomCodeValidation(" ".repeat(50_001)).issues[0]?.inputHash
    ).toBe("v1:50001:3039903fa00e3f5b");
  });

  test.each([
    ["<div><span></div>", "<span>", "<div><span></span></div>"],
    [
      `<meta name="a">\n<div>unclosed`,
      "<div>",
      `<meta name="a">\n<div>unclosed</div>`,
    ],
    [
      `<style>body { color: red; }\n`,
      "}",
      `<style>body { color: red; }\n</style>`,
    ],
    ['<meta name="a"></script>', "</script>", '<meta name="a">'],
    ["<div></script></div>", "</script>", "<div></div>"],
    [
      "<pre>\n<div></script></div></pre>",
      "</script>",
      "<pre><div></div></pre>",
    ],
    [
      "<svg><g></script><path /></g></svg>",
      "</script>",
      "<svg><g><path></path></g></svg>",
    ],
    ["<a", "a", "<a></a>"],
    ["<div><a", "a", "<div><a></a></div>"],
    [
      "<template><svg><path></svg></template>",
      "<path>",
      "<template><svg><path></path></svg></template>",
    ],
  ])(
    "blocks structural HTML failure %s with exact span and safe autofix in body and head",
    (code, highlightedSlice, expectedAutoFix) => {
      for (const context of ["body", "head"] as const) {
        const [diagnostic] = getHtmlCodeDiagnostics(code, { context });
        expect(diagnostic?.finding.severity).toBe("error");
        expect(code.slice(diagnostic.from, diagnostic.to)).toBe(
          highlightedSlice
        );
        expect(diagnostic.autoFix).toBe(expectedAutoFix);
      }
    }
  );

  test.each([
    ["incomplete attribute", "<a href="],
    ["unclosed attribute value", '<a href="/target'],
    ["nested incomplete attribute", "<div><a href="],
    ["incomplete closing tag", "</a"],
    ["stray closing tag", "</div>"],
    ["autofix exceeding 50,000 chars", `${"a".repeat(49_998)}<a`],
  ])(
    "blocks unsafe or over-limit structural failure (%s) without offering autofix",
    (_label, code) => {
      for (const context of ["body", "head"] as const) {
        const [diagnostic] = getHtmlCodeDiagnostics(code, { context });
        expect(diagnostic?.finding.severity).toBe("error");
        expect(diagnostic?.autoFix).toBeUndefined();
      }
    }
  );

  test.each([
    "<template><p>First<p>Second</template>",
    "<table><tr><td>ok</td></tr></table>",
    "<table><div>moved</div></table>",
    "<pre>\n  indented</pre>",
    "<pre>&#10;indented</pre>",
    "<textarea>\nhello</textarea>",
    "<textarea>&#10;hello</textarea>",
    "<textarea>\n</textarea>",
    '<svg><g><path d="M0 0" /></g></svg>',
    '<svg><script href="/app.js">invalid +</script></svg>',
    "<template><svg><template></template></svg></template>",
    '<meta name="description" content="Example" data-custom="1" unknown-attr="ok">',
    ' \t\n\f\r<meta name="description" content="Example">',
    '<noscript><img src="/p"></noscript>',
  ])("accepts valid or balanced HTML without blocking errors: %s", (code) => {
    for (const context of ["body", "head"] as const) {
      const blocking = getHtmlCodeDiagnostics(code, { context }).filter(
        ({ finding }) => finding.severity === "error"
      );
      expect(blocking).toEqual([]);
    }
  });

  test("blocks unclosed foster-parented table markup in both body and head", () => {
    const code = "<table><div>unclosed</table>";
    for (const context of ["body", "head"] as const) {
      const [diagnostic] = getHtmlCodeDiagnostics(code, { context });
      expect(diagnostic?.finding.severity).toBe("error");
      expect(diagnostic?.autoFix).toBe("<div>unclosed</div><table></table>");
    }
  });

  test("warns on whole-input bare CSS in both contexts and guards autofix against </style> and 50k limit", () => {
    for (const bareCss of [
      "body { color: red; }",
      'a::before { content: "<span>"; }',
      "@media (width < 600px) { body { color: red; } }",
    ]) {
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

    const bareCssWithCloseStyle = 'a::before { content: "</style>"; }';
    expect(
      getHtmlCodeDiagnostics(bareCssWithCloseStyle, { context: "body" })[0]
        ?.autoFix
    ).toBeUndefined();

    const prefix = "body { color: red; } /* ";
    const suffix = " */";
    const maxBareCss = `${prefix}${"a".repeat(50_000 - prefix.length - suffix.length)}${suffix}`;
    for (const context of ["body", "head"] as const) {
      const [diagnostic] = getHtmlCodeDiagnostics(maxBareCss, { context });
      expect(diagnostic?.finding.severity).toBe("warning");
      expect(diagnostic?.autoFix).toBeUndefined();
    }
  });

  test("emits warning-only CSS diagnostics with local and EOF ranges and ignores invalid JS inside balanced <script> blocks in both contexts", () => {
    const styleCode = `<style>\n  body { color: red; }\n  a { color red; }\n</style>`;
    const scriptCode = `<script>\n  const ok = 1;\n  const broken = ;\n</script>`;
    const moduleScriptCode = `<script type="module">export const x = ;</script>`;
    const cssEofCode = `<style>\n  body { color: red;\n</style>`;
    const jsEofCode = `<script>\n  function f() {\n    const a = 1;\n</script>`;

    for (const context of ["body", "head"] as const) {
      const [styleDiag] = getHtmlCodeDiagnostics(styleCode, { context });
      expect(styleDiag?.finding.severity).toBe("warning");
      expect(styleDiag.from).toBeGreaterThan(styleCode.indexOf("<style>"));
      expect(styleDiag.to).toBeLessThanOrEqual(styleCode.indexOf("</style>"));
      expect(styleDiag.autoFix).toBeUndefined();

      const [cssEofDiag] = getHtmlCodeDiagnostics(cssEofCode, { context });
      expect(cssEofCode.slice(cssEofDiag.from, cssEofDiag.to)).toBe(";");

      expect(getHtmlCodeDiagnostics(scriptCode, { context })).toEqual([]);
      expect(getHtmlCodeDiagnostics(moduleScriptCode, { context })).toEqual([]);
      expect(getHtmlCodeDiagnostics(jsEofCode, { context })).toEqual([]);
    }
  });

  test("applies head-only placement and top-level text warnings only in head context", () => {
    const bodyTagCode = `<meta name="a">\n<div class="banner">ok</div>`;
    expect(getHtmlCodeDiagnostics(bodyTagCode, { context: "body" })).toEqual(
      []
    );
    const [headTagDiag] = getHtmlCodeDiagnostics(bodyTagCode, {
      context: "head",
    });
    expect(headTagDiag?.finding).toEqual({
      ruleId: "project-custom-code",
      severity: "warning",
      message: "Placing <div> element inside a <head> violates HTML spec.",
      location: {},
    });
    expect(bodyTagCode.slice(headTagDiag.from, headTagDiag.to)).toBe(
      '<div class="banner">'
    );

    const plainTextCode = `<meta name="a">\n  hello world  `;
    expect(getHtmlCodeDiagnostics(plainTextCode, { context: "body" })).toEqual(
      []
    );
    const [textDiag] = getHtmlCodeDiagnostics(plainTextCode, {
      context: "head",
    });
    expect(textDiag?.finding.severity).toBe("warning");
    expect(plainTextCode.slice(textDiag.from, textDiag.to)).toBe("hello world");

    // Non-blocking head warnings produce findings without blocking publish issues.
    expect(getProjectCustomCodeValidation(bodyTagCode).issues).toEqual([]);
    expect(getProjectCustomCodeValidation(bodyTagCode).findings).toHaveLength(
      1
    );
  });

  test("reports CSS syntax warnings alongside balanced noscript, bare CSS, and unclosed comment warnings without blocking", () => {
    const noscriptFindings = getProjectCustomCodeValidation(
      '<noscript><img src="/p"></noscript><style>a { color red; }</style>'
    ).findings;
    expect(noscriptFindings).toHaveLength(1);
    expect(noscriptFindings[0]).toMatchObject({
      ruleId: "project-custom-code",
      severity: "warning",
      location: {},
    });

    const bareCssFindings = getProjectCustomCodeValidation(
      "body { color: red; }<style>a { color red; }</style>"
    ).findings;
    expect(bareCssFindings).toHaveLength(2);
    expect(bareCssFindings[0]).toEqual({
      ruleId: "bare-css-in-custom-code",
      severity: "warning",
      message:
        "Custom code contains CSS outside a <style> tag. Wrap CSS in <style>...</style> so browsers apply it instead of rendering it as text.",
      location: {},
    });
    expect(bareCssFindings[1]).toMatchObject({
      ruleId: "project-custom-code",
      severity: "warning",
      location: {},
    });

    const unclosedCommentWithCssWarning = getProjectCustomCodeValidation(
      "<style>a { color red; }</style><!-- unclosed"
    ).findings;
    expect(unclosedCommentWithCssWarning).toHaveLength(2);
    expect(unclosedCommentWithCssWarning[0]).toEqual({
      ruleId: "project-custom-code",
      severity: "warning",
      message: "Entered HTML has a validation error.",
      location: {},
    });
    expect(unclosedCommentWithCssWarning[1]).toMatchObject({
      ruleId: "project-custom-code",
      severity: "warning",
      location: {},
    });
  });

  test.each([
    [
      "JSON-LD script",
      '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization"}</script>',
    ],
    [
      "importmap script",
      '<script type="importmap">{"imports":{"lit":"/lit.js"}}</script>',
    ],
    [
      "non-JS script template",
      '<script type="text/html"><div><span></div></script>',
    ],
    [
      "external HTML script with invalid body",
      '<script src="/analytics.js">invalid +</script>',
    ],
    [
      "external SVG script with xlink:href inside template",
      '<template><svg><script xlink:href="/app.js">invalid +</script></svg></template>',
    ],
    [
      "non-CSS style type with MIME parameter",
      '<style type="text/css; charset=utf-8">not valid css {{{</style>',
    ],
    [
      "GTM noscript iframe",
      '<noscript><iframe src="https://example.com/ns.html" height="0" width="0"></iframe></noscript>',
    ],
    [
      "modern CSS in style block",
      "<style>@layer base; .card { color: red; &:hover { color: blue; } } @supports selector(:has(a)) { @media (width < 600px) { a { color: green; } } }</style>",
    ],
    [
      "self-closed MathML element inside template",
      "<template><math><mspace /></math></template>",
    ],
  ])(
    "accepts realistic valid custom code without errors or warnings (%s)",
    (_label, code) => {
      for (const context of ["body", "head"] as const) {
        expect(getHtmlCodeDiagnostics(code, { context })).toEqual([]);
      }
    }
  );

  test("blocks unclosed MathML foreign element and unclosed script comment-like text in both contexts", () => {
    for (const [code, highlightedSlice] of [
      ["<math><mrow></math>", "<mrow>"],
      ["<script><!-- const x = 1;", ";"],
    ] as const) {
      for (const context of ["body", "head"] as const) {
        const [diagnostic] = getHtmlCodeDiagnostics(code, { context });
        expect(diagnostic?.finding.severity).toBe("error");
        expect(code.slice(diagnostic.from, diagnostic.to)).toBe(
          highlightedSlice
        );
      }
    }
  });

  test("reports nested <style> warnings inside <template> and across multiple blocks with distinct spans while ignoring inline <script> JS", () => {
    const templateCode =
      "<template><style>a { color red; }</style><script>const x = ;</script></template>";
    for (const context of ["body", "head"] as const) {
      const diagnostics = getHtmlCodeDiagnostics(templateCode, { context });
      expect(diagnostics).toHaveLength(1);
      expect(diagnostics[0]?.finding.severity).toBe("warning");
      expect(diagnostics[0]!.from).toBeGreaterThan(
        templateCode.indexOf("<style>")
      );
      expect(diagnostics[0]!.to).toBeLessThanOrEqual(
        templateCode.indexOf("</style>")
      );
    }

    const multiBlockCode =
      "<style>a { color red; }</style>\n<style>b { width 10px; }</style>\n<script>const a = ;</script>\n<script>const b = ;</script>";
    const multiDiagnostics = getHtmlCodeDiagnostics(multiBlockCode, {
      context: "body",
    });
    expect(multiDiagnostics).toHaveLength(2);
    expect(multiDiagnostics[0]!.to).toBeLessThan(multiDiagnostics[1]!.from);
  });

  test("offers safe autofix for non-structural duplicate-attribute warnings in both head and body, but omits autofix for mixed head bare CSS", () => {
    const duplicateAttr = '<meta name="a" name="b">';
    for (const context of ["body", "head"] as const) {
      const [diagnostic] = getHtmlCodeDiagnostics(duplicateAttr, { context });
      expect(diagnostic?.finding.severity).toBe("warning");
      expect(diagnostic?.autoFix).toBe('<meta name="a">');
    }

    const mixedBareCss = '<meta name="a">\n  body { color: red; }  ';
    const [mixedDiagnostic] = getHtmlCodeDiagnostics(mixedBareCss, {
      context: "head",
    });
    expect(mixedDiagnostic?.finding.ruleId).toBe("bare-css-in-custom-code");
    expect(mixedDiagnostic?.finding.severity).toBe("warning");
    expect(mixedBareCss.slice(mixedDiagnostic.from, mixedDiagnostic.to)).toBe(
      "body { color: red; }"
    );
    expect(mixedDiagnostic?.autoFix).toBeUndefined();
  });

  test("deduplicates repeated disallowed head tags and leaves them clean in body context", () => {
    const code = "<div>first</div><div>second</div><span>third</span>";
    expect(getHtmlCodeDiagnostics(code, { context: "body" })).toEqual([]);
    const headDiagnostics = getHtmlCodeDiagnostics(code, { context: "head" });
    expect(headDiagnostics.map((d) => d.finding.message)).toEqual([
      "Placing <div> element inside a <head> violates HTML spec.",
      "Placing <span> element inside a <head> violates HTML spec.",
    ]);
    expect(headDiagnostics.map((d) => code.slice(d.from, d.to))).toEqual([
      "<div>",
      "<span>",
    ]);
  });

  test("getHtmlCodeBlockingDiagnostic reports only blocking structural or over-limit errors across body and head", () => {
    for (const context of ["body", "head"] as const) {
      for (const nonBlocking of [
        undefined,
        "",
        "   \n\t ",
        "<div>ok</div>",
        'a::before { content: "<span>"; }',
        '<meta name="a" name="b">',
        "<style>body { color: }</style>",
        "<script>const x = ;</script>",
      ]) {
        expect(
          getHtmlCodeBlockingDiagnostic(nonBlocking, { context })
        ).toBeUndefined();
      }

      const structural = getHtmlCodeBlockingDiagnostic("<div><span></div>", {
        context,
      });
      expect(structural?.finding.severity).toBe("error");
      expect(structural?.finding.message).toBe(
        "Entered HTML has a validation error."
      );
      expect(structural?.autoFix).toBe("<div><span></span></div>");
    }

    const overLimit = "a".repeat(50_001);
    expect(
      getHtmlCodeBlockingDiagnostic(overLimit, { context: "body" })
    ).toEqual({
      finding: {
        ruleId: "project-custom-code",
        severity: "error",
        message: "The HTML Embed code exceeds 50000 character limit.",
        location: {},
      },
      from: 0,
      to: overLimit.length,
    });
    expect(
      getHtmlCodeBlockingDiagnostic(overLimit, { context: "head" })
    ).toEqual({
      finding: {
        ruleId: "project-custom-code",
        severity: "error",
        message: "Custom code exceeds 50,000 characters.",
        location: {},
      },
      from: 0,
      to: overLimit.length,
    });
  });

  test("covers additional head/CSS/HTML edge cases (style types, css-tree limitations, nbsp text, document-wrapper tags, non-blocking quirks)", () => {
    // Non-CSS style type with surrounding spaces is ignored; uppercase/empty style types and <noscript><style> validate CSS.
    expect(
      getProjectCustomCodeValidation(
        '<style type=" text/css ">invalid {</style>'
      ).findings
    ).toEqual([]);
    for (const [code, expectedMessage] of [
      ['<style type="TEXT/CSS">body { color }</style>', "Colon is expected"],
      ['<style type="">body { color }</style>', "Colon is expected"],
      [
        "<noscript><style>body { color }</style></noscript>",
        "Colon is expected",
      ],
      [
        "<style>@font-face { font-family: x; src: url(x.woff2); .child { color: red } }</style>",
        "Identifier is expected",
      ],
      [
        "<style>@function --negate(--x <number>) returns <number> { result: calc(-1 * var(--x)); }</style>",
        '")" is expected',
      ],
    ] as const) {
      expect(getProjectCustomCodeValidation(code).findings).toEqual([
        {
          ruleId: "project-custom-code",
          severity: "warning",
          message: expectedMessage,
          location: {},
        },
      ]);
    }

    // Vendor-prefixed, @function, and future bare at-rules warn as bare CSS.
    for (const bareAtRule of [
      "@-webkit-keyframes spin { from { opacity: 0 } to { opacity: 1 } }",
      "@function --foo() { result: 1; }",
      "@future-rule { body { color: red; } }",
    ]) {
      expect(
        getProjectCustomCodeValidation(bareAtRule).findings[0]?.ruleId
      ).toBe("bare-css-in-custom-code");
    }

    // Non-ASCII nbsp, unclosed CDATA, and <div /></div> warn without blocking.
    for (const warningCode of [
      '&nbsp;<meta name="description" content="Example">',
      '\u00a0<meta name="description" content="Example">',
      "<![CDATA[unclosed",
      "<div /></div>",
    ]) {
      const { findings } = getProjectCustomCodeValidation(warningCode);
      expect(findings.length).toBeGreaterThan(0);
      expect(findings.every(({ severity }) => severity === "warning")).toBe(
        true
      );
    }

    // Document-wrapper and self-closing raw-text tags block structurally.
    for (const blockingCode of [
      '<!doctype html><meta name="a" content="b">',
      '<head><meta name="a" content="b"></head>',
      "</head><body><div>hi</div>",
      "<body><div>hi</div></body>",
      "<style />",
      '<script src="/app.js" />',
      "<meta></meta>",
    ]) {
      expect(getProjectCustomCodeValidation(blockingCode).issues).toHaveLength(
        1
      );
    }
  });
});
