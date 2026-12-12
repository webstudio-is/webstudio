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
  const issueSources = issues.flatMap((issue): MissingResourceIssueSource[] => {
    if (
      !isRecord(issue) ||
      issue.type !== "missingResource" ||
      typeof issue.resourceId !== "string"
    ) {
      return [];
    }
    if (typeof issue.dataSourceId === "string") {
      return [
        {
          source: "dataSource",
          id: issue.dataSourceId,
          resourceId: issue.resourceId,
        },
      ];
    }
    if (typeof issue.propId === "string") {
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
  const customCodeIssues = issues.flatMap((issue): ProjectCustomCodeIssue[] =>
    isRecord(issue) &&
    issue.type === "projectCustomCode" &&
    (issue.code === "project-custom-code" ||
      issue.code === "bare-css-in-custom-code") &&
    typeof issue.id === "string" &&
    issue.id.length > 0 &&
    typeof issue.inputHash === "string" &&
    issue.inputHash.length > 0
      ? [
          {
            type: "projectCustomCode",
            code: issue.code,
            id: issue.id,
            inputHash: issue.inputHash,
          },
        ]
      : []
  );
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
  const localIssues = [...getProjectCustomCodeValidation(customCode).issues];
  const localAuditErrors = audit.filter(({ severity }) => severity === "error");
  return serverCustomCodeIssues.every((serverIssue) => {
    const localIndex = localIssues.findIndex(
      (local) =>
        local.code === serverIssue.code &&
        local.id === serverIssue.id &&
        local.inputHash === serverIssue.inputHash
    );
    const auditIndex = localAuditErrors.findIndex(
      ({ ruleId }) => ruleId === serverIssue.code
    );
    if (localIndex === -1 || auditIndex === -1) {
      return false;
    }
    localIssues.splice(localIndex, 1);
    localAuditErrors.splice(auditIndex, 1);
    return true;
  });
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
