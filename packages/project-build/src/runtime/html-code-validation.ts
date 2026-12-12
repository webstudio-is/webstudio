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
  isBareCssStylesheet,
} from "@webstudio-is/css-data";
import {
  headAllowedHtmlTags,
  htmlTagsAllowingOmittedEndTag,
  leadingNewlineHtmlTags,
} from "@webstudio-is/html-data";

export type HtmlFragmentContext = "body" | "head";

type HtmlSourceRange = { from: number; to: number };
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

const toRange = ({
  startOffset,
  endOffset,
}: {
  startOffset: number;
  endOffset: number;
}): HtmlSourceRange => ({ from: startOffset, to: endOffset });

const trimAsciiWhitespace = (value: string) =>
  value.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, "");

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

// Parses HTML using parse5's fragment algorithm. Head context uses a <head>
// context element with scriptingEnabled: false (matching htmlToJsx) and
// enables warning-only head-placement checks.
const parseHtmlFragment = (value: string, context: HtmlFragmentContext) => {
  const parseErrors: HtmlFragmentParseError[] = [];
  const parseOptions = {
    scriptingEnabled: context !== "head",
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
    context === "head"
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

const getHtmlFragmentStructuralErrorRange = (
  source: string,
  fragment: DefaultTreeAdapterMap["documentFragment"],
  parseErrors: readonly HtmlFragmentParseError[]
): HtmlSourceRange | undefined => {
  const structuralParseError = parseErrors.find(({ code }) =>
    structuralHtmlParseErrors.has(code)
  );
  if (structuralParseError !== undefined) {
    return toRange(structuralParseError);
  }
  // Single pass checks for unclosed elements (taking precedence over coverage
  // gaps) and unions element tag + leaf ranges across the full tree so balanced
  // foster-parented markup stays non-blocking while dropped stray closing tags
  // still block.
  const ranges: HtmlSourceRange[] = [];
  let hasInvalidCoverage = false;
  const inspectNodes = (
    nodes: DefaultTreeAdapterMap["childNode"][]
  ): HtmlSourceRange | undefined => {
    for (const node of nodes) {
      const location = defaultTreeAdapter.getNodeSourceCodeLocation(node);
      if (defaultTreeAdapter.isElementNode(node) === false) {
        const endOffset =
          location && defaultTreeAdapter.isCommentNode(node)
            ? Math.min(location.endOffset, source.length)
            : location?.endOffset;
        if (!location || endOffset === undefined || endOffset > source.length) {
          hasInvalidCoverage = true;
        } else {
          ranges.push({ from: location.startOffset, to: endOffset });
        }
        continue;
      }

      const { startTag, endTag } = location ?? {};
      if (startTag !== undefined && endTag === undefined) {
        const isAllowedUnclosed =
          node.namespaceURI === html.NS.HTML
            ? htmlTagsAllowingOmittedEndTag.has(node.tagName)
            : isSelfClosingStartTag(
                source.slice(startTag.startOffset, startTag.endOffset)
              );
        if (isAllowedUnclosed === false) {
          return toRange(startTag);
        }
      }

      const children = getHtmlChildNodes(node);
      if (location) {
        if (location.endOffset > source.length) {
          hasInvalidCoverage = true;
        } else {
          if (startTag) {
            ranges.push(toRange(startTag));
          }
          if (endTag) {
            ranges.push(toRange(endTag));
          }
          if (
            node.namespaceURI === html.NS.HTML &&
            leadingNewlineHtmlTags.has(node.tagName) &&
            startTag
          ) {
            const contentStart =
              (children[0] &&
                defaultTreeAdapter.getNodeSourceCodeLocation(children[0])
                  ?.startOffset) ??
              endTag?.startOffset ??
              location.endOffset;
            if (contentStart > startTag.endOffset) {
              const { childNodes } = parseFragment(
                source.slice(startTag.endOffset, contentStart)
              );
              if (
                childNodes.length === 1 &&
                defaultTreeAdapter.isTextNode(childNodes[0]) &&
                childNodes[0].value === "\n"
              ) {
                ranges.push({ from: startTag.endOffset, to: contentStart });
              }
            }
          }
        }
      }

      const childUnclosed = inspectNodes(children);
      if (childUnclosed !== undefined) {
        return childUnclosed;
      }
    }
    return undefined;
  };

  const unclosedRange = inspectNodes(fragment.childNodes);
  if (unclosedRange !== undefined) {
    return unclosedRange;
  }
  if (hasInvalidCoverage) {
    return { from: 0, to: source.length };
  }
  ranges.sort((left, right) => left.from - right.from || left.to - right.to);
  let coveredEnd = 0;
  for (const range of ranges) {
    if (range.from > coveredEnd) {
      return { from: coveredEnd, to: range.from };
    }
    if (range.to > coveredEnd) {
      coveredEnd = range.to;
    }
  }
  if (coveredEnd !== source.length) {
    return { from: coveredEnd, to: source.length };
  }
};

// Returns a parse5 repair only when it is non-empty, differs from the source,
// and stays within the HTML code limit. A trailing incomplete start tag is
// reparsed with its missing `>` only when parse5 accepts the completed input.
const getSafeHtmlAutoFix = (
  source: string,
  fragment: DefaultTreeAdapterMap["documentFragment"],
  context: HtmlFragmentContext,
  parseErrors: readonly HtmlFragmentParseError[]
): string | undefined => {
  let targetFragment = fragment;
  if (
    parseErrors.some(
      ({ code, endOffset }) =>
        code === "eof-in-tag" && endOffset === source.length
    )
  ) {
    if (parseErrors.length !== 1) {
      return;
    }
    const completed = parseHtmlFragment(`${source}>`, context);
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
  const min = bounds ? Math.max(0, bounds.from) : 0;
  const max = bounds ? Math.min(source.length, bounds.to) : source.length;
  if (max <= min) {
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
  let end = max;
  while (end > min && /\s/.test(source[end - 1])) {
    end -= 1;
  }
  const anchor = end > min ? end : max;
  return { from: Math.max(min, anchor - 1), to: anchor };
};

const getTrimmedTextRange = (
  source: string,
  node: DefaultTreeAdapterMap["textNode"]
): HtmlSourceRange | undefined => {
  const location = defaultTreeAdapter.getNodeSourceCodeLocation(node);
  if (!location) {
    return;
  }
  const slice = source.slice(location.startOffset, location.endOffset);
  const trimmed = trimAsciiWhitespace(slice);
  const from = location.startOffset + slice.indexOf(trimmed);
  return { from, to: from + trimmed.length };
};

const getCssDiagnosticRange = (
  source: string,
  node: DefaultTreeAdapterMap["element"],
  offset: number | undefined
): HtmlSourceRange => {
  const location = defaultTreeAdapter.getNodeSourceCodeLocation(node);
  const bounds: HtmlSourceRange = {
    from: location?.startTag?.endOffset ?? location?.startOffset ?? 0,
    to: location?.endTag?.startOffset ?? location?.endOffset ?? source.length,
  };
  if (offset === undefined) {
    return normalizeDiagnosticRange(source, bounds, bounds);
  }
  const from = Math.min(bounds.from + offset, bounds.to);
  let to = from;
  while (to < bounds.to && !/[\n;}]/.test(source[to])) {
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
) => {
  const result = {
    findings: [] as HtmlCodeFinding[],
    issues: [] as ProjectCustomCodeIssue[],
    diagnostics: [] as HtmlCodeDiagnostic[],
  };
  if (code === undefined) {
    return result;
  }

  const context = options?.context ?? "head";
  const isHeadContext = context === "head";
  const includeDiagnostics = options?.includeDiagnostics === true;
  const blockingOnly = options?.blockingOnly === true;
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
    if (includeDiagnostics) {
      const { from, to } = normalizeDiagnosticRange(
        code,
        findingOptions?.getRange?.()
      );
      const autoFix = findingOptions?.getAutoFix?.();
      result.diagnostics.push({
        finding,
        from,
        to,
        ...(autoFix === undefined ? {} : { autoFix }),
      });
    } else {
      result.findings.push(finding);
    }
    if (
      severity === "error" &&
      includeDiagnostics === false &&
      blockingOnly === false &&
      findingOptions?.id !== undefined
    ) {
      result.issues.push({
        type: "projectCustomCode",
        code: ruleId,
        id: findingOptions.id,
        inputHash: hashProjectCustomCode(code),
      });
    }
  };

  if (code.length > htmlCodeMaxChars) {
    addFinding(
      isHeadContext
        ? "Custom code exceeds 50,000 characters."
        : `The HTML Embed code exceeds ${htmlCodeMaxChars} character limit.`,
      { id: "max-length", getRange: () => ({ from: 0, to: code.length }) }
    );
    return result;
  }

  if (trimAsciiWhitespace(code).length === 0) {
    return result;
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
    return result;
  }

  const { fragment, parseErrors } = parseHtmlFragment(code, context);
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
        getSafeHtmlAutoFix(code, fragment, context, parseErrors),
    });
    return result;
  }

  if (blockingOnly) {
    return result;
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
          : firstParseError && toRange(firstParseError),
      getAutoFix: () =>
        nonCssTextNode === undefined && parseErrors.length > 0
          ? getSafeHtmlAutoFix(code, fragment, context, parseErrors)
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
          const tagRange = location?.startTag ?? location;
          return tagRange ? toRange(tagRange) : undefined;
        },
      }
    );
  }

  const visitNodes = (nodes: DefaultTreeAdapterMap["childNode"][]) => {
    for (const node of nodes) {
      if (defaultTreeAdapter.isElementNode(node) === false) {
        continue;
      }
      if (
        node.tagName === "style" &&
        (node.namespaceURI === html.NS.HTML ||
          node.namespaceURI === html.NS.SVG)
      ) {
        // HTML Standard "update a style block": omitted, empty, or exact
        // ASCII case-insensitive "text/css" (no MIME parameters or trimming).
        const rawType = node.attrs.find(
          (attr) => attr.namespace === undefined && attr.name === "type"
        )?.value;
        if (
          rawType === undefined ||
          rawType === "" ||
          /^text\/css$/i.test(rawType)
        ) {
          const cssText = node.childNodes
            .filter((child) => defaultTreeAdapter.isTextNode(child))
            .map((child) => (child as DefaultTreeAdapterMap["textNode"]).value)
            .join("");
          const cssError = getCssSyntaxErrorDetails(cssText);
          if (cssError !== undefined) {
            addFinding(cssError.message, {
              severity: "warning",
              getRange: () =>
                getCssDiagnosticRange(code, node, cssError.offset),
            });
          }
        }
      }
      visitNodes(getHtmlChildNodes(node));
    }
  };

  visitNodes(fragment.childNodes);
  return result;
};

export const getProjectCustomCodeValidation = (
  code: string | undefined
): { findings: HtmlCodeFinding[]; issues: ProjectCustomCodeIssue[] } => {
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
