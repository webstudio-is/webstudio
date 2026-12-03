import {
  globalProgress,
  type GlobalProgressTask,
} from "@webstudio-is/design-system";
import { builderApi } from "./builder-api";

const noopTask: GlobalProgressTask = {
  set: () => {},
  complete: () => {},
  fail: () => {},
};

export const startGlobalProgress = (
  initialValue?: number
): GlobalProgressTask => {
  if (typeof window === "undefined" || builderApi.isInitialized() === false) {
    return globalProgress.start(initialValue);
  }
  return builderApi.globalProgress.start(initialValue) ?? noopTask;
};
