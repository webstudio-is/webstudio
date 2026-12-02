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
import { validateProjectCustomCode } from "./custom-code";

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
  findings: PrePublishAuditFinding[];

  constructor(findings: PrePublishAuditFinding[]) {
    const firstError = findings.find(({ severity }) => severity === "error");
    super(
      firstError === undefined
        ? "Pre-publish audit failed."
        : formatPrePublishAuditFinding(firstError)
    );
    this.name = "PrePublishAuditError";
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

const checkProjectCustomCode: PrePublishAuditCheck = ({ projectSettings }) => {
  const message = validateProjectCustomCode(projectSettings?.meta.code ?? "");
  if (message === undefined) {
    return [];
  }
  return [
    {
      ruleId: "bare-css-in-custom-code",
      severity: "error",
      message,
      location: {},
    },
  ];
};

const prePublishAuditChecks: PrePublishAuditCheck[] = [
  checkProjectCustomCode,
  checkHtmlContentModel,
  checkDeprecatedWebhookForms,
  checkJsonPropValues,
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
