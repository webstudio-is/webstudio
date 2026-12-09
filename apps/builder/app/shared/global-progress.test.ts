import { afterAll, afterEach, expect, test, vi } from "vitest";
import { globalProgress } from "@webstudio-is/design-system";
import { __testing__ as builderApiTesting } from "./builder-api";
import { startGlobalProgress } from "./global-progress";

afterAll(builderApiTesting.useLocalApi());

afterEach(() => {
  vi.restoreAllMocks();
  globalProgress.reset();
});

test("startGlobalProgress is a no-op when builderApi is uninitialized", () => {
  const settling = globalProgress.start(10);
  settling.complete();
  const seenValues: number[] = [];
  const unsubscribe = globalProgress.subscribe(() => {
    seenValues.push(globalProgress.getSnapshot().value);
  });

  try {
    vi.spyOn(builderApiTesting.api, "isInitialized").mockReturnValue(false);
    const task = startGlobalProgress(10);
    task.set(50);
    task.complete();
    task.fail();

    expect(seenValues).toEqual([]);
    expect(globalProgress.getSnapshot()).toEqual({
      value: 100,
      activeCount: 0,
    });
  } finally {
    unsubscribe();
  }
});
