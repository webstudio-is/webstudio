import { parse as parseJavaScript } from "acorn";
import { defaultTreeAdapter, html, type DefaultTreeAdapterMap } from "parse5";
import { getCssSyntaxErrorDetails } from "@webstudio-is/css-data";
import {
  getHtmlChildNodes,
  getSafeHtmlAutoFix,
  htmlCodeMaxChars,
  inspectHtmlFragment,
  isBareCssStylesheet,
  trimAsciiWhitespace,
  type HtmlFragmentContext,
  type HtmlSourceRange,
} from "./html-fragment";

const htmlValidationErrorMessage = "Entered HTML has a validation error.";

// Approved bare-CSS guidance (same ruleId and copy as PR #6740; single
// detector/registration to avoid duplicate bare-CSS findings).
const bareCssInProjectCustomCodeMessage =
  "Custom code contains CSS outside a <style> tag. Wrap CSS in <style>...</style> so browsers apply it instead of rendering it as text.";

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

export type ProjectCustomCodeDiagnostic = HtmlCodeDiagnostic;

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
  if (location === undefined || location === null) {
    return undefined;
  }
  let from = Math.max(0, location.startOffset);
  let to = Math.min(source.length, location.endOffset);
  while (from < to && /[\t\n\f\r ]/.test(source[from])) {
    from += 1;
  }
  while (to > from && /[\t\n\f\r ]/.test(source[to - 1])) {
    to -= 1;
  }
  return { from, to };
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

// HTML Standard "prepare the script element" and SVG 2 script semantics:
// HTML scripts are external via `src` (and support legacy `language`);
// SVG scripts are external via `href` or `xlink:href` (not `src`).
const getScriptSourceType = (
  node: DefaultTreeAdapterMap["element"]
): "script" | "module" | undefined => {
  const isHtml = node.namespaceURI === html.NS.HTML;
  const isSvg = node.namespaceURI === html.NS.SVG;
  if (isHtml === false && isSvg === false) {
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
  const inputHash = blockingOnly ? "" : hashProjectCustomCode(code);
  const findings: HtmlCodeFinding[] = [];
  const issues: ProjectCustomCodeIssue[] = [];
  const diagnostics: HtmlCodeDiagnostic[] = [];
  const addFinding = (
    id: string,
    message: string,
    findingOptions?: {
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
    if (severity === "error") {
      issues.push({
        type: "projectCustomCode",
        code: ruleId,
        id,
        inputHash,
      });
    }
  };

  if (code.length > htmlCodeMaxChars) {
    addFinding(
      "max-length",
      isHeadContext
        ? "Custom code exceeds 50,000 characters."
        : `The HTML Embed code exceeds ${htmlCodeMaxChars} character limit.`,
      {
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
      addFinding("bare-css", bareCssInProjectCustomCodeMessage, {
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
  const {
    fragment,
    parseErrors,
    hasStructuralError,
    structuralErrorRange,
    disallowedHeadTags,
  } = inspectHtmlFragment(code, parseOptions);

  if (hasStructuralError) {
    addFinding("html-validation", htmlValidationErrorMessage, {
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

  let bareCssRange: HtmlSourceRange | undefined;
  let nonCssTextRange: HtmlSourceRange | undefined;
  let hasBareCss = false;
  let hasNonCssText = false;
  if (isHeadContext) {
    for (const child of fragment.childNodes) {
      if (defaultTreeAdapter.isTextNode(child)) {
        if (trimAsciiWhitespace(child.value).length === 0) {
          continue;
        }
        if (isBareCssStylesheet(child.value)) {
          hasBareCss = true;
          if (includeDiagnostics) {
            bareCssRange ??= getTrimmedTextRange(code, child);
          }
        } else {
          hasNonCssText = true;
          if (includeDiagnostics) {
            nonCssTextRange ??= getTrimmedTextRange(code, child);
          }
        }
      }
    }
  }

  if (hasBareCss) {
    addFinding("bare-css", bareCssInProjectCustomCodeMessage, {
      ruleId: "bare-css-in-custom-code",
      severity: "warning",
      getRange: () => bareCssRange,
    });
  } else if (hasNonCssText || parseErrors.length > 0) {
    const firstParseError = parseErrors[0];
    addFinding("html-validation", htmlValidationErrorMessage, {
      severity: "warning",
      getRange: () =>
        nonCssTextRange ??
        (firstParseError === undefined
          ? undefined
          : {
              from: firstParseError.startOffset,
              to: firstParseError.endOffset,
            }),
      getAutoFix: () =>
        hasNonCssText === false && parseErrors.length > 0
          ? getSafeHtmlAutoFix(code, fragment, {
              ...parseOptions,
              parseErrors,
            })
          : undefined,
    });
  }
  for (const { tagName, range } of disallowedHeadTags) {
    addFinding(
      `non-head-element:${tagName}`,
      `Placing <${tagName}> element inside a <head> violates HTML spec.`,
      { severity: "warning", getRange: () => range }
    );
  }

  let styleIndex = 0;
  let scriptIndex = 0;
  const visitNodes = (nodes: DefaultTreeAdapterMap["childNode"][]) => {
    for (const node of nodes) {
      if (defaultTreeAdapter.isElementNode(node) === false) {
        continue;
      }
      if (node.tagName === "style") {
        const currentStyleIndex = styleIndex;
        styleIndex += 1;
        if (isCssStyleElement(node)) {
          const cssError = getCssSyntaxErrorDetails(
            getElementTextContent(node)
          );
          if (cssError !== undefined) {
            addFinding(`style-css:${currentStyleIndex}`, cssError.message, {
              severity: "warning",
              getRange: () => {
                const bounds = getElementContentBounds(code, node);
                return getCssDiagnosticRange(code, bounds, cssError.offset);
              },
            });
          }
        }
      } else if (node.tagName === "script") {
        const currentScriptIndex = scriptIndex;
        scriptIndex += 1;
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
              `script-js:${currentScriptIndex}`,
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

export const getProjectCustomCodeDiagnostics = (
  code: string | undefined
): ProjectCustomCodeDiagnostic[] =>
  getHtmlCodeDiagnostics(code, { context: "head" });

export const getProjectCustomCodeFindings = (
  code: string | undefined
): HtmlCodeFinding[] => getProjectCustomCodeValidation(code).findings;
