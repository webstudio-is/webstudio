import { describe, expect, test } from "vitest";
import {
  bareCssInProjectCustomCodeMessage,
  validateProjectCustomCode,
} from "./custom-code";

describe("validateProjectCustomCode", () => {
  test.each([
    "body { color: red; }",
    ":root { --brand-color: red; }",
    "@media (min-width: 600px) { body { color: red; } }",
    '@import url("theme.css");',
    "@-webkit-keyframes spin { from { opacity: 0 } to { opacity: 1 } }",
    "@-moz-document url-prefix() { body { color: red; } }",
  ])("flags bare CSS: %s", (value) => {
    expect(validateProjectCustomCode(value)).toBe(
      bareCssInProjectCustomCodeMessage
    );
  });

  test("flags bare CSS mixed with valid HTML snippets", () => {
    expect(
      validateProjectCustomCode(
        '<script src="/analytics.js"></script>\nbody { color: red; }\n<meta name="description" content="Example">'
      )
    ).toBe(bareCssInProjectCustomCodeMessage);
  });

  test("accepts CSS wrapped in a style tag", () => {
    expect(
      validateProjectCustomCode("<style>body { color: red; }</style>")
    ).toBeUndefined();
  });

  test("accepts an HTML snippet", () => {
    expect(
      validateProjectCustomCode(
        '<meta name="description" content="Example"><link rel="preconnect" href="https://example.com">'
      )
    ).toBeUndefined();
  });

  test("accepts JavaScript with braces inside a script tag", () => {
    expect(
      validateProjectCustomCode(
        '<script>const theme = { color: "red" }; if (theme) { console.log(theme.color); }</script>'
      )
    ).toBeUndefined();
  });

  test("does not flag plain text as CSS", () => {
    expect(validateProjectCustomCode("Contact us for support")).toBeUndefined();
  });
});
