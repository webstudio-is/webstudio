import {
  getProjectCustomCodeValidation,
  type PrePublishAuditFinding,
  type ProjectCustomCodeIssue,
} from "@webstudio-is/project-build/runtime";

export type MissingResourceIssueSource = {
  source: "dataSource" | "prop";
  id: string;
  resourceId: string;
};

const getErrorIssues = (error: unknown): unknown[] => {
  if (typeof error !== "object" || error === null || !("data" in error)) {
    return [];
  }
  const data = error.data;
  if (typeof data !== "object" || data === null || !("issues" in data)) {
    return [];
  }
  return Array.isArray(data.issues) ? data.issues : [];
};

export const getMissingResourceIssueSources = (
  error: unknown
): MissingResourceIssueSource[] => {
  const issues = getErrorIssues(error);
  const issueSources = issues.flatMap((issue): MissingResourceIssueSource[] => {
    if (
      typeof issue !== "object" ||
      issue === null ||
      !("type" in issue) ||
      issue.type !== "missingResource"
    ) {
      return [];
    }
    if (
      "dataSourceId" in issue &&
      typeof issue.dataSourceId === "string" &&
      "resourceId" in issue &&
      typeof issue.resourceId === "string"
    ) {
      return [
        {
          source: "dataSource",
          id: issue.dataSourceId,
          resourceId: issue.resourceId,
        },
      ];
    }
    if (
      "propId" in issue &&
      typeof issue.propId === "string" &&
      "resourceId" in issue &&
      typeof issue.resourceId === "string"
    ) {
      return [
        { source: "prop", id: issue.propId, resourceId: issue.resourceId },
      ];
    }
    return [];
  });
  return issueSources.length === issues.length ? issueSources : [];
};

export const getProjectCustomCodeIssues = (
  error: unknown
): ProjectCustomCodeIssue[] => {
  const issues = getErrorIssues(error);
  const customCodeIssues = issues.flatMap((issue): ProjectCustomCodeIssue[] => {
    if (
      typeof issue === "object" &&
      issue !== null &&
      "type" in issue &&
      issue.type === "projectCustomCode" &&
      "code" in issue &&
      (issue.code === "project-custom-code" ||
        issue.code === "bare-css-in-custom-code") &&
      "id" in issue &&
      typeof issue.id === "string" &&
      issue.id.length > 0 &&
      "inputHash" in issue &&
      typeof issue.inputHash === "string" &&
      issue.inputHash.length > 0
    ) {
      return [
        {
          type: "projectCustomCode",
          code: issue.code,
          id: issue.id,
          inputHash: issue.inputHash,
        },
      ];
    }
    return [];
  });
  return customCodeIssues.length === issues.length ? customCodeIssues : [];
};

export const isMatchedServerValidationError = (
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

  const serverCustomCodeIssues = getProjectCustomCodeIssues(error);
  if (serverCustomCodeIssues.length === 0) {
    return false;
  }
  const localCustomCodeIssues =
    getProjectCustomCodeValidation(customCode).issues;
  if (localCustomCodeIssues.length === 0) {
    return false;
  }
  const remainingLocalIssues = [...localCustomCodeIssues];
  const matchedCodes = new Map<string, number>();
  for (const serverIssue of serverCustomCodeIssues) {
    const matchIndex = remainingLocalIssues.findIndex(
      (localIssue) =>
        localIssue.code === serverIssue.code &&
        localIssue.id === serverIssue.id &&
        localIssue.inputHash === serverIssue.inputHash
    );
    if (matchIndex === -1) {
      return false;
    }
    remainingLocalIssues.splice(matchIndex, 1);
    matchedCodes.set(
      serverIssue.code,
      (matchedCodes.get(serverIssue.code) ?? 0) + 1
    );
  }
  for (const [code, requiredCount] of matchedCodes) {
    const localAuditCount = audit.filter(
      (finding) => finding.severity === "error" && finding.ruleId === code
    ).length;
    if (localAuditCount < requiredCount) {
      return false;
    }
  }
  return true;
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
