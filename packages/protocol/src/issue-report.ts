import { z } from "zod";
import { publicApiEntityIdFields } from "./builder-api/operations";

const issueReportTrigger = z.enum(["user-requested", "automatic-friction"]);

const issueReportCategory = z.enum([
  "tool-failure",
  "incorrect-result",
  "schema-or-docs-mismatch",
  "documented-recovery-failed",
  "undocumented-workaround",
  "hang-or-crash",
  "feature-request",
  "other",
]);

const issueReportReasoningEffort = z.enum([
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "ultra",
  "unknown",
]);

const reportText = z.string().trim().min(1).max(4_000);
const reportItems = z.array(reportText).min(1).max(20);

const issueReportAgent = z
  .object({
    client: z.string().trim().min(1).max(100),
    clientVersion: z.string().trim().min(1).max(100).optional(),
    provider: z.string().trim().min(1).max(100).optional(),
    model: z.string().trim().min(1).max(200),
    reasoningEffort: issueReportReasoningEffort,
  })
  .strict();

const issueReportFailureIssue = z
  .object({
    path: z.array(z.string().max(200)).max(30),
    code: z.string().trim().min(1).max(100),
    constraint: z.string().trim().min(1).max(500),
  })
  .strict();

export const issueReportBrowserAttempt = z
  .object({
    browser: z.enum(["chromium", "chrome", "edge", "brave"]),
    source: z.enum([
      "option",
      "env",
      "path",
      "platform",
      "playwright",
      "chrome-launcher",
    ]),
  })
  .strict();

export const issueReportBrowserSignal = z.enum([
  "SIGABRT",
  "SIGBUS",
  "SIGFPE",
  "SIGHUP",
  "SIGILL",
  "SIGINT",
  "SIGKILL",
  "SIGPIPE",
  "SIGQUIT",
  "SIGSEGV",
  "SIGSYS",
  "SIGTERM",
  "SIGTRAP",
]);

const issueReportId = z
  .string()
  .min(1)
  .max(160)
  .regex(/^[A-Za-z0-9_-]+$/);

const sensitiveIdField =
  /^(?:auth|access|api|session|token|customer|user)|secret|password|credential|private/i;

export const issueReportEntityIdField = z.enum(
  [...publicApiEntityIdFields].filter((field) => !sensitiveIdField.test(field))
);

export const issueReportEntityId = z
  .object({ field: issueReportEntityIdField, id: issueReportId })
  .strict();

export const issueReportErrorType = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9]{0,99}(Error|Exception)$/);

export const issueReportRequestId = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);

export const issueReportRecentTargetSchema = z
  .object({
    tool: z.string().trim().min(1).max(160),
    entityIds: z.array(issueReportEntityId).min(1).max(20),
  })
  .strict();

export const issueReportRecentFailureSchema = z
  .object({
    tool: z.string().trim().min(1).max(160),
    code: z.string().trim().min(1).max(160),
    errorType: issueReportErrorType.optional(),
    requestId: issueReportRequestId.optional(),
    httpStatus: z.number().int().min(100).max(599).optional(),
    elapsedMs: z.number().int().nonnegative().optional(),
    entityIds: z.array(issueReportEntityId).max(20).optional(),
    issues: z.array(issueReportFailureIssue).max(30).optional(),
    response: z
      .object({
        format: z.enum(["json", "html", "other"]),
        envelope: z.enum(["result", "error", "other", "missing"]),
        batchSize: z.number().int().min(0).max(1_000).optional(),
      })
      .strict()
      .optional(),
    browser: z
      .object({
        exitSignal: issueReportBrowserSignal.optional(),
        exitCode: z.number().int().min(0).max(255).optional(),
        attempts: z.array(issueReportBrowserAttempt).max(10).optional(),
      })
      .strict()
      .optional(),
    previewInstall: z
      .object({
        processErrorCode: z
          .string()
          .regex(/^[A-Z][A-Z0-9_]{0,159}$/)
          .optional(),
        exitCode: z.number().int().min(0).max(255).optional(),
        terminated: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

const issueReportSession = z
  .object({
    staleNamespaces: z.array(z.string().max(100)).max(50),
    missingNamespaces: z.array(z.string().max(100)).max(50),
    invalidatedNamespaces: z.array(z.string().max(100)).max(50),
  })
  .strict();

const issueReportPreview = z
  .object({
    stale: z.boolean(),
    hasRenderedVersion: z.boolean(),
    renderedVersionMatchesSession: z.boolean().optional(),
  })
  .strict();

const issueReportRuntime = z
  .object({
    cliVersion: z.string().trim().min(1).max(100),
    nodeVersion: z.string().trim().min(1).max(100),
    os: z.string().trim().min(1).max(100),
    osVersion: z.string().trim().min(1).max(100),
    architecture: z.string().trim().min(1).max(100),
    executionMode: z.enum(["mcp"]),
    apiContractVersion: z.string().trim().min(1).max(100),
    serverApiContractVersion: z.string().trim().min(1).max(100).optional(),
    bundleVersion: z.string().trim().min(1).max(100).optional(),
    projectId: issueReportId.optional(),
    recentFailure: issueReportRecentFailureSchema.optional(),
    recentTargets: z.array(issueReportRecentTargetSchema).max(3).optional(),
    session: issueReportSession.optional(),
    preview: issueReportPreview.optional(),
  })
  .strict()
  .describe(
    "CLI-collected runtime metadata with the project ID and bounded entity IDs from recent tool inputs; no raw arguments, URLs, credentials, or customer content."
  );

const issueReportContent = z
  .object({
    userStory: reportText,
    summary: reportText,
    attemptedWorkflow: reportItems,
    expectedBehavior: reportText,
    actualResult: reportText,
    recoveryAttempts: reportItems,
    userImpact: reportText,
    technicalContext: reportText,
    acceptanceCriteria: reportItems,
  })
  .strict();

export const issueReportInput = z
  .object({
    trigger: issueReportTrigger,
    category: issueReportCategory,
    deduplicationKey: z
      .string()
      .trim()
      .min(3)
      .max(160)
      .regex(/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/)
      .describe(
        "Stable lowercase anonymous technical slug without user, project, resource, or domain identifiers."
      ),
    title: z.string().trim().min(1).max(160),
    agent: issueReportAgent,
    runtime: issueReportRuntime.optional(),
    report: issueReportContent,
    contribution: z
      .object({
        approved: z
          .literal(true)
          .describe("The user reviewed and approved this exact submission."),
        baseCommit: z.string().regex(/^[a-f0-9]{40}$/),
        patch: z.string().min(1).max(40_000),
        reproduction: reportText,
        tests: reportText,
      })
      .strict()
      .optional()
      .describe(
        "A user-reviewed proposed fix. Exclude credentials and private project data."
      ),
  })
  .strict()
  .describe(
    "LLM-authored technical report. The CLI attaches the project ID and recognized IDs from recent tool inputs. Generalize all other context; exclude names, URLs, credentials, customer content, and raw tool data."
  );

export const issueReportResult = z
  .object({
    status: z.enum(["created", "existing"]),
    issueNumber: z.number().int().positive(),
    issueUrl: z.string().url(),
  })
  .strict();

export type IssueReportInput = z.infer<typeof issueReportInput>;
export type IssueReportResult = z.infer<typeof issueReportResult>;
export type IssueReportRuntime = z.infer<typeof issueReportRuntime>;
export type IssueReportRecentFailure = z.infer<
  typeof issueReportRecentFailureSchema
>;
export type IssueReportRecentTarget = z.infer<
  typeof issueReportRecentTargetSchema
>;
