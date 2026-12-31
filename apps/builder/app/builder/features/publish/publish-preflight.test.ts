import { beforeEach, describe, expect, test, vi } from "vitest";
import { draftPersistence } from "~/shared/sync/draft-persistence";
import { runPublishAfterBestEffortChecks } from "./publish-preflight";

describe("runPublishAfterBestEffortChecks", () => {
  const projectId = "project";

  beforeEach(() => {
    draftPersistence.reset(projectId);
    return () => draftPersistence.reset();
  });

  test("includes the selected source when publishing during a save", async () => {
    draftPersistence.begin(projectId, "select-source");
    let savedSource: string | undefined;
    const publish = vi.fn(async () => savedSource);
    const checks = vi.fn(async () => savedSource);
    const result = runPublishAfterBestEffortChecks({
      projectId,
      checks,
      onCheckFailure: vi.fn(),
      publish,
    });

    await Promise.resolve();
    expect(publish).not.toHaveBeenCalled();
    expect(checks).not.toHaveBeenCalled();
    savedSource = "water.frag";
    draftPersistence.complete(projectId, "select-source", true);
    await expect(result).resolves.toBe(savedSource);
    expect(publish).toHaveBeenCalledOnce();
    expect(checks).toHaveBeenCalledOnce();
  });

  test.each(["save-failed", "timeout"])(
    "does not publish the previous draft after a save error (%s)",
    async (reason) => {
      vi.useFakeTimers();
      try {
        draftPersistence.begin(projectId, "edit");
        const publish = vi.fn().mockResolvedValue("publish started");
        const result = runPublishAfterBestEffortChecks({
          projectId,
          checks: vi.fn(),
          onCheckFailure: vi.fn(),
          publish,
        });

        const rejected = expect(result).rejects.toMatchObject({ reason });
        if (reason === "save-failed") {
          draftPersistence.complete(projectId, "edit", false);
        } else {
          await vi.runAllTimersAsync();
        }
        await rejected;
        expect(publish).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    }
  );

  test.each([
    ["error findings", async () => ({ passed: false, findings: ["error"] })],
    [
      "a failed check",
      async () => {
        throw new Error("check failed");
      },
    ],
  ])("publishes after %s", async (_label, checks) => {
    const publish = vi.fn().mockResolvedValue("publish started");

    const result = await runPublishAfterBestEffortChecks({
      projectId,
      checks,
      onCheckFailure: vi.fn(),
      publish,
    });

    expect(result).toBe("publish started");
    expect(publish).toHaveBeenCalledOnce();
  });

  test("starts publishing without waiting for checks to finish", async () => {
    const order: string[] = [];
    const checks = vi.fn(
      () =>
        new Promise<void>(() => {
          order.push("checks started");
        })
    );
    const publish = vi.fn(async () => {
      order.push("publish started");
      return "publish started";
    });

    await expect(
      runPublishAfterBestEffortChecks({
        projectId,
        checks,
        onCheckFailure: vi.fn(),
        publish,
      })
    ).resolves.toBe("publish started");

    expect(order).toEqual(["publish started", "checks started"]);
  });

  test("publishes even if reporting a check failure throws", async () => {
    const publish = vi.fn().mockResolvedValue("publish started");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {
      throw new Error("logging failed");
    });
    let finishReporting!: () => void;
    const reportFinished = new Promise<void>((resolve) => {
      finishReporting = resolve;
    });

    const result = await runPublishAfterBestEffortChecks({
      projectId,
      checks: async () => {
        throw new Error("check failed");
      },
      onCheckFailure: () => {
        finishReporting();
        throw new Error("report failed");
      },
      publish,
    });
    await reportFinished;

    expect(result).toBe("publish started");
    expect(publish).toHaveBeenCalledOnce();
    consoleError.mockRestore();
  });
});
