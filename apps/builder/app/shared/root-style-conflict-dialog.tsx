import { atom } from "nanostores";
import { useStore } from "@nanostores/react";
import {
  hyphenateProperty,
  isKeyframesProperty,
  toValue,
} from "@webstudio-is/css-engine";
import type {
  FragmentRootStyleConflictResolution,
  RootStyleConflict,
  RootStyleConflictResolution,
} from "@webstudio-is/project-build/runtime";
import { ConflictResolutionDialog } from "./conflict-resolution-dialog";

export type RootStyleConflictDialogResult =
  | RootStyleConflictResolution
  | "cancel";
export type FragmentRootStyleConflictDialogResult =
  | FragmentRootStyleConflictResolution
  | "cancel";
export type RootStyleConflictDialogConflict = Pick<
  RootStyleConflict,
  "existingStyle" | "incomingStyle"
> & { breakpointLabel: string };

const baseConflictResolutionOptions = [
  {
    value: "ours",
    label: "Keep existing",
    description: "Preserve your project's current global style values",
  },
  {
    value: "theirs",
    label: "Use incoming",
    description: "Replace conflicting global style values with pasted values",
  },
] as const satisfies ReadonlyArray<{
  value: RootStyleConflictResolution;
  label: string;
  description: string;
}>;

const keyframeConflictResolutionOptions = [
  ...baseConflictResolutionOptions,
  {
    value: "keepBoth",
    label: "Keep both",
    description:
      "Keep existing keyframes and rename incoming conflicting keyframes",
  },
] as const satisfies ReadonlyArray<{
  value: FragmentRootStyleConflictResolution;
  label: string;
  description: string;
}>;

type DialogState =
  | {
      conflicts: RootStyleConflictDialogConflict[];
      allowKeepBoth: boolean;
      resolution: FragmentRootStyleConflictResolution;
      resolve: (result: FragmentRootStyleConflictDialogResult) => void;
    }
  | undefined;

const $dialogState = atom<DialogState>(undefined);

type ShowRootStyleConflictDialog = {
  (
    conflicts: RootStyleConflictDialogConflict[]
  ): Promise<RootStyleConflictDialogResult>;
  (
    conflicts: RootStyleConflictDialogConflict[],
    options: { allowKeepBoth?: false }
  ): Promise<RootStyleConflictDialogResult>;
  (
    conflicts: RootStyleConflictDialogConflict[],
    options: { allowKeepBoth: true }
  ): Promise<FragmentRootStyleConflictDialogResult>;
};

export const showRootStyleConflictDialog: ShowRootStyleConflictDialog = ((
  conflicts: RootStyleConflictDialogConflict[],
  options?: { allowKeepBoth?: boolean }
): Promise<FragmentRootStyleConflictDialogResult> =>
  new Promise((resolve) => {
    $dialogState.get()?.resolve("cancel");
    $dialogState.set({
      conflicts,
      allowKeepBoth: options?.allowKeepBoth === true,
      resolution: "ours",
      resolve,
    });
  })) as ShowRootStyleConflictDialog;

export const RootStyleConflictDialog = () => {
  const dialogState = useStore($dialogState);
  if (dialogState === undefined) {
    return;
  }

  const { conflicts, allowKeepBoth, resolution, resolve } = dialogState;
  const handleClose = () => {
    if ($dialogState.get()?.resolve === resolve) {
      $dialogState.set(undefined);
    }
  };
  const handleCancel = () => {
    resolve("cancel");
    handleClose();
  };
  if (conflicts.length === 0) {
    return null;
  }

  const canKeepBoth =
    allowKeepBoth &&
    conflicts.some((conflict) =>
      isKeyframesProperty(conflict.incomingStyle.property)
    );
  const options = canKeepBoth
    ? keyframeConflictResolutionOptions
    : baseConflictResolutionOptions;

  return (
    <ConflictResolutionDialog
      title="Global style conflict detected"
      description={
        conflicts.length === 1
          ? "A pasted global style conflicts with an existing value. Global styles affect every page."
          : `${conflicts.length} pasted global styles conflict with existing values. Global styles affect every page.`
      }
      detailsLabel="Show conflicting styles"
      details={conflicts
        .map(({ existingStyle, incomingStyle, breakpointLabel }) => {
          const property = hyphenateProperty(incomingStyle.property);
          const state =
            incomingStyle.state === undefined ? "" : `, ${incomingStyle.state}`;
          return `${property} (${breakpointLabel}${state}): ${toValue(existingStyle.value)} → ${toValue(incomingStyle.value)}`;
        })
        .join("; ")}
      resolution={resolution}
      options={options}
      onResolutionChange={(nextResolution) => {
        if ($dialogState.get()?.resolve === resolve) {
          $dialogState.set({
            conflicts,
            allowKeepBoth,
            resolution: nextResolution,
            resolve,
          });
        }
      }}
      onResolve={() => {
        resolve(resolution);
        handleClose();
      }}
      onCancel={handleCancel}
    />
  );
};
