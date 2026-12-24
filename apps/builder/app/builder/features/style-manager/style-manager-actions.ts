import { camelCaseProperty } from "@webstudio-is/css-data";
import {
  toValue,
  type CssProperty,
  type CssStyleMap,
  type CustomProperty,
  type StyleValue,
} from "@webstudio-is/css-engine";
import {
  ROOT_INSTANCE_ID,
  type CssVariableType,
  type Instance,
  type StyleDecl,
  type StyleSource,
} from "@webstudio-is/sdk";
import {
  validateStyleSourceName,
  type CssVariableNameError,
  type RenameStyleSourceError,
} from "@webstudio-is/project-build/runtime";
import { $ephemeralStyles } from "~/canvas/stores";
import {
  executeRuntimeMutation,
  executeRuntimeMutationSequence,
  type RuntimeMutationOperation,
} from "~/shared/instance-utils/data";
import {
  $styleSourceSelections,
  $styleSources,
  $styles,
} from "~/shared/sync/data-stores";
import {
  $styleManagerBaseBreakpointId,
  getCssVariableDeclaration,
} from "./style-manager-state";
import {
  deleteStyleSource,
  deleteUnusedTokens,
  deselectMatchingStyleSource,
  renameStyleSource,
  setStyleSourceLocked,
} from "~/builder/shared/style-source-actions";
import {
  deleteCssVariable,
  deleteUnusedCssVariables,
  renameCssVariable,
  validateCssVariableName,
} from "~/builder/shared/css-variable-utils";

export {
  deleteCssVariable,
  deleteStyleSource,
  deleteUnusedCssVariables,
  deleteUnusedTokens,
  renameCssVariable,
  renameStyleSource,
  setStyleSourceLocked,
};

export type CreateTokenResult =
  | { tokenId: StyleSource["id"]; error?: undefined }
  | { tokenId?: undefined; error: RenameStyleSourceError };

/**
 * Create a new project-wide Webstudio Token via `designTokens.create`.
 * Does not require a selected canvas instance.
 */
export const createStyleManagerToken = ({
  name,
  declarations,
  styles,
}: {
  name: string;
  declarations?: Array<{
    property: CssProperty;
    value: StyleValue | string;
    breakpoint?: string;
    state?: string;
    type?: CssVariableType | null;
  }>;
  styles?: Record<string, StyleValue | string>;
}): CreateTokenResult => {
  const validationError = validateStyleSourceName({
    id: "",
    name,
    styleSources: $styleSources.get(),
  });
  if (validationError !== undefined) {
    return { error: validationError };
  }
  const mutation = executeRuntimeMutation({
    id: "designTokens.create",
    input: {
      tokens: [
        {
          name,
          ...(declarations !== undefined ? { declarations } : {}),
          ...(styles !== undefined ? { styles } : {}),
        },
      ],
    },
  });
  const tokenId = mutation?.result.tokenIds[0];
  if (typeof tokenId !== "string") {
    return {
      error: {
        id: "",
        type: "minlength",
      },
    };
  }
  return { tokenId };
};

export const deleteStyleManagerTokens = (
  styleSourceIds: StyleSource["id"][]
) => {
  if (styleSourceIds.length === 0) {
    return;
  }
  executeRuntimeMutation({
    id: "styleSources.delete",
    input: { styleSourceIds },
  });
  for (const styleSourceId of styleSourceIds) {
    deselectMatchingStyleSource(styleSourceId);
  }
};

export const clearStyleManagerTokenStyles = (
  styleSourceId: StyleSource["id"]
) => {
  executeRuntimeMutation({
    id: "styleSources.clearStyles",
    input: { styleSourceId },
  });
};

/**
 * Update a declaration directly on a Webstudio Token using
 * `designTokens.updateStyles`.
 *
 * Allows editing locked tokens directly from the Style Manager without an
 * unlock step, while preserving `token.locked` and keeping the Style Panel's
 * accidental-edit guard intact.
 */
export const setTokenStyleDecl = ({
  tokenId,
  property,
  value,
  breakpointId,
  state,
  type,
}: {
  tokenId: StyleSource["id"];
  property: CssProperty;
  value: StyleValue;
  breakpointId?: string;
  state?: StyleDecl["state"];
  /** Optional CSS variable type metadata (valid only when property starts with "--"). */
  type?: CssVariableType | null;
}) => {
  if (value.type === "invalid") {
    return;
  }
  $ephemeralStyles.set([]);
  executeRuntimeMutation({
    id: "designTokens.updateStyles",
    input: {
      designTokenId: tokenId,
      updates: [
        {
          property: camelCaseProperty(property),
          value,
          ...(breakpointId !== undefined ? { breakpoint: breakpointId } : {}),
          ...(state !== undefined ? { state } : {}),
          ...(type !== undefined ? { type } : {}),
        },
      ],
    },
  });
};

/**
 * Delete a declaration directly on a Webstudio Token using
 * `designTokens.deleteStyles`. Works on locked tokens without unlocking.
 */
export const deleteTokenStyleDecl = ({
  tokenId,
  property,
  breakpointId,
  state,
}: {
  tokenId: StyleSource["id"];
  property: CssProperty;
  breakpointId?: string;
  state?: StyleDecl["state"];
}) => {
  $ephemeralStyles.set([]);
  executeRuntimeMutation({
    id: "designTokens.deleteStyles",
    input: {
      designTokenId: tokenId,
      deletions: [
        {
          property: camelCaseProperty(property),
          ...(breakpointId !== undefined ? { breakpoint: breakpointId } : {}),
          ...(state !== undefined ? { state } : {}),
        },
      ],
    },
  });
};

/**
 * Live ephemeral preview on the canvas while editing in the Style Manager.
 * Applies even for locked tokens because Style Manager edits locked tokens directly.
 */
export const previewStyleManagerDecl = ({
  styleSourceId,
  breakpointId,
  property,
  value,
  state,
}: {
  styleSourceId: StyleSource["id"];
  breakpointId: string;
  property: CssProperty;
  value: StyleValue | undefined;
  state?: StyleDecl["state"];
}) => {
  if (value === undefined || value.type === "invalid") {
    $ephemeralStyles.set([]);
    return;
  }
  $ephemeralStyles.set([
    {
      styleSourceId,
      breakpointId,
      state,
      property: camelCaseProperty(property),
      value,
    },
  ]);
};

export const clearStyleManagerPreview = () => {
  $ephemeralStyles.set([]);
};

/**
 * Batch-update declarations on a Webstudio Token (including locked tokens)
 * in a single `designTokens.updateStyles` runtime mutation.
 */
export const setTokenStyleDecls = ({
  tokenId,
  updates,
}: {
  tokenId: StyleSource["id"];
  updates: ReadonlyArray<{
    property: CssProperty;
    value: StyleValue;
    breakpointId?: string;
    state?: StyleDecl["state"];
    type?: CssVariableType | null;
  }>;
}) => {
  const validUpdates = updates.filter(
    (update) => update.value.type !== "invalid"
  );
  if (validUpdates.length === 0) {
    return;
  }
  $ephemeralStyles.set([]);
  executeRuntimeMutation({
    id: "designTokens.updateStyles",
    input: {
      designTokenId: tokenId,
      updates: validUpdates.map((update) => ({
        property: camelCaseProperty(update.property),
        value: update.value,
        ...(update.breakpointId !== undefined
          ? { breakpoint: update.breakpointId }
          : {}),
        ...(update.state !== undefined ? { state: update.state } : {}),
        ...(update.type !== undefined ? { type: update.type } : {}),
      })),
    },
  });
};

/**
 * Batch-delete declarations on a Webstudio Token (including locked tokens)
 * in a single `designTokens.deleteStyles` runtime mutation.
 */
export const deleteTokenStyleDecls = ({
  tokenId,
  deletions,
}: {
  tokenId: StyleSource["id"];
  deletions: ReadonlyArray<{
    property: CssProperty;
    breakpointId?: string;
    state?: StyleDecl["state"];
  }>;
}) => {
  if (deletions.length === 0) {
    return;
  }
  $ephemeralStyles.set([]);
  executeRuntimeMutation({
    id: "designTokens.deleteStyles",
    input: {
      designTokenId: tokenId,
      deletions: deletions.map((deletion) => ({
        property: camelCaseProperty(deletion.property),
        ...(deletion.breakpointId !== undefined
          ? { breakpoint: deletion.breakpointId }
          : {}),
        ...(deletion.state !== undefined ? { state: deletion.state } : {}),
      })),
    },
  });
};

/**
 * Diff a token's current `CssStyleMap` against an edited `CssStyleMap` (such as
 * from `LocalStyleBlockEditor`) and commit updates + deletions atomically in
 * one runtime mutation sequence. Works on locked tokens without unlocking.
 */
export const applyTokenStyleBlockChanges = ({
  tokenId,
  breakpointId,
  state,
  oldStyles,
  newStyles,
}: {
  tokenId: StyleSource["id"];
  breakpointId: string;
  state?: StyleDecl["state"];
  oldStyles: CssStyleMap;
  newStyles: CssStyleMap;
}) => {
  const updates: Array<{
    property: string;
    value: StyleValue;
    breakpoint: string;
    state?: string;
  }> = [];
  const deletions: Array<{
    property: string;
    breakpoint: string;
    state?: string;
  }> = [];

  for (const [property, nextValue] of newStyles) {
    if (nextValue.type === "invalid") {
      continue;
    }
    const previousValue = oldStyles.get(property);
    if (
      previousValue === undefined ||
      toValue(previousValue) !== toValue(nextValue)
    ) {
      updates.push({
        property: camelCaseProperty(property),
        value: nextValue,
        breakpoint: breakpointId,
        ...(state !== undefined ? { state } : {}),
      });
    }
  }

  for (const [property] of oldStyles) {
    if (newStyles.has(property) === false) {
      deletions.push({
        property: camelCaseProperty(property),
        breakpoint: breakpointId,
        ...(state !== undefined ? { state } : {}),
      });
    }
  }

  $ephemeralStyles.set([]);
  const operations: RuntimeMutationOperation[] = [];
  if (updates.length > 0) {
    operations.push({
      id: "designTokens.updateStyles",
      input: {
        designTokenId: tokenId,
        updates,
      },
    });
  }
  if (deletions.length > 0) {
    operations.push({
      id: "designTokens.deleteStyles",
      input: {
        designTokenId: tokenId,
        deletions,
      },
    });
  }
  if (operations.length > 0) {
    executeRuntimeMutationSequence(operations);
  }
};

/**
 * Preview a full `CssStyleMap` (e.g. from `LocalStyleBlockEditor`) on the
 * canvas via `$ephemeralStyles`. Clears preview when `styles` is `undefined`.
 */
export const previewStyleManagerStyleMap = ({
  styleSourceId,
  breakpointId,
  state,
  styles,
}: {
  styleSourceId: StyleSource["id"];
  breakpointId: string;
  state?: StyleDecl["state"];
  styles: CssStyleMap | undefined;
}) => {
  if (styles === undefined || styles.size === 0) {
    $ephemeralStyles.set([]);
    return;
  }
  const ephemeral: StyleDecl[] = [];
  for (const [property, value] of styles) {
    if (value.type === "invalid") {
      continue;
    }
    ephemeral.push({
      styleSourceId,
      breakpointId,
      state,
      property: camelCaseProperty(property),
      value,
    });
  }
  $ephemeralStyles.set(ephemeral);
};

const findInstanceIdForStyleSource = (
  styleSourceId: StyleSource["id"]
): Instance["id"] | undefined => {
  for (const selection of $styleSourceSelections.get().values()) {
    if (selection.values.includes(styleSourceId)) {
      return selection.instanceId;
    }
  }
};

/**
 * Create or overwrite a CSS custom property on `:root` (`ROOT_INSTANCE_ID`)
 * via `cssVariables.define`.
 */
export const defineRootCssVariable = ({
  name,
  value,
  type,
  breakpointId,
  overwrite = false,
}: {
  name: string;
  value: StyleValue | string;
  /** Optional type metadata stored on this CSS variable definition. Pass null to clear when overwriting. */
  type?: CssVariableType | null;
  breakpointId?: string;
  overwrite?: boolean;
}): CssVariableNameError | undefined => {
  const validationError = validateCssVariableName(
    name,
    overwrite ? name : undefined
  );
  if (validationError !== undefined) {
    return validationError;
  }
  if (typeof value !== "string" && value.type === "invalid") {
    return;
  }
  $ephemeralStyles.set([]);
  executeRuntimeMutation({
    id: "cssVariables.define",
    input: {
      vars: { [name]: value },
      ...(type !== undefined ? { types: { [name]: type } } : {}),
      overwrite,
      ...(breakpointId !== undefined ? { breakpoint: breakpointId } : {}),
    },
  });
};

/**
 * Update a specific CSS custom property definition wherever it is defined:
 * - On a Webstudio Token (including locked tokens): uses `designTokens.updateStyles`.
 * - On `:root` without state: uses `cssVariables.define` with `overwrite: true`.
 * - On `:root` with state, or on an instance local/tag style source: uses
 *   `styles.updateDeclarations` / `styles.updateSelectedDeclarations`.
 *
 * Pass `type` to set type metadata, `null` to clear it back to generic Style
 * Value Input, or omit (`undefined`) to preserve existing type metadata.
 */
export const updateCssVariableDefinition = ({
  property,
  value,
  type,
  styleSourceId,
  instanceId,
  breakpointId,
  state,
}: {
  property: CustomProperty;
  value: StyleValue;
  type?: CssVariableType | null;
  styleSourceId?: StyleSource["id"];
  instanceId?: Instance["id"];
  breakpointId?: string;
  state?: StyleDecl["state"];
}) => {
  if (value.type === "invalid") {
    return;
  }
  $ephemeralStyles.set([]);
  if (styleSourceId !== undefined) {
    const styleSource = $styleSources.get().get(styleSourceId);
    if (styleSource?.type === "token") {
      setTokenStyleDecl({
        tokenId: styleSourceId,
        property,
        value,
        breakpointId,
        state,
        type,
      });
      return;
    }
    const targetInstanceId =
      instanceId ??
      (styleSource?.type === "tag"
        ? ROOT_INSTANCE_ID
        : findInstanceIdForStyleSource(styleSourceId));
    if (targetInstanceId !== undefined) {
      executeRuntimeMutation({
        id: "styles.updateSelectedDeclarations",
        input: {
          updates: [
            {
              instanceId: targetInstanceId,
              styleSourceId,
              property,
              value,
              ...(breakpointId !== undefined
                ? { breakpoint: breakpointId }
                : {}),
              ...(state !== undefined ? { state } : {}),
              ...(type !== undefined ? { type } : {}),
            },
          ],
        },
      });
      return;
    }
  }

  const targetInstanceId = instanceId ?? ROOT_INSTANCE_ID;
  if (targetInstanceId === ROOT_INSTANCE_ID && state === undefined) {
    executeRuntimeMutation({
      id: "cssVariables.define",
      input: {
        vars: { [property]: value },
        ...(type !== undefined ? { types: { [property]: type } } : {}),
        overwrite: true,
        ...(breakpointId !== undefined ? { breakpoint: breakpointId } : {}),
      },
    });
    return;
  }

  executeRuntimeMutation({
    id: "styles.updateDeclarations",
    input: {
      updates: [
        {
          instanceId: targetInstanceId,
          property,
          value,
          ...(breakpointId !== undefined ? { breakpoint: breakpointId } : {}),
          ...(state !== undefined ? { state } : {}),
          ...(type !== undefined ? { type } : {}),
          createLocalIfMissing: true,
        },
      ],
    },
  });
};

/**
 * Set or clear optional type metadata on an existing CSS variable definition
 * without changing its value. Pass `undefined` or `null` to clear type metadata
 * and revert to the generic Style Value Input.
 */
export const setCssVariableDefinitionType = ({
  property,
  styleSourceId,
  type,
  instanceId,
  breakpointId,
  state,
}: {
  property: CustomProperty;
  styleSourceId: StyleSource["id"];
  type: CssVariableType | null | undefined;
  instanceId?: Instance["id"];
  breakpointId?: string;
  state?: StyleDecl["state"];
}) => {
  const effectiveBreakpointId =
    breakpointId ?? $styleManagerBaseBreakpointId.get();
  const existing = getCssVariableDeclaration($styles.get(), {
    styleSourceId,
    property,
    breakpointId: effectiveBreakpointId,
    state,
  });
  if (existing === undefined) {
    return;
  }
  updateCssVariableDefinition({
    property,
    value: existing.value,
    type: type ?? null,
    styleSourceId,
    instanceId,
    breakpointId: effectiveBreakpointId,
    state,
  });
};

/**
 * Delete one specific CSS custom property definition without deleting other
 * definitions of the same custom property on other tokens/breakpoints/states.
 */
export const deleteCssVariableDefinition = ({
  property,
  styleSourceId,
  instanceId,
  breakpointId,
  state,
}: {
  property: CustomProperty;
  styleSourceId: StyleSource["id"];
  instanceId?: Instance["id"];
  breakpointId?: string;
  state?: StyleDecl["state"];
}) => {
  $ephemeralStyles.set([]);
  const styleSource = $styleSources.get().get(styleSourceId);
  if (styleSource?.type === "token") {
    deleteTokenStyleDecl({
      tokenId: styleSourceId,
      property,
      breakpointId,
      state,
    });
    return;
  }
  const targetInstanceId =
    instanceId ??
    (styleSource?.type === "tag"
      ? ROOT_INSTANCE_ID
      : findInstanceIdForStyleSource(styleSourceId));
  if (targetInstanceId === undefined) {
    return;
  }
  executeRuntimeMutation({
    id: "styles.deleteSelectedDeclarations",
    input: {
      deletions: [
        {
          instanceId: targetInstanceId,
          styleSourceId,
          property,
          ...(breakpointId !== undefined ? { breakpoint: breakpointId } : {}),
          ...(state !== undefined ? { state } : {}),
        },
      ],
    },
  });
};

export const createStyleManagerGroup = ({
  name,
  tokenIds,
}: {
  name: string;
  tokenIds?: StyleSource["id"][];
}) =>
  executeRuntimeMutation({
    id: "styleManager.createGroup",
    input: {
      name,
      ...(tokenIds !== undefined ? { tokenIds } : {}),
    },
  })?.result;

export const updateStyleManagerGroup = ({
  groupId,
  name,
  tokenIds,
}: {
  groupId: string;
  name?: string;
  tokenIds?: StyleSource["id"][];
}) =>
  executeRuntimeMutation({
    id: "styleManager.updateGroup",
    input: {
      groupId,
      ...(name !== undefined ? { name } : {}),
      ...(tokenIds !== undefined ? { tokenIds } : {}),
    },
  })?.result;

export const deleteStyleManagerGroup = (groupId: string) =>
  executeRuntimeMutation({
    id: "styleManager.deleteGroup",
    input: { groupId },
  })?.result;

export const createStyleManagerTheme = ({
  name,
  tokenIds,
}: {
  name: string;
  tokenIds?: StyleSource["id"][];
}) =>
  executeRuntimeMutation({
    id: "styleManager.createTheme",
    input: {
      name,
      ...(tokenIds !== undefined ? { tokenIds } : {}),
    },
  })?.result;

export const updateStyleManagerTheme = ({
  themeId,
  name,
  tokenIds,
}: {
  themeId: string;
  name?: string;
  tokenIds?: StyleSource["id"][];
}) =>
  executeRuntimeMutation({
    id: "styleManager.updateTheme",
    input: {
      themeId,
      ...(name !== undefined ? { name } : {}),
      ...(tokenIds !== undefined ? { tokenIds } : {}),
    },
  })?.result;

/**
 * Delete a theme with an explicit choice to either delete all tokens in the
 * theme (`deleteTokens: true`, including shared tokens which are pruned from
 * remaining themes/groups) or retain its tokens (`deleteTokens: false`).
 */
export const deleteStyleManagerTheme = ({
  themeId,
  deleteTokens = false,
}: {
  themeId: string;
  deleteTokens?: boolean;
}) => {
  const result = executeRuntimeMutation({
    id: "styleManager.deleteTheme",
    input: {
      themeId,
      deleteTokens,
    },
  })?.result;
  for (const deletedTokenId of result?.deletedTokenIds ?? []) {
    deselectMatchingStyleSource(deletedTokenId);
  }
  return result;
};

/**
 * Activate or clear a theme on the document root (site-wide when `instanceId`
 * is omitted or `ROOT_INSTANCE_ID`) or on a selected element (section target
 * when an element `instanceId` is provided), using the fixed `data-theme`
 * attribute.
 */
export const setStyleManagerActiveTheme = ({
  themeId,
  instanceId,
}: {
  themeId: string | null;
  instanceId?: Instance["id"];
}) =>
  executeRuntimeMutation({
    id: "styleManager.setActiveTheme",
    input: {
      themeId,
      ...(instanceId !== undefined ? { instanceId } : {}),
    },
  })?.result;
