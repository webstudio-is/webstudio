import type { WebstudioFragment, WebstudioData } from "@webstudio-is/sdk";
import { detectFragmentRootStyleConflicts } from "@webstudio-is/project-build/runtime";
import { builderApi } from "./builder-api";
import type {
  FragmentRootStyleConflictDialogResult,
  RootStyleConflictDialogResult,
} from "./root-style-conflict-dialog";

type ResolveRootStyleConflicts = {
  (params: {
    fragment: WebstudioFragment;
    targetData: WebstudioData;
    allowKeepBoth?: false;
  }): Promise<RootStyleConflictDialogResult | undefined>;
  (params: {
    fragment: WebstudioFragment;
    targetData: WebstudioData;
    allowKeepBoth: true;
  }): Promise<FragmentRootStyleConflictDialogResult | undefined>;
};

export const resolveRootStyleConflicts: ResolveRootStyleConflicts = (async ({
  fragment,
  targetData,
  allowKeepBoth,
}: {
  fragment: WebstudioFragment;
  targetData: WebstudioData;
  allowKeepBoth?: boolean;
}) => {
  const conflicts = detectFragmentRootStyleConflicts({ fragment, targetData });
  if (conflicts.length === 0) {
    return;
  }
  const dialogConflicts = conflicts.map((conflict) => ({
    ...conflict,
    breakpointLabel:
      targetData.breakpoints.get(conflict.existingStyle.breakpointId)?.label ??
      conflict.existingStyle.breakpointId,
  }));
  if (allowKeepBoth === true) {
    return builderApi.showRootStyleConflictDialog(dialogConflicts, {
      allowKeepBoth: true,
    });
  }
  return builderApi.showRootStyleConflictDialog(dialogConflicts);
}) as ResolveRootStyleConflicts;
