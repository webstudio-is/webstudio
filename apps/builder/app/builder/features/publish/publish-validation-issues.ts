import {
  getProjectCustomCodeValidation,
  type PrePublishAuditFinding,
} from "@webstudio-is/project-build/runtime";

type MissingResourceIssueSource = {
  source: "dataSource" | "prop";
  id: string;
  resourceId: string;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const getErrorIssues = (error: unknown): unknown[] =>
  isRecord(error) && isRecord(error.data) && Array.isArray(error.data.issues)
    ? error.data.issues
    : [];

export const getMissingResourceIssueSources = (
  error: unknown
): MissingResourceIssueSource[] => {
  const issues = getErrorIssues(error);
  const sources: MissingResourceIssueSource[] = [];
  for (const issue of issues) {
    if (
      !isRecord(issue) ||
      issue.type !== "missingResource" ||
      typeof issue.resourceId !== "string"
    ) {
      return [];
    }
    const source =
      typeof issue.dataSourceId === "string"
        ? { source: "dataSource" as const, id: issue.dataSourceId }
        : typeof issue.propId === "string"
          ? { source: "prop" as const, id: issue.propId }
          : undefined;
    if (source === undefined) {
      return [];
    }
    sources.push({ ...source, resourceId: issue.resourceId });
  }
  return sources;
};

const isMatchedServerValidationError = (
  error: unknown,
  audit: readonly PrePublishAuditFinding[],
  customCode?: string
) => {
  const issueSources = getMissingResourceIssueSources(error);
  if (
    issueSources.length > 0 &&
    issueSources.every(({ source, id, resourceId }) =>
      audit.some(
        (finding) =>
          finding.severity === "error" &&
          finding.ruleId === "resource-integrity" &&
          finding.location.resourceId === resourceId &&
          (source === "dataSource"
            ? finding.location.dataSourceId === id
            : finding.location.propId === id)
      )
    )
  ) {
    return true;
  }

  const serverIssues = getErrorIssues(error);
  if (serverIssues.length === 0) {
    return false;
  }
  const localIssues = getProjectCustomCodeValidation(customCode, {
    blockingOnly: true,
  }).issues;
  return (
    serverIssues.length === localIssues.length &&
    serverIssues.every((issue, index) => {
      const local = localIssues[index];
      return (
        isRecord(issue) &&
        issue.type === "projectCustomCode" &&
        issue.code === local.code &&
        issue.id === local.id &&
        issue.inputHash === local.inputHash &&
        audit.some(
          (finding) =>
            finding.severity === "error" && finding.ruleId === local.code
        )
      );
    })
  );
};

export const queryServerPublishValidation = async <Result>({
  audit,
  customCode,
  query,
}: {
  audit: readonly PrePublishAuditFinding[];
  customCode?: string;
  query: () => Promise<Result>;
}): Promise<
  { matchedAuditError: true } | { matchedAuditError: false; result: Result }
> => {
  try {
    return { matchedAuditError: false, result: await query() };
  } catch (error) {
    if (isMatchedServerValidationError(error, audit, customCode)) {
      return { matchedAuditError: true };
    }
    throw error;
  }
};
