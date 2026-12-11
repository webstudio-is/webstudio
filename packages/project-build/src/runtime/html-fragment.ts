import {
  type DefaultTreeAdapterMap,
  defaultTreeAdapter,
  html,
  parseFragment,
  Tokenizer,
  type TokenHandler,
} from "parse5";
import { voidHtmlTags } from "@webstudio-is/html-data";

export type HtmlFragmentContext = "body" | "head";

export const htmlCodeMaxChars = 50_000;

const headFragmentContext = defaultTreeAdapter.createElement(
  "head",
  html.NS.HTML,
  []
);

const allowedHeadTags = new Set([
  "base",
  "link",
  "meta",
  "noscript",
  "script",
  "style",
  "template",
  "title",
]);

// Reachable parse5 fragment error codes that establish missing/mismatched
// element tags. Comment/CDATA/attribute/character-reference recovery errors
// remain non-blocking warnings.
const structuralHtmlParseErrors = new Set([
  "closing-of-element-with-open-child-elements",
  "end-tag-without-matching-open-element",
  "eof-before-tag-name",
  "eof-in-element-that-can-contain-only-text",
  "eof-in-script-html-comment-like-text",
  "eof-in-tag",
  "missing-end-tag-name",
  "open-elements-left-after-eof",
]);

// HTML Standard void elements and elements with optional end tags (§13.1.2.4).
const htmlTagsAllowingOmittedEndTag = new Set([
  ...voidHtmlTags,
  "body",
  "colgroup",
  "dd",
  "dt",
  "head",
  "html",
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

export const isSelfClosingStartTag = (source: string) => {
  let isSelfClosing = false;
  const ignoreToken = () => {};
  const handler: TokenHandler = {
    onStartTag: (token) => {
      isSelfClosing = token.selfClosing;
    },
    onEndTag: ignoreToken,
    onComment: ignoreToken,
    onDoctype: ignoreToken,
    onCharacter: ignoreToken,
    onNullCharacter: ignoreToken,
    onWhitespaceCharacter: ignoreToken,
    onEof: ignoreToken,
  };
  new Tokenizer({}, handler).write(source, true);
  return isSelfClosing;
};

export const getHtmlChildNodes = (
  node: DefaultTreeAdapterMap["element"]
): DefaultTreeAdapterMap["childNode"][] => {
  if (node.namespaceURI === html.NS.HTML && node.tagName === "template") {
    return defaultTreeAdapter.getTemplateContent(
      node as DefaultTreeAdapterMap["template"]
    ).childNodes;
  }
  return node.childNodes;
};

// Parses HTML using parse5's fragment algorithm. Passing context: "head" uses
// a <head> context element (HTML5 §13.4 resets insertion mode to "in body", so
// balanced body tags remain non-fatal) and enables warning-only head-placement
// checks in inspectHtmlFragment.
export const parseHtmlFragment = (
  value: string,
  options?: {
    context?: HtmlFragmentContext;
    scriptingEnabled?: boolean;
  }
): {
  fragment: DefaultTreeAdapterMap["documentFragment"];
  parseErrors: { code: string; startOffset: number }[];
} => {
  const parseErrors: { code: string; startOffset: number }[] = [];
  const parseOptions = {
    ...(options?.scriptingEnabled === undefined
      ? {}
      : { scriptingEnabled: options.scriptingEnabled }),
    sourceCodeLocationInfo: true,
    onParseError: ({
      code,
      startOffset,
    }: {
      code: string;
      startOffset: number;
    }) => {
      parseErrors.push({ code, startOffset });
    },
  };
  const fragment =
    options?.context === "head"
      ? parseFragment(headFragmentContext, value, parseOptions)
      : parseFragment(value, parseOptions);
  return { fragment, parseErrors };
};

const hasUnclosedElement = (
  source: string,
  nodes: DefaultTreeAdapterMap["childNode"][]
): boolean => {
  for (const node of nodes) {
    if (defaultTreeAdapter.isElementNode(node) === false) {
      continue;
    }
    const location = defaultTreeAdapter.getNodeSourceCodeLocation(node);
    if (location?.startTag !== undefined && location.endTag === undefined) {
      if (node.namespaceURI === html.NS.HTML) {
        if (htmlTagsAllowingOmittedEndTag.has(node.tagName) === false) {
          return true;
        }
      } else if (
        isSelfClosingStartTag(
          source.slice(
            location.startTag.startOffset,
            location.startTag.endOffset
          )
        ) === false
      ) {
        return true;
      }
    }
    if (hasUnclosedElement(source, getHtmlChildNodes(node))) {
      return true;
    }
  }
  return false;
};

const hasHtmlFragmentStructuralError = (
  source: string,
  fragment: DefaultTreeAdapterMap["documentFragment"],
  parseErrors: readonly { code: string }[]
) => {
  if (
    parseErrors.some(({ code }) => structuralHtmlParseErrors.has(code)) ||
    hasUnclosedElement(source, fragment.childNodes)
  ) {
    return true;
  }
  // Union top-level node ranges so balanced foster-parented markup (e.g.
  // <table><div>moved</div></table>) stays non-blocking while dropped stray
  // closing tags or wrapper tags (e.g. </script>, </head>, <body>) still block.
  const ranges: { start: number; end: number }[] = [];
  for (const node of fragment.childNodes) {
    const location = defaultTreeAdapter.getNodeSourceCodeLocation(node);
    if (location === undefined || location === null) {
      return true;
    }
    const endOffset = defaultTreeAdapter.isCommentNode(node)
      ? Math.min(location.endOffset, source.length)
      : location.endOffset;
    if (endOffset > source.length) {
      return true;
    }
    ranges.push({ start: location.startOffset, end: endOffset });
  }
  ranges.sort(
    (left, right) => left.start - right.start || left.end - right.end
  );
  let coveredEnd = 0;
  for (const range of ranges) {
    if (range.start > coveredEnd) {
      return true;
    }
    if (range.end > coveredEnd) {
      coveredEnd = range.end;
    }
  }
  return coveredEnd !== source.length;
};

export const inspectHtmlFragment = (
  value: string,
  options?: {
    context?: HtmlFragmentContext;
    scriptingEnabled?: boolean;
  }
): {
  fragment: DefaultTreeAdapterMap["documentFragment"];
  parseErrors: { code: string; startOffset: number }[];
  hasStructuralError: boolean;
  disallowedHeadTagNames: string[];
} => {
  const context = options?.context ?? "body";
  const { fragment, parseErrors } = parseHtmlFragment(value, options);
  const hasStructuralError = hasHtmlFragmentStructuralError(
    value,
    fragment,
    parseErrors
  );
  const disallowedHeadTagNames: string[] = [];
  if (context === "head" && hasStructuralError === false) {
    const seen = new Set<string>();
    for (const child of fragment.childNodes) {
      if (
        defaultTreeAdapter.isElementNode(child) &&
        allowedHeadTags.has(child.tagName) === false &&
        seen.has(child.tagName) === false
      ) {
        seen.add(child.tagName);
        disallowedHeadTagNames.push(child.tagName);
      }
    }
  }
  return {
    fragment,
    parseErrors,
    hasStructuralError,
    disallowedHeadTagNames,
  };
};
