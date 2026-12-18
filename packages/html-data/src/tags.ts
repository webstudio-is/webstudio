import { voidHtmlTags } from "html-tags";

// HTML Living Standard §4.2.1: elements permitted inside <head>.
export const headAllowedHtmlTags: ReadonlySet<string> = new Set([
  "base",
  "link",
  "meta",
  "noscript",
  "script",
  "style",
  "template",
  "title",
]);

// HTML Living Standard void elements and §13.1.2.4 fragment-reachable elements
// whose end tag may be omitted.
export const htmlTagsAllowingOmittedEndTag: ReadonlySet<string> = new Set([
  ...voidHtmlTags,
  "colgroup",
  "dd",
  "dt",
  "li",
  "optgroup",
  "option",
  "p",
  "rp",
  "rt",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "tr",
]);

// HTML Living Standard §13.2.6.4.7: start tags after which a single leading
// newline token is stripped by the HTML parser.
export const leadingNewlineHtmlTags: ReadonlySet<string> = new Set([
  "listing",
  "pre",
  "textarea",
]);
