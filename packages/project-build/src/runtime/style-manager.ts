import { z } from "zod";
import { validateSelector } from "@webstudio-is/css-data";
import {
  ROOT_INSTANCE_ID,
  THEME_ATTRIBUTE_NAME,
  createEmptyStyleManagerData,
  getThemeAttributeSelector,
  isSafeThemeAttributeValue,
  type Instance,
  type Prop,
  type StyleManagerGroup,
  type StyleManagerTheme,
  type StyleSource,
  type StyleSourceSelection,
  type StyleSources,
} from "@webstudio-is/sdk";
import {
  compactBuilderPatchPayload,
  type BuilderPatch,
  type BuilderPatchChange,
} from "../contracts/patch";
import type { BuilderState } from "../state/builder-state";
import type { BuilderRuntimeContext } from "./context";
import { throwBuilderRuntimeError } from "./errors";
import { createRuntimeMutation } from "./mutation";
import { createStyleSourceDeletePayload, getStyleSourceUsages } from "./styles";

export const isValidStyleManagerThemeName = (value: string): boolean => {
  if (isSafeThemeAttributeValue(value) === false) {
    return false;
  }
  const selectorValidation = validateSelector(
    getThemeAttributeSelector(value),
    { allowDescendants: false }
  );
  return (
    selectorValidation.success === true &&
    selectorValidation.type === "attribute"
  );
};

const areStringArraysEqual = (
  left: readonly string[],
  right: readonly string[]
): boolean =>
  left.length === right.length &&
  left.every((item, index) => item === right[index]);

export type StyleManagerGroupNameError =
  | { type: "required" }
  | { type: "duplicate"; conflictingGroupId: string };

export type StyleManagerThemeNameError =
  | { type: "required" }
  | { type: "invalid" }
  | { type: "duplicate"; conflictingThemeId: string };

export const validateStyleManagerGroupName = ({
  name,
  currentGroupId,
  groups,
}: {
  name: string;
  currentGroupId?: string;
  groups: ReadonlyArray<Pick<StyleManagerGroup, "id" | "name">>;
}): StyleManagerGroupNameError | undefined => {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    return { type: "required" };
  }
  const normalized = trimmed.toLowerCase();
  const duplicate = groups.find(
    (group) =>
      group.id !== currentGroupId &&
      group.name.trim().toLowerCase() === normalized
  );
  if (duplicate !== undefined) {
    return { type: "duplicate", conflictingGroupId: duplicate.id };
  }
};

export const validateStyleManagerThemeName = ({
  name,
  currentThemeId,
  themes,
}: {
  name: string;
  currentThemeId?: string;
  themes: ReadonlyArray<Pick<StyleManagerTheme, "id" | "name">>;
}): StyleManagerThemeNameError | undefined => {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    return { type: "required" };
  }
  if (isValidStyleManagerThemeName(trimmed) === false) {
    return { type: "invalid" };
  }
  const normalized = trimmed.toLowerCase();
  const duplicate = themes.find(
    (theme) =>
      theme.id !== currentThemeId &&
      theme.name.trim().toLowerCase() === normalized
  );
  if (duplicate !== undefined) {
    return { type: "duplicate", conflictingThemeId: duplicate.id };
  }
};

export type StyleManagerSharedThemeTokenInfo = {
  tokenId: StyleSource["id"];
  otherThemeIds: string[];
  otherThemeNames: string[];
};

export type StyleManagerThemeDeletionImpact = {
  themeId: string;
  themeName: string;
  tokenIds: StyleSource["id"][];
  exclusiveTokenIds: StyleSource["id"][];
  sharedTokens: StyleManagerSharedThemeTokenInfo[];
  instanceUsageCountByTokenId: ReadonlyMap<StyleSource["id"], number>;
};

export const analyzeStyleManagerThemeDeletion = ({
  themeId,
  themes,
  styleSourceSelections,
}: {
  themeId: string;
  themes: ReadonlyArray<StyleManagerTheme>;
  styleSourceSelections?: Iterable<StyleSourceSelection>;
}): StyleManagerThemeDeletionImpact | undefined => {
  const targetTheme = themes.find((theme) => theme.id === themeId);
  if (targetTheme === undefined) {
    return;
  }
  const uniqueTokenIds = Array.from(new Set(targetTheme.tokenIds));
  const otherThemes = themes.filter((theme) => theme.id !== themeId);
  const usagesByStyleSource =
    styleSourceSelections === undefined
      ? new Map<StyleSource["id"], Set<Instance["id"]>>()
      : getStyleSourceUsages(styleSourceSelections);

  const exclusiveTokenIds: StyleSource["id"][] = [];
  const sharedTokens: StyleManagerSharedThemeTokenInfo[] = [];
  const instanceUsageCountByTokenId = new Map<StyleSource["id"], number>();

  for (const tokenId of uniqueTokenIds) {
    const otherMatches = otherThemes.filter((theme) =>
      theme.tokenIds.includes(tokenId)
    );
    if (otherMatches.length > 0) {
      sharedTokens.push({
        tokenId,
        otherThemeIds: otherMatches.map((theme) => theme.id),
        otherThemeNames: otherMatches.map((theme) => theme.name),
      });
    } else {
      exclusiveTokenIds.push(tokenId);
    }
    instanceUsageCountByTokenId.set(
      tokenId,
      usagesByStyleSource.get(tokenId)?.size ?? 0
    );
  }

  return {
    themeId: targetTheme.id,
    themeName: targetTheme.name,
    tokenIds: uniqueTokenIds,
    exclusiveTokenIds,
    sharedTokens,
    instanceUsageCountByTokenId,
  };
};

const getStyleManagerState = (state: Pick<BuilderState, "styleManager">) =>
  state.styleManager ?? createEmptyStyleManagerData();

const assertTokenIdsExist = (
  tokenIds: readonly string[],
  styleSources: StyleSources | undefined
): string[] => {
  const deduped = Array.from(new Set(tokenIds));
  if (deduped.length === 0) {
    return deduped;
  }
  if (styleSources === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Style sources namespace is missing"
    );
  }
  for (const tokenId of deduped) {
    const source = styleSources.get(tokenId);
    if (source === undefined || source.type !== "token") {
      return throwBuilderRuntimeError(
        "NOT_FOUND",
        `Design token "${tokenId}" not found`
      );
    }
  }
  return deduped;
};

const assertValidGroupName = ({
  name,
  currentGroupId,
  groups,
}: {
  name: string;
  currentGroupId?: string;
  groups: ReadonlyArray<StyleManagerGroup>;
}): string => {
  const error = validateStyleManagerGroupName({ name, currentGroupId, groups });
  if (error?.type === "required") {
    return throwBuilderRuntimeError("BAD_REQUEST", "Group name is required");
  }
  if (error?.type === "duplicate") {
    return throwBuilderRuntimeError("CONFLICT", "Group name already exists");
  }
  return name.trim();
};

const assertValidThemeName = ({
  name,
  currentThemeId,
  themes,
}: {
  name: string;
  currentThemeId?: string;
  themes: ReadonlyArray<StyleManagerTheme>;
}): string => {
  const error = validateStyleManagerThemeName({ name, currentThemeId, themes });
  if (error?.type === "required") {
    return throwBuilderRuntimeError("BAD_REQUEST", "Theme name is required");
  }
  if (error?.type === "invalid") {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      `Theme name must be a valid "${THEME_ATTRIBUTE_NAME}" attribute value`
    );
  }
  if (error?.type === "duplicate") {
    return throwBuilderRuntimeError("CONFLICT", "Theme name already exists");
  }
  return name.trim();
};

export const styleManagerGroupCreateInput = z.object({
  name: z.string(),
  tokenIds: z.array(z.string().min(1)).optional(),
});

export const styleManagerGroupUpdateInput = z.object({
  groupId: z.string().min(1),
  name: z.string().optional(),
  tokenIds: z.array(z.string().min(1)).optional(),
});

export const styleManagerGroupDeleteInput = z.object({
  groupId: z.string().min(1),
});

export const styleManagerThemeCreateInput = z.object({
  name: z.string(),
  tokenIds: z.array(z.string().min(1)).optional(),
});

export const styleManagerThemeUpdateInput = z.object({
  themeId: z.string().min(1),
  name: z.string().optional(),
  tokenIds: z.array(z.string().min(1)).optional(),
});

export const styleManagerThemeDeleteInput = z.object({
  themeId: z.string().min(1),
  deleteTokens: z.boolean().optional(),
});

export const styleManagerSetActiveThemeInput = z.object({
  themeId: z.string().min(1).nullable(),
  instanceId: z.string().min(1).optional(),
});

export const createStyleManagerGroup = (
  state: Pick<BuilderState, "styleManager" | "styleSources">,
  input: z.infer<typeof styleManagerGroupCreateInput>,
  context: Pick<BuilderRuntimeContext, "createId">
) => {
  const styleManager = getStyleManagerState(state);
  const name = assertValidGroupName({
    name: input.name,
    groups: styleManager.groups,
  });
  const tokenIds = assertTokenIdsExist(
    input.tokenIds ?? [],
    state.styleSources
  );
  const groupId = context.createId();
  const group: StyleManagerGroup = {
    id: groupId,
    name,
    tokenIds,
  };
  return createRuntimeMutation({
    payload: [
      {
        namespace: "styleManager",
        patches: [
          {
            op: "add",
            path: ["groups", styleManager.groups.length],
            value: group,
          },
        ],
      },
    ],
    result: { groupId },
    invalidatesNamespaces: ["styleManager"],
  });
};

export const updateStyleManagerGroup = (
  state: Pick<BuilderState, "styleManager" | "styleSources">,
  input: z.infer<typeof styleManagerGroupUpdateInput>
) => {
  const styleManager = getStyleManagerState(state);
  const groupIndex = styleManager.groups.findIndex(
    (group) => group.id === input.groupId
  );
  if (groupIndex === -1) {
    return throwBuilderRuntimeError("NOT_FOUND", "Style group not found");
  }
  const existingGroup = styleManager.groups[groupIndex]!;
  const patches: BuilderPatch[] = [];

  if (input.name !== undefined) {
    const nextName = assertValidGroupName({
      name: input.name,
      currentGroupId: existingGroup.id,
      groups: styleManager.groups,
    });
    if (nextName !== existingGroup.name) {
      patches.push({
        op: "replace",
        path: ["groups", groupIndex, "name"],
        value: nextName,
      });
    }
  }

  if (input.tokenIds !== undefined) {
    const nextTokenIds = assertTokenIdsExist(
      input.tokenIds,
      state.styleSources
    );
    if (areStringArraysEqual(existingGroup.tokenIds, nextTokenIds) === false) {
      patches.push({
        op: "replace",
        path: ["groups", groupIndex, "tokenIds"],
        value: nextTokenIds,
      });
    }
  }

  return createRuntimeMutation({
    payload: compactBuilderPatchPayload([
      { namespace: "styleManager", patches },
    ]),
    result: { groupId: existingGroup.id },
    invalidatesNamespaces: patches.length === 0 ? [] : ["styleManager"],
  });
};

export const deleteStyleManagerGroup = (
  state: Pick<BuilderState, "styleManager">,
  input: z.infer<typeof styleManagerGroupDeleteInput>
) => {
  const styleManager = getStyleManagerState(state);
  const groupIndex = styleManager.groups.findIndex(
    (group) => group.id === input.groupId
  );
  if (groupIndex === -1) {
    return throwBuilderRuntimeError("NOT_FOUND", "Style group not found");
  }
  return createRuntimeMutation({
    payload: [
      {
        namespace: "styleManager",
        patches: [{ op: "remove", path: ["groups", groupIndex] }],
      },
    ],
    result: { groupId: input.groupId },
    invalidatesNamespaces: ["styleManager"],
  });
};

export const createStyleManagerTheme = (
  state: Pick<BuilderState, "styleManager" | "styleSources">,
  input: z.infer<typeof styleManagerThemeCreateInput>,
  context: Pick<BuilderRuntimeContext, "createId">
) => {
  const styleManager = getStyleManagerState(state);
  const name = assertValidThemeName({
    name: input.name,
    themes: styleManager.themes,
  });
  const tokenIds = assertTokenIdsExist(
    input.tokenIds ?? [],
    state.styleSources
  );
  const themeId = context.createId();
  const theme: StyleManagerTheme = {
    id: themeId,
    name,
    tokenIds,
  };
  return createRuntimeMutation({
    payload: [
      {
        namespace: "styleManager",
        patches: [
          {
            op: "add",
            path: ["themes", styleManager.themes.length],
            value: theme,
          },
        ],
      },
    ],
    result: { themeId, name },
    invalidatesNamespaces: ["styleManager"],
  });
};

export const updateStyleManagerTheme = (
  state: Pick<BuilderState, "styleManager" | "styleSources" | "props">,
  input: z.infer<typeof styleManagerThemeUpdateInput>
) => {
  const styleManager = getStyleManagerState(state);
  const themeIndex = styleManager.themes.findIndex(
    (theme) => theme.id === input.themeId
  );
  if (themeIndex === -1) {
    return throwBuilderRuntimeError("NOT_FOUND", "Theme not found");
  }
  const existingTheme = styleManager.themes[themeIndex]!;
  const styleManagerPatches: BuilderPatch[] = [];
  const propPatches: BuilderPatch[] = [];
  let nextName = existingTheme.name;

  if (input.name !== undefined) {
    nextName = assertValidThemeName({
      name: input.name,
      currentThemeId: existingTheme.id,
      themes: styleManager.themes,
    });
    if (nextName !== existingTheme.name) {
      styleManagerPatches.push({
        op: "replace",
        path: ["themes", themeIndex, "name"],
        value: nextName,
      });
      if (state.props !== undefined) {
        for (const prop of state.props.values()) {
          if (
            prop.type === "string" &&
            prop.name === THEME_ATTRIBUTE_NAME &&
            prop.value === existingTheme.name
          ) {
            propPatches.push({
              op: "replace",
              path: [prop.id, "value"],
              value: nextName,
            });
          }
        }
      }
    }
  }

  if (input.tokenIds !== undefined) {
    const nextTokenIds = assertTokenIdsExist(
      input.tokenIds,
      state.styleSources
    );
    if (areStringArraysEqual(existingTheme.tokenIds, nextTokenIds) === false) {
      styleManagerPatches.push({
        op: "replace",
        path: ["themes", themeIndex, "tokenIds"],
        value: nextTokenIds,
      });
    }
  }

  const payload = compactBuilderPatchPayload([
    { namespace: "styleManager", patches: styleManagerPatches },
    { namespace: "props", patches: propPatches },
  ]);

  return createRuntimeMutation({
    payload,
    result: { themeId: existingTheme.id, name: nextName },
    invalidatesNamespaces: payload.map((change) => change.namespace),
  });
};

export const deleteStyleManagerTheme = (
  state: Pick<
    BuilderState,
    | "styleManager"
    | "styleSources"
    | "styleSourceSelections"
    | "styles"
    | "props"
  >,
  input: z.infer<typeof styleManagerThemeDeleteInput>
) => {
  const styleManager = getStyleManagerState(state);
  const themeIndex = styleManager.themes.findIndex(
    (theme) => theme.id === input.themeId
  );
  if (themeIndex === -1) {
    return throwBuilderRuntimeError("NOT_FOUND", "Theme not found");
  }
  const targetTheme = styleManager.themes[themeIndex]!;
  const impact = analyzeStyleManagerThemeDeletion({
    themeId: targetTheme.id,
    themes: styleManager.themes,
    styleSourceSelections: state.styleSourceSelections?.values(),
  });
  const sharedTokenIds = (impact?.sharedTokens ?? []).map(
    (item) => item.tokenId
  );
  const shouldDeleteTokens = input.deleteTokens === true;
  if (
    shouldDeleteTokens &&
    targetTheme.tokenIds.length > 0 &&
    (state.styleSources === undefined ||
      state.styleSourceSelections === undefined ||
      state.styles === undefined)
  ) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Style namespaces are missing"
    );
  }
  const deletedTokenIds = shouldDeleteTokens
    ? Array.from(new Set(targetTheme.tokenIds)).filter(
        (tokenId) => state.styleSources?.get(tokenId)?.type === "token"
      )
    : [];
  const deletedTokenIdSet = new Set(deletedTokenIds);

  const styleManagerPatches: BuilderPatch[] = [];
  if (styleManager.activeThemeId === targetTheme.id) {
    styleManagerPatches.push({ op: "remove", path: ["activeThemeId"] });
  }
  if (deletedTokenIdSet.size > 0) {
    for (const [groupIndex, group] of styleManager.groups.entries()) {
      const nextTokenIds = group.tokenIds.filter(
        (tokenId) => deletedTokenIdSet.has(tokenId) === false
      );
      if (nextTokenIds.length !== group.tokenIds.length) {
        styleManagerPatches.push({
          op: "replace",
          path: ["groups", groupIndex, "tokenIds"],
          value: nextTokenIds,
        });
      }
    }
    for (const [index, theme] of styleManager.themes.entries()) {
      if (index === themeIndex) {
        continue;
      }
      const nextTokenIds = theme.tokenIds.filter(
        (tokenId) => deletedTokenIdSet.has(tokenId) === false
      );
      if (nextTokenIds.length !== theme.tokenIds.length) {
        styleManagerPatches.push({
          op: "replace",
          path: ["themes", index, "tokenIds"],
          value: nextTokenIds,
        });
      }
    }
  }
  styleManagerPatches.push({
    op: "remove",
    path: ["themes", themeIndex],
  });

  const propPatches: BuilderPatch[] = [];
  if (state.props !== undefined) {
    for (const prop of state.props.values()) {
      if (
        prop.type === "string" &&
        prop.name === THEME_ATTRIBUTE_NAME &&
        prop.value === targetTheme.name
      ) {
        propPatches.push({
          op: "remove",
          path: [prop.id],
        });
      }
    }
  }

  const tokenDeletePayload: BuilderPatchChange[] =
    deletedTokenIds.length > 0 &&
    state.styleSources !== undefined &&
    state.styleSourceSelections !== undefined &&
    state.styles !== undefined
      ? createStyleSourceDeletePayload({
          styleSourceIds: deletedTokenIds,
          styleSources: state.styleSources,
          styleSourceSelections: state.styleSourceSelections,
          styles: state.styles,
        }).payload
      : [];

  const payload = compactBuilderPatchPayload([
    { namespace: "styleManager", patches: styleManagerPatches },
    { namespace: "props", patches: propPatches },
    ...tokenDeletePayload,
  ]);

  return createRuntimeMutation({
    payload,
    result: {
      themeId: targetTheme.id,
      deletedTokenIds,
      sharedTokenIds,
    },
    invalidatesNamespaces: Array.from(
      new Set(payload.map((change) => change.namespace))
    ),
  });
};

export const setStyleManagerActiveTheme = (
  state: Pick<BuilderState, "styleManager" | "instances" | "props">,
  input: z.infer<typeof styleManagerSetActiveThemeInput>,
  context: Pick<BuilderRuntimeContext, "createId">
) => {
  const styleManager = getStyleManagerState(state);
  const theme =
    input.themeId === null
      ? undefined
      : styleManager.themes.find((candidate) => candidate.id === input.themeId);
  if (input.themeId !== null && theme === undefined) {
    return throwBuilderRuntimeError("NOT_FOUND", "Theme not found");
  }

  // Site-wide target: document root (`<html>`)
  if (input.instanceId === undefined || input.instanceId === ROOT_INSTANCE_ID) {
    const patches: BuilderPatch[] = [];
    if (theme === undefined) {
      if (styleManager.activeThemeId !== undefined) {
        patches.push({ op: "remove", path: ["activeThemeId"] });
      }
    } else if (styleManager.activeThemeId !== theme.id) {
      patches.push({
        op: styleManager.activeThemeId === undefined ? "add" : "replace",
        path: ["activeThemeId"],
        value: theme.id,
      });
    }
    return createRuntimeMutation({
      payload: compactBuilderPatchPayload([
        { namespace: "styleManager", patches },
      ]),
      result: {
        target: "document" as const,
        themeId: theme?.id ?? null,
        themeName: theme?.name ?? null,
      },
      invalidatesNamespaces: patches.length === 0 ? [] : ["styleManager"],
    });
  }

  // Section target: selected element (`data-theme` attribute prop)
  if (state.instances === undefined || state.props === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Instances or props namespace is missing"
    );
  }
  if (state.instances.has(input.instanceId) === false) {
    return throwBuilderRuntimeError("NOT_FOUND", "Instance not found");
  }

  let existingProp: Prop | undefined;
  for (const prop of state.props.values()) {
    if (
      prop.instanceId === input.instanceId &&
      prop.name === THEME_ATTRIBUTE_NAME
    ) {
      existingProp = prop;
      break;
    }
  }

  const propPatches: BuilderPatch[] = [];
  if (theme === undefined) {
    if (existingProp !== undefined) {
      propPatches.push({ op: "remove", path: [existingProp.id] });
    }
  } else if (existingProp !== undefined) {
    if (existingProp.type !== "string" || existingProp.value !== theme.name) {
      propPatches.push({
        op: "replace",
        path: [existingProp.id],
        value: {
          id: existingProp.id,
          instanceId: input.instanceId,
          name: THEME_ATTRIBUTE_NAME,
          type: "string",
          value: theme.name,
        } satisfies Prop,
      });
    }
  } else {
    const propId = context.createId();
    propPatches.push({
      op: "add",
      path: [propId],
      value: {
        id: propId,
        instanceId: input.instanceId,
        name: THEME_ATTRIBUTE_NAME,
        type: "string",
        value: theme.name,
      } satisfies Prop,
    });
  }

  return createRuntimeMutation({
    payload: compactBuilderPatchPayload([
      { namespace: "props", patches: propPatches },
    ]),
    result: {
      target: "instance" as const,
      instanceId: input.instanceId,
      themeId: theme?.id ?? null,
      themeName: theme?.name ?? null,
    },
    invalidatesNamespaces: propPatches.length === 0 ? [] : ["props"],
  });
};
