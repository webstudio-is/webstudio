import { parse as parseJavaScript } from "acorn";
import * as csstree from "css-tree";
import {
  defaultTreeAdapter,
  html,
  parseFragment,
  serialize,
  Tokenizer,
  type DefaultTreeAdapterMap,
  type TokenHandler,
} from "parse5";
import {
  getCssSyntaxErrorDetails,
  hasCssSyntaxError,
} from "@webstudio-is/css-data";
import {
  headAllowedHtmlTags,
  htmlTagsAllowingOmittedEndTag,
  leadingNewlineHtmlTags,
} from "@webstudio-is/html-data";

export type HtmlFragmentContext = "body" | "head";

type HtmlSourceRange = {
  from: number;
  to: number;
};

type HtmlFragmentParseError = {
  code: string;
  startOffset: number;
  endOffset: number;
};

export type ProjectCustomCodeIssue = {
  type: "projectCustomCode";
  code: "bare-css-in-custom-code" | "project-custom-code";
  id: string;
  inputHash: string;
};

export type HtmlCodeFinding = {
  ruleId: ProjectCustomCodeIssue["code"];
  severity: "error" | "warning";
  message: string;
  location: Record<string, never>;
};

export type HtmlCodeDiagnostic = {
  finding: HtmlCodeFinding;
  from: number;
  to: number;
  autoFix?: string;
};

const htmlCodeMaxChars = 50_000;
const htmlValidationErrorMessage = "Entered HTML has a validation error.";

// Approved bare-CSS guidance (same ruleId and copy as PR #6740; single
// detector/registration to avoid duplicate bare-CSS findings).
const bareCssInProjectCustomCodeMessage =
  "Custom code contains CSS outside a <style> tag. Wrap CSS in <style>...</style> so browsers apply it instead of rendering it as text.";

const headFragmentContext = defaultTreeAdapter.createElement(
  "head",
  html.NS.HTML,
  []
);

// Reachable parse5 tokenizer error codes that establish malformed or unclosed
// tags. Comment/CDATA/attribute/character-reference recovery errors remain
// non-blocking warnings.
const structuralHtmlParseErrors = new Set([
  "eof-before-tag-name",
  "eof-in-element-that-can-contain-only-text",
  "eof-in-script-html-comment-like-text",
  "eof-in-tag",
  "missing-end-tag-name",
]);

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

const javascriptMimeTypes = new Set([
  "application/ecmascript",
  "application/javascript",
  "application/x-ecmascript",
  "application/x-javascript",
  "text/ecmascript",
  "text/javascript",
  "text/javascript1.0",
  "text/javascript1.1",
  "text/javascript1.2",
  "text/javascript1.3",
  "text/javascript1.4",
  "text/javascript1.5",
  "text/jscript",
  "text/livescript",
  "text/x-ecmascript",
  "text/x-javascript",
]);

const trimAsciiWhitespace = (value: string) =>
  value.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, "");

const isBareCssStylesheet = (source: string) => {
  if (source.trim().length === 0 || hasCssSyntaxError(source)) {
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

const noop = () => {};

const isSelfClosingStartTag = (source: string) => {
  let isSelfClosing = false;
  const handler: TokenHandler = {
    onStartTag: (token) => {
      isSelfClosing = token.selfClosing;
    },
    onEndTag: noop,
    onComment: noop,
    onDoctype: noop,
    onCharacter: noop,
    onNullCharacter: noop,
    onWhitespaceCharacter: noop,
    onEof: noop,
  };
  new Tokenizer({}, handler).write(source, true);
  return isSelfClosing;
};

const getHtmlChildNodes = (
  node: DefaultTreeAdapterMap["element"]
): DefaultTreeAdapterMap["childNode"][] =>
  node.namespaceURI === html.NS.HTML && node.tagName === "template"
    ? defaultTreeAdapter.getTemplateContent(
        node as DefaultTreeAdapterMap["template"]
      ).childNodes
    : node.childNodes;

const getElementTextContent = (node: DefaultTreeAdapterMap["element"]) =>
  node.childNodes
    .filter((child) => defaultTreeAdapter.isTextNode(child))
    .map((child) => (child as DefaultTreeAdapterMap["textNode"]).value)
    .join("");

const getAttributeValue = (
  node: DefaultTreeAdapterMap["element"],
  name: string
) =>
  node.attrs.find((attr) => attr.namespace === undefined && attr.name === name)
    ?.value;

// HTML Standard "update a style block": omitted type, empty type, or exact
// ASCII case-insensitive match for "text/css" (no MIME parameters or trimming).
const isCssStyleElement = (node: DefaultTreeAdapterMap["element"]) => {
  if (node.namespaceURI !== html.NS.HTML && node.namespaceURI !== html.NS.SVG) {
    return false;
  }
  const rawType = getAttributeValue(node, "type");
  return (
    rawType === undefined || rawType === "" || /^text\/css$/i.test(rawType)
  );
};

// HTML Standard "prepare the script element" and SVG 2 script semantics:
// HTML scripts are external via `src` (and support legacy `language`);
// SVG scripts are external via `href` or `xlink:href` (not `src`).
const getScriptSourceType = (
  node: DefaultTreeAdapterMap["element"]
): "script" | "module" | undefined => {
  const isHtml = node.namespaceURI === html.NS.HTML;
  if (isHtml === false && node.namespaceURI !== html.NS.SVG) {
    return;
  }
  const isExternal = node.attrs.some((attr) =>
    isHtml
      ? attr.namespace === undefined && attr.name === "src"
      : attr.name === "href" &&
        (attr.namespace === undefined || attr.namespace === html.NS.XLINK)
  );
  if (isExternal) {
    return;
  }
  const typeAttr = getAttributeValue(node, "type");
  const languageAttr = isHtml ? getAttributeValue(node, "language") : undefined;
  const typeString =
    typeAttr === "" ||
    (typeAttr === undefined &&
      (languageAttr === undefined || languageAttr === ""))
      ? "text/javascript"
      : typeAttr !== undefined
        ? trimAsciiWhitespace(typeAttr)
        : `text/${languageAttr}`;
  const normalizedType = typeString.toLowerCase();
  if (normalizedType === "module") {
    return "module";
  }
  return javascriptMimeTypes.has(normalizedType) ? "script" : undefined;
};

// Parses HTML using parse5's fragment algorithm. Passing context: "head" uses
// a <head> context element (HTML5 §13.4 resets insertion mode to "in body", so
// balanced body tags remain non-fatal) and enables warning-only head checks.
const parseHtmlFragment = (
  value: string,
  options: {
    context: HtmlFragmentContext;
    scriptingEnabled?: boolean;
  }
): {
  fragment: DefaultTreeAdapterMap["documentFragment"];
  parseErrors: HtmlFragmentParseError[];
} => {
  const parseErrors: HtmlFragmentParseError[] = [];
  const parseOptions = {
    ...(options.scriptingEnabled === undefined
      ? {}
      : { scriptingEnabled: options.scriptingEnabled }),
    sourceCodeLocationInfo: true,
    onParseError: ({
      code,
      startOffset,
      endOffset,
    }: HtmlFragmentParseError) => {
      parseErrors.push({ code, startOffset, endOffset });
    },
  };
  const fragment =
    options.context === "head"
      ? parseFragment(headFragmentContext, value, parseOptions)
      : parseFragment(value, parseOptions);
  return { fragment, parseErrors };
};

const hashProjectCustomCode = (code: string): string => {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let index = 0; index < code.length; index += 1) {
    const charCode = code.charCodeAt(index);
    h1 = Math.imul(h1 ^ charCode, 0x01000193);
    h2 = Math.imul(h2 ^ (charCode + index), 0x85ebca6b);
  }
  return `v1:${code.length}:${(h1 >>> 0).toString(16).padStart(8, "0")}${(
    h2 >>> 0
  )
    .toString(16)
    .padStart(8, "0")}`;
};

const inspectNodeCoverage = (
  source: string,
  nodes: DefaultTreeAdapterMap["childNode"][],
  ranges: { start: number; end: number }[],
  state: { invalid: boolean }
): HtmlSourceRange | undefined => {
  for (const node of nodes) {
    const location = defaultTreeAdapter.getNodeSourceCodeLocation(node);
    if (defaultTreeAdapter.isElementNode(node) === false) {
      const endOffset =
        location && defaultTreeAdapter.isCommentNode(node)
          ? Math.min(location.endOffset, source.length)
          : location?.endOffset;
      if (!location || endOffset === undefined || endOffset > source.length) {
        state.invalid = true;
      } else {
        ranges.push({ start: location.startOffset, end: endOffset });
      }
      continue;
    }

    if (location?.startTag !== undefined && location.endTag === undefined) {
      const isAllowedUnclosed =
        node.namespaceURI === html.NS.HTML
          ? htmlTagsAllowingOmittedEndTag.has(node.tagName)
          : isSelfClosingStartTag(
              source.slice(
                location.startTag.startOffset,
                location.startTag.endOffset
              )
            );
      if (isAllowedUnclosed === false) {
        return {
          from: location.startTag.startOffset,
          to: location.startTag.endOffset,
        };
      }
    }

    const children = getHtmlChildNodes(node);
    if (location) {
      if (location.endOffset > source.length) {
        state.invalid = true;
      } else {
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
          leadingNewlineHtmlTags.has(node.tagName) &&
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
    }

    const childUnclosed = inspectNodeCoverage(source, children, ranges, state);
    if (childUnclosed !== undefined) {
      return childUnclosed;
    }
  }
  return undefined;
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
  // Single pass checks for unclosed elements (taking precedence over coverage
  // gaps) and unions element tag + leaf ranges across the full tree so balanced
  // foster-parented markup stays non-blocking while dropped stray closing tags
  // still block.
  const ranges: { start: number; end: number }[] = [];
  const state = { invalid: false };
  const unclosedRange = inspectNodeCoverage(
    source,
    fragment.childNodes,
    ranges,
    state
  );
  if (unclosedRange !== undefined) {
    return unclosedRange;
  }
  if (state.invalid) {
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

// Returns a parse5 repair only when it is non-empty, differs from the source,
// and stays within the HTML code limit. A trailing incomplete start tag is
// reparsed with its missing `>` only when parse5 accepts the completed input.
const getSafeHtmlAutoFix = (
  source: string,
  fragment: DefaultTreeAdapterMap["documentFragment"],
  options: {
    context: HtmlFragmentContext;
    scriptingEnabled?: boolean;
    parseErrors: readonly HtmlFragmentParseError[];
  }
): string | undefined => {
  let targetFragment = fragment;
  const hasTrailingIncompleteTag = options.parseErrors.some(
    ({ code, endOffset }) =>
      code === "eof-in-tag" && endOffset === source.length
  );
  if (hasTrailingIncompleteTag) {
    if (options.parseErrors.length !== 1) {
      return;
    }
    const completed = parseHtmlFragment(`${source}>`, options);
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

const normalizeDiagnosticRange = (
  source: string,
  range?: HtmlSourceRange,
  bounds?: HtmlSourceRange
): HtmlSourceRange => {
  const min = bounds === undefined ? 0 : Math.max(0, bounds.from);
  const max =
    bounds === undefined ? source.length : Math.min(source.length, bounds.to);
  if (max <= min) {
    if (source.length === 0) {
      return { from: 0, to: 0 };
    }
    const from = Math.max(0, Math.min(min, source.length - 1));
    return { from, to: Math.min(source.length, from + 1) };
  }
  if (range === undefined) {
    return { from: min, to: max };
  }
  const from = Math.max(min, Math.min(range.from, max));
  const to = Math.max(from, Math.min(range.to, max));
  if (from < to) {
    return { from, to };
  }
  if (from < max) {
    return { from, to: from + 1 };
  }
  let visibleEnd = max;
  while (visibleEnd > min && /\s/.test(source[visibleEnd - 1])) {
    visibleEnd -= 1;
  }
  if (visibleEnd > min) {
    return { from: visibleEnd - 1, to: visibleEnd };
  }
  return { from: Math.max(min, max - 1), to: max };
};

const getTrimmedTextRange = (
  source: string,
  node: DefaultTreeAdapterMap["textNode"]
): HtmlSourceRange | undefined => {
  const location = defaultTreeAdapter.getNodeSourceCodeLocation(node);
  if (!location) {
    return undefined;
  }
  const slice = source.slice(location.startOffset, location.endOffset);
  const trimmed = trimAsciiWhitespace(slice);
  const from = location.startOffset + slice.indexOf(trimmed);
  return { from, to: from + trimmed.length };
};

const getElementContentBounds = (
  source: string,
  node: DefaultTreeAdapterMap["element"]
): HtmlSourceRange => {
  const location = defaultTreeAdapter.getNodeSourceCodeLocation(node);
  const from = location?.startTag?.endOffset ?? location?.startOffset ?? 0;
  const to =
    location?.endTag?.startOffset ?? location?.endOffset ?? source.length;
  return {
    from: Math.max(0, Math.min(from, source.length)),
    to: Math.max(0, Math.min(to, source.length)),
  };
};

const getCssDiagnosticRange = (
  source: string,
  bounds: HtmlSourceRange,
  offset: number | undefined
): HtmlSourceRange => {
  if (offset === undefined) {
    return normalizeDiagnosticRange(source, bounds, bounds);
  }
  const from = Math.min(bounds.from + offset, bounds.to);
  let to = from;
  while (
    to < bounds.to &&
    source[to] !== "\n" &&
    source[to] !== ";" &&
    source[to] !== "}"
  ) {
    to += 1;
  }
  return normalizeDiagnosticRange(source, { from, to }, bounds);
};

const validateHtmlCode = (
  code: string | undefined,
  options?: {
    context?: HtmlFragmentContext;
    includeDiagnostics?: boolean;
    blockingOnly?: boolean;
  }
): {
  findings: HtmlCodeFinding[];
  issues: ProjectCustomCodeIssue[];
  diagnostics: HtmlCodeDiagnostic[];
} => {
  if (code === undefined) {
    return { findings: [], issues: [], diagnostics: [] };
  }

  const context = options?.context ?? "head";
  const isHeadContext = context === "head";
  const includeDiagnostics = options?.includeDiagnostics === true;
  const blockingOnly = options?.blockingOnly === true;
  const findings: HtmlCodeFinding[] = [];
  const issues: ProjectCustomCodeIssue[] = [];
  const diagnostics: HtmlCodeDiagnostic[] = [];
  const addFinding = (
    message: string,
    findingOptions?: {
      id?: string;
      ruleId?: ProjectCustomCodeIssue["code"];
      severity?: "error" | "warning";
      getRange?: () => HtmlSourceRange | undefined;
      getAutoFix?: () => string | undefined;
    }
  ) => {
    const ruleId = findingOptions?.ruleId ?? "project-custom-code";
    const severity = findingOptions?.severity ?? "error";
    const finding: HtmlCodeFinding = {
      ruleId,
      severity,
      message,
      location: {},
    };
    findings.push(finding);
    if (includeDiagnostics) {
      const { from, to } = normalizeDiagnosticRange(
        code,
        findingOptions?.getRange?.()
      );
      const autoFix = findingOptions?.getAutoFix?.();
      diagnostics.push({
        finding,
        from,
        to,
        ...(autoFix === undefined ? {} : { autoFix }),
      });
    }
    if (severity === "error" && findingOptions?.id !== undefined) {
      issues.push({
        type: "projectCustomCode",
        code: ruleId,
        id: findingOptions.id,
        inputHash: blockingOnly ? "" : hashProjectCustomCode(code),
      });
    }
  };

  if (code.length > htmlCodeMaxChars) {
    addFinding(
      isHeadContext
        ? "Custom code exceeds 50,000 characters."
        : `The HTML Embed code exceeds ${htmlCodeMaxChars} character limit.`,
      {
        id: "max-length",
        getRange: () => ({ from: 0, to: code.length }),
      }
    );
    return { findings, issues, diagnostics };
  }

  if (trimAsciiWhitespace(code).length === 0) {
    return { findings, issues, diagnostics };
  }

  if (isBareCssStylesheet(code)) {
    if (blockingOnly === false) {
      addFinding(bareCssInProjectCustomCodeMessage, {
        ruleId: "bare-css-in-custom-code",
        severity: "warning",
        getRange: () => ({ from: 0, to: code.length }),
        getAutoFix: () => {
          if (/<\/style/i.test(code)) {
            return;
          }
          const wrapped = `<style>\n${code}\n</style>`;
          return wrapped.length <= htmlCodeMaxChars ? wrapped : undefined;
        },
      });
    }
    return { findings, issues, diagnostics };
  }

  // Parse as a <head> or <body> HTML fragment. Head context uses
  // scriptingEnabled: false to match htmlToJsx and enables warning-only
  // head-placement checks.
  const parseOptions = {
    context,
    ...(isHeadContext ? { scriptingEnabled: false } : {}),
  };
  const { fragment, parseErrors } = parseHtmlFragment(code, parseOptions);
  const structuralErrorRange = getHtmlFragmentStructuralErrorRange(
    code,
    fragment,
    parseErrors
  );

  if (structuralErrorRange !== undefined) {
    addFinding(htmlValidationErrorMessage, {
      id: "html-validation",
      getRange: () => structuralErrorRange,
      getAutoFix: () =>
        getSafeHtmlAutoFix(code, fragment, {
          ...parseOptions,
          parseErrors,
        }),
    });
    return { findings, issues, diagnostics };
  }

  if (blockingOnly) {
    return { findings, issues, diagnostics };
  }

  let bareCssNode: DefaultTreeAdapterMap["textNode"] | undefined;
  let nonCssTextNode: DefaultTreeAdapterMap["textNode"] | undefined;
  const disallowedHeadElements: DefaultTreeAdapterMap["element"][] = [];
  if (isHeadContext) {
    const seenDisallowedTags = new Set<string>();
    for (const child of fragment.childNodes) {
      if (
        defaultTreeAdapter.isTextNode(child) &&
        trimAsciiWhitespace(child.value).length > 0
      ) {
        if (isBareCssStylesheet(child.value)) {
          bareCssNode ??= child;
        } else {
          nonCssTextNode ??= child;
        }
      } else if (
        defaultTreeAdapter.isElementNode(child) &&
        headAllowedHtmlTags.has(child.tagName) === false &&
        seenDisallowedTags.has(child.tagName) === false
      ) {
        seenDisallowedTags.add(child.tagName);
        disallowedHeadElements.push(child);
      }
    }
  }

  if (bareCssNode !== undefined) {
    addFinding(bareCssInProjectCustomCodeMessage, {
      ruleId: "bare-css-in-custom-code",
      severity: "warning",
      getRange: () => getTrimmedTextRange(code, bareCssNode),
    });
  } else if (nonCssTextNode !== undefined || parseErrors.length > 0) {
    const firstParseError = parseErrors[0];
    addFinding(htmlValidationErrorMessage, {
      severity: "warning",
      getRange: () =>
        nonCssTextNode !== undefined
          ? getTrimmedTextRange(code, nonCssTextNode)
          : firstParseError === undefined
            ? undefined
            : {
                from: firstParseError.startOffset,
                to: firstParseError.endOffset,
              },
      getAutoFix: () =>
        nonCssTextNode === undefined && parseErrors.length > 0
          ? getSafeHtmlAutoFix(code, fragment, {
              ...parseOptions,
              parseErrors,
            })
          : undefined,
    });
  }

  for (const element of disallowedHeadElements) {
    addFinding(
      `Placing <${element.tagName}> element inside a <head> violates HTML spec.`,
      {
        severity: "warning",
        getRange: () => {
          const location =
            defaultTreeAdapter.getNodeSourceCodeLocation(element);
          return location?.startTag !== undefined
            ? {
                from: location.startTag.startOffset,
                to: location.startTag.endOffset,
              }
            : location
              ? { from: location.startOffset, to: location.endOffset }
              : undefined;
        },
      }
    );
  }

  const visitNodes = (nodes: DefaultTreeAdapterMap["childNode"][]) => {
    for (const node of nodes) {
      if (defaultTreeAdapter.isElementNode(node) === false) {
        continue;
      }
      if (node.tagName === "style" && isCssStyleElement(node)) {
        const cssError = getCssSyntaxErrorDetails(getElementTextContent(node));
        if (cssError !== undefined) {
          addFinding(cssError.message, {
            severity: "warning",
            getRange: () =>
              getCssDiagnosticRange(
                code,
                getElementContentBounds(code, node),
                cssError.offset
              ),
          });
        }
      } else if (node.tagName === "script") {
        const sourceType = getScriptSourceType(node);
        const scriptText = getElementTextContent(node);
        if (sourceType !== undefined && scriptText.trim().length > 0) {
          try {
            parseJavaScript(scriptText, {
              ecmaVersion: "latest",
              sourceType,
            });
          } catch (error) {
            addFinding(
              error instanceof Error && error.message.length > 0
                ? error.message
                : htmlValidationErrorMessage,
              {
                severity: "warning",
                getRange: () => {
                  const bounds = getElementContentBounds(code, node);
                  const pos =
                    typeof (error as { pos?: unknown })?.pos === "number"
                      ? (error as { pos: number }).pos
                      : undefined;
                  const raisedAt =
                    typeof (error as { raisedAt?: unknown })?.raisedAt ===
                    "number"
                      ? (error as { raisedAt: number }).raisedAt
                      : undefined;
                  return pos === undefined
                    ? bounds
                    : normalizeDiagnosticRange(
                        code,
                        {
                          from: bounds.from + pos,
                          to: bounds.from + (raisedAt ?? pos),
                        },
                        bounds
                      );
                },
              }
            );
          }
        }
      }
      visitNodes(getHtmlChildNodes(node));
    }
  };

  visitNodes(fragment.childNodes);
  return { findings, issues, diagnostics };
};

export const getProjectCustomCodeValidation = (
  code: string | undefined
): {
  findings: HtmlCodeFinding[];
  issues: ProjectCustomCodeIssue[];
} => {
  const { findings, issues } = validateHtmlCode(code, { context: "head" });
  return { findings, issues };
};

export const getHtmlCodeBlockingDiagnostic = (
  code: string | undefined,
  options?: { context?: HtmlFragmentContext }
): HtmlCodeDiagnostic | undefined =>
  validateHtmlCode(code, {
    context: options?.context ?? "body",
    includeDiagnostics: true,
    blockingOnly: true,
  }).diagnostics[0];

export const getHtmlCodeDiagnostics = (
  code: string | undefined,
  options?: { context?: HtmlFragmentContext }
): HtmlCodeDiagnostic[] =>
  validateHtmlCode(code, {
    context: options?.context ?? "body",
    includeDiagnostics: true,
  }).diagnostics;

export const getProjectCustomCodeFindings = (
  code: string | undefined
): HtmlCodeFinding[] => getProjectCustomCodeValidation(code).findings;
