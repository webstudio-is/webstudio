import { draftPersistence } from "~/shared/sync/draft-persistence";

export const runPublishAfterBestEffortChecks = async <T>({
  projectId,
  checks,
  onCheckFailure,
  publish,
}: {
  projectId: string;
  checks: () => Promise<unknown>;
  onCheckFailure: (error: unknown) => void;
  publish: () => Promise<T>;
}): Promise<T> => {
  // Both diagnostics and the build read the saved draft on the server.
  if (draftPersistence.isActive(projectId)) {
    await draftPersistence.wait(projectId, {
      signal: new AbortController().signal,
    });
  }

  const reportFailure = (error: unknown) => {
    try {
      onCheckFailure(error);
    } catch (reportError) {
      try {
        console.error("Could not report publish diagnostics", reportError);
      } catch {}
    }
  };

  void Promise.resolve().then(checks).catch(reportFailure);
  return publish();
};
