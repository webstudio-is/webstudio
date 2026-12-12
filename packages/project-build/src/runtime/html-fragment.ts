import * as csstree from "css-tree";
import {
  type DefaultTreeAdapterMap,
  defaultTreeAdapter,
  html,
  parseFragment,
  serialize,
  Tokenizer,
  type TokenHandler,
} from "parse5";
import { getCssSyntaxError } from "@webstudio-is/css-data";
import { voidHtmlTags } from "@webstudio-is/html-data";

export type HtmlFragmentContext = "body" | "head";

export type HtmlSourceRange = {
  from: number;
  to: number;
};

export type HtmlFragmentParseError = {
  code: string;
  startOffset: number;
  endOffset: number;
};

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

// HTML Standard void elements (from @webstudio-is/html-data) and fragment-
// reachable elements with optional end tags (§13.1.2.4).
const htmlTagsAllowingOmittedEndTag = new Set([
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
  parseErrors: HtmlFragmentParseError[];
} => {
  const parseErrors: HtmlFragmentParseError[] = [];
  const parseOptions = {
    ...(options?.scriptingEnabled === undefined
      ? {}
      : { scriptingEnabled: options.scriptingEnabled }),
    sourceCodeLocationInfo: true,
    onParseError: ({
      code,
      startOffset,
      endOffset,
    }: {
      code: string;
      startOffset: number;
      endOffset: number;
    }) => {
      parseErrors.push({ code, startOffset, endOffset });
    },
  };
  const fragment =
    options?.context === "head"
      ? parseFragment(headFragmentContext, value, parseOptions)
      : parseFragment(value, parseOptions);
  return { fragment, parseErrors };
};

const findUnclosedElementRange = (
  source: string,
  nodes: DefaultTreeAdapterMap["childNode"][]
): HtmlSourceRange | undefined => {
  for (const node of nodes) {
    if (defaultTreeAdapter.isElementNode(node) === false) {
      continue;
    }
    const location = defaultTreeAdapter.getNodeSourceCodeLocation(node);
    if (location?.startTag !== undefined && location.endTag === undefined) {
      if (node.namespaceURI === html.NS.HTML) {
        if (htmlTagsAllowingOmittedEndTag.has(node.tagName) === false) {
          return {
            from: location.startTag.startOffset,
            to: location.startTag.endOffset,
          };
        }
      } else if (
        isSelfClosingStartTag(
          source.slice(
            location.startTag.startOffset,
            location.startTag.endOffset
          )
        ) === false
      ) {
        return {
          from: location.startTag.startOffset,
          to: location.startTag.endOffset,
        };
      }
    }
    const childRange = findUnclosedElementRange(
      source,
      getHtmlChildNodes(node)
    );
    if (childRange !== undefined) {
      return childRange;
    }
  }
  return undefined;
};

// HTML5 strips one leading newline token immediately after these start tags.
const htmlLeadingNewlineTags = new Set(["listing", "pre", "textarea"]);

const collectCoveredRanges = (
  source: string,
  nodes: DefaultTreeAdapterMap["childNode"][],
  ranges: { start: number; end: number }[]
): boolean => {
  for (const node of nodes) {
    const location = defaultTreeAdapter.getNodeSourceCodeLocation(node);
    if (defaultTreeAdapter.isElementNode(node) === false) {
      const endOffset =
        location && defaultTreeAdapter.isCommentNode(node)
          ? Math.min(location.endOffset, source.length)
          : location?.endOffset;
      if (!location || endOffset === undefined || endOffset > source.length) {
        return false;
      }
      ranges.push({ start: location.startOffset, end: endOffset });
      continue;
    }

    const children = getHtmlChildNodes(node);
    if (location) {
      if (location.endOffset > source.length) {
        return false;
      }
      if (location.startTag) {
        ranges.push({
          start: location.startTag.startOffset,
          end: location.startTag.endOffset,
        });
      }
      if (location.endTag) {
        ranges.push({
          start: location.endTag.startOffset,
          end: location.endTag.endOffset,
        });
      }
      if (
        node.namespaceURI === html.NS.HTML &&
        htmlLeadingNewlineTags.has(node.tagName) &&
        location.startTag
      ) {
        const contentStart =
          (children[0] &&
            defaultTreeAdapter.getNodeSourceCodeLocation(children[0])
              ?.startOffset) ??
          location.endTag?.startOffset ??
          location.endOffset;
        if (contentStart > location.startTag.endOffset) {
          const { childNodes } = parseFragment(
            source.slice(location.startTag.endOffset, contentStart)
          );
          if (
            childNodes.length === 1 &&
            defaultTreeAdapter.isTextNode(childNodes[0]) &&
            childNodes[0].value === "\n"
          ) {
            ranges.push({
              start: location.startTag.endOffset,
              end: contentStart,
            });
          }
        }
      }
    }

    if (collectCoveredRanges(source, children, ranges) === false) {
      return false;
    }
  }
  return true;
};

const getHtmlFragmentStructuralErrorRange = (
  source: string,
  fragment: DefaultTreeAdapterMap["documentFragment"],
  parseErrors: readonly HtmlFragmentParseError[]
): HtmlSourceRange | undefined => {
  const structuralParseError = parseErrors.find(({ code }) =>
    structuralHtmlParseErrors.has(code)
  );
  if (structuralParseError !== undefined) {
    return {
      from: structuralParseError.startOffset,
      to: structuralParseError.endOffset,
    };
  }
  const unclosedRange = findUnclosedElementRange(source, fragment.childNodes);
  if (unclosedRange !== undefined) {
    return unclosedRange;
  }
  // Union element start/end tag and leaf node ranges across the full tree so
  // balanced foster-parented markup (e.g. <table><div>moved</div></table>)
  // stays non-blocking while dropped stray closing or wrapper tags at top
  // level or inside explicit elements (e.g. <div></script></div>) still block.
  const ranges: { start: number; end: number }[] = [];
  if (collectCoveredRanges(source, fragment.childNodes, ranges) === false) {
    return { from: 0, to: source.length };
  }
  ranges.sort(
    (left, right) => left.start - right.start || left.end - right.end
  );
  let coveredEnd = 0;
  for (const range of ranges) {
    if (range.start > coveredEnd) {
      return { from: coveredEnd, to: range.start };
    }
    if (range.end > coveredEnd) {
      coveredEnd = range.end;
    }
  }
  if (coveredEnd !== source.length) {
    return { from: coveredEnd, to: source.length };
  }
  return undefined;
};

export const inspectHtmlFragment = (
  value: string,
  options?: {
    context?: HtmlFragmentContext;
    scriptingEnabled?: boolean;
  }
): {
  fragment: DefaultTreeAdapterMap["documentFragment"];
  parseErrors: HtmlFragmentParseError[];
  hasStructuralError: boolean;
  structuralErrorRange?: HtmlSourceRange;
  disallowedHeadTags: { tagName: string; range?: HtmlSourceRange }[];
} => {
  const context = options?.context ?? "body";
  const { fragment, parseErrors } = parseHtmlFragment(value, options);
  const structuralErrorRange = getHtmlFragmentStructuralErrorRange(
    value,
    fragment,
    parseErrors
  );
  const hasStructuralError = structuralErrorRange !== undefined;
  const disallowedHeadTags: { tagName: string; range?: HtmlSourceRange }[] = [];
  if (context === "head" && hasStructuralError === false) {
    const seen = new Set<string>();
    for (const child of fragment.childNodes) {
      if (
        defaultTreeAdapter.isElementNode(child) &&
        allowedHeadTags.has(child.tagName) === false &&
        seen.has(child.tagName) === false
      ) {
        seen.add(child.tagName);
        const location = defaultTreeAdapter.getNodeSourceCodeLocation(child);
        const range =
          location?.startTag !== undefined
            ? {
                from: location.startTag.startOffset,
                to: location.startTag.endOffset,
              }
            : location !== undefined && location !== null
              ? { from: location.startOffset, to: location.endOffset }
              : undefined;
        disallowedHeadTags.push({ tagName: child.tagName, range });
      }
    }
  }
  return {
    fragment,
    parseErrors,
    hasStructuralError,
    structuralErrorRange,
    disallowedHeadTags,
  };
};

// Returns a parse5 repair only when it is non-empty, differs from the source,
// and stays within the HTML code limit. A trailing incomplete start tag is
// reparsed with its missing `>` only when parse5 accepts the completed input.
export const getSafeHtmlAutoFix = (
  source: string,
  fragment: DefaultTreeAdapterMap["documentFragment"],
  options: {
    context: HtmlFragmentContext;
    scriptingEnabled?: boolean;
    parseErrors: readonly HtmlFragmentParseError[];
  }
): string | undefined => {
  let targetFragment = fragment;
  const trailingIncompleteTag = options.parseErrors.find(
    ({ code, endOffset }) =>
      code === "eof-in-tag" && endOffset === source.length
  );
  if (trailingIncompleteTag !== undefined) {
    if (options.parseErrors.length !== 1) {
      return;
    }
    const completed = parseHtmlFragment(`${source}>`, {
      context: options.context,
      ...(options.scriptingEnabled === undefined
        ? {}
        : { scriptingEnabled: options.scriptingEnabled }),
    });
    if (completed.parseErrors.length > 0) {
      return;
    }
    targetFragment = completed.fragment;
  }

  const serialized = serialize(targetFragment);
  return serialized.trim().length > 0 &&
    serialized !== source &&
    serialized.length <= htmlCodeMaxChars
    ? serialized
    : undefined;
};

const stylesheetAtrules = new Set([
  "charset",
  "color-profile",
  "container",
  "counter-style",
  "document",
  "font-face",
  "font-feature-values",
  "font-features-values",
  "font-palette-values",
  "function",
  "import",
  "keyframes",
  "layer",
  "media",
  "namespace",
  "page",
  "position-try",
  "property",
  "scope",
  "starting-style",
  "supports",
  "view-transition",
  "viewport",
]);

export const trimAsciiWhitespace = (value: string) =>
  value.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, "");

export const isBareCssStylesheet = (source: string) => {
  if (source.trim().length === 0 || getCssSyntaxError(source) !== undefined) {
    return false;
  }
  try {
    const ast = csstree.parse(source, { onParseError: () => {} });
    return (
      ast.type === "StyleSheet" &&
      ast.children
        .toArray()
        .some(
          (node) =>
            node.type === "Rule" ||
            (node.type === "Atrule" &&
              stylesheetAtrules.has(csstree.keyword(node.name).basename))
        )
    );
  } catch {
    return false;
  }
};
