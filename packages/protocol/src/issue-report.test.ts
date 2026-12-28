import { describe, expect, test } from "vitest";
import { z } from "zod";
import { issueReportEntityIdField, issueReportInput } from "./issue-report";

const report = {
  trigger: "user-requested",
  category: "schema-or-docs-mismatch",
  deduplicationKey: "update-props-input-contract",
  title: "fix: Clarify the update-props input contract",
  agent: {
    client: "Codex",
    provider: "OpenAI",
    model: "gpt-5.6-sol",
    reasoningEffort: "medium",
  },
  runtime: {
    cliVersion: "1.2.3",
    nodeVersion: "22.14.0",
    os: "linux",
    osVersion: "6",
    architecture: "arm64",
    executionMode: "mcp",
    apiContractVersion: "public-api:client",
    bundleVersion: "bundle:client",
    recentFailure: {
      tool: "preview.start",
      code: "PROJECT_BUNDLE_INVALID",
      issues: [
        {
          path: ["assets", "0", "type"],
          code: "invalid_value",
          constraint: 'one of "font"|"image"|"video"|"file"',
        },
      ],
    },
  },
  report: {
    userStory:
      "As a Webstudio user, I want an agent to update component properties through MCP so routine edits complete without corrective retries.",
    summary:
      "A property update required multiple attempts because the initially inferred input shape was rejected.",
    attemptedWorkflow: [
      "Inspect the target component.",
      "Attempt the property update with the advertised tool.",
    ],
    expectedBehavior:
      "The exposed contract should make the accepted input structure unambiguous.",
    actualResult:
      "The first call returned BAD_REQUEST and required separate schema inspection.",
    recoveryAttempts: [
      "Inspect the tool contract and retry with corrected input nesting.",
    ],
    userImpact: "A routine edit required extra discovery and tool calls.",
    technicalContext:
      "The problem involved update-props input validation and the values field.",
    acceptanceCriteria: [
      "The exposed schema matches runtime validation.",
      "A regression test covers the corrected workflow.",
    ],
  },
} as const;

describe("issue report contract", () => {
  test("requires explicit approval and a base commit for a proposed patch", () => {
    const contribution = {
      approved: true,
      baseCommit: "a".repeat(40),
      patch: "diff --git a/test b/test\n+fixed\n",
      reproduction:
        "The original case failed before the change and passed after it.",
      tests: "The regression test passed.",
    };
    expect(
      issueReportInput.parse({ ...report, contribution }).contribution
    ).toEqual(contribution);
    expect(
      issueReportInput.safeParse({
        ...report,
        contribution: { ...contribution, approved: false },
      }).success
    ).toBe(false);
    expect(
      issueReportInput.safeParse({
        ...report,
        contribution: { ...contribution, baseCommit: "main" },
      }).success
    ).toBe(false);
    expect(
      issueReportInput.safeParse({
        ...report,
        contribution: { ...contribution, patch: "x".repeat(40_001) },
      }).success
    ).toBe(false);
  });
  test("preserves the negotiated server contract alongside the CLI contract", () => {
    const runtime = {
      ...report.runtime,
      serverApiContractVersion: "public-api:server",
    };
    expect(issueReportInput.parse({ ...report, runtime }).runtime).toEqual(
      runtime
    );
  });

  test("advertised entity ID fields enforce the privacy rule", () => {
    const schema = z.toJSONSchema(issueReportEntityIdField);
    expect(schema.enum).toContain("pageId");
    expect(schema.enum).toContain("sourceSlotId");
    expect(schema.enum).not.toContain("authTokenId");
    expect(schema.enum).not.toContain("billingSecretId");
  });

  test("accepts bounded project and entity IDs but rejects arbitrary input data", () => {
    const runtime = {
      ...report.runtime,
      projectId: "project-123",
      recentFailure: {
        ...report.runtime.recentFailure,
        entityIds: [
          { field: "pageId", id: "page-123" },
          { field: "instanceId", id: "instance_123" },
          { field: "sourceSlotId", id: "slot-123" },
          { field: "designTokenId", id: "token-123" },
        ],
      },
    };
    expect(issueReportInput.parse({ ...report, runtime }).runtime).toEqual(
      runtime
    );
    expect(() =>
      issueReportInput.parse({
        ...report,
        runtime: { ...runtime, projectId: "https://secret.example.com" },
      })
    ).toThrow();
    expect(() =>
      issueReportInput.parse({
        ...report,
        runtime: {
          ...runtime,
          recentFailure: {
            ...runtime.recentFailure,
            entityIds: [{ field: "authTokenId", id: "private" }],
          },
        },
      })
    ).toThrow();
  });

  test("accepts only safe IDs for recent targeted tools", () => {
    const recentTarget = {
      tool: "screenshot",
      entityIds: [{ field: "pageId", id: "page-123" }],
    };
    expect(
      issueReportInput.parse({
        ...report,
        runtime: { ...report.runtime, recentTargets: [recentTarget] },
      }).runtime?.recentTargets
    ).toEqual([recentTarget]);
    expect(() =>
      issueReportInput.parse({
        ...report,
        runtime: {
          ...report.runtime,
          recentTargets: [
            {
              ...recentTarget,
              path: "/private-page?authToken=secret",
            },
          ],
        },
      })
    ).toThrow();
  });
  test("accepts a complete anonymous LLM-authored report", () => {
    expect(issueReportInput.parse(report)).toEqual(report);
  });

  test("requires every user-workflow section", () => {
    const { expectedBehavior: _expectedBehavior, ...incomplete } =
      report.report;

    expect(() =>
      issueReportInput.parse({ ...report, report: incomplete })
    ).toThrow();
  });

  test("restricts deduplication keys to anonymous technical slugs", () => {
    expect(() =>
      issueReportInput.parse({
        ...report,
        deduplicationKey: "project/123@example.com",
      })
    ).toThrow();
  });

  test("accepts bounded response, browser, and preview diagnostics but no raw payloads", () => {
    const failure = {
      ...report.runtime.recentFailure,
      errorType: "AssetRevisionConflictError",
      requestId: "abc123-LIS",
      response: { format: "json", envelope: "result", batchSize: 1 },
      browser: {
        exitSignal: "SIGABRT",
        attempts: [{ browser: "chromium", source: "path" }],
      },
      previewInstall: { processErrorCode: "ETIMEDOUT", terminated: true },
    };
    expect(
      issueReportInput.parse({
        ...report,
        runtime: { ...report.runtime, recentFailure: failure },
      }).runtime?.recentFailure
    ).toEqual(failure);
    expect(() =>
      issueReportInput.parse({
        ...report,
        runtime: {
          ...report.runtime,
          recentFailure: { ...failure, responseBody: "private content" },
        },
      })
    ).toThrow();
    expect(() =>
      issueReportInput.parse({
        ...report,
        runtime: {
          ...report.runtime,
          recentFailure: { ...failure, requestId: "https://private.example" },
        },
      })
    ).toThrow();
    expect(() =>
      issueReportInput.parse({
        ...report,
        runtime: {
          ...report.runtime,
          recentFailure: {
            ...failure,
            browser: {
              attempts: [
                {
                  browser: "chromium",
                  source: "path",
                  path: "/private/browser",
                },
              ],
            },
          },
        },
      })
    ).toThrow();
    expect(() =>
      issueReportInput.parse({
        ...report,
        runtime: {
          ...report.runtime,
          recentFailure: {
            ...failure,
            previewInstall: { stderr: "private registry token" },
          },
        },
      })
    ).toThrow();
  });
});
