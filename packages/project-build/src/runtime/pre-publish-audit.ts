import { parse as parseJavaScript } from "acorn";
import * as csstree from "css-tree";
import { defaultTreeAdapter, html, type DefaultTreeAdapterMap } from "parse5";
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
import {
  getHtmlChildNodes,
  htmlCodeMaxChars,
  inspectHtmlFragment,
} from "./html-fragment";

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

  if (code.length > htmlCodeMaxChars) {
    addFinding("max-length", "Custom code exceeds 50,000 characters.");
    return { findings, issues };
  }

  if (isBareCssStylesheet(code)) {
    addFinding("bare-css", bareCssInProjectCustomCodeMessage, {
      ruleId: "bare-css-in-custom-code",
      severity: "warning",
    });
    return { findings, issues };
  }

  // Parse as a <head> HTML fragment with scriptingEnabled: false to match
  // htmlToJsx while applying non-blocking head-placement warnings.
  const { fragment, parseErrors, hasStructuralError, disallowedHeadTagNames } =
    inspectHtmlFragment(code, {
      context: "head",
      scriptingEnabled: false,
    });

  if (hasStructuralError) {
    addFinding("html-validation", htmlValidationErrorMessage);
    return { findings, issues };
  }

  let hasBareCss = false;
  let hasNonCssText = false;
  for (const child of fragment.childNodes) {
    if (defaultTreeAdapter.isTextNode(child)) {
      if (trimAsciiWhitespace(child.value).length === 0) {
        continue;
      }
      if (isBareCssStylesheet(child.value)) {
        hasBareCss = true;
      } else {
        hasNonCssText = true;
      }
    }
  }

  if (hasBareCss) {
    addFinding("bare-css", bareCssInProjectCustomCodeMessage, {
      ruleId: "bare-css-in-custom-code",
      severity: "warning",
    });
  } else if (hasNonCssText || parseErrors.length > 0) {
    addFinding("html-validation", htmlValidationErrorMessage, {
      severity: "warning",
    });
  }
  for (const tagName of disallowedHeadTagNames) {
    addFinding(
      `non-head-element:${tagName}`,
      `Placing <${tagName}> element inside a <head> violates HTML spec.`,
      { severity: "warning" }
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

  visitNodes(fragment.childNodes);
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
