import type { CssProperty, StyleValue } from "@webstudio-is/css-engine";
import { camelCaseProperty } from "@webstudio-is/css-data";
import {
  $selectedBreakpoint,
  $selectedOrLastStyleSourceSelector,
  $selectedStyleSource,
} from "~/shared/nano-states";
import { $ephemeralStyles } from "~/canvas/stores";
import { $selectedInstance } from "~/shared/nano-states";
import { isStyleSourceLocked } from "@webstudio-is/project-build/runtime";
import {
  executeRuntimeMutationSequence,
  type RuntimeMutationOperation,
} from "~/shared/instance-utils/data";

export type StyleUpdate =
  | {
      operation: "delete";
      property: CssProperty;
      stateless?: boolean;
      breakpoint?: string;
      state?: string;
    }
  | {
      operation: "set";
      property: CssProperty;
      value: StyleValue;
      stateless?: boolean;
      breakpoint?: string;
      state?: string;
      listed?: boolean;
    };

export type StyleUpdateOptions = {
  isEphemeral?: boolean;
  listed?: boolean;
  stateless?: boolean;
};

export type SetValue = (
  style: StyleValue,
  options?: StyleUpdateOptions
) => void;

export type SetProperty = (property: CssProperty) => SetValue;

export type DeleteProperty = (
  property: CssProperty,
  options?: StyleUpdateOptions
) => void;

export type CreateBatchUpdate = () => {
  setProperty: (
    property: CssProperty,
    options?: { stateless?: boolean }
  ) => (style: StyleValue) => void;
  deleteProperty: (
    property: CssProperty,
    options?: { stateless?: boolean }
  ) => void;
  publish: (options?: StyleUpdateOptions) => void;
};

export const publishStyleUpdates = (
  updates: StyleUpdate[],
  options: StyleUpdateOptions = { isEphemeral: false }
) => {
  const type = options.isEphemeral ? "preview" : "update";
  publishUpdates(type, updates, options);
};

const publishUpdates = (
  type: "update" | "preview",
  updates: StyleUpdate[],
  options: StyleUpdateOptions
) => {
  if (updates.length === 0) {
    return;
  }

  const selectedInstance = $selectedInstance.get();
  const selectedBreakpoint = $selectedBreakpoint.get();
  const selectedStyleSource = $selectedStyleSource.get();
  const styleSourceSelector = $selectedOrLastStyleSourceSelector.get();

  if (
    selectedInstance === undefined ||
    selectedBreakpoint === undefined ||
    selectedStyleSource === undefined ||
    styleSourceSelector === undefined
  ) {
    return;
  }

  if (isStyleSourceLocked(selectedStyleSource)) {
    if (type === "preview") {
      $ephemeralStyles.set([]);
    }
    return;
  }

  const resolveTarget = (update: StyleUpdate) => {
    const rawState =
      update.stateless || options.stateless
        ? undefined
        : (update.state ?? styleSourceSelector.state);
    const state =
      rawState !== undefined && rawState !== "" ? rawState : undefined;
    return {
      breakpoint: update.breakpoint ?? selectedBreakpoint.id,
      state,
    };
  };

  if (type === "preview") {
    const ephemeralStyles: ReturnType<typeof $ephemeralStyles.get> = [];
    for (const update of updates) {
      if (update.operation === "set") {
        const { breakpoint, state } = resolveTarget(update);
        ephemeralStyles.push({
          breakpointId: breakpoint,
          styleSourceId: styleSourceSelector.styleSourceId,
          state,
          property: camelCaseProperty(update.property),
          value: update.value,
          listed: update.listed ?? options.listed,
        });
      }
    }
    $ephemeralStyles.set(ephemeralStyles);
    return;
  }

  $ephemeralStyles.set([]);
  const instanceId = selectedInstance.id;
  const setUpdates = updates.filter((update) => update.operation === "set");
  const deleteUpdates = updates.filter(
    (update) => update.operation === "delete"
  );

  // Run deletions before updates inside the atomic mutation sequence so
  // replacing a key or rewriting a shorthand (including shorthands kept
  // unexpanded due to var()) never deletes the newly written value.
  const operations: RuntimeMutationOperation[] = [];
  if (deleteUpdates.length > 0) {
    const inputDeletions = deleteUpdates.map((update) => {
      const { breakpoint, state } = resolveTarget(update);
      return {
        instanceId,
        breakpoint,
        ...(state !== undefined ? { state } : {}),
        property: camelCaseProperty(update.property),
      };
    });
    operations.push({
      id:
        selectedStyleSource.type === "local"
          ? "styles.deleteDeclarations"
          : "styles.deleteSelectedDeclarations",
      input: {
        deletions:
          selectedStyleSource.type === "local"
            ? inputDeletions
            : inputDeletions.map((deletion) => ({
                ...deletion,
                styleSourceId: selectedStyleSource.id,
              })),
      },
    });
  }

  if (setUpdates.length > 0) {
    const inputUpdates = setUpdates.map((update) => {
      const { breakpoint, state } = resolveTarget(update);
      const listed = update.listed ?? options.listed;
      return {
        instanceId,
        breakpoint,
        ...(state !== undefined ? { state } : {}),
        property: camelCaseProperty(update.property),
        value: update.value,
        ...(listed !== undefined ? { listed } : {}),
      };
    });
    operations.push({
      id:
        selectedStyleSource.type === "local"
          ? "styles.updateDeclarations"
          : "styles.updateSelectedDeclarations",
      input: {
        updates:
          selectedStyleSource.type === "local"
            ? inputUpdates
            : inputUpdates.map((update) => ({
                ...update,
                styleSourceId: selectedStyleSource.id,
              })),
      },
    });
  }
  executeRuntimeMutationSequence(operations);
};

export const setProperty: SetProperty = (property) => {
  return (value, options: StyleUpdateOptions = { isEphemeral: false }) => {
    if (value.type !== "invalid") {
      const updates = [{ operation: "set" as const, property, value }];
      const type = options.isEphemeral ? "preview" : "update";
      publishUpdates(type, updates, options);
    }
  };
};

export const deleteProperty = (
  property: CssProperty,
  options: StyleUpdateOptions = { isEphemeral: false }
) => {
  const updates = [{ operation: "delete" as const, property }];
  const type = options.isEphemeral ? "preview" : "update";
  publishUpdates(type, updates, options);
};

export const createBatchUpdate = () => {
  let updates: StyleUpdate[] = [];

  const setProperty = (
    property: CssProperty,
    options?: { stateless?: boolean }
  ) => {
    const setValue = (value: StyleValue) => {
      if (value.type === "invalid") {
        return;
      }
      updates.push({
        operation: "set",
        property,
        value,
        stateless: options?.stateless,
      });
    };
    return setValue;
  };

  const deleteProperty = (
    property: CssProperty,
    options?: { stateless?: boolean }
  ) => {
    updates.push({
      operation: "delete",
      property,
      stateless: options?.stateless,
    });
  };

  const publish = (options: StyleUpdateOptions = { isEphemeral: false }) => {
    if (!updates.length) {
      return;
    }
    const type = options.isEphemeral ? "preview" : "update";
    publishUpdates(type, updates, options);
    updates = [];
  };

  return {
    setProperty,
    deleteProperty,
    publish,
  };
};

export const resetEphemeralStyles = () => {
  $ephemeralStyles.set([]);
};
