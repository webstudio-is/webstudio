import { parse as parseJavaScript } from "acorn";
import * as csstree from "css-tree";
import {
  defaultTreeAdapter,
  html,
  parse,
  type DefaultTreeAdapterMap,
} from "parse5";
import { getCssSyntaxError } from "@webstudio-is/css-data";
import {
  getPagePath,
  getPublishablePages,
  type Assets,
  type DataSources,
  type Instances,
  type Pages,
  type Props,
  type Resources,
  type WsComponentMeta,
} from "@webstudio-is/sdk";
import {
  formatBuildIntegrityIssue,
  getBuildIntegrityIssues,
} from "../build-integrity";
import type { ProjectSettings } from "../shared/project-settings";
import { isTreeSatisfyingContentModel } from "./content-model";

export type PrePublishAuditFinding = {
  ruleId: string;
  severity: "error" | "warning" | "info";
  message: string;
  location: {
    pageId?: string;
    pageName?: string;
    pagePath?: string;
    instanceId?: string;
    instanceSelector?: string[];
    dataSourceId?: string;
    propId?: string;
    resourceId?: string;
    assetId?: string;
  };
};

export class PrePublishAuditError extends Error {
  code?: string;
  findings: PrePublishAuditFinding[];

  constructor(findings: PrePublishAuditFinding[]) {
    const firstError = findings.find(({ severity }) => severity === "error");
    super(
      firstError === undefined
        ? "Pre-publish audit failed."
        : formatPrePublishAuditFinding(firstError)
    );
    this.name = "PrePublishAuditError";
    this.code = firstError?.ruleId;
    this.findings = findings;
  }
}

type PrePublishAuditContext = {
  pages: Pages;
  projectSettings?: ProjectSettings;
  instances: Instances;
  props: Props;
  dataSources: DataSources;
  resources: Resources;
  assets: Assets;
  metas: Map<string, WsComponentMeta>;
};

type PrePublishAuditCheck = (
  context: PrePublishAuditContext
) => PrePublishAuditFinding[];

const checkHtmlContentModel: PrePublishAuditCheck = ({
  pages,
  instances,
  props,
  metas,
}) => {
  const findings: PrePublishAuditFinding[] = [];
  const codeTextMeta = metas.get("CodeText");
  const auditMetas = new Map(metas);
  if (codeTextMeta !== undefined) {
    // Older Code Text instances could contain component children. Keep those
    // projects publishable while insertion and editing use the current
    // plain-text-only content model.
    auditMetas.set("CodeText", {
      ...codeTextMeta,
      contentModel: { category: "instance", children: ["text", "instance"] },
    });
  }

  for (const page of getPublishablePages(pages)) {
    isTreeSatisfyingContentModel({
      instances,
      props,
      metas: auditMetas,
      instanceSelector: [page.rootInstanceId],
      collectAllErrors: true,
      onError: (error, instanceSelector) => {
        findings.push({
          ruleId: "html-content-model",
          severity: "warning",
          message: error,
          location: {
            pageId: page.id,
            pageName: page.name,
            pagePath: getPagePath(page.id, pages) || "/",
            instanceId: instanceSelector[0],
          },
        });
      },
    });
  }

  return findings;
};

const checkBuildIntegrity: PrePublishAuditCheck = ({
  dataSources,
  props,
  resources,
  instances,
  assets,
}) =>
  getBuildIntegrityIssues({
    dataSources: dataSources.values(),
    props: props.values(),
    resources: resources.values(),
    instances: instances.values(),
    assets: assets.values(),
  }).map((issue) => {
    const instanceId =
      issue.type !== "missingResource"
        ? undefined
        : issue.source === "dataSource"
          ? dataSources.get(issue.dataSourceId)?.scopeInstanceId
          : props.get(issue.propId)?.instanceId;
    return {
      ruleId:
        issue.type === "missingResource"
          ? "resource-integrity"
          : issue.type === "slotInContentBlockTemplates"
            ? "content-block-template-integrity"
            : "content-block-source-integrity",
      severity: "error",
      message: formatBuildIntegrityIssue(issue),
      location: {
        ...(issue.type === "missingResource"
          ? {
              ...(issue.source === "dataSource"
                ? { dataSourceId: issue.dataSourceId }
                : { propId: issue.propId }),
              resourceId: issue.resourceId,
              ...(instanceId !== undefined && instances.has(instanceId)
                ? { instanceId }
                : {}),
            }
          : issue.type === "slotInContentBlockTemplates"
            ? { instanceId: issue.instanceId }
            : {
                instanceId: issue.blockInstanceId,
                ...(issue.type === "duplicateContentBlockSource"
                  ? { propId: issue.propIds[0] }
                  : { propId: issue.propId }),
                ...(issue.type === "missingContentBlockSourceAsset" ||
                issue.type === "incompatibleContentBlockSourceAsset"
                  ? { assetId: issue.assetId }
                  : {}),
              }),
      },
    };
  });

const checkJsonPropValues: PrePublishAuditCheck = ({ props, instances }) =>
  [...props.values()]
    .filter((prop) => prop.type === "json" && prop.value === undefined)
    .map((prop) => {
      const instance = instances.get(prop.instanceId);
      const owner = instance?.label ?? instance?.component ?? prop.instanceId;
      return {
        ruleId: "json-prop-value",
        severity: "error",
        message: `JSON prop “${prop.name}” on “${owner}” has no value. Set or reset it before publishing.`,
        location: { instanceId: prop.instanceId, propId: prop.id },
      };
    });

const checkDeprecatedWebhookForms: PrePublishAuditCheck = ({
  pages,
  instances,
}) => {
  const findings: PrePublishAuditFinding[] = [];
  for (const page of getPublishablePages(pages)) {
    const visited = new Set<string>();
    const visit = (instanceId: string, parentSelector: string[]) => {
      if (visited.has(instanceId)) {
        return;
      }
      visited.add(instanceId);
      const instance = instances.get(instanceId);
      if (instance === undefined) {
        return;
      }
      const instanceSelector = [instanceId, ...parentSelector];
      if (instance.component === "WebhookForm") {
        findings.push({
          ruleId: "deprecated-webhook-form",
          severity: "warning",
          message:
            "Webhook Form is deprecated. Replace it with the Form component.",
          location: {
            pageId: page.id,
            pageName: page.name,
            pagePath: getPagePath(page.id, pages) || "/",
            instanceId,
            instanceSelector,
          },
        });
      }
      for (const child of instance.children ?? []) {
        if (child.type === "id") {
          visit(child.value, instanceSelector);
        }
      }
    };
    visit(page.rootInstanceId, []);
  }
  return findings;
};

const htmlValidationErrorMessage = "Entered HTML has a validation error.";

// Approved bare-CSS guidance (same ruleId and copy as PR #6740; single
// detector/registration to avoid duplicate bare-CSS findings).
const bareCssInProjectCustomCodeMessage =
  "Custom code contains CSS outside a <style> tag. Wrap CSS in <style>...</style> so browsers apply it instead of rendering it as text.";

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

const headDocumentPrefix = "<!doctype html><html><head>";
const headDocumentSuffix = "</head><body></body></html>";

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

const isHtmlElement = (node: DefaultTreeAdapterMap["element"]) =>
  node.namespaceURI === html.NS.HTML;

const findHtmlElement = (
  nodes: DefaultTreeAdapterMap["childNode"][] | undefined,
  tagName: string
) =>
  nodes?.find(
    (node): node is DefaultTreeAdapterMap["element"] =>
      defaultTreeAdapter.isElementNode(node) &&
      isHtmlElement(node) &&
      node.tagName === tagName
  );

const getHtmlChildNodes = (node: DefaultTreeAdapterMap["element"]) =>
  isHtmlElement(node) && node.tagName === "template"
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

const trimAsciiWhitespace = (value: string) =>
  value.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, "");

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

const hashProjectCustomCode = (code: string): string => {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let index = 0; index < code.length; index += 1) {
    const charCode = code.charCodeAt(index);
    h1 = Math.imul(h1 ^ charCode, 0x01000193);
    h2 = Math.imul(h2 ^ (charCode + index), 0x85ebca6b);
  }
  return `v1:${code.length}:${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
};

const isBareCssStylesheet = (source: string) => {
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

// Only parse5 errors that establish missing/mismatched element tags or broken
// document head/body structure may block publishing. Comment/CDATA/attribute/
// character-reference recovery errors remain non-blocking warnings.
const structuralHtmlParseErrors = new Set([
  "abandoned-head-element-child",
  "closing-of-element-with-open-child-elements",
  "end-tag-without-matching-open-element",
  "eof-before-tag-name",
  "eof-in-element-that-can-contain-only-text",
  "eof-in-script-html-comment-like-text",
  "eof-in-tag",
  "misplaced-start-tag-for-head-element",
  "missing-end-tag-name",
  "nested-noscript-in-head",
  "open-elements-left-after-eof",
]);

// HTML Standard void elements and elements with optional end tags (§13.1.2.4).
const htmlTagsAllowingOmittedEndTag = new Set([
  "area",
  "base",
  "body",
  "br",
  "col",
  "colgroup",
  "dd",
  "dt",
  "embed",
  "head",
  "hr",
  "html",
  "img",
  "input",
  "li",
  "link",
  "meta",
  "optgroup",
  "option",
  "param",
  "p",
  "rp",
  "rt",
  "source",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "tr",
  "track",
  "wbr",
]);

const hasUnclosedHtmlElement = (
  nodes: DefaultTreeAdapterMap["childNode"][]
): boolean => {
  for (const node of nodes) {
    if (defaultTreeAdapter.isElementNode(node) === false) {
      continue;
    }
    if (isHtmlElement(node)) {
      const location = defaultTreeAdapter.getNodeSourceCodeLocation(node);
      if (
        location?.startTag !== undefined &&
        location.endTag === undefined &&
        htmlTagsAllowingOmittedEndTag.has(node.tagName) === false
      ) {
        return true;
      }
    }
    if (hasUnclosedHtmlElement(getHtmlChildNodes(node))) {
      return true;
    }
  }
  return false;
};

const parseHeadDocument = (code: string, scriptingEnabled: boolean) => {
  const parseErrors: { code: string; startOffset: number }[] = [];
  const document = parse(`${headDocumentPrefix}${code}${headDocumentSuffix}`, {
    scriptingEnabled,
    sourceCodeLocationInfo: true,
    onParseError: ({ code: errorCode, startOffset }) => {
      parseErrors.push({ code: errorCode, startOffset });
    },
  });
  const htmlElement = findHtmlElement(document.childNodes, "html");
  const head = findHtmlElement(htmlElement?.childNodes, "head");
  const body = findHtmlElement(htmlElement?.childNodes, "body");
  if (head === undefined || body === undefined) {
    return;
  }
  const expectedHeadEnd = headDocumentPrefix.length + code.length;
  const headEndedNormally =
    defaultTreeAdapter.getNodeSourceCodeLocation(head)?.endTag?.startOffset ===
      expectedHeadEnd &&
    body.childNodes.length === 0 &&
    defaultTreeAdapter.getNodeSourceCodeLocation(body)?.startTag
      ?.startOffset ===
      expectedHeadEnd + "</head>".length;
  return { head, body, expectedHeadEnd, headEndedNormally, parseErrors };
};

export const getProjectCustomCodeValidation = (
  code: string | undefined
): {
  findings: PrePublishAuditFinding[];
  issues: ProjectCustomCodeIssue[];
} => {
  if (code === undefined || trimAsciiWhitespace(code).length === 0) {
    return { findings: [], issues: [] };
  }

  const inputHash = hashProjectCustomCode(code);
  const findings: PrePublishAuditFinding[] = [];
  const issues: ProjectCustomCodeIssue[] = [];
  const addFinding = (
    id: string,
    message: string,
    options?: {
      ruleId?: ProjectCustomCodeIssue["code"];
      severity?: "error" | "warning";
    }
  ) => {
    const ruleId = options?.ruleId ?? "project-custom-code";
    const severity = options?.severity ?? "error";
    findings.push({
      ruleId,
      severity,
      message,
      location: {},
    });
    if (severity === "error") {
      issues.push({
        type: "projectCustomCode",
        code: ruleId,
        id,
        inputHash,
      });
    }
  };

  if (isBareCssStylesheet(code)) {
    addFinding("bare-css", bareCssInProjectCustomCodeMessage, {
      ruleId: "bare-css-in-custom-code",
      severity: "warning",
    });
    return { findings, issues };
  }

  let parsed = parseHeadDocument(code, false);
  if (parsed === undefined) {
    addFinding("html-validation", htmlValidationErrorMessage);
    return { findings, issues };
  }

  if (
    parsed.headEndedNormally === false &&
    parsed.parseErrors.some(
      ({ code: errorCode }) =>
        errorCode === "disallowed-content-in-noscript-in-head"
    ) &&
    parsed.parseErrors.every(
      ({ code: errorCode }) =>
        errorCode === "disallowed-content-in-noscript-in-head" ||
        structuralHtmlParseErrors.has(errorCode) === false
    )
  ) {
    const scriptedParse = parseHeadDocument(code, true);
    if (
      scriptedParse === undefined ||
      scriptedParse.parseErrors.some(({ code: errorCode }) =>
        structuralHtmlParseErrors.has(errorCode)
      )
    ) {
      addFinding("html-validation", htmlValidationErrorMessage);
      return { findings, issues };
    }
    addFinding("html-validation", htmlValidationErrorMessage, {
      severity: "warning",
    });
    parsed = scriptedParse;
  }

  const { head, body, expectedHeadEnd, headEndedNormally, parseErrors } =
    parsed;
  const topLevelNodes = [...head.childNodes, ...body.childNodes];

  if (headEndedNormally) {
    if (parseErrors.length > 0) {
      const hasStructuralParseError = parseErrors.some(({ code: errorCode }) =>
        structuralHtmlParseErrors.has(errorCode)
      );
      addFinding("html-validation", htmlValidationErrorMessage, {
        severity: hasStructuralParseError ? "error" : "warning",
      });
      if (hasStructuralParseError) {
        return { findings, issues };
      }
    }
    if (hasUnclosedHtmlElement(topLevelNodes)) {
      addFinding("html-validation", htmlValidationErrorMessage);
      return { findings, issues };
    }
  } else {
    const lastBodyNode = body.childNodes.at(-1);
    const lastBodyEnd =
      lastBodyNode === undefined
        ? undefined
        : defaultTreeAdapter.getNodeSourceCodeLocation(lastBodyNode)?.endOffset;
    const lastTrailingNode = lastBodyNode ?? head.childNodes.at(-1);
    const endsWithUnclosedComment =
      lastTrailingNode !== undefined &&
      defaultTreeAdapter.isCommentNode(lastTrailingNode) &&
      (defaultTreeAdapter.getNodeSourceCodeLocation(lastTrailingNode)
        ?.endOffset ?? 0) > expectedHeadEnd;
    const headEndTagOffset =
      defaultTreeAdapter.getNodeSourceCodeLocation(head)?.endTag?.startOffset;
    const bodyStartTagOffset =
      defaultTreeAdapter.getNodeSourceCodeLocation(body)?.startTag?.startOffset;
    const hasExplicitPrematureDocumentTag =
      (headEndTagOffset !== undefined && headEndTagOffset < expectedHeadEnd) ||
      (bodyStartTagOffset !== undefined &&
        bodyStartTagOffset < expectedHeadEnd);
    const hasStructuralParseError = parseErrors.some(({ code: errorCode }) =>
      structuralHtmlParseErrors.has(errorCode)
    );

    if (
      (lastBodyEnd !== expectedHeadEnd && endsWithUnclosedComment === false) ||
      hasExplicitPrematureDocumentTag ||
      hasStructuralParseError ||
      hasUnclosedHtmlElement(topLevelNodes)
    ) {
      addFinding("html-validation", htmlValidationErrorMessage);
      return { findings, issues };
    }

    let hasBareCss = false;
    let hasNonCssText = false;
    const nonHeadTags = new Set<string>();
    for (const child of body.childNodes) {
      if (defaultTreeAdapter.isTextNode(child)) {
        if (trimAsciiWhitespace(child.value).length === 0) {
          continue;
        }
        if (isBareCssStylesheet(child.value)) {
          hasBareCss = true;
        } else {
          hasNonCssText = true;
        }
      } else if (
        defaultTreeAdapter.isElementNode(child) &&
        allowedHeadTags.has(child.tagName) === false
      ) {
        nonHeadTags.add(child.tagName);
      }
    }

    if (hasBareCss) {
      addFinding("bare-css", bareCssInProjectCustomCodeMessage, {
        ruleId: "bare-css-in-custom-code",
        severity: "warning",
      });
    } else if (hasNonCssText || nonHeadTags.size === 0) {
      addFinding("html-validation", htmlValidationErrorMessage, {
        severity: "warning",
      });
    }
    for (const tagName of nonHeadTags) {
      addFinding(
        `non-head-element:${tagName}`,
        `Placing <${tagName}> element inside a <head> violates HTML spec.`,
        { severity: "warning" }
      );
    }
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
          const cssError = getCssSyntaxError(getElementTextContent(node));
          if (cssError !== undefined) {
            addFinding(`style-css:${currentStyleIndex}`, cssError, {
              severity: "warning",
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
              { severity: "warning" }
            );
          }
        }
      }
      visitNodes(getHtmlChildNodes(node));
    }
  };

  visitNodes(topLevelNodes);
  return { findings, issues };
};

export const getProjectCustomCodeFindings = (
  code: string | undefined
): PrePublishAuditFinding[] => getProjectCustomCodeValidation(code).findings;

const checkProjectCustomCode: PrePublishAuditCheck = ({
  pages,
  projectSettings,
}) => getProjectCustomCodeFindings((projectSettings?.meta ?? pages.meta)?.code);

const prePublishAuditChecks: PrePublishAuditCheck[] = [
  checkHtmlContentModel,
  checkDeprecatedWebhookForms,
  checkJsonPropValues,
  checkProjectCustomCode,
  checkBuildIntegrity,
];

const maxAuditFindings = 500;

export const runPrePublishAudit = ({
  pages,
  ...context
}: Omit<PrePublishAuditContext, "pages"> & {
  pages: Pages | undefined;
}): PrePublishAuditFinding[] => {
  if (pages === undefined) {
    return [
      {
        ruleId: "project-data",
        severity: "error",
        message:
          "Project pages are unavailable. Reload the Builder and try again.",
        location: {},
      },
    ];
  }

  const findings: PrePublishAuditFinding[] = [];
  for (const check of prePublishAuditChecks) {
    try {
      findings.push(...check({ ...context, pages }));
    } catch {
      findings.push({
        ruleId: "validation-incomplete",
        severity: "error",
        message:
          "Part of the pre-publish audit could not complete. Review the other findings and try again.",
        location: {},
      });
    }
  }
  return limitPrePublishAuditFindings(findings);
};

export const limitPrePublishAuditFindings = (
  findings: PrePublishAuditFinding[]
): PrePublishAuditFinding[] => {
  if (findings.length <= maxAuditFindings) {
    return findings;
  }
  const omittedCount = findings.length - maxAuditFindings + 1;
  const prioritizedFindings = [
    ...findings.filter(({ severity }) => severity === "error"),
    ...findings.filter(({ ruleId }) => ruleId === "audit-truncated"),
    ...findings.filter(
      ({ severity, ruleId }) =>
        severity !== "error" && ruleId !== "audit-truncated"
    ),
  ];
  return [
    ...prioritizedFindings.slice(0, maxAuditFindings - 1),
    {
      ruleId: "audit-truncated",
      severity: "warning",
      message: `${omittedCount} additional audit findings were omitted from this report.`,
      location: {},
    },
  ];
};

export const formatPrePublishAuditFinding = (
  finding: PrePublishAuditFinding
) => {
  const { pageName, pagePath } = finding.location;
  const prefix =
    finding.severity === "error" ? "Cannot publish" : "Publish warning";
  if (pageName === undefined || pagePath === undefined) {
    return `${prefix}: ${finding.message}`;
  }
  return `${prefix} for "${pageName}" (${pagePath}): ${finding.message}`;
};
