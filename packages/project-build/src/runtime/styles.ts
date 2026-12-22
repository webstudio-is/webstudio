import { z } from "zod";
import deepEqual from "fast-deep-equal";
import * as csstree from "css-tree";
import {
  analyzeCssKeyframes,
  camelCaseProperty,
  hasUnsupportedCssTemplateRules,
  isValidDeclaration,
  normalizeMediaCondition,
  normalizeSupportedMediaPrelude,
  parseCss,
  parseCssValue,
  parseMediaQueryToBreakpointOptions,
  parseValidatedCssStylesheet,
  collectAnimationNamesInStyleValue,
  getAnimationRewritableProperty,
  renameAnimationNamesInStyleValue,
  validateKeyframesName,
  shorthandProperties,
  validateSelector,
} from "@webstudio-is/css-data";
import {
  compareMedia,
  equalMedia,
  getKeyframesName,
  hyphenateProperty,
  isKeyframesProperty,
  styleValue,
  toKeyframesProperty,
  toValue,
  type CssProperty,
  type KeyframesProperty,
  type KeyframesValue,
  type StyleValue,
} from "@webstudio-is/css-engine";
import {
  createId,
  getHtmlTagFromInstance,
  getHtmlTagsFromProps,
  getStyleDeclKey,
  getTagFromStyleId,
  ROOT_INSTANCE_ID,
  styleDecl as styleDeclSchema,
  type Breakpoint,
  type Breakpoints,
  type Instance,
  type Prop,
  type StyleDecl,
  type StyleSource,
  type StyleSourceSelection,
  type StyleSourceSelections,
  type StyleSources,
  type Styles,
  type WsComponentMeta,
} from "@webstudio-is/sdk";
import { componentMetas } from "@webstudio-is/sdk-components-registry/metas";

import type { BuilderPatch, BuilderPatchChange } from "../contracts/patch";
import {
  paginateOutput,
  paginatedOutputInputSchema,
  projectOutput,
  type PaginatedOutputInput,
} from "./output";
import type { BuilderState } from "../state/builder-state";
import { findSerializedPageByInput, getSerializedPages } from "./pages";
import { doesBreakpointApplyTo, isBaseWidthBreakpoint } from "./breakpoints";
import { getInstanceDepths } from "./instances";
import { addZodValidationIssue, throwBuilderRuntimeError } from "./errors";
import { runtimeGeneratedIdInput } from "./generated-id-input";
import { createRuntimeMutation } from "./mutation";
import {
  isKeyframesStyleValue,
  KEYFRAMES_VALUE_REQUIRES_AT_KEYFRAMES_ERROR,
  mapCssValueVariables,
  normalizeKeyframesValue,
  parseGeneratedStyleDeclaration,
  serializeStyleDeclarations,
  traverseStyleValue,
} from "./style-utils";
import { createPropValue } from "./props";
import { getFragmentExclusiveRootLocalStyleSourceIds } from "./fragment-validation";
import {
  getRootLocalStyleSourceIds,
  getStyleSourceStylesSignature,
  isKeyframesDecl,
} from "./style-copy";

const createNanoId = () => createId("nano");

export const serializeDesignTokens = ({
  styleSources,
  styles,
  styleSourceSelections,
  filter,
  withUsage,
  sort,
  cursor,
  limit,
  verbose,
}: PaginatedOutputInput & {
  styleSources: Iterable<StyleSource> | Map<string, StyleSource>;
  styles: Iterable<StyleDecl> | Map<string, StyleDecl>;
  styleSourceSelections:
    | Iterable<StyleSourceSelection>
    | Map<string, StyleSourceSelection>;
  filter?: string;
  withUsage?: boolean;
  sort?: "name" | "usage";
}) => {
  const shouldCountUsage = withUsage !== false || sort === "usage";
  const styleDecls =
    styles instanceof Map ? Array.from(styles.values()) : Array.from(styles);
  const selections =
    styleSourceSelections instanceof Map
      ? Array.from(styleSourceSelections.values())
      : Array.from(styleSourceSelections);
  const tokens = (
    styleSources instanceof Map
      ? Array.from(styleSources.values())
      : Array.from(styleSources)
  )
    .filter((styleSource) => styleSource.type === "token")
    .filter(
      (styleSource) => filter === undefined || styleSource.name.includes(filter)
    )
    .map((styleSource) => {
      const tokenDecls = styleDecls.filter(
        (style) => style.styleSourceId === styleSource.id
      );
      const usageCount = selections.filter((selection) =>
        selection.values.includes(styleSource.id)
      ).length;
      const compact = {
        id: styleSource.id,
        name: styleSource.name,
        declarationCount: tokenDecls.length,
        usageCount: shouldCountUsage ? usageCount : undefined,
      };
      return projectOutput({
        input: { verbose },
        compact,
        expanded: () => ({
          styles: Object.fromEntries(
            tokenDecls.map((style) => [style.property, style.value])
          ),
        }),
      });
    });

  tokens.sort((left, right) =>
    sort === "usage"
      ? (right.usageCount ?? 0) - (left.usageCount ?? 0)
      : left.name.localeCompare(right.name)
  );
  const { items, ...pagination } = paginateOutput({
    items: tokens,
    cursor,
    limit,
    filters: { filter, withUsage, sort },
    verbose,
    invalidCursorMessage: "Invalid design token cursor",
  });
  return { tokens: items, ...pagination };
};

export const listTagStyles = (
  state: Pick<BuilderState, "styles" | "styleSources">,
  input: PaginatedOutputInput & { tag?: string } = {}
) => {
  if (state.styles === undefined || state.styleSources === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Style namespaces are missing"
    );
  }
  const declarationsBySource = new Map<string, StyleDecl[]>();
  for (const declaration of state.styles.values()) {
    const declarations =
      declarationsBySource.get(declaration.styleSourceId) ?? [];
    declarations.push(declaration);
    declarationsBySource.set(declaration.styleSourceId, declarations);
  }
  const tagStyles = Array.from(state.styleSources.values())
    .filter((source) => source.type === "tag")
    .filter((source) => input.tag === undefined || source.tag === input.tag)
    .sort((left, right) => left.tag.localeCompare(right.tag))
    .map((source) => {
      const declarations = declarationsBySource.get(source.id) ?? [];
      return projectOutput({
        input,
        compact: {
          id: source.id,
          tag: source.tag,
          declarationCount: declarations.length,
        },
        expanded: () => ({
          declarations: declarations.map(
            ({ property, value, breakpointId, state }) => ({
              property,
              value,
              breakpoint: breakpointId,
              state,
            })
          ),
        }),
      });
    });
  const { items, ...pagination } = paginateOutput({
    items: tagStyles,
    cursor: input.cursor,
    limit: input.limit,
    filters: { tag: input.tag },
    verbose: input.verbose,
    invalidCursorMessage: "Invalid Tag style cursor",
  });
  return { tagStyles: items, ...pagination };
};

const getRequiredStyleState = (
  state: Pick<BuilderState, "styles" | "styleSources" | "styleSourceSelections">
) => {
  if (
    state.styles === undefined ||
    state.styleSources === undefined ||
    state.styleSourceSelections === undefined
  ) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Style namespaces are missing"
    );
  }
  return {
    styles: state.styles,
    styleSources: state.styleSources,
    styleSourceSelections: state.styleSourceSelections,
  };
};

export const getStyleDeclarations = (
  state: Pick<
    BuilderState,
    "pages" | "instances" | "styles" | "styleSources" | "styleSourceSelections"
  >,
  input: PaginatedOutputInput & {
    instanceIds?: string[];
    pageId?: string;
    pagePath?: string;
    breakpoint?: string;
    state?: string;
    property?: string;
    propertyFilter?: string;
    includeTokens?: boolean;
  } = {}
) => {
  const property =
    input.property === undefined
      ? undefined
      : normalizeStyleProperty(input.property);
  const styleState = getRequiredStyleState(state);
  const hasPageFilter =
    input.pageId !== undefined || input.pagePath !== undefined;
  const pages = hasPageFilter ? getSerializedPages(state) : undefined;
  const page =
    pages === undefined ? undefined : findSerializedPageByInput(pages, input);
  if (hasPageFilter && page === undefined) {
    return throwBuilderRuntimeError("NOT_FOUND", "Page not found");
  }
  const pageInstanceIds =
    page === undefined
      ? undefined
      : state.instances === undefined
        ? throwBuilderRuntimeError(
            "BAD_REQUEST",
            "Instances namespace is missing"
          )
        : new Set(
            getInstanceDepths(state.instances, [page.rootInstanceId]).keys()
          );
  const inputInstanceIds =
    input.instanceIds === undefined ? undefined : new Set(input.instanceIds);
  const instanceIds =
    pageInstanceIds === undefined
      ? inputInstanceIds
      : new Set(
          Array.from(inputInstanceIds ?? pageInstanceIds).filter(
            (instanceId) =>
              pageInstanceIds.has(instanceId) ||
              (instanceId === ROOT_INSTANCE_ID &&
                inputInstanceIds?.has(ROOT_INSTANCE_ID) === true)
          )
        );
  const declarations = serializeStyleDeclarations({
    styles: styleState.styles.values(),
    styleSources: styleState.styleSources.values(),
    styleSourceSelections: styleState.styleSourceSelections.values(),
    instanceIds,
    breakpoint: input.breakpoint,
    state: input.state,
    property,
    propertyFilter: input.propertyFilter,
    includeTokens: input.includeTokens,
  }).map(({ value, ...compact }) =>
    projectOutput({
      input,
      compact: {
        ...compact,
        valueType: value.type,
        ...(value.hidden === true ? { hidden: true } : {}),
        ...(value.type === "layers" &&
        value.value.some((item) => item.hidden === true)
          ? { hasHiddenLayers: true }
          : {}),
      },
      expanded: () => ({ value }),
    })
  );
  const { items, ...pagination } = paginateOutput({
    items: declarations,
    cursor: input.cursor,
    limit: input.limit,
    filters: {
      instanceIds: input.instanceIds,
      pageId: input.pageId,
      pagePath: input.pagePath,
      breakpoint: input.breakpoint,
      state: input.state,
      property: input.property,
      propertyFilter: input.propertyFilter,
      includeTokens: input.includeTokens,
    },
    verbose: input.verbose,
    invalidCursorMessage: "Invalid style cursor",
  });
  return { declarations: items, ...pagination };
};

export const listDesignTokens = (
  state: Pick<
    BuilderState,
    "styles" | "styleSources" | "styleSourceSelections"
  >,
  input: PaginatedOutputInput & {
    filter?: string;
    withUsage?: boolean;
    sort?: "name" | "usage";
  } = {}
) => serializeDesignTokens({ ...getRequiredStyleState(state), ...input });

const DEFAULT_BREAKPOINT_ID = "base";

const normalizeStyleProperty = (property: unknown): StyleDecl["property"] =>
  typeof property === "string"
    ? camelCaseProperty(property as StyleDecl["property"])
    : (property as StyleDecl["property"]);

const getBaseBreakpointId = (breakpoints: Breakpoints | undefined) => {
  const breakpoint = Array.from(breakpoints?.values() ?? []).find(
    isBaseWidthBreakpoint
  );
  return breakpoint?.id ?? DEFAULT_BREAKPOINT_ID;
};

const withValidatedBreakpoint = <Input extends { breakpoint?: string }>(
  input: Input,
  breakpoints: Breakpoints | undefined
): Input => ({
  ...input,
  breakpoint:
    input.breakpoint === undefined
      ? getBaseBreakpointId(breakpoints)
      : breakpoints !== undefined && breakpoints.has(input.breakpoint) === false
        ? throwBuilderRuntimeError("NOT_FOUND", "Breakpoint not found")
        : input.breakpoint,
});

export const getCssVariableRootTarget = (
  state: Pick<
    BuilderState,
    "breakpoints" | "styleSources" | "styleSourceSelections"
  >,
  breakpoint?: string
) => {
  return {
    rootInstanceId: ROOT_INSTANCE_ID,
    breakpointId: withValidatedBreakpoint({ breakpoint }, state.breakpoints)
      .breakpoint,
    styleSourceId:
      state.styleSources === undefined ||
      state.styleSourceSelections === undefined
        ? undefined
        : getLocalStyleSourceId({
            styleSources: state.styleSources,
            styleSourceSelection:
              state.styleSourceSelections.get(ROOT_INSTANCE_ID),
          }),
  };
};

const styleStateInput = z.string().superRefine((state, context) => {
  const result = validateSelector(state);
  if (result.success === false) {
    context.addIssue({
      code: "custom",
      message: result.error,
    });
  }
});

const existingStyleStateDeletionInput = z
  .string()
  .min(1)
  .describe(
    "Exact state selector to delete. An invalid selector is accepted only when it identifies an existing declaration with the same style source, breakpoint, property, and state."
  );

const styleValueExample = { type: "keyword", value: "red" } as const;
const typedStyleValueInput = z
  .object({ type: z.string() })
  .passthrough()
  .meta({
    description: "Typed CSS StyleValue object.",
    examples: [styleValueExample],
  })
  .superRefine((value, context) => {
    if (styleValue.safeParse(value).success === false) {
      addZodValidationIssue(context, {
        code: "invalid_style_value",
        path: [],
        message: "Expected a typed CSS StyleValue object",
        constraint: "typed_css_style_value",
        example: styleValueExample,
      });
    }
  })
  .transform((value) => value as StyleValue)
  .describe(
    'Typed CSS StyleValue object. Supports optional hidden:true on whole declarations (including KeyframesValue) and per-layer hidden:true inside { type: "layers", value: [...] } on layered longhands such as animation*.'
  );

export const styleUpdateInput = z
  .object({
    instanceId: z.string(),
    property: z.string(),
    value: typedStyleValueInput,
    breakpoint: z
      .string()
      .optional()
      .describe("Breakpoint id from list-breakpoints; omit for the base."),
    state: styleStateInput.optional(),
    listed: z.boolean().optional(),
    createLocalIfMissing: z.boolean().optional(),
  })
  .strict();

export const styleDeleteInput = z.object({
  instanceId: z.string(),
  property: z.string(),
  breakpoint: z.string().optional(),
  state: existingStyleStateDeletionInput.optional(),
});

const jsonArrayStringInput = (value: unknown) => {
  if (typeof value !== "string") {
    return value;
  }
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
};

const jsonArrayInput = <Item extends z.ZodTypeAny>(item: Item) =>
  z.preprocess(jsonArrayStringInput, z.array(item).min(1));

const cssStyleUpdateDescription =
  'CSS declarations, @media, or @keyframes rules. @keyframes are global and allowed only on Global Root (":root"); inspect and reuse existing root keyframes first.';

export const cssStyleUpdateInput = z
  .object({
    instanceId: z.string(),
    css: z
      .string()
      .min(1)
      .meta({
        description: cssStyleUpdateDescription,
        examples: ["color: red;"],
      })
      .describe(cssStyleUpdateDescription),
    breakpoint: z
      .string()
      .optional()
      .describe("Breakpoint id from list-breakpoints; omit for the base."),
    state: styleStateInput.optional(),
    listed: z.boolean().optional(),
    createLocalIfMissing: z.boolean().optional(),
  })
  .strict();

export const styleUpdateDeclarationsInput = z.object({
  updates: jsonArrayInput(z.union([styleUpdateInput, cssStyleUpdateInput])),
});

export const styleDeleteDeclarationsInput = z.object({
  deletions: jsonArrayInput(styleDeleteInput),
});

const selectedStyleUpdateInput = styleUpdateInput
  .omit({ createLocalIfMissing: true })
  .extend({
    styleSourceId: z.string(),
  });

const selectedStyleDeleteInput = styleDeleteInput.extend({
  styleSourceId: z.string(),
});

export const selectedStyleUpdateDeclarationsInput = z.object({
  updates: jsonArrayInput(selectedStyleUpdateInput),
});

export const selectedStyleDeleteDeclarationsInput = z.object({
  deletions: jsonArrayInput(selectedStyleDeleteInput),
});

export const styleReplaceInput = z.object({
  property: z.string(),
  fromValue: z.unknown(),
  toValue: z.unknown(),
  pageId: z.string().optional(),
  pagePath: z.string().optional(),
});

const escapeRegex = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const createCssVariableNameRegex = (name: string) =>
  new RegExp(`${escapeRegex(name)}(?![\\w-])`, "g");

export const createCssVariableNamesRegex = (names: Set<string>) => {
  if (names.size === 0) {
    return;
  }
  return new RegExp(
    `(?:${Array.from(names)
      .sort((left, right) => right.length - left.length)
      .map(escapeRegex)
      .join("|")})(?![\\w-])`,
    "g"
  );
};

export const collectCssVariableReferences = (value: string, regex?: RegExp) => {
  const references = new Set<string>();
  if (regex === undefined) {
    mapCssValueVariables(value, (name) => {
      references.add(name);
      return;
    });
    return references;
  }
  regex.lastIndex = 0;
  for (const match of value.matchAll(regex)) {
    references.add(match[0]);
  }
  return references;
};

export const rewriteCssVariableReferencesInStyleValue = (
  value: StyleValue,
  replacements: Record<string, string>
) => {
  let serialized = JSON.stringify(value);
  for (const [fromName, toName] of Object.entries(replacements)) {
    serialized = serialized.replace(
      new RegExp(`("value":")${escapeRegex(fromName.slice(2))}(?![\\w-])`, "g"),
      `$1${toName.slice(2)}`
    );
    serialized = serialized.replace(
      createCssVariableNameRegex(fromName),
      toName
    );
  }
  return JSON.parse(serialized) as StyleValue;
};

export const rewriteCssVariableReferencesInString = (
  value: string,
  replacements: Record<string, string>
) => {
  let nextValue = value;
  for (const [fromName, toName] of Object.entries(replacements)) {
    nextValue = nextValue.replace(createCssVariableNameRegex(fromName), toName);
  }
  return nextValue;
};

export const getDefinedCssVariableNames = (styles: Iterable<StyleDecl>) => {
  const names = new Set<string>();
  for (const styleDecl of styles) {
    if (styleDecl.property.startsWith("--")) {
      names.add(styleDecl.property);
    }
  }
  return names;
};

export type CssVariableNameError =
  | { type: "required"; message: string }
  | { type: "invalid"; message: string }
  | { type: "duplicate"; message: string };

export const cssVariableValueInput = z
  .union([z.string(), styleValue])
  .superRefine((value, context) => {
    if (typeof value === "string") {
      return;
    }
    if (value.type === "keyframes") {
      context.addIssue({
        code: "custom",
        path: ["type"],
        message: KEYFRAMES_VALUE_REQUIRES_AT_KEYFRAMES_ERROR,
      });
      return;
    }
    if (value.type !== "color" || value.colorSpace !== "hex") {
      return;
    }
    if (value.components.some((component) => component < 0 || component > 1)) {
      context.addIssue({
        code: "custom",
        path: ["components"],
        message:
          'Hex color components must be numbers from 0 to 1. Pass a CSS string such as "#2d3748" when using 0-255 hex values.',
      });
    }
    if (
      typeof value.alpha === "number" &&
      (value.alpha < 0 || value.alpha > 1)
    ) {
      context.addIssue({
        code: "custom",
        path: ["alpha"],
        message: "Hex color alpha must be a number from 0 to 1.",
      });
    }
  });

export const cssVariableDefineInput = z.object({
  vars: z.record(z.string(), cssVariableValueInput),
  overwrite: z.boolean().optional(),
  breakpoint: z.string().optional(),
});

export const cssVariableDeleteInput = z.object({
  names: z.array(z.string()).min(1),
  force: z.boolean().optional(),
});

export const cssVariableRewriteRefsInput = z.object({
  map: z.record(z.string(), z.string()),
  scopeRegex: z.string().optional(),
});

export const cssVariableRenameInput = z.object({
  oldName: z.string(),
  newName: z.string(),
});

export const keyframesListInput = paginatedOutputInputSchema.extend({
  name: z
    .string()
    .min(1)
    .optional()
    .describe("Exact Global Root @keyframes name to filter."),
  breakpoint: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Breakpoint ID to resolve cascaded Global Root @keyframes applicable at that breakpoint."
    ),
  includeHidden: z
    .boolean()
    .optional()
    .describe(
      "Include hidden Global Root @keyframes declarations (defaults to true)."
    ),
  withUsage: z
    .boolean()
    .optional()
    .describe(
      "Include project-wide usage count, styleSourceIds, and referencing instanceIds (including local, token, and HTML tag styles)."
    ),
  verbose: z
    .boolean()
    .optional()
    .describe("Include full KeyframesValue stop definitions."),
});

export const keyframesRenameInput = z.object({
  oldName: z.string().min(1),
  newName: z.string().min(1),
});

export const keyframesDeleteInput = z.object({
  names: z.array(z.string().min(1)).min(1),
  breakpoint: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Optional breakpoint ID to delete only that breakpoint's Global Root @keyframes definitions with fallback-aware reference checking. When omitted, deletes definitions across all breakpoints."
    ),
  force: z.boolean().optional(),
});

export const validateCssVariableNameWithStyles = ({
  name,
  styles,
  currentProperty,
}: {
  name: string;
  styles: Iterable<StyleDecl>;
  currentProperty?: string;
}): CssVariableNameError | undefined => {
  if (name.trim().length === 0) {
    return {
      type: "required",
      message: "CSS variable name cannot be empty",
    };
  }
  if (name.startsWith("--") === false) {
    return {
      type: "invalid",
      message: 'CSS variable name must start with "--"',
    };
  }
  for (const styleDecl of styles) {
    if (
      styleDecl.property === name &&
      styleDecl.property !== currentProperty &&
      styleDecl.property.startsWith("--")
    ) {
      return {
        type: "duplicate",
        message: `CSS variable "${name}" already exists`,
      };
    }
  }
};

export const getInstanceIdByStyleSourceId = (
  styleSourceSelections: Iterable<StyleSourceSelection>
) => {
  const instanceIdByStyleSourceId = new Map<string, Instance["id"]>();
  for (const selection of styleSourceSelections) {
    for (const styleSourceId of selection.values) {
      instanceIdByStyleSourceId.set(styleSourceId, selection.instanceId);
    }
  }
  return instanceIdByStyleSourceId;
};

const valuesOf = <Value>(
  value: Iterable<Value> | Map<unknown, Value>
): Iterable<Value> => (value instanceof Map ? value.values() : value);

const getCssVariableUsageCounts = ({
  styles,
  props,
}: {
  styles: Iterable<StyleDecl>;
  props: Iterable<Prop>;
}) => {
  const styleList = Array.from(styles);
  const names = getDefinedCssVariableNames(styleList);
  const regex = createCssVariableNamesRegex(names);
  const counts = new Map<string, number>();
  const addReferences = (value: string) => {
    for (const name of collectCssVariableReferences(value, regex)) {
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  };
  for (const declaration of styleList) {
    addReferences(toValue(declaration.value));
  }
  for (const prop of props) {
    if (prop.type === "string" && prop.name === "code") {
      addReferences(prop.value);
    }
  }
  return counts;
};

export const findCssVariableUsagesByInstance = ({
  styleSourceSelections,
  styles,
  props,
}: {
  styleSourceSelections:
    | Iterable<StyleSourceSelection>
    | Map<string, StyleSourceSelection>;
  styles: Iterable<StyleDecl> | Map<string, StyleDecl>;
  props: Iterable<Prop> | Map<string, Prop>;
}): {
  counts: Map<string, number>;
  instances: Map<string, Set<Instance["id"]>>;
} => {
  const counts = new Map<string, number>();
  const instances = new Map<string, Set<Instance["id"]>>();
  const styleList = Array.from(valuesOf(styles));
  const definedVariables = getDefinedCssVariableNames(styleList);
  if (definedVariables.size === 0) {
    return { counts, instances };
  }
  const definedVariablesRegex = createCssVariableNamesRegex(definedVariables);
  const instancesByStyleSource = getInstanceIdByStyleSourceId(
    valuesOf(styleSourceSelections)
  );

  const addReference = (name: string, instanceId: Instance["id"]) => {
    counts.set(name, (counts.get(name) ?? 0) + 1);
    const instanceIds = instances.get(name) ?? new Set<Instance["id"]>();
    instanceIds.add(instanceId);
    instances.set(name, instanceIds);
  };

  for (const styleDecl of styleList) {
    const instanceId = instancesByStyleSource.get(styleDecl.styleSourceId);
    if (instanceId === undefined) {
      continue;
    }
    for (const name of collectCssVariableReferences(
      toValue(styleDecl.value),
      definedVariablesRegex
    )) {
      addReference(name, instanceId);
    }
  }

  for (const prop of valuesOf(props)) {
    if (prop.type === "string" && prop.name === "code" && prop.value) {
      for (const name of collectCssVariableReferences(
        prop.value,
        definedVariablesRegex
      )) {
        addReference(name, prop.instanceId);
      }
    }
  }

  return { counts, instances };
};

export const getCssVariableDefinitionsByVariable = ({
  styleSourceSelections,
  styles,
}: {
  styleSourceSelections:
    | Iterable<StyleSourceSelection>
    | Map<string, StyleSourceSelection>;
  styles: Iterable<StyleDecl> | Map<string, StyleDecl>;
}) => {
  const definitions = new Map<string, Set<Instance["id"]>>();
  const instancesByStyleSource = getInstanceIdByStyleSourceId(
    valuesOf(styleSourceSelections)
  );

  for (const styleDecl of valuesOf(styles)) {
    if (styleDecl.property.startsWith("--") === false) {
      continue;
    }
    const instanceId = instancesByStyleSource.get(styleDecl.styleSourceId);
    if (instanceId === undefined) {
      continue;
    }
    const instanceIds =
      definitions.get(styleDecl.property) ?? new Set<Instance["id"]>();
    instanceIds.add(instanceId);
    definitions.set(styleDecl.property, instanceIds);
  }

  return definitions;
};

export const getReferencedCssVariables = ({
  styles,
  props,
}: {
  styles: Iterable<StyleDecl> | Map<string, StyleDecl>;
  props: Iterable<Prop> | Map<string, Prop>;
}) => {
  const styleList = Array.from(valuesOf(styles));
  const names = getDefinedCssVariableNames(styleList);
  const regex = createCssVariableNamesRegex(names);
  const referenced = new Set<string>();
  const addReferences = (value: string) => {
    for (const name of collectCssVariableReferences(value, regex)) {
      referenced.add(name);
    }
  };

  for (const styleDecl of styleList) {
    addReferences(toValue(styleDecl.value));
  }
  for (const prop of valuesOf(props)) {
    if (prop.type === "string" && prop.name === "code" && prop.value) {
      addReferences(prop.value);
    }
  }

  return referenced;
};

export const getUnusedCssVariableNames = ({
  definitionsByVariable,
  referencedVariables,
}: {
  definitionsByVariable: Iterable<[string, Set<Instance["id"]>]>;
  referencedVariables: Set<string>;
}) => {
  const unusedVariables = new Set<string>();
  for (const [name] of definitionsByVariable) {
    if (referencedVariables.has(name) === false) {
      unusedVariables.add(name);
    }
  }
  return unusedVariables;
};

const toCssVariableStyleValue = (value: string | StyleValue): StyleValue =>
  typeof value === "string" ? { type: "unparsed", value } : value;

const createCssVariableDeclaration = ({
  styleSourceId,
  property,
  value,
  breakpointId,
}: {
  styleSourceId: string;
  property: string;
  value: string | StyleValue;
  breakpointId: string;
}) =>
  createStyleDecl({
    styleSourceId,
    breakpointId,
    property,
    value: toCssVariableStyleValue(value),
  });

const createCssVariableDefinePayload = ({
  vars,
  rootStyleSourceId,
  styles,
  overwrite,
  breakpointId = DEFAULT_BREAKPOINT_ID,
}: {
  vars: Record<string, string | StyleValue>;
  rootStyleSourceId: string;
  styles: Iterable<StyleDecl>;
  overwrite?: boolean;
  breakpointId?: string;
}): {
  payload: BuilderPatchChange[];
  names: string[];
  conflicts: string[];
  styleKeys: string[];
} => {
  const stylesList = Array.from(styles);
  const stylePatches = [];
  const conflicts = [];

  for (const [property, value] of Object.entries(vars)) {
    const existingDeclarations = stylesList.filter(
      (declaration) =>
        declaration.styleSourceId === rootStyleSourceId &&
        declaration.breakpointId === breakpointId &&
        declaration.property === property
    );
    if (existingDeclarations.length > 0 && overwrite !== true) {
      conflicts.push(property);
      continue;
    }
    const declarations =
      existingDeclarations.length === 0
        ? [
            createCssVariableDeclaration({
              styleSourceId: rootStyleSourceId,
              property,
              value,
              breakpointId,
            }),
          ]
        : existingDeclarations.map((declaration) =>
            updateStyleDecl(declaration, {
              value: toCssVariableStyleValue(value),
            })
          );
    const existingStyleKeys = new Set(
      existingDeclarations.map((declaration) => getStyleDeclKey(declaration))
    );
    for (const declaration of declarations) {
      const key = getStyleDeclKey(declaration);
      stylePatches.push({
        op: existingStyleKeys.has(key)
          ? ("replace" as const)
          : ("add" as const),
        path: [key],
        value: declaration,
      });
    }
  }

  return {
    payload:
      stylePatches.length === 0
        ? []
        : [{ namespace: "styles", patches: stylePatches }],
    names: Object.keys(vars),
    conflicts,
    styleKeys: stylePatches.map((patch) => String(patch.path[0])),
  };
};

export const createCssVariableRootDefinePayload = ({
  rootInstanceId,
  vars,
  styleSources,
  styleSourceSelections,
  styles,
  overwrite,
  breakpointId = DEFAULT_BREAKPOINT_ID,
  createId,
}: {
  rootInstanceId: Instance["id"];
  vars: Record<string, string | StyleValue>;
  styleSources: Map<StyleSource["id"], StyleSource>;
  styleSourceSelections: Iterable<StyleSourceSelection>;
  styles: Iterable<StyleDecl>;
  overwrite?: boolean;
  breakpointId?: string;
  createId: () => StyleSource["id"];
}) => {
  const rootStyleSourceResult = createLocalStyleSourcePatchPlan({
    createdLocalSourceIds: new Map(),
    instanceId: rootInstanceId,
    styleSources,
    styleSourceSelection: Array.from(styleSourceSelections).find(
      (selection) => selection.instanceId === rootInstanceId
    ),
    shouldCreate: true,
    createId,
  });
  if (rootStyleSourceResult === undefined) {
    return {
      payload: [],
      names: Object.keys(vars),
      conflicts: [],
      styleKeys: [],
      missingRootStyleSource: true,
    };
  }
  const result = createCssVariableDefinePayload({
    vars,
    rootStyleSourceId: rootStyleSourceResult.styleSourceId,
    styles,
    overwrite,
    breakpointId,
  });
  return {
    ...result,
    payload: [...rootStyleSourceResult.payload, ...result.payload],
    missingRootStyleSource: false,
  };
};

export const createCssVariableDeletePayload = ({
  names,
  styles,
  props,
  force,
}: {
  names: string[];
  styles: Iterable<StyleDecl>;
  props: Iterable<Prop>;
  force?: boolean;
}): {
  payload: BuilderPatchChange[];
  styleKeys: string[];
  referenced: string[];
} => {
  const styleList = Array.from(styles);
  const usageCounts = getCssVariableUsageCounts({ styles: styleList, props });
  const referenced =
    force === true
      ? []
      : names.filter((name) => (usageCounts.get(name) ?? 0) > 0);
  if (referenced.length > 0) {
    return { payload: [], styleKeys: [], referenced };
  }
  const namesSet = new Set(names);
  const styleKeys = styleList.flatMap((declaration) =>
    namesSet.has(declaration.property) ? [getStyleDeclKey(declaration)] : []
  );

  return {
    payload:
      styleKeys.length === 0
        ? []
        : [
            {
              namespace: "styles",
              patches: styleKeys.map((key) => ({
                op: "remove" as const,
                path: [key],
              })),
            },
          ],
    styleKeys,
    referenced,
  };
};

export const createCssVariableReferenceRewritePayload = ({
  replacements,
  scopeRegex,
  styles,
  props,
  styleSourceSelections,
}: {
  replacements: Record<string, string>;
  scopeRegex?: RegExp;
  styles: Iterable<StyleDecl>;
  props: Iterable<Prop>;
  styleSourceSelections: Iterable<StyleSourceSelection>;
}): {
  payload: BuilderPatchChange[];
  styleKeys: string[];
  propIds: string[];
} => {
  const instanceIdByStyleSourceId = getInstanceIdByStyleSourceId(
    styleSourceSelections
  );
  const stylePatches = [];
  for (const declaration of styles) {
    const scope =
      instanceIdByStyleSourceId.get(declaration.styleSourceId) ??
      declaration.styleSourceId;
    if (scopeRegex !== undefined && scopeRegex.test(scope) === false) {
      continue;
    }
    const value = rewriteCssVariableReferencesInStyleValue(
      declaration.value,
      replacements
    );
    if (deepEqual(value, declaration.value)) {
      continue;
    }
    const nextDeclaration = updateStyleDecl(declaration, { value });
    stylePatches.push({
      op: "replace" as const,
      path: [getStyleDeclKey(nextDeclaration)],
      value: nextDeclaration,
    });
  }
  const propPatches = [];
  for (const prop of props) {
    if (prop.type !== "string" || prop.name !== "code") {
      continue;
    }
    if (
      scopeRegex !== undefined &&
      scopeRegex.test(prop.instanceId) === false
    ) {
      continue;
    }
    const value = rewriteCssVariableReferencesInString(
      prop.value,
      replacements
    );
    if (value === prop.value) {
      continue;
    }
    propPatches.push({
      op: "replace" as const,
      path: [prop.id],
      value: createPropValue({ ...prop, value }),
    });
  }
  const payload: BuilderPatchChange[] = [];
  if (stylePatches.length > 0) {
    payload.push({ namespace: "styles", patches: stylePatches });
  }
  if (propPatches.length > 0) {
    payload.push({ namespace: "props", patches: propPatches });
  }

  return {
    payload,
    styleKeys: stylePatches.map((patch) => String(patch.path[0])),
    propIds: propPatches.map((patch) => String(patch.path[0])),
  };
};

export const performCssVariableRename = (
  styles: Map<string, StyleDecl>,
  oldProperty: string,
  newProperty: string
): Map<string, StyleDecl> => {
  const updatedStyles = new Map(styles);
  const definitionsToUpdate = [];
  for (const [key, declaration] of updatedStyles) {
    if (declaration.property === oldProperty) {
      definitionsToUpdate.push({ key, declaration });
    }
  }
  for (const { key, declaration } of definitionsToUpdate) {
    updatedStyles.delete(key);
    const nextDeclaration = {
      ...declaration,
      property: newProperty as StyleDecl["property"],
    };
    updatedStyles.set(getStyleDeclKey(nextDeclaration), nextDeclaration);
  }
  for (const [key, declaration] of updatedStyles) {
    const value = rewriteCssVariableReferencesInStyleValue(declaration.value, {
      [oldProperty]: newProperty,
    });
    if (deepEqual(value, declaration.value) === false) {
      updatedStyles.set(key, { ...declaration, value });
    }
  }
  return updatedStyles;
};

export const updateVarReferencesInProps = (
  props: Map<string, Prop>,
  oldProperty: string,
  newProperty: string
) => {
  const updatedProps = new Map(props);
  for (const [key, prop] of updatedProps) {
    if (prop.type !== "string" || prop.name !== "code" || prop.value === "") {
      continue;
    }
    const value = rewriteCssVariableReferencesInString(prop.value, {
      [oldProperty]: newProperty,
    });
    if (value !== prop.value) {
      updatedProps.set(key, createPropValue({ ...prop, value }));
    }
  }
  return updatedProps;
};

export const renameCssVariableMutable = ({
  styles,
  props,
  oldProperty,
  newProperty,
}: {
  styles: Map<string, StyleDecl>;
  props: Map<string, Prop>;
  oldProperty: string;
  newProperty: string;
}) => {
  const updatedStyles = performCssVariableRename(
    styles,
    oldProperty,
    newProperty
  );
  styles.clear();
  for (const [key, value] of updatedStyles) {
    styles.set(key, value);
  }

  const updatedProps = updateVarReferencesInProps(
    props,
    oldProperty,
    newProperty
  );
  props.clear();
  for (const [key, value] of updatedProps) {
    props.set(key, value);
  }
};

export const createCssVariableRenamePayload = ({
  oldName,
  newName,
  styles,
  props,
}: {
  oldName: string;
  newName: string;
  styles: Iterable<StyleDecl>;
  props: Iterable<Prop>;
}): {
  payload: BuilderPatchChange[];
  styleKeys: string[];
  propIds: string[];
} => {
  const replacements = { [oldName]: newName };
  const stylePatches = [];
  for (const declaration of styles) {
    const key = getStyleDeclKey(declaration);
    const nextValue = rewriteCssVariableReferencesInStyleValue(
      declaration.value,
      replacements
    );
    const nextDeclaration =
      declaration.property === oldName
        ? updateStyleDecl(declaration, {
            property: newName as StyleDecl["property"],
            value: nextValue,
          })
        : updateStyleDecl(declaration, { value: nextValue });
    const nextKey = getStyleDeclKey(nextDeclaration);
    if (declaration.property === oldName) {
      stylePatches.push({ op: "remove" as const, path: [key] });
      stylePatches.push({
        op: "add" as const,
        path: [nextKey],
        value: nextDeclaration,
      });
      continue;
    }
    if (deepEqual(nextValue, declaration.value) === false) {
      stylePatches.push({
        op: "replace" as const,
        path: [key],
        value: nextDeclaration,
      });
    }
  }

  const propPatches = [];
  for (const prop of props) {
    if (prop.type !== "string" || prop.name !== "code" || prop.value === "") {
      continue;
    }
    const value = rewriteCssVariableReferencesInString(
      prop.value,
      replacements
    );
    if (value !== prop.value) {
      propPatches.push({
        op: "replace" as const,
        path: [prop.id],
        value: createPropValue({ ...prop, value }),
      });
    }
  }

  const payload: BuilderPatchChange[] = [];
  if (stylePatches.length > 0) {
    payload.push({ namespace: "styles", patches: stylePatches });
  }
  if (propPatches.length > 0) {
    payload.push({ namespace: "props", patches: propPatches });
  }
  return {
    payload,
    styleKeys: stylePatches.map((patch) => String(patch.path[0])),
    propIds: propPatches.map((patch) => String(patch.path[0])),
  };
};

export const collectInstanceIdsByStyleSourceId = ({
  instances,
  props,
  styleSources,
  styleSourceSelections,
  metas = componentMetas,
  htmlTagsByInstanceId,
}: {
  instances: ReadonlyMap<Instance["id"], Instance>;
  props: ReadonlyMap<Prop["id"], Prop>;
  styleSources: ReadonlyMap<StyleSource["id"], StyleSource>;
  styleSourceSelections: ReadonlyMap<
    StyleSourceSelection["instanceId"],
    StyleSourceSelection
  >;
  metas?: ReadonlyMap<string, WsComponentMeta>;
  htmlTagsByInstanceId?: ReadonlyMap<Instance["id"], string>;
}): Map<StyleSource["id"], Set<Instance["id"]>> => {
  const instanceIdsByStyleSourceId = new Map<
    StyleSource["id"],
    Set<Instance["id"]>
  >();
  const addStyleSourceInstance = (
    styleSourceId: StyleSource["id"],
    instanceId: Instance["id"]
  ) => {
    const instanceIds =
      instanceIdsByStyleSourceId.get(styleSourceId) ?? new Set();
    instanceIds.add(instanceId);
    instanceIdsByStyleSourceId.set(styleSourceId, instanceIds);
  };
  for (const selection of styleSourceSelections.values()) {
    if (
      selection.instanceId !== ROOT_INSTANCE_ID &&
      instances.has(selection.instanceId) === false
    ) {
      continue;
    }
    for (const styleSourceId of selection.values) {
      addStyleSourceInstance(styleSourceId, selection.instanceId);
    }
  }
  const tagStyleIdByTag = new Map<string, StyleSource["id"]>();
  for (const styleSource of styleSources.values()) {
    if (styleSource.type === "tag") {
      tagStyleIdByTag.set(styleSource.tag, styleSource.id);
    }
  }
  if (tagStyleIdByTag.size > 0) {
    const resolvedHtmlTagsByInstanceId =
      htmlTagsByInstanceId ?? getHtmlTagsFromProps(props);
    for (const instance of instances.values()) {
      const tag = getHtmlTagFromInstance({
        instance,
        metas,
        props,
        htmlTagsByInstanceId: resolvedHtmlTagsByInstanceId,
      });
      const tagStyleId =
        tag === undefined ? undefined : tagStyleIdByTag.get(tag);
      if (tagStyleId !== undefined) {
        addStyleSourceInstance(tagStyleId, instance.id);
      }
    }
  }
  return instanceIdsByStyleSourceId;
};

export const collectGlobalKeyframeUsage = ({
  name,
  styles,
  styleSources,
  breakpoints,
  instanceIdsByStyleSourceId,
}: {
  name: string;
  styles: Iterable<StyleDecl>;
  styleSources: ReadonlyMap<StyleSource["id"], StyleSource>;
  breakpoints: ReadonlyMap<Breakpoint["id"], Breakpoint>;
  instanceIdsByStyleSourceId: ReadonlyMap<
    StyleSource["id"],
    ReadonlySet<Instance["id"]>
  >;
}) => {
  const { count, styleSourceIds } = collectGlobalKeyframeReferences({
    name,
    styles,
    styleSources,
    breakpoints,
  });
  const instanceIds = new Set<Instance["id"]>();
  for (const styleSourceId of styleSourceIds) {
    for (const instanceId of instanceIdsByStyleSourceId.get(styleSourceId) ??
      []) {
      instanceIds.add(instanceId);
    }
  }
  return { name, count, styleSourceIds, instanceIds };
};

export const hasFallbackGlobalKeyframeDefinition = ({
  property,
  breakpoint,
  excludedKeys,
  styles,
  rootLocalStyleSourceIds,
  breakpoints,
}: {
  property: KeyframesProperty;
  breakpoint: Breakpoint["id"];
  excludedKeys: ReadonlySet<string>;
  styles: Iterable<StyleDecl>;
  rootLocalStyleSourceIds: ReadonlySet<StyleSource["id"]>;
  breakpoints: ReadonlyMap<Breakpoint["id"], Breakpoint>;
}) => {
  for (const styleDecl of styles) {
    if (
      excludedKeys.has(getStyleDeclKey(styleDecl)) === false &&
      isGlobalRootKeyframeDefinition(
        styleDecl,
        rootLocalStyleSourceIds,
        breakpoints
      ) &&
      styleDecl.property === property &&
      styleDecl.value.hidden !== true &&
      doesBreakpointApplyTo(styleDecl.breakpointId, breakpoint, breakpoints)
    ) {
      return true;
    }
  }
  return false;
};

export const collectGlobalKeyframeReferences = ({
  name,
  styles,
  styleSources,
  breakpoints,
}: {
  name: string;
  styles: Iterable<StyleDecl>;
  styleSources: ReadonlyMap<StyleSource["id"], StyleSource>;
  breakpoints: ReadonlyMap<Breakpoint["id"], Breakpoint>;
}) => {
  let count = 0;
  const styleSourceIds = new Set<StyleSource["id"]>();
  const declarations: StyleDecl[] = [];
  for (const styleDecl of styles) {
    if (
      breakpoints.has(styleDecl.breakpointId) === false ||
      styleSources.has(styleDecl.styleSourceId) === false ||
      getAnimationRewritableProperty(styleDecl.property) === undefined ||
      collectAnimationNamesInStyleValue(
        styleDecl.property,
        styleDecl.value
      ).has(name) === false
    ) {
      continue;
    }
    count += 1;
    styleSourceIds.add(styleDecl.styleSourceId);
    declarations.push(styleDecl);
  }
  return { name, count, styleSourceIds, declarations };
};

const isGlobalRootKeyframeDefinition = (
  styleDecl: StyleDecl,
  rootLocalStyleSourceIds: ReadonlySet<StyleSource["id"]>,
  breakpoints: ReadonlyMap<Breakpoint["id"], Breakpoint>
) =>
  rootLocalStyleSourceIds.has(styleDecl.styleSourceId) &&
  breakpoints.has(styleDecl.breakpointId) &&
  isKeyframesDecl(styleDecl);

const hasHiddenStyleValue = (value: StyleValue): boolean => {
  let hidden = false;
  traverseStyleValue(value, (item) => {
    if (item.hidden === true) {
      hidden = true;
    }
  });
  return hidden;
};

const hasNestedHiddenStyleValue = (value: StyleValue): boolean => {
  let hidden = false;
  traverseStyleValue(value, (item) => {
    if (item !== value && item.hidden === true) {
      hidden = true;
    }
  });
  return hidden;
};

const stripHiddenFromStyleValue = (value: StyleValue): StyleValue => {
  const copy = structuredClone(value);
  traverseStyleValue(copy, (item) => {
    if (item.hidden === true) {
      delete item.hidden;
    }
  });
  return copy;
};

const applyOuterHiddenToStyleValue = (value: StyleValue): StyleValue =>
  value.type === "layers"
    ? {
        ...value,
        hidden: true,
        value: value.value.map((item) => ({ ...item, hidden: true })),
      }
    : { ...value, hidden: true };

const createGlobalKeyframeRenamePayload = ({
  oldName,
  newName,
  styles,
  styleSources,
  styleSourceSelections,
  breakpoints,
}: {
  oldName: string;
  newName: string;
  styles: Iterable<StyleDecl>;
  styleSources: ReadonlyMap<StyleSource["id"], StyleSource>;
  styleSourceSelections: ReadonlyMap<
    StyleSourceSelection["instanceId"],
    StyleSourceSelection
  >;
  breakpoints: ReadonlyMap<Breakpoint["id"], Breakpoint>;
}) => {
  const styleList = Array.from(styles);
  const rootLocalStyleSourceIds = new Set(
    getRootLocalStyleSourceIds({ styleSources, styleSourceSelections })
  );
  const oldProperty = toKeyframesProperty(oldName);
  const newProperty = toKeyframesProperty(newName);
  const definitions = styleList.filter(
    (styleDecl) =>
      isGlobalRootKeyframeDefinition(
        styleDecl,
        rootLocalStyleSourceIds,
        breakpoints
      ) && styleDecl.property === oldProperty
  );
  if (definitions.length === 0) {
    return throwBuilderRuntimeError(
      "NOT_FOUND",
      `No Global Root @keyframes named “${oldName}” were found.`
    );
  }
  if (
    oldName !== newName &&
    styleList.some(
      (styleDecl) =>
        rootLocalStyleSourceIds.has(styleDecl.styleSourceId) &&
        breakpoints.has(styleDecl.breakpointId) &&
        styleDecl.property === newProperty
    )
  ) {
    return throwBuilderRuntimeError(
      "CONFLICT",
      "A global keyframe with this name already exists."
    );
  }

  if (oldName === newName) {
    return { payload: [], styleKeys: [], referenceCount: 0 };
  }
  const references = collectGlobalKeyframeReferences({
    name: oldName,
    styles: styleList,
    styleSources,
    breakpoints,
  });
  const stylePatches: BuilderPatchChange["patches"] = [];
  const styleKeys = new Set<string>();
  const existingStyleKeys = new Set(styleList.map(getStyleDeclKey));
  const renameMap = new Map([[oldName, newName]]);
  for (const declaration of definitions) {
    const oldKey = getStyleDeclKey(declaration);
    const renamed = updateStyleDecl(declaration, { property: newProperty });
    stylePatches.push(
      { op: "remove", path: [oldKey] },
      { op: "add", path: [getStyleDeclKey(renamed)], value: renamed }
    );
    existingStyleKeys.delete(oldKey);
    existingStyleKeys.add(getStyleDeclKey(renamed));
    styleKeys.add(oldKey);
    styleKeys.add(getStyleDeclKey(renamed));
  }
  for (const declaration of references.declarations) {
    const value = renameAnimationNamesInStyleValue(
      declaration.property,
      declaration.value,
      renameMap
    );
    if (value === declaration.value) {
      continue;
    }
    const source = styleSources.get(declaration.styleSourceId);
    if (isStyleSourceLocked(source)) {
      return throwBuilderRuntimeError(
        "CONFLICT",
        "Cannot rename keyframes referenced by a locked style source."
      );
    }
    const key = getStyleDeclKey(declaration);
    if (
      getAnimationRewritableProperty(declaration.property) === "animation" &&
      hasHiddenStyleValue(value) === false
    ) {
      stylePatches.push({ op: "remove", path: [key] });
      existingStyleKeys.delete(key);
      styleKeys.add(key);
      for (const renamed of createStyleDeclsFromInput({
        styleSourceId: declaration.styleSourceId,
        breakpoint: declaration.breakpointId,
        state: declaration.state,
        property: declaration.property,
        value,
        listed: declaration.listed,
      })) {
        const renamedKey = getStyleDeclKey(renamed);
        stylePatches.push({
          op: existingStyleKeys.has(renamedKey) ? "replace" : "add",
          path: [renamedKey],
          value: renamed,
        });
        existingStyleKeys.add(renamedKey);
        styleKeys.add(renamedKey);
      }
      continue;
    }
    stylePatches.push({
      op: "replace",
      path: [key],
      value: updateStyleDecl(declaration, { value }),
    });
    styleKeys.add(key);
  }
  return {
    payload:
      stylePatches.length === 0
        ? []
        : [{ namespace: "styles" as const, patches: stylePatches }],
    styleKeys: Array.from(styleKeys),
    referenceCount: references.count,
  };
};

const createGlobalKeyframeDeletePayload = ({
  names,
  breakpoint,
  styles,
  styleSources,
  styleSourceSelections,
  breakpoints,
  force,
}: {
  names: string[];
  breakpoint?: Breakpoint["id"];
  styles: Iterable<StyleDecl>;
  styleSources: ReadonlyMap<StyleSource["id"], StyleSource>;
  styleSourceSelections: ReadonlyMap<
    StyleSourceSelection["instanceId"],
    StyleSourceSelection
  >;
  breakpoints: ReadonlyMap<Breakpoint["id"], Breakpoint>;
  force?: boolean;
}) => {
  if (breakpoint !== undefined && breakpoints.has(breakpoint) === false) {
    return throwBuilderRuntimeError("NOT_FOUND", "Breakpoint not found");
  }
  const styleList = Array.from(styles);
  const rootLocalStyleSourceIds = new Set(
    getRootLocalStyleSourceIds({ styleSources, styleSourceSelections })
  );
  const uniqueNames = Array.from(new Set(names));
  const rootDefinitions = styleList.filter((styleDecl) =>
    isGlobalRootKeyframeDefinition(
      styleDecl,
      rootLocalStyleSourceIds,
      breakpoints
    )
  );
  const scopedDefinitions =
    breakpoint === undefined
      ? rootDefinitions
      : rootDefinitions.filter(
          (styleDecl) => styleDecl.breakpointId === breakpoint
        );
  const definedProperties = new Set(
    scopedDefinitions.map(({ property }) => property)
  );
  const missingName = uniqueNames.find(
    (name) => definedProperties.has(toKeyframesProperty(name)) === false
  );
  if (missingName !== undefined) {
    return throwBuilderRuntimeError(
      "NOT_FOUND",
      breakpoint === undefined
        ? `No Global Root @keyframes named “${missingName}” were found.`
        : `No Global Root @keyframes named “${missingName}” were found on breakpoint “${breakpoint}”.`
    );
  }
  const namesToDelete = new Set<string>(uniqueNames.map(toKeyframesProperty));
  const styleKeys = scopedDefinitions.flatMap((styleDecl) =>
    namesToDelete.has(styleDecl.property) ? [getStyleDeclKey(styleDecl)] : []
  );
  const deletedKeySet = new Set(styleKeys);
  const references = uniqueNames.flatMap((name) => {
    if (
      breakpoint !== undefined &&
      hasFallbackGlobalKeyframeDefinition({
        property: toKeyframesProperty(name),
        breakpoint,
        excludedKeys: deletedKeySet,
        styles: rootDefinitions,
        rootLocalStyleSourceIds,
        breakpoints,
      })
    ) {
      return [];
    }
    const { count } = collectGlobalKeyframeReferences({
      name,
      styles: styleList,
      styleSources,
      breakpoints,
    });
    return count === 0 ? [] : [{ name, count }];
  });
  const referenceCount = references.reduce(
    (count, reference) => count + reference.count,
    0
  );
  if (referenceCount > 0 && force !== true) {
    return throwBuilderRuntimeError(
      "CONFLICT",
      `Global keyframes are still referenced by ${referenceCount} animation styles. Set force to true to delete them.`
    );
  }
  return {
    payload: createStyleRemovePayload(styleKeys),
    styleKeys,
    references,
  };
};

export const serializeCssVariables = ({
  styles,
  props,
  styleSourceSelections,
  filter,
  withUsage,
}: {
  styles: Iterable<StyleDecl>;
  props: Iterable<Prop>;
  styleSourceSelections: Iterable<StyleSourceSelection>;
  filter?: string;
  withUsage?: boolean;
}) => {
  const styleList = Array.from(styles);
  const propList = Array.from(props);
  const styleSourceSelectionList = Array.from(styleSourceSelections);
  const instanceIdByStyleSourceId = getInstanceIdByStyleSourceId(
    styleSourceSelectionList
  );
  const usageCounts =
    withUsage === true
      ? getCssVariableUsageCounts({ styles: styleList, props: propList })
      : undefined;
  return {
    vars: styleList
      .filter((declaration) => declaration.property.startsWith("--"))
      .filter(
        (declaration) =>
          filter === undefined || declaration.property.includes(filter)
      )
      .map((declaration) => ({
        name: declaration.property,
        value: toValue(declaration.value),
        scope:
          instanceIdByStyleSourceId.get(declaration.styleSourceId) ??
          declaration.styleSourceId,
        usageCount:
          withUsage === true
            ? (usageCounts?.get(declaration.property) ?? 0)
            : undefined,
      })),
  };
};

const designTokenStyleValueInput = z.union([z.string(), typedStyleValueInput]);

export const designTokenStyleInput = z.object({
  property: z.string(),
  value: designTokenStyleValueInput,
  breakpoint: z.string().optional(),
  state: styleStateInput.optional(),
});
type DesignTokenStyleInput = z.infer<typeof designTokenStyleInput>;

export const designTokenCreateInput = z.object({
  tokenId: runtimeGeneratedIdInput,
  name: z.string().min(1),
  styles: z.record(z.string(), designTokenStyleValueInput).optional(),
  declarations: z.array(designTokenStyleInput).optional(),
});

export const designTokenCreateManyInput = z.object({
  tokens: jsonArrayInput(designTokenCreateInput),
});

export const designTokenCreateAttachedInput = z.object({
  tokens: jsonArrayInput(designTokenCreateInput),
  instanceIds: z.array(z.string()).min(1),
  position: z.enum(["before-local", "after-local"]).optional(),
});

type DesignTokenCreatePayloadInput = Omit<
  z.infer<typeof designTokenCreateInput>,
  "tokenId"
> & {
  tokenId?: StyleSource["id"];
};

export const designTokenStyleUpdatesInput = z.object({
  designTokenId: z.string(),
  updates: jsonArrayInput(designTokenStyleInput),
});

export const designTokenStyleDeletionsInput = z.object({
  designTokenId: z.string(),
  deletions: jsonArrayInput(styleDeleteInput.omit({ instanceId: true })),
});

export const designTokenAttachInput = z.object({
  designTokenId: z.string(),
  instanceIds: z.array(z.string()).min(1),
  position: z.enum(["before-local", "after-local"]).optional(),
});

export const designTokenDetachInput = z.object({
  designTokenId: z.string(),
  instanceIds: z.array(z.string()).min(1),
});

export const designTokenExtractInput = z.object({
  instanceIds: z.array(z.string()).min(1),
  name: z.string().min(1),
  removeLocalProps: z.array(z.string()).optional(),
});

export const styleSourceRenameInput = z.object({
  styleSourceId: z.string(),
  name: z.string(),
});

export const styleSourceDeleteInput = z.object({
  styleSourceIds: z.array(z.string()).min(1),
});

export const styleSourceLockInput = z.object({
  styleSourceId: z.string(),
  locked: z.boolean(),
});

export const styleSourceReorderInput = z.object({
  instanceId: z.string(),
  styleSourceIds: z.array(z.string()),
});

export const styleSourceClearStylesInput = z.object({
  styleSourceId: z.string(),
});

export const styleSourceDuplicateInput = z.object({
  instanceId: z.string(),
  styleSourceId: z
    .string()
    .describe(
      "ID of an attached design token to duplicate. Local style sources cannot be duplicated; convert the local source to a design token first."
    ),
});

export const styleSourceConvertLocalToTokenInput = z.object({
  instanceId: z.string(),
  styleSourceId: z.string(),
  name: z.string().min(1).optional(),
});

export const createTokenStyleSource = ({
  id,
  name,
  locked,
}: {
  id: StyleSource["id"];
  name: string;
  locked?: boolean;
}): Extract<StyleSource, { type: "token" }> => ({
  type: "token",
  id,
  name,
  ...(locked === true ? { locked: true } : {}),
});

export const findDesignToken = (
  styleSources: Iterable<StyleSource>,
  tokenId: StyleSource["id"]
) =>
  Array.from(styleSources).find(
    (styleSource) => styleSource.type === "token" && styleSource.id === tokenId
  );

export type RenameStyleSourceError =
  | { type: "minlength"; id: StyleSource["id"] }
  | { type: "duplicate"; id: StyleSource["id"] };

export const validateStyleSourceName = ({
  id,
  name,
  styleSources,
}: {
  id: StyleSource["id"];
  name: string;
  styleSources: StyleSources;
}): RenameStyleSourceError | undefined => {
  if (name.trim().length === 0) {
    return { type: "minlength", id };
  }
  for (const styleSource of styleSources.values()) {
    if (
      styleSource.type === "token" &&
      styleSource.name === name &&
      styleSource.id !== id
    ) {
      return { type: "duplicate", id };
    }
  }
};

const assertNotKeyframesValue = (value: unknown) => {
  if (isKeyframesStyleValue(value)) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      KEYFRAMES_VALUE_REQUIRES_AT_KEYFRAMES_ERROR
    );
  }
};

export const createDesignTokenStyleInputs = (input: {
  styles?: Record<string, z.infer<typeof designTokenStyleValueInput>>;
  declarations?: DesignTokenStyleInput[];
}): Array<Omit<DesignTokenStyleInput, "value"> & { value: StyleValue }> => {
  const parseInput = ({ value, ...declaration }: DesignTokenStyleInput) => {
    if (isKeyframesProperty(declaration.property)) {
      return throwBuilderRuntimeError(
        "BAD_REQUEST",
        "Global keyframes can only be defined on Global Root"
      );
    }
    const parsedValue =
      typeof value === "string"
        ? parseCssValue(hyphenateProperty(declaration.property), value)
        : styleValue.parse(value);
    assertNotKeyframesValue(parsedValue);
    return {
      ...declaration,
      value: parsedValue,
    };
  };
  return [
    ...Object.entries(input.styles ?? {}).map(([property, value]) =>
      parseInput({ property, value })
    ),
    ...(input.declarations ?? []).map(parseInput),
  ];
};

export const getLocalStyleSourceId = ({
  styleSources,
  styleSourceSelection,
}: {
  styleSources: Pick<StyleSources, "get">;
  styleSourceSelection: StyleSourceSelection | undefined;
}) =>
  styleSourceSelection?.values.findLast(
    (styleSourceId) => styleSources.get(styleSourceId)?.type === "local"
  );

export const getOrCreateStyleSourceSelectionMutable = (
  styleSourceSelections: StyleSourceSelections,
  instanceId: Instance["id"]
) => {
  let styleSourceSelection = styleSourceSelections.get(instanceId);
  if (styleSourceSelection === undefined) {
    styleSourceSelection = {
      instanceId,
      values: [],
    };
    styleSourceSelections.set(instanceId, styleSourceSelection);
  }
  return styleSourceSelection;
};

export const getStyleSourceInsertionIndex = ({
  styleSourceIds,
  styleSources,
  position = "before-local",
}: {
  styleSourceIds: StyleSource["id"][];
  styleSources: Pick<StyleSources, "get">;
  position?: "before-local" | "after-local";
}) => {
  const localIndex = styleSourceIds.findIndex(
    (styleSourceId) => styleSources.get(styleSourceId)?.type === "local"
  );
  if (localIndex === -1) {
    return styleSourceIds.length;
  }
  return position === "after-local" ? localIndex + 1 : localIndex;
};

export const isStyleSourceLocked = (styleSource: StyleSource | undefined) =>
  styleSource?.type === "token" && styleSource.locked === true;

type StyleSourceSelectionAddPlan =
  | {
      type: "create";
      selection: StyleSourceSelection;
    }
  | {
      type: "insert";
      index: number;
    }
  | {
      type: "exists";
    };

type StyleSourceSelectionRemovePlan =
  | {
      type: "remove";
      index: number;
    }
  | {
      type: "missing";
    };

export const createStyleSourceSelectionAddPlan = ({
  styleSourceSelection,
  styleSources,
  instanceId,
  styleSourceId,
  position,
}: {
  styleSourceSelection: StyleSourceSelection | undefined;
  styleSources: Pick<StyleSources, "get">;
  instanceId: Instance["id"];
  styleSourceId: StyleSource["id"];
  position?: "before-local" | "after-local";
}): StyleSourceSelectionAddPlan => {
  if (styleSourceSelection === undefined) {
    return {
      type: "create",
      selection: { instanceId, values: [styleSourceId] },
    };
  }
  if (styleSourceSelection.values.includes(styleSourceId)) {
    return { type: "exists" };
  }
  return {
    type: "insert",
    index: getStyleSourceInsertionIndex({
      styleSourceIds: styleSourceSelection.values,
      styleSources,
      position,
    }),
  };
};

export const createStyleSourceSelectionAddPatch = ({
  styleSourceSelection,
  styleSources,
  instanceId,
  styleSourceId,
  position,
}: {
  styleSourceSelection: StyleSourceSelection | undefined;
  styleSources: Pick<StyleSources, "get">;
  instanceId: Instance["id"];
  styleSourceId: StyleSource["id"];
  position?: "before-local" | "after-local";
}) => {
  const plan = createStyleSourceSelectionAddPlan({
    styleSourceSelection,
    styleSources,
    instanceId,
    styleSourceId,
    position,
  });
  if (plan.type === "exists") {
    return;
  }
  if (plan.type === "create") {
    return {
      op: "add" as const,
      path: [instanceId],
      value: plan.selection,
    };
  }
  return {
    op: "add" as const,
    path: [instanceId, "values", plan.index],
    value: styleSourceId,
  };
};

export const createStyleSourceSelectionRemovePlan = ({
  styleSourceSelection,
  styleSourceId,
}: {
  styleSourceSelection: StyleSourceSelection | undefined;
  styleSourceId: StyleSource["id"];
}): StyleSourceSelectionRemovePlan => {
  const index = styleSourceSelection?.values.indexOf(styleSourceId) ?? -1;
  return index === -1 ? { type: "missing" } : { type: "remove", index };
};

export const createStyleSourceSelectionRemovePatch = ({
  styleSourceSelection,
  instanceId,
  styleSourceId,
}: {
  styleSourceSelection: StyleSourceSelection | undefined;
  instanceId: Instance["id"];
  styleSourceId: StyleSource["id"];
}) => {
  const plan = createStyleSourceSelectionRemovePlan({
    styleSourceSelection,
    styleSourceId,
  });
  return plan.type === "missing"
    ? undefined
    : {
        op: "remove" as const,
        path: [instanceId, "values", plan.index],
      };
};

export const addStyleSourceToInstanceMutable = ({
  styleSourceSelections,
  styleSources,
  instanceId,
  styleSourceId,
  position,
}: {
  styleSourceSelections: StyleSourceSelections;
  styleSources: StyleSources;
  instanceId: Instance["id"];
  styleSourceId: StyleSource["id"];
  position?: "before-local" | "after-local";
}) => {
  const styleSourceSelection = styleSourceSelections.get(instanceId);
  const plan = createStyleSourceSelectionAddPlan({
    styleSourceSelection,
    styleSources,
    instanceId,
    styleSourceId,
    position,
  });
  if (plan.type === "exists") {
    return;
  }
  if (plan.type === "create") {
    styleSourceSelections.set(instanceId, plan.selection);
    return;
  }
  styleSourceSelection?.values.splice(plan.index, 0, styleSourceId);
};

export const removeStyleSourceFromInstanceMutable = ({
  styleSourceSelections,
  instanceId,
  styleSourceId,
}: {
  styleSourceSelections: StyleSourceSelections;
  instanceId: Instance["id"];
  styleSourceId: StyleSource["id"];
}) => {
  const styleSourceSelection = styleSourceSelections.get(instanceId);
  const plan = createStyleSourceSelectionRemovePlan({
    styleSourceSelection,
    styleSourceId,
  });
  if (plan.type === "missing") {
    return;
  }
  styleSourceSelection?.values.splice(plan.index, 1);
};

const createStyleSourceSelectionPayload = (
  patches: BuilderPatch[]
): BuilderPatchChange[] =>
  patches.length === 0
    ? []
    : [
        {
          namespace: "styleSourceSelections" as const,
          patches,
        },
      ];

export const createStyleSourceSelectionAttachPayload = ({
  instanceIds,
  styleSourceSelections,
  styleSources,
  styleSourceId,
  position,
}: {
  instanceIds: Instance["id"][];
  styleSourceSelections: Iterable<StyleSourceSelection>;
  styleSources: Pick<StyleSources, "get">;
  styleSourceId: StyleSource["id"];
  position?: "before-local" | "after-local";
}) => {
  const selectionByInstanceId = new Map(
    Array.from(styleSourceSelections, (selection) => [
      selection.instanceId,
      selection,
    ])
  );
  const patches = instanceIds.flatMap((instanceId) => {
    const patch = createStyleSourceSelectionAddPatch({
      styleSourceSelection: selectionByInstanceId.get(instanceId),
      styleSources,
      instanceId,
      styleSourceId,
      position,
    });
    return patch === undefined ? [] : [patch];
  });
  return createStyleSourceSelectionPayload(patches);
};

export const createStyleSourceSelectionDetachPayload = ({
  instanceIds,
  styleSourceSelections,
  styleSourceId,
}: {
  instanceIds: Instance["id"][];
  styleSourceSelections: Iterable<StyleSourceSelection>;
  styleSourceId: StyleSource["id"];
}) => {
  const selectionByInstanceId = new Map(
    Array.from(styleSourceSelections, (selection) => [
      selection.instanceId,
      selection,
    ])
  );
  const patches = instanceIds.flatMap((instanceId) => {
    const patch = createStyleSourceSelectionRemovePatch({
      styleSourceSelection: selectionByInstanceId.get(instanceId),
      instanceId,
      styleSourceId,
    });
    return patch === undefined ? [] : [patch];
  });
  return createStyleSourceSelectionPayload(patches);
};

type LocalStyleSourcePlan =
  | {
      styleSourceId: StyleSource["id"];
      styleSource?: undefined;
      selection?: undefined;
      selectionValueIndex?: undefined;
    }
  | {
      styleSourceId: StyleSource["id"];
      styleSource: StyleSource;
      selection: StyleSourceSelection;
      selectionValueIndex?: undefined;
    }
  | {
      styleSourceId: StyleSource["id"];
      styleSource: StyleSource;
      selection?: undefined;
      selectionValueIndex: number;
    };

export const createLocalStyleSourcePlan = ({
  styleSourceSelection,
  styleSources,
  instanceId,
  createId = createNanoId,
}: {
  styleSourceSelection: StyleSourceSelection | undefined;
  styleSources: Pick<StyleSources, "get">;
  instanceId: Instance["id"];
  createId?: () => StyleSource["id"];
}): LocalStyleSourcePlan => {
  const localStyleSourceId = getLocalStyleSourceId({
    styleSources,
    styleSourceSelection,
  });
  if (localStyleSourceId !== undefined) {
    return { styleSourceId: localStyleSourceId };
  }

  const styleSourceId = createId();
  const styleSource: StyleSource = { type: "local", id: styleSourceId };
  if (styleSourceSelection === undefined) {
    return {
      styleSourceId,
      styleSource,
      selection: { instanceId, values: [styleSourceId] },
    };
  }

  return {
    styleSourceId,
    styleSource,
    selectionValueIndex: styleSourceSelection.values.length,
  };
};

export const getLocalStyleSourceIdWithCreated = ({
  createdLocalSourceIds,
  instanceId,
  styleSources,
  styleSourceSelection,
}: {
  createdLocalSourceIds: Map<Instance["id"], StyleSource["id"]>;
  instanceId: Instance["id"];
  styleSources: Pick<StyleSources, "get">;
  styleSourceSelection: StyleSourceSelection | undefined;
}) => {
  const created = createdLocalSourceIds.get(instanceId);
  if (created !== undefined) {
    return created;
  }
  return getLocalStyleSourceId({ styleSources, styleSourceSelection });
};

export const createLocalStyleSourcePatchPlan = ({
  createdLocalSourceIds,
  instanceId,
  styleSources,
  styleSourceSelection,
  shouldCreate,
  createId = createNanoId,
}: {
  createdLocalSourceIds: Map<Instance["id"], StyleSource["id"]>;
  instanceId: Instance["id"];
  styleSources: Pick<StyleSources, "get">;
  styleSourceSelection: StyleSourceSelection | undefined;
  shouldCreate: boolean;
  createId?: () => StyleSource["id"];
}) => {
  const existingStyleSourceId = getLocalStyleSourceIdWithCreated({
    createdLocalSourceIds,
    instanceId,
    styleSources,
    styleSourceSelection,
  });
  if (existingStyleSourceId !== undefined) {
    return { styleSourceId: existingStyleSourceId, payload: [] };
  }
  if (shouldCreate === false) {
    return;
  }
  const plan = createLocalStyleSourcePlan({
    styleSourceSelection,
    styleSources,
    instanceId,
    createId,
  });
  const { styleSourceId } = plan;
  createdLocalSourceIds.set(instanceId, styleSourceId);
  if (plan.styleSource === undefined) {
    return { styleSourceId, payload: [] };
  }
  const selectionPatch =
    plan.selection !== undefined
      ? {
          op: "add" as const,
          path: [instanceId],
          value: plan.selection,
        }
      : {
          op: "add" as const,
          path: [instanceId, "values", plan.selectionValueIndex],
          value: styleSourceId,
        };
  return {
    styleSourceId,
    payload: [
      {
        namespace: "styleSources" as const,
        patches: [
          {
            op: "add" as const,
            path: [styleSourceId],
            value: plan.styleSource,
          },
        ],
      },
      {
        namespace: "styleSourceSelections" as const,
        patches: [selectionPatch],
      },
    ],
  };
};

export const getOrCreateLocalStyleSourceIdMutable = ({
  styleSourceSelections,
  styleSources,
  instanceId,
  createId = createNanoId,
}: {
  styleSourceSelections: StyleSourceSelections;
  styleSources: StyleSources;
  instanceId: Instance["id"];
  createId?: () => StyleSource["id"];
}) => {
  const styleSourceSelection = styleSourceSelections.get(instanceId);
  const plan = createLocalStyleSourcePlan({
    styleSources,
    styleSourceSelection,
    instanceId,
    createId,
  });
  if (plan.styleSource !== undefined) {
    styleSources.set(plan.styleSourceId, plan.styleSource);
  }
  if (plan.selection !== undefined) {
    styleSourceSelections.set(instanceId, plan.selection);
  } else if (plan.selectionValueIndex !== undefined) {
    styleSourceSelection?.values.splice(
      plan.selectionValueIndex,
      0,
      plan.styleSourceId
    );
  }
  return plan.styleSourceId;
};

export const createStyleDecl = ({
  styleSourceId,
  breakpointId,
  property,
  value,
  state,
  listed,
}: {
  styleSourceId: StyleDecl["styleSourceId"];
  breakpointId: StyleDecl["breakpointId"];
  property: unknown;
  value: unknown;
  state?: StyleDecl["state"];
  listed?: StyleDecl["listed"];
}) => {
  const normalizedProperty = normalizeStyleProperty(property);
  return styleDeclSchema.parse({
    styleSourceId,
    breakpointId,
    state,
    property: normalizedProperty,
    value: isKeyframesProperty(normalizedProperty)
      ? normalizeKeyframesValue(value)
      : value,
    listed,
  });
};

export const createStyleDeclsFromInput = ({
  styleSourceId,
  property,
  value,
  breakpoint = DEFAULT_BREAKPOINT_ID,
  state,
  listed,
}: {
  styleSourceId: StyleSource["id"];
  property: unknown;
  value: unknown;
  breakpoint?: string;
  state?: StyleDecl["state"];
  listed?: StyleDecl["listed"];
}): StyleDecl[] => {
  const createStyleDeclWithInput = (property: unknown, value: unknown) =>
    createStyleDecl({
      styleSourceId,
      breakpointId: breakpoint,
      property,
      value,
      state,
      listed,
    });
  const normalizedProperty = normalizeStyleProperty(property);
  if (
    typeof normalizedProperty !== "string" ||
    isKeyframesProperty(normalizedProperty)
  ) {
    return [createStyleDeclWithInput(property, value)];
  }
  const cssProperty = hyphenateProperty(normalizedProperty);
  if (
    shorthandProperties.includes(
      cssProperty as (typeof shorthandProperties)[number]
    ) === false
  ) {
    return [createStyleDeclWithInput(property, value)];
  }

  const parsedValue = styleValue.safeParse(value);
  if (parsedValue.success === false) {
    return [createStyleDeclWithInput(property, value)];
  }
  const parseShorthandCss = (shorthandValue: StyleValue) => {
    const serialized = toValue(shorthandValue);
    if (isValidDeclaration(cssProperty, serialized) === false) {
      return undefined;
    }
    const parsed = parseCss(
      `.styles{${cssProperty}:${serialized}}`,
      new Map(),
      undefined,
      { preserveShorthandVariables: true }
    );
    const unresolvedVariableWasExpanded = parsed.styles.every(
      ({ value: parsedStyleValue }) => parsedStyleValue.type === "var"
    );
    if (
      (parsed.errors.length > 0 && unresolvedVariableWasExpanded === false) ||
      parsed.styles.length === 0 ||
      parsed.styles.some(({ value: parsedStyleValue }) =>
        ["invalid", "guaranteedInvalid"].includes(parsedStyleValue.type)
      )
    ) {
      return undefined;
    }
    return parsed.styles;
  };
  const hasHidden = hasHiddenStyleValue(parsedValue.data);
  const unhiddenValue = hasHidden
    ? stripHiddenFromStyleValue(parsedValue.data)
    : parsedValue.data;
  const parsedStyles = parseShorthandCss(unhiddenValue);
  if (parsedStyles === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      `Invalid value for shorthand CSS property "${cssProperty}"`
    );
  }
  if (hasHidden === false) {
    return parsedStyles.map((style) =>
      createStyleDeclWithInput(style.property, style.value)
    );
  }
  const outerHidden = parsedValue.data.hidden === true;
  if (parsedValue.data.type === "layers") {
    const inputLayers = parsedValue.data.value;
    if (
      inputLayers.length > 0 &&
      inputLayers.every(
        (layer) => hasNestedHiddenStyleValue(layer) === false
      ) &&
      parsedStyles.every(
        (style) =>
          style.value.type === "layers" &&
          style.value.value.length === inputLayers.length
      )
    ) {
      return parsedStyles.map((style) => {
        const layerValue = style.value as Extract<
          StyleValue,
          { type: "layers" }
        >;
        return createStyleDeclWithInput(style.property, {
          type: "layers",
          ...(outerHidden ? { hidden: true } : {}),
          value: layerValue.value.map((item, index) =>
            outerHidden || inputLayers[index]?.hidden === true
              ? { ...item, hidden: true }
              : item
          ),
        });
      });
    }
    return [
      createStyleDeclWithInput(
        property,
        outerHidden
          ? applyOuterHiddenToStyleValue(parsedValue.data)
          : parsedValue.data
      ),
    ];
  }
  if (hasNestedHiddenStyleValue(parsedValue.data) === false) {
    return parsedStyles.map((style) =>
      createStyleDeclWithInput(
        style.property,
        outerHidden ? applyOuterHiddenToStyleValue(style.value) : style.value
      )
    );
  }
  return [createStyleDeclWithInput(property, parsedValue.data)];
};

export const getStyleDeclKeyFromInput = ({
  styleSourceId,
  property,
  breakpoint = DEFAULT_BREAKPOINT_ID,
  state,
}: {
  styleSourceId: StyleSource["id"];
  property: unknown;
  breakpoint?: string;
  state?: StyleDecl["state"];
}) =>
  getStyleDeclKey({
    styleSourceId,
    breakpointId: breakpoint,
    state,
    property: normalizeStyleProperty(property),
  });

const getExistingStyleDeletionKeys = <
  Deletion extends { state?: StyleDecl["state"] },
>({
  deletions,
  styles,
  getStyleKey,
}: {
  deletions: readonly Deletion[];
  styles: Iterable<StyleDecl>;
  getStyleKey: (deletion: Deletion) => string | readonly string[] | undefined;
}) => {
  const existingStyleKeys = new Set(
    Array.from(styles, (styleDecl) => getStyleDeclKey(styleDecl))
  );
  const matchedStyleKeys = new Set<string>();

  for (const deletion of deletions) {
    const resolved = getStyleKey(deletion);
    const candidateKeys =
      resolved === undefined
        ? []
        : typeof resolved === "string"
          ? [resolved]
          : resolved;
    const existingKeys = candidateKeys.filter((styleKey) =>
      existingStyleKeys.has(styleKey)
    );
    const exists = existingKeys.length > 0;
    if (
      deletion.state !== undefined &&
      validateSelector(deletion.state).success === false &&
      exists === false
    ) {
      return throwBuilderRuntimeError(
        "BAD_REQUEST",
        "An invalid state selector can only delete an existing declaration. Use the exact target, state selector, breakpoint, and property reported by the style audit."
      );
    }
    for (const styleKey of existingKeys) {
      matchedStyleKeys.add(styleKey);
    }
  }

  return Array.from(matchedStyleKeys);
};

export const updateStyleDecl = (
  declaration: StyleDecl,
  values: Partial<Omit<StyleDecl, "property" | "value">> & {
    property?: unknown;
    value?: unknown;
  }
) => {
  const normalizedProperty =
    values.property === undefined
      ? declaration.property
      : normalizeStyleProperty(values.property);
  const nextValue =
    values.value === undefined ? declaration.value : values.value;
  return styleDeclSchema.parse({
    ...declaration,
    ...values,
    property: normalizedProperty,
    value: isKeyframesProperty(normalizedProperty)
      ? normalizeKeyframesValue(nextValue)
      : nextValue,
  });
};

export const setStyleDeclMutable = ({
  styles,
  styleSourceId,
  breakpointId,
  property,
  value,
  state,
  listed,
}: {
  styles: Styles;
  styleSourceId: StyleDecl["styleSourceId"];
  breakpointId: StyleDecl["breakpointId"];
  property: unknown;
  value: unknown;
  state?: StyleDecl["state"];
  listed?: StyleDecl["listed"];
}) => {
  const styleDecl = createStyleDecl({
    styleSourceId,
    breakpointId,
    property,
    value,
    state,
    listed,
  });
  const styleKey = getStyleDeclKey(styleDecl);
  styles.set(styleKey, styleDecl);
  return { styleDecl, styleKey };
};

export const deleteStyleDeclMutable = ({
  styles,
  styleSourceId,
  breakpointId,
  property,
  state,
}: {
  styles: Styles;
  styleSourceId: StyleDecl["styleSourceId"];
  breakpointId: StyleDecl["breakpointId"];
  property: unknown;
  state?: StyleDecl["state"];
}) => {
  const styleKey = getStyleDeclKey({
    styleSourceId,
    breakpointId,
    state,
    property: normalizeStyleProperty(property),
  });
  return styles.delete(styleKey);
};

export const deleteStyleSourceMutable = ({
  styleSourceId,
  styleSources,
  styleSourceSelections,
  styles,
}: {
  styleSourceId: StyleSource["id"];
  styleSources: StyleSources;
  styleSourceSelections: StyleSourceSelections;
  styles: Styles;
}): void => {
  styleSources.delete(styleSourceId);
  for (const styleSourceSelection of styleSourceSelections.values()) {
    const index = styleSourceSelection.values.indexOf(styleSourceId);
    if (index !== -1) {
      styleSourceSelection.values.splice(index, 1);
    }
  }
  for (const [styleDeclKey, styleDecl] of styles) {
    if (styleDecl.styleSourceId === styleSourceId) {
      styles.delete(styleDeclKey);
    }
  }
};

export const findUnusedTokens = ({
  styleSources,
  styleSourceUsages,
}: {
  styleSources: StyleSources;
  styleSourceUsages: Map<StyleSource["id"], Set<Instance["id"]>>;
}): StyleSource["id"][] => {
  const unusedTokenIds: StyleSource["id"][] = [];
  for (const styleSource of styleSources.values()) {
    if (styleSource.type === "token") {
      const usages = styleSourceUsages.get(styleSource.id);
      if (usages === undefined || usages.size === 0) {
        unusedTokenIds.push(styleSource.id);
      }
    }
  }
  return unusedTokenIds;
};

export const getStyleSourceUsages = (
  styleSourceSelections: Iterable<StyleSourceSelection>
) => {
  const styleSourceUsages = new Map<StyleSource["id"], Set<Instance["id"]>>();
  for (const { instanceId, values } of styleSourceSelections) {
    for (const styleSourceId of values) {
      let usages = styleSourceUsages.get(styleSourceId);
      if (usages === undefined) {
        usages = new Set();
        styleSourceUsages.set(styleSourceId, usages);
      }
      usages.add(instanceId);
    }
  }
  return styleSourceUsages;
};

export const deleteStyleSourcesMutable = ({
  styleSourceIds,
  styleSources,
  styleSourceSelections,
  styles,
}: {
  styleSourceIds: StyleSource["id"][];
  styleSources: StyleSources;
  styleSourceSelections: StyleSourceSelections;
  styles: Styles;
}): void => {
  for (const styleSourceId of styleSourceIds) {
    deleteStyleSourceMutable({
      styleSourceId,
      styleSources,
      styleSourceSelections,
      styles,
    });
  }
};

export const createStyleSourceDeletePayload = ({
  styleSourceIds,
  styleSources,
  styleSourceSelections,
  styles,
}: {
  styleSourceIds: StyleSource["id"][];
  styleSources: StyleSources;
  styleSourceSelections: StyleSourceSelections;
  styles: Styles;
}) => {
  const styleSourceIdSet = new Set(styleSourceIds);
  const styleSourcePatches = [];
  for (const styleSourceId of styleSourceIds) {
    if (styleSources.has(styleSourceId)) {
      styleSourcePatches.push({
        op: "remove" as const,
        path: [styleSourceId],
      });
    }
  }

  const styleSourceSelectionPatches = [];
  for (const styleSourceSelection of styleSourceSelections.values()) {
    const indexes = styleSourceSelection.values
      .map((styleSourceId, index) =>
        styleSourceIdSet.has(styleSourceId) ? index : undefined
      )
      .filter((index): index is number => index !== undefined)
      .sort((left, right) => right - left);
    for (const index of indexes) {
      styleSourceSelectionPatches.push({
        op: "remove" as const,
        path: [styleSourceSelection.instanceId, "values", index],
      });
    }
  }

  const stylePatches = [];
  for (const [styleDeclKey, styleDecl] of styles) {
    if (styleSourceIdSet.has(styleDecl.styleSourceId)) {
      stylePatches.push({
        op: "remove" as const,
        path: [styleDeclKey],
      });
    }
  }

  const payload: BuilderPatchChange[] = [];
  if (styleSourcePatches.length > 0) {
    payload.push({ namespace: "styleSources", patches: styleSourcePatches });
  }
  if (styleSourceSelectionPatches.length > 0) {
    payload.push({
      namespace: "styleSourceSelections",
      patches: styleSourceSelectionPatches,
    });
  }
  if (stylePatches.length > 0) {
    payload.push({ namespace: "styles", patches: stylePatches });
  }

  return { payload, styleSourceIds };
};

export const deleteStyleSources = (
  state: Pick<
    BuilderState,
    "styles" | "styleSources" | "styleSourceSelections"
  >,
  input: z.infer<typeof styleSourceDeleteInput>
) => {
  const styleState = getRequiredStyleState(state);
  for (const styleSourceId of input.styleSourceIds) {
    const source = styleState.styleSources.get(styleSourceId);
    if (source === undefined) {
      return throwBuilderRuntimeError("NOT_FOUND", "Style source not found");
    }
    if (source.type === "tag") {
      return throwBuilderRuntimeError("NOT_FOUND", "Style source not found");
    }
  }
  const { payload, styleSourceIds } = createStyleSourceDeletePayload({
    styleSourceIds: input.styleSourceIds,
    styleSources: styleState.styleSources,
    styleSourceSelections: styleState.styleSourceSelections,
    styles: styleState.styles,
  });
  return createRuntimeMutation({
    payload,
    result: { styleSourceIds },
    invalidatesNamespaces: ["styles", "styleSources", "styleSourceSelections"],
  });
};

export const validateAndRenameStyleSource = ({
  id,
  name,
  styleSources,
}: {
  id: StyleSource["id"];
  name: string;
  styleSources: StyleSources;
}): RenameStyleSourceError | undefined => {
  const error = validateStyleSourceName({ id, name, styleSources });
  if (error !== undefined) {
    return error;
  }
};

export const renameStyleSource = (
  state: Pick<BuilderState, "styleSources">,
  input: z.infer<typeof styleSourceRenameInput>
) => {
  if (state.styleSources === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Style sources namespace is missing"
    );
  }
  const styleSource = state.styleSources.get(input.styleSourceId);
  if (styleSource?.type !== "token") {
    return throwBuilderRuntimeError("NOT_FOUND", "Style source not found");
  }
  const error = validateStyleSourceName({
    id: input.styleSourceId,
    name: input.name,
    styleSources: state.styleSources,
  });
  if (error !== undefined) {
    return throwBuilderRuntimeError("BAD_REQUEST", error.type);
  }
  return createRuntimeMutation({
    payload: [
      {
        namespace: "styleSources",
        patches: [
          {
            op: "replace",
            path: [input.styleSourceId],
            value: { ...styleSource, name: input.name },
          },
        ],
      },
    ],
    result: { styleSourceId: input.styleSourceId },
    invalidatesNamespaces: ["styleSources"],
  });
};

export const renameStyleSourceMutable = ({
  id,
  name,
  styleSources,
}: {
  id: StyleSource["id"];
  name: string;
  styleSources: StyleSources;
}): void => {
  const styleSource = styleSources.get(id);
  if (styleSource?.type === "token") {
    styleSource.name = name;
  }
};

export const setStyleSourceLock = (
  state: Pick<BuilderState, "styleSources">,
  input: z.infer<typeof styleSourceLockInput>
) => {
  if (state.styleSources === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Style sources namespace is missing"
    );
  }
  const styleSource = state.styleSources.get(input.styleSourceId);
  if (styleSource?.type !== "token") {
    return throwBuilderRuntimeError("NOT_FOUND", "Style source not found");
  }
  const nextStyleSource = { ...styleSource };
  if (input.locked) {
    nextStyleSource.locked = true;
  } else {
    delete nextStyleSource.locked;
  }
  return createRuntimeMutation({
    payload: [
      {
        namespace: "styleSources",
        patches: [
          {
            op: "replace",
            path: [input.styleSourceId],
            value: nextStyleSource,
          },
        ],
      },
    ],
    result: { styleSourceId: input.styleSourceId, locked: input.locked },
    invalidatesNamespaces: ["styleSources"],
  });
};

export const reorderStyleSources = (
  state: Pick<
    BuilderState,
    "instances" | "styleSources" | "styleSourceSelections"
  >,
  input: z.infer<typeof styleSourceReorderInput>
) => {
  const styleState = getRequiredStyleMutationState({
    ...state,
    styles: new Map(),
  });
  assertStyleInstances(styleState.instances, [input.instanceId]);
  const styleSourceSelection = styleState.styleSourceSelections.get(
    input.instanceId
  );
  if (styleSourceSelection === undefined) {
    return throwBuilderRuntimeError(
      "NOT_FOUND",
      "Style source selection not found"
    );
  }
  const existingIds = new Set(styleSourceSelection.values);
  for (const styleSourceId of input.styleSourceIds) {
    if (existingIds.has(styleSourceId) === false) {
      return throwBuilderRuntimeError(
        "BAD_REQUEST",
        "Style source is not attached"
      );
    }
  }
  if (input.styleSourceIds.length !== styleSourceSelection.values.length) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Style source order is incomplete"
    );
  }
  return createRuntimeMutation({
    payload: [
      {
        namespace: "styleSourceSelections",
        patches: [
          {
            op: "replace",
            path: [input.instanceId, "values"],
            value: input.styleSourceIds,
          },
        ],
      },
    ],
    result: {
      instanceId: input.instanceId,
      styleSourceIds: input.styleSourceIds,
    },
    invalidatesNamespaces: ["styleSourceSelections"],
  });
};

export const clearStyleSourceStyles = (
  state: Pick<BuilderState, "styles" | "styleSources">,
  input: z.infer<typeof styleSourceClearStylesInput>
) => {
  if (state.styleSources === undefined || state.styles === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Style namespace is missing"
    );
  }
  if (state.styleSources.has(input.styleSourceId) === false) {
    return throwBuilderRuntimeError("NOT_FOUND", "Style source not found");
  }
  const styleKeys = [];
  for (const [styleDeclKey, styleDecl] of state.styles) {
    if (styleDecl.styleSourceId === input.styleSourceId) {
      styleKeys.push(styleDeclKey);
    }
  }
  return createRuntimeMutation({
    payload: createStyleRemovePayload(styleKeys),
    result: { styleSourceId: input.styleSourceId, styleKeys },
    invalidatesNamespaces: ["styles"],
  });
};

export const duplicateStyleSource = (
  state: Pick<
    BuilderState,
    "instances" | "styles" | "styleSources" | "styleSourceSelections"
  >,
  input: z.infer<typeof styleSourceDuplicateInput>,
  context: { createId: () => string }
) => {
  const styleState = getRequiredStyleMutationState(state);
  assertStyleInstances(styleState.instances, [input.instanceId]);
  const styleSource = styleState.styleSources.get(input.styleSourceId);
  if (styleSource === undefined) {
    return throwBuilderRuntimeError("NOT_FOUND", "Style source not found");
  }
  if (styleSource.type !== "token") {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Local style sources cannot be duplicated. Convert the local style source to a design token first."
    );
  }
  const styleSourceSelection = styleState.styleSourceSelections.get(
    input.instanceId
  );
  const position =
    styleSourceSelection?.values.indexOf(input.styleSourceId) ?? -1;
  if (position === -1) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Style source is not attached"
    );
  }
  const tokenId = context.createId();
  const nextStyleSource = createTokenStyleSource({
    id: tokenId,
    name: `${styleSource.name} (copy)`,
  });
  const sourceStyles = Array.from(styleState.styles.values()).filter(
    (styleDecl) =>
      styleDecl.styleSourceId === input.styleSourceId &&
      isKeyframesProperty(styleDecl.property) === false
  );
  const stylePatches = sourceStyles.map((styleDecl) => {
    const nextStyleDecl = updateStyleDecl(styleDecl, {
      styleSourceId: tokenId,
    });
    return {
      op: "add" as const,
      path: [getStyleDeclKey(nextStyleDecl)],
      value: nextStyleDecl,
    };
  });
  const payload: BuilderPatchChange[] = [
    {
      namespace: "styleSources",
      patches: [
        {
          op: "add",
          path: [tokenId],
          value: nextStyleSource,
        },
      ],
    },
    {
      namespace: "styleSourceSelections",
      patches: [
        {
          op: "add",
          path: [input.instanceId, "values", position + 1],
          value: tokenId,
        },
      ],
    },
  ];
  if (stylePatches.length > 0) {
    payload.push({ namespace: "styles", patches: stylePatches });
  }
  return createRuntimeMutation({
    payload,
    result: { styleSourceId: tokenId },
    invalidatesNamespaces: ["styles", "styleSources", "styleSourceSelections"],
  });
};

const createAppendStyleSourceSelectionPatches = ({
  instanceId,
  selection,
  styleSourceIds,
}: {
  instanceId: Instance["id"];
  selection: StyleSourceSelection | undefined;
  styleSourceIds: StyleSource["id"][];
}): BuilderPatch[] => {
  if (styleSourceIds.length === 0) {
    return [];
  }
  if (selection === undefined) {
    return [
      {
        op: "add",
        path: [instanceId],
        value: {
          instanceId,
          values: styleSourceIds,
        },
      },
    ];
  }
  return styleSourceIds.map((id, index) => ({
    op: "add",
    path: [instanceId, "values", selection.values.length + index],
    value: id,
  }));
};

export const convertLocalStyleSourceToToken = (
  state: Pick<
    BuilderState,
    "instances" | "styles" | "styleSources" | "styleSourceSelections"
  >,
  input: z.infer<typeof styleSourceConvertLocalToTokenInput>,
  context: { createId: () => string }
) => {
  const existingStyleSource = state.styleSources?.get(input.styleSourceId);
  const initialRootSelectionValues =
    state.styleSourceSelections?.get(ROOT_INSTANCE_ID)?.values ?? [];
  const isAttachedToRoot = initialRootSelectionValues.includes(
    input.styleSourceId
  );
  if (existingStyleSource !== undefined && state.styles === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Style namespaces are missing"
    );
  }
  const styleState = getRequiredStyleMutationState({
    ...state,
    styles: state.styles ?? new Map(),
  });
  assertStyleInstances(styleState.instances, [input.instanceId]);
  const styleSourceId =
    existingStyleSource === undefined
      ? context.createId()
      : input.styleSourceId;
  if (
    existingStyleSource !== undefined &&
    existingStyleSource.type !== "local"
  ) {
    return throwBuilderRuntimeError("BAD_REQUEST", "Style source is not local");
  }
  const nextStyleSource = createTokenStyleSource({
    id: styleSourceId,
    name: input.name ?? "Local (Copy)",
  });
  const sourceKeyframeDecls =
    existingStyleSource !== undefined
      ? Array.from(styleState.styles.values()).filter(
          (styleDecl) =>
            styleDecl.styleSourceId === styleSourceId &&
            isKeyframesProperty(styleDecl.property)
        )
      : [];
  const selection = styleState.styleSourceSelections.get(input.instanceId);
  const selectionValues = selection?.values ?? [];
  const rootSelection = styleState.styleSourceSelections.get(ROOT_INSTANCE_ID);
  const rootSelectionValues = rootSelection?.values ?? [];
  const sourceRootIndex = rootSelectionValues.lastIndexOf(styleSourceId);
  const exclusiveRootLocalIds =
    isAttachedToRoot && sourceKeyframeDecls.length > 0
      ? getFragmentExclusiveRootLocalStyleSourceIds({
          styleSources: Array.from(styleState.styleSources.values()),
          styleSourceSelections: Array.from(
            styleState.styleSourceSelections.values()
          ),
        })
      : new Set<StyleSource["id"]>();
  const remainingRootLocalIds =
    isAttachedToRoot && sourceKeyframeDecls.length > 0
      ? rootSelectionValues.filter(
          (id) => id !== styleSourceId && exclusiveRootLocalIds.has(id)
        )
      : [];
  const existingRemainingRootLocalId = remainingRootLocalIds.at(-1);
  const createdPreservedLocalId =
    isAttachedToRoot &&
    sourceKeyframeDecls.length > 0 &&
    existingRemainingRootLocalId === undefined
      ? context.createId()
      : undefined;
  const preservedLocalStyleSourceId =
    existingRemainingRootLocalId ?? createdPreservedLocalId;
  const payload: BuilderPatchChange[] = [
    {
      namespace: "styleSources",
      patches: [
        {
          op: existingStyleSource === undefined ? "add" : "replace",
          path: [styleSourceId],
          value: nextStyleSource,
        },
        ...(createdPreservedLocalId === undefined
          ? []
          : [
              {
                op: "add" as const,
                path: [createdPreservedLocalId],
                value: {
                  type: "local" as const,
                  id: createdPreservedLocalId,
                },
              },
            ]),
      ],
    },
  ];
  const selectionPatches: BuilderPatch[] =
    input.instanceId === ROOT_INSTANCE_ID
      ? createAppendStyleSourceSelectionPatches({
          instanceId: input.instanceId,
          selection,
          styleSourceIds: [
            ...(selectionValues.includes(styleSourceId) ? [] : [styleSourceId]),
            ...(createdPreservedLocalId === undefined
              ? []
              : [createdPreservedLocalId]),
          ],
        })
      : [
          ...createAppendStyleSourceSelectionPatches({
            instanceId: input.instanceId,
            selection,
            styleSourceIds: selectionValues.includes(styleSourceId)
              ? []
              : [styleSourceId],
          }),
          ...createAppendStyleSourceSelectionPatches({
            instanceId: ROOT_INSTANCE_ID,
            selection: rootSelection,
            styleSourceIds:
              createdPreservedLocalId === undefined
                ? []
                : [createdPreservedLocalId],
          }),
        ];
  if (selectionPatches.length > 0) {
    payload.push({
      namespace: "styleSourceSelections",
      patches: selectionPatches,
    });
  }
  if (sourceKeyframeDecls.length > 0) {
    const migrationPatches: BuilderPatch[] = [];
    if (preservedLocalStyleSourceId !== undefined) {
      const laterRemainingRootLocalIds = remainingRootLocalIds.filter(
        (id) => rootSelectionValues.lastIndexOf(id) > sourceRootIndex
      );
      for (const styleDecl of sourceKeyframeDecls) {
        const hasLaterRootDeclaration = laterRemainingRootLocalIds.some((id) =>
          styleState.styles.has(
            getStyleDeclKey(updateStyleDecl(styleDecl, { styleSourceId: id }))
          )
        );
        if (hasLaterRootDeclaration) {
          continue;
        }
        const nextStyleDecl = updateStyleDecl(styleDecl, {
          styleSourceId: preservedLocalStyleSourceId,
        });
        const nextKey = getStyleDeclKey(nextStyleDecl);
        migrationPatches.push({
          op: styleState.styles.has(nextKey)
            ? ("replace" as const)
            : ("add" as const),
          path: [nextKey],
          value: nextStyleDecl,
        });
      }
    }
    payload.push({
      namespace: "styles",
      patches: [
        ...sourceKeyframeDecls.map((styleDecl) => ({
          op: "remove" as const,
          path: [getStyleDeclKey(styleDecl)],
        })),
        ...migrationPatches,
      ],
    });
  }
  return createRuntimeMutation({
    payload,
    result: { styleSourceId },
    invalidatesNamespaces:
      sourceKeyframeDecls.length === 0
        ? ["styleSources", "styleSourceSelections"]
        : ["styles", "styleSources", "styleSourceSelections"],
  });
};

export const toggleStyleSourceLockMutable = ({
  id,
  locked,
  styleSources,
}: {
  id: StyleSource["id"];
  locked: boolean;
  styleSources: StyleSources;
}): void => {
  const styleSource = styleSources.get(id);
  if (styleSource?.type !== "token") {
    return;
  }
  if (locked) {
    styleSource.locked = true;
    return;
  }
  delete styleSource.locked;
};

export const deleteLocalStyleSourcesMutable = ({
  localStyleSourceIds,
  styleSources,
  styles,
}: {
  localStyleSourceIds: Set<StyleSource["id"]>;
  styleSources: StyleSources;
  styles: Styles;
}): void => {
  for (const styleSourceId of localStyleSourceIds) {
    styleSources.delete(styleSourceId);
  }
  for (const [styleDeclKey, styleDecl] of styles) {
    if (localStyleSourceIds.has(styleDecl.styleSourceId)) {
      styles.delete(styleDeclKey);
    }
  }
};

export const findDuplicateTokens = ({
  styleSources,
  styles,
  breakpoints,
}: {
  styleSources: StyleSources;
  styles: Styles;
  breakpoints: Map<Breakpoint["id"], Breakpoint>;
}): Map<StyleSource["id"], StyleSource["id"][]> => {
  const duplicatesMap = new Map<StyleSource["id"], StyleSource["id"][]>();
  const stylesArray = Array.from(styles.values());
  const tokens = Array.from(styleSources.values()).filter(
    (source): source is Extract<StyleSource, { type: "token" }> =>
      source.type === "token"
  );
  const signatureToTokenIds = new Map<string, StyleSource["id"][]>();
  const nameToTokenIds = new Map<string, StyleSource["id"][]>();

  for (const token of tokens) {
    const signature = getStyleSourceStylesSignature(
      token.id,
      stylesArray,
      breakpoints,
      new Map()
    );
    const tokensWithSignature = signatureToTokenIds.get(signature) ?? [];
    tokensWithSignature.push(token.id);
    signatureToTokenIds.set(signature, tokensWithSignature);

    const tokensWithName = nameToTokenIds.get(token.name) ?? [];
    tokensWithName.push(token.id);
    nameToTokenIds.set(token.name, tokensWithName);
  }

  const addDuplicates = (tokenIds: StyleSource["id"][]) => {
    if (tokenIds.length <= 1) {
      return;
    }
    for (const tokenId of tokenIds) {
      const duplicates = duplicatesMap.get(tokenId) ?? [];
      for (const duplicate of tokenIds) {
        if (duplicate !== tokenId && duplicates.includes(duplicate) === false) {
          duplicates.push(duplicate);
        }
      }
      duplicatesMap.set(tokenId, duplicates);
    }
  };

  for (const tokenIds of signatureToTokenIds.values()) {
    addDuplicates(tokenIds);
  }
  for (const tokenIds of nameToTokenIds.values()) {
    addDuplicates(tokenIds);
  }

  return duplicatesMap;
};

const createStyleRemovePayload = (styleKeys: string[]) =>
  styleKeys.length === 0
    ? []
    : [
        {
          namespace: "styles" as const,
          patches: styleKeys.map((key) => ({
            op: "remove" as const,
            path: [key],
          })),
        },
      ];

export const createDesignTokenCreatePayload = ({
  tokens,
  styleSources,
  createId,
}: {
  tokens: DesignTokenCreatePayloadInput[];
  styleSources: StyleSources;
  createId: () => StyleSource["id"];
}) => {
  const styleSourcePatches = [];
  const stylePatches = [];
  const tokenIds = [];
  const errors: Array<
    | { type: "duplicate-id"; tokenId: StyleSource["id"] }
    | {
        type: "invalid-name";
        tokenId: StyleSource["id"];
        error: ReturnType<typeof validateStyleSourceName>;
      }
  > = [];

  for (const token of tokens) {
    const tokenId = token.tokenId ?? createId();
    if (styleSources.has(tokenId)) {
      errors.push({ type: "duplicate-id", tokenId });
      continue;
    }
    const nameError = validateStyleSourceName({
      id: tokenId,
      name: token.name,
      styleSources,
    });
    if (nameError !== undefined) {
      errors.push({ type: "invalid-name", tokenId, error: nameError });
      continue;
    }
    tokenIds.push(tokenId);
    const styleSource = createTokenStyleSource({
      id: tokenId,
      name: token.name,
    });
    styleSources.set(tokenId, styleSource);
    styleSourcePatches.push({
      op: "add" as const,
      path: [tokenId],
      value: styleSource,
    });
    for (const declaration of createDesignTokenStyleInputs(token)) {
      for (const style of createStyleDeclsFromInput({
        styleSourceId: tokenId,
        breakpoint: declaration.breakpoint,
        property: declaration.property,
        value: declaration.value,
        state: declaration.state,
      })) {
        stylePatches.push({
          op: "add" as const,
          path: [getStyleDeclKey(style)],
          value: style,
        });
      }
    }
  }

  return {
    payload: [
      ...(styleSourcePatches.length === 0
        ? []
        : [
            {
              namespace: "styleSources" as const,
              patches: styleSourcePatches,
            },
          ]),
      ...(stylePatches.length === 0
        ? []
        : [{ namespace: "styles" as const, patches: stylePatches }]),
    ],
    tokenIds,
    errors,
  };
};

export const createDesignTokenStyleUpdatePayload = ({
  designTokenId,
  updates,
  styles,
}: {
  designTokenId: StyleSource["id"];
  updates: Array<z.infer<typeof designTokenStyleInput>>;
  styles: Iterable<StyleDecl>;
}) => {
  const styleKeys = new Set(
    Array.from(styles, (styleDecl) => getStyleDeclKey(styleDecl))
  );
  const patches = updates.flatMap((update) =>
    createStyleDeclsFromInput({
      styleSourceId: designTokenId,
      breakpoint: update.breakpoint,
      property: update.property,
      value: update.value,
      state: update.state,
    }).map((style) => {
      const key = getStyleDeclKey(style);
      const patch = {
        op: styleKeys.has(key) ? ("replace" as const) : ("add" as const),
        path: [key],
        value: style,
      };
      styleKeys.add(key);
      return patch;
    })
  );

  return {
    payload:
      patches.length === 0 ? [] : [{ namespace: "styles" as const, patches }],
    styleKeys: patches.map((patch) => String(patch.path[0])),
  };
};

export const createDesignTokenStyleDeletePayload = ({
  designTokenId,
  deletions,
  styles,
}: {
  designTokenId: StyleSource["id"];
  deletions: Array<Omit<z.infer<typeof styleDeleteInput>, "instanceId">>;
  styles: Iterable<StyleDecl>;
}) => {
  const styleKeys = getExistingStyleDeletionKeys({
    deletions,
    styles,
    getStyleKey: (deletion) =>
      getStyleDeclKeyFromInput({
        styleSourceId: designTokenId,
        breakpoint: deletion.breakpoint,
        state: deletion.state,
        property: deletion.property,
      }),
  });

  return {
    payload: createStyleRemovePayload(styleKeys),
    styleKeys,
  };
};

export const createDesignTokenExtractionPayload = ({
  tokenId,
  tokenName,
  instanceIds,
  styleSources,
  styleSourceSelections,
  styles,
  removeLocalProps,
}: {
  tokenId: StyleSource["id"];
  tokenName: string;
  instanceIds: Instance["id"][];
  styleSources: Pick<StyleSources, "get">;
  styleSourceSelections: Iterable<StyleSourceSelection>;
  styles: Iterable<StyleDecl>;
  removeLocalProps?: string[];
}) => {
  const selectionByInstanceId = new Map(
    Array.from(styleSourceSelections, (selection) => [
      selection.instanceId,
      selection,
    ])
  );
  const selectedLocalSourceIds = new Set<StyleSource["id"]>();
  for (const instanceId of instanceIds) {
    const styleSourceId = getLocalStyleSourceIdWithCreated({
      createdLocalSourceIds: new Map(),
      instanceId,
      styleSources,
      styleSourceSelection: selectionByInstanceId.get(instanceId),
    });
    if (styleSourceId !== undefined) {
      selectedLocalSourceIds.add(styleSourceId);
    }
  }
  const properties =
    removeLocalProps === undefined ? undefined : new Set(removeLocalProps);
  const matchedDeclarations: StyleDecl[] = [];
  for (const declaration of styles) {
    if (
      selectedLocalSourceIds.has(declaration.styleSourceId) === false ||
      isKeyframesProperty(declaration.property) ||
      (properties !== undefined &&
        properties.has(declaration.property) === false)
    ) {
      continue;
    }
    matchedDeclarations.push(declaration);
  }
  const tokenStylePatches = [];
  const localStyleRemovePatches = [];
  const coveredKeys = new Set<string>();
  for (const declaration of matchedDeclarations) {
    const tokenDeclaration = updateStyleDecl(declaration, {
      styleSourceId: tokenId,
    });
    const tokenKey = getStyleDeclKey(tokenDeclaration);
    if (coveredKeys.has(tokenKey) === false) {
      coveredKeys.add(tokenKey);
      tokenStylePatches.push({
        op: "add" as const,
        path: [tokenKey],
        value: tokenDeclaration,
      });
    }
    if (properties !== undefined) {
      localStyleRemovePatches.push({
        op: "remove" as const,
        path: [getStyleDeclKey(declaration)],
      });
    }
  }
  const selectionPatches = instanceIds.flatMap((instanceId) => {
    const patch = createStyleSourceSelectionAddPatch({
      styleSourceSelection: selectionByInstanceId.get(instanceId),
      styleSources,
      instanceId,
      styleSourceId: tokenId,
    });
    return patch === undefined ? [] : [patch];
  });

  return {
    payload: [
      {
        namespace: "styleSources" as const,
        patches: [
          {
            op: "add" as const,
            path: [tokenId],
            value: createTokenStyleSource({ id: tokenId, name: tokenName }),
          },
        ],
      },
      ...(tokenStylePatches.length === 0 && localStyleRemovePatches.length === 0
        ? []
        : [
            {
              namespace: "styles" as const,
              patches: [...tokenStylePatches, ...localStyleRemovePatches],
            },
          ]),
      ...(selectionPatches.length === 0
        ? []
        : [
            {
              namespace: "styleSourceSelections" as const,
              patches: selectionPatches,
            },
          ]),
    ],
    styleKeys: tokenStylePatches.map((patch) => String(patch.path[0])),
  };
};

export const createStyleDeclarationUpdatePayload = ({
  updates,
  styleSources,
  styleSourceSelections,
  styles,
  createdLocalSourceIds = new Map(),
  createId,
}: {
  updates: Array<z.infer<typeof styleUpdateInput>>;
  styleSources: Pick<StyleSources, "get">;
  styleSourceSelections: Iterable<StyleSourceSelection>;
  styles: Iterable<StyleDecl>;
  createdLocalSourceIds?: Map<Instance["id"], StyleSource["id"]>;
  createId: () => StyleSource["id"];
}) => {
  const payload = [];
  const stylePatches = new Map<
    string,
    {
      op: "add" | "replace";
      path: [string];
      value: StyleDecl;
    }
  >();
  const existingStyleKeys = new Set(
    Array.from(styles, (styleDecl) => getStyleDeclKey(styleDecl))
  );
  const styleSourceSelectionByInstanceId = new Map(
    Array.from(styleSourceSelections, (selection) => [
      selection.instanceId,
      selection,
    ])
  );
  const missingLocalStyleSourceInstanceIds = [];

  for (const update of updates) {
    const result = createLocalStyleSourcePatchPlan({
      createdLocalSourceIds,
      instanceId: update.instanceId,
      styleSources,
      styleSourceSelection: styleSourceSelectionByInstanceId.get(
        update.instanceId
      ),
      shouldCreate: update.createLocalIfMissing ?? true,
      createId,
    });
    if (result === undefined) {
      missingLocalStyleSourceInstanceIds.push(update.instanceId);
      continue;
    }
    payload.push(...result.payload);
    for (const nextStyleDecl of createStyleDeclsFromInput({
      styleSourceId: result.styleSourceId,
      breakpoint: update.breakpoint,
      property: update.property,
      value: update.value,
      state: update.state,
      listed: update.listed,
    })) {
      const key = getStyleDeclKey(nextStyleDecl);
      stylePatches.set(key, {
        op: existingStyleKeys.has(key) ? "replace" : "add",
        path: [key],
        value: nextStyleDecl,
      });
    }
  }

  const patches = Array.from(stylePatches.values());

  if (patches.length > 0) {
    payload.push({ namespace: "styles" as const, patches });
  }

  return {
    payload,
    styleKeys: patches.map((patch) => String(patch.path[0])),
    missingLocalStyleSourceInstanceIds,
  };
};

export const createStyleDeclarationDeletePayload = ({
  deletions,
  styleSources,
  styleSourceSelections,
  styles,
}: {
  deletions: Array<z.infer<typeof styleDeleteInput>>;
  styleSources: Pick<StyleSources, "get">;
  styleSourceSelections: Iterable<StyleSourceSelection>;
  styles: Iterable<StyleDecl>;
}) => {
  const styleSourceSelectionByInstanceId = new Map(
    Array.from(styleSourceSelections, (selection) => [
      selection.instanceId,
      selection,
    ])
  );
  const styleList = Array.from(styles);
  const removedStyleKeys = getExistingStyleDeletionKeys({
    deletions,
    styles: styleList,
    getStyleKey: (deletion) => {
      const selection = styleSourceSelectionByInstanceId.get(
        deletion.instanceId
      );
      if (selection === undefined) {
        return;
      }
      const localStyleSourceIds = selection.values.filter(
        (styleSourceId) => styleSources.get(styleSourceId)?.type === "local"
      );
      if (localStyleSourceIds.length === 0) {
        return;
      }
      return localStyleSourceIds.map((styleSourceId) =>
        getStyleDeclKeyFromInput({
          styleSourceId,
          breakpoint: deletion.breakpoint,
          state: deletion.state,
          property: deletion.property,
        })
      );
    },
  });
  return {
    payload: createStyleRemovePayload(removedStyleKeys),
    styleKeys: removedStyleKeys,
  };
};

export const createSelectedStyleDeclarationUpdatePayload = ({
  updates,
  styleSources,
  styleSourceSelections,
  styles,
}: {
  updates: Array<
    Omit<z.infer<typeof styleUpdateInput>, "createLocalIfMissing"> & {
      styleSource: StyleSource;
      styleSourceId: StyleSource["id"];
    }
  >;
  styleSources: Pick<StyleSources, "get">;
  styleSourceSelections: Iterable<StyleSourceSelection>;
  styles: Iterable<StyleDecl>;
}) => {
  const payload: BuilderPatchChange[] = [];
  const styleSourcePatches: BuilderPatchChange["patches"] = [];
  const styleSelectionPatches: BuilderPatchChange["patches"] = [];
  const stylePatches: BuilderPatchChange["patches"] = [];
  const existingStyleKeys = new Set(
    Array.from(styles, (styleDecl) => getStyleDeclKey(styleDecl))
  );
  const nextStyleSourceIds = new Set<string>();
  const styleSourceSelectionByInstanceId = new Map(
    Array.from(styleSourceSelections, (selection) => [
      selection.instanceId,
      selection,
    ])
  );
  const nextSelectionValuesByInstanceId = new Map(
    Array.from(styleSourceSelectionByInstanceId, ([instanceId, selection]) => [
      instanceId,
      [...selection.values],
    ])
  );

  for (const update of updates) {
    if (nextStyleSourceIds.has(update.styleSource.id) === false) {
      const styleSourceExists =
        styleSources.get(update.styleSource.id) !== undefined;
      styleSourcePatches.push({
        op: styleSourceExists ? ("replace" as const) : ("add" as const),
        path: [update.styleSource.id],
        value: update.styleSource,
      });
      nextStyleSourceIds.add(update.styleSource.id);
    }

    // Tag styles render globally and never enter instance selections.
    if (update.styleSource.type !== "tag") {
      const selection = styleSourceSelectionByInstanceId.get(update.instanceId);
      const hasPendingSelection =
        selection === undefined &&
        nextSelectionValuesByInstanceId.has(update.instanceId);
      const selectionValues =
        nextSelectionValuesByInstanceId.get(update.instanceId) ?? [];
      if (selectionValues.includes(update.styleSourceId) === false) {
        styleSelectionPatches.push(
          selection === undefined && hasPendingSelection === false
            ? {
                op: "add" as const,
                path: [update.instanceId],
                value: {
                  instanceId: update.instanceId,
                  values: [update.styleSourceId],
                },
              }
            : {
                op: "add" as const,
                path: [update.instanceId, "values", selectionValues.length],
                value: update.styleSourceId,
              }
        );
        nextSelectionValuesByInstanceId.set(update.instanceId, [
          ...selectionValues,
          update.styleSourceId,
        ]);
      }
    }

    for (const styleDecl of createStyleDeclsFromInput({
      styleSourceId: update.styleSourceId,
      breakpoint: update.breakpoint,
      property: update.property,
      value: update.value,
      state: update.state,
      listed: update.listed,
    })) {
      const styleKey = getStyleDeclKey(styleDecl);
      stylePatches.push({
        op: existingStyleKeys.has(styleKey)
          ? ("replace" as const)
          : ("add" as const),
        path: [styleKey],
        value: styleDecl,
      });
      existingStyleKeys.add(styleKey);
    }
  }

  if (styleSourcePatches.length > 0) {
    payload.push({
      namespace: "styleSources" as const,
      patches: styleSourcePatches,
    });
  }
  if (styleSelectionPatches.length > 0) {
    payload.push({
      namespace: "styleSourceSelections" as const,
      patches: styleSelectionPatches,
    });
  }
  if (stylePatches.length > 0) {
    payload.push({ namespace: "styles" as const, patches: stylePatches });
  }

  return {
    payload,
    styleKeys: stylePatches.map((patch) => String(patch.path[0])),
  };
};

export const createSelectedStyleDeclarationDeletePayload = ({
  deletions,
  styles,
}: {
  deletions: Array<
    Omit<z.infer<typeof styleDeleteInput>, "instanceId"> & {
      styleSourceId: StyleSource["id"];
    }
  >;
  styles: Iterable<StyleDecl>;
}) => {
  const styleKeys = getExistingStyleDeletionKeys({
    deletions,
    styles,
    getStyleKey: (deletion) =>
      getStyleDeclKeyFromInput({
        styleSourceId: deletion.styleSourceId,
        breakpoint: deletion.breakpoint,
        state: deletion.state,
        property: deletion.property,
      }),
  });
  return {
    payload: createStyleRemovePayload(styleKeys),
    styleKeys,
  };
};

export const createStyleValueReplacementPayload = ({
  styles,
  styleSources,
  styleSourceSelections,
  instanceIds,
  property,
  fromValue,
  toValue,
}: {
  styles: Iterable<StyleDecl>;
  styleSources: Iterable<StyleSource>;
  styleSourceSelections: Iterable<StyleSourceSelection>;
  instanceIds?: Set<Instance["id"]>;
  property: string;
  fromValue: unknown;
  toValue: unknown;
}) => {
  const normalizedProperty = normalizeStyleProperty(property);
  const styleSourceList = Array.from(styleSources);
  const styleSourceSelectionList = Array.from(styleSourceSelections);
  const styleSourceById = new Map(
    styleSourceList.map((styleSource) => [styleSource.id, styleSource])
  );
  const isKeyframes = isKeyframesProperty(normalizedProperty);
  const exclusiveRootLocalIds = isKeyframes
    ? getFragmentExclusiveRootLocalStyleSourceIds({
        styleSources: styleSourceList,
        styleSourceSelections: styleSourceSelectionList,
      })
    : undefined;
  const selectedLocalSources = new Set(
    styleSourceSelectionList
      .filter(
        (selection) =>
          (isKeyframes === false ||
            selection.instanceId === ROOT_INSTANCE_ID) &&
          (instanceIds === undefined || instanceIds.has(selection.instanceId))
      )
      .flatMap((selection) => selection.values)
      .filter(
        (styleSourceId) =>
          styleSourceById.get(styleSourceId)?.type === "local" &&
          (exclusiveRootLocalIds === undefined ||
            exclusiveRootLocalIds.has(styleSourceId))
      )
  );
  const patches = Array.from(styles).flatMap((declaration) => {
    if (
      declaration.property !== normalizedProperty ||
      selectedLocalSources.has(declaration.styleSourceId) === false ||
      deepEqual(declaration.value, fromValue) === false
    ) {
      return [];
    }
    const nextStyleDecl = updateStyleDecl(declaration, { value: toValue });
    return [
      {
        op: "replace" as const,
        path: [getStyleDeclKey(declaration)],
        value: nextStyleDecl,
      },
    ];
  });

  return {
    payload:
      patches.length === 0 ? [] : [{ namespace: "styles" as const, patches }],
    styleKeys: patches.map((patch) => String(patch.path[0])),
  };
};

const getRequiredStyleMutationState = (
  state: Pick<
    BuilderState,
    "instances" | "styles" | "styleSources" | "styleSourceSelections"
  >
) => {
  const styleState = getRequiredStyleState(state);
  if (state.instances === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Instances namespace is missing"
    );
  }
  return { ...styleState, instances: state.instances };
};

const assertStyleInstances = (
  instances: Map<Instance["id"], Instance>,
  instanceIds: Iterable<Instance["id"]>
) => {
  for (const instanceId of instanceIds) {
    // The global root is virtual and therefore intentionally absent from the
    // persisted instances namespace. Its style source selection is persisted
    // and rendered as :root.
    if (
      instanceId !== ROOT_INSTANCE_ID &&
      instances.has(instanceId) === false
    ) {
      return throwBuilderRuntimeError("NOT_FOUND", "Instance not found");
    }
  }
};

const assertValidKeyframesUpdate = ({
  property,
  value,
  state,
  isRootTarget,
}: {
  property: string;
  value: unknown;
  state?: string;
  isRootTarget: boolean;
}) => {
  if (isKeyframesProperty(property) === false) {
    assertNotKeyframesValue(value);
    return;
  }
  if (isRootTarget === false) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Global keyframes can only be defined on Global Root"
    );
  }
  const normalizedValue = styleValue.safeParse(normalizeKeyframesValue(value));
  if (normalizedValue.success === false) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Expected keyframes style value"
    );
  }
  const parsed = parseGeneratedStyleDeclaration({
    property,
    value: normalizedValue.data,
    state,
  });
  if (parsed.errors.length > 0) {
    return throwBuilderRuntimeError("BAD_REQUEST", parsed.errors[0]);
  }
};

const prepareDesignTokenStyleInputs = (
  input: Parameters<typeof createDesignTokenStyleInputs>[0],
  breakpoints: Breakpoints | undefined
) =>
  createDesignTokenStyleInputs(input).map((declaration) => {
    assertValidKeyframesUpdate({
      property: declaration.property,
      value: declaration.value,
      state: declaration.state,
      isRootTarget: false,
    });
    return withValidatedBreakpoint(declaration, breakpoints);
  });

const resolveCssMediaBreakpointId = (
  mediaQuery: string,
  breakpoints: Breakpoints | undefined
): string => {
  const targetMedia = parseMediaQueryToBreakpointOptions(mediaQuery);
  if (targetMedia === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      `Unsupported @media rule "${mediaQuery}"`
    );
  }
  const matched = Array.from(breakpoints?.values() ?? []).find((breakpoint) =>
    equalMedia(
      {
        minWidth: breakpoint.minWidth,
        maxWidth: breakpoint.maxWidth,
        condition: normalizeMediaCondition(breakpoint.condition),
      },
      targetMedia
    )
  );
  if (matched === undefined) {
    return throwBuilderRuntimeError(
      "NOT_FOUND",
      `Breakpoint matching "@media ${mediaQuery}" not found`
    );
  }
  return matched.id;
};

type ParsedCssStyleDecl = {
  breakpoint?: string;
  state?: string;
  property: CssProperty;
  value: StyleValue;
};

const parseCssStyleUpdate = (
  update: z.infer<typeof cssStyleUpdateInput>
): ParsedCssStyleDecl[] => {
  if (update.css.trim().length === 0) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "CSS input must not be empty"
    );
  }
  const wrappedCss = `.styles{ ${update.css} }`;
  const { ast, error: syntaxError } = parseValidatedCssStylesheet(wrappedCss);
  if (syntaxError !== undefined || ast === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      `Invalid CSS syntax: ${syntaxError?.message ?? "Unexpected input"}`
    );
  }
  if (hasUnsupportedCssTemplateRules(update.css, ast)) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "CSS input supports declarations, @media rules, and @keyframes rules only"
    );
  }
  let hasMediaAtrule = false;
  let mediaDepth = 0;
  csstree.walk(ast, {
    enter(node) {
      if (node.type !== "Atrule") {
        return;
      }
      if (node.name.toLowerCase() === "media") {
        if (mediaDepth > 0) {
          throwBuilderRuntimeError(
            "BAD_REQUEST",
            "Nested @media rules are not supported"
          );
        }
        mediaDepth += 1;
        hasMediaAtrule = true;
        if (normalizeSupportedMediaPrelude(node.prelude).valid === false) {
          const prelude = node.prelude
            ? csstree.generate(node.prelude).trim()
            : "";
          throwBuilderRuntimeError(
            "BAD_REQUEST",
            `Unsupported @media rule "${prelude}"`
          );
        }
      }
    },
    leave(node) {
      if (node.type === "Atrule" && node.name.toLowerCase() === "media") {
        mediaDepth -= 1;
      }
    },
  });
  if (hasMediaAtrule && update.breakpoint !== undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Cannot combine @media rules in css with an explicit breakpoint id"
    );
  }
  const parsedCss = parseCss(wrappedCss, new Map(), ast, {
    preserveShorthandVariables: true,
  });
  if (parsedCss.errors.length > 0) {
    return throwBuilderRuntimeError("BAD_REQUEST", parsedCss.errors[0]);
  }
  for (const decl of parsedCss.styles) {
    if (
      decl.value.type === "invalid" ||
      decl.value.type === "guaranteedInvalid"
    ) {
      return throwBuilderRuntimeError(
        "BAD_REQUEST",
        `Invalid CSS value for property "${decl.property}"`
      );
    }
  }
  const {
    keyframes,
    unextractableNames,
    errors: keyframeErrors,
  } = analyzeCssKeyframes(
    wrappedCss,
    new Map(),
    { includeNestedRules: true, preserveShorthandVariables: true },
    ast
  );
  if (keyframeErrors.length > 0) {
    return throwBuilderRuntimeError("BAD_REQUEST", keyframeErrors[0]);
  }
  if (unextractableNames.size > 0) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      `Unsupported @keyframes rule "${Array.from(unextractableNames)[0]}"`
    );
  }
  if (update.state !== undefined && keyframes.length > 0) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Keyframes declarations cannot have a state selector"
    );
  }
  const declarations: ParsedCssStyleDecl[] = [
    ...parsedCss.styles.map(({ breakpoint, state, property, value }) => ({
      breakpoint,
      state,
      property,
      value,
    })),
    ...keyframes.map(({ breakpoint, name, value }) => ({
      breakpoint,
      property: toKeyframesProperty(name),
      value,
    })),
  ];
  if (declarations.length === 0) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "CSS input did not contain any valid declarations or @keyframes rules"
    );
  }
  return declarations;
};

export const updateStyleDeclarations = (
  state: Pick<
    BuilderState,
    | "breakpoints"
    | "instances"
    | "styles"
    | "styleSources"
    | "styleSourceSelections"
  >,
  input: z.infer<typeof styleUpdateDeclarationsInput>,
  context: { createId: () => string }
) => {
  const styleState = getRequiredStyleMutationState(state);
  assertStyleInstances(
    styleState.instances,
    input.updates.map((update) => update.instanceId)
  );
  const createdLocalSourceIds = new Map<Instance["id"], StyleSource["id"]>();
  const styleSourceSelectionByInstanceId = new Map(
    Array.from(styleState.styleSourceSelections.values(), (selection) => [
      selection.instanceId,
      selection,
    ])
  );
  const exclusiveRootLocalIds = getFragmentExclusiveRootLocalStyleSourceIds({
    styleSources: Array.from(styleState.styleSources.values()),
    styleSourceSelections: Array.from(
      styleState.styleSourceSelections.values()
    ),
  });
  const preCreatedSourcePayload: BuilderPatchChange[] = [];
  const normalizedUpdates: Array<z.infer<typeof styleUpdateInput>> = [];

  // Resolve target local style sources in strict update order so
  // createLocalIfMissing: false behaves identically across mixed updates.
  for (const update of input.updates) {
    const declarations =
      "css" in update ? parseCssStyleUpdate(update) : undefined;
    const sourcePlan = createLocalStyleSourcePatchPlan({
      createdLocalSourceIds,
      instanceId: update.instanceId,
      styleSources: styleState.styleSources,
      styleSourceSelection: styleSourceSelectionByInstanceId.get(
        update.instanceId
      ),
      shouldCreate: update.createLocalIfMissing ?? true,
      createId: context.createId,
    });
    if (sourcePlan === undefined) {
      return throwBuilderRuntimeError(
        "NOT_FOUND",
        "Local style source not found for instance"
      );
    }
    const isRootTarget =
      update.instanceId === ROOT_INSTANCE_ID &&
      (createdLocalSourceIds.get(ROOT_INSTANCE_ID) ===
        sourcePlan.styleSourceId ||
        exclusiveRootLocalIds.has(sourcePlan.styleSourceId));
    if ("css" in update === false) {
      assertValidKeyframesUpdate({
        property: update.property,
        value: update.value,
        state: update.state,
        isRootTarget,
      });
    }
    preCreatedSourcePayload.push(...sourcePlan.payload);
    if (declarations === undefined || "css" in update === false) {
      const structuredUpdate = update as z.infer<typeof styleUpdateInput>;
      normalizedUpdates.push(
        withValidatedBreakpoint(structuredUpdate, state.breakpoints)
      );
      continue;
    }
    for (const decl of declarations) {
      const breakpoint =
        decl.breakpoint !== undefined
          ? resolveCssMediaBreakpointId(decl.breakpoint, state.breakpoints)
          : withValidatedBreakpoint(
              { breakpoint: update.breakpoint },
              state.breakpoints
            ).breakpoint;
      const declState = isKeyframesProperty(decl.property)
        ? undefined
        : (decl.state ?? update.state);
      assertValidKeyframesUpdate({
        property: decl.property,
        value: decl.value,
        state: declState,
        isRootTarget,
      });
      normalizedUpdates.push({
        instanceId: update.instanceId,
        property: decl.property,
        value: decl.value,
        breakpoint,
        ...(declState !== undefined ? { state: declState } : {}),
        ...(update.listed !== undefined ? { listed: update.listed } : {}),
        ...(update.createLocalIfMissing !== undefined
          ? { createLocalIfMissing: update.createLocalIfMissing }
          : {}),
      });
    }
  }

  const { payload, styleKeys, missingLocalStyleSourceInstanceIds } =
    createStyleDeclarationUpdatePayload({
      updates: normalizedUpdates,
      styleSources: styleState.styleSources,
      styleSourceSelections: styleState.styleSourceSelections.values(),
      styles: styleState.styles.values(),
      createdLocalSourceIds,
      createId: context.createId,
    });
  if (missingLocalStyleSourceInstanceIds.length > 0) {
    return throwBuilderRuntimeError(
      "NOT_FOUND",
      "Local style source not found for instance"
    );
  }
  return createRuntimeMutation({
    payload: [...preCreatedSourcePayload, ...payload],
    result: { styleKeys },
    invalidatesNamespaces: ["styles", "styleSources", "styleSourceSelections"],
  });
};

export const deleteStyleDeclarations = (
  state: Pick<
    BuilderState,
    | "breakpoints"
    | "instances"
    | "styles"
    | "styleSources"
    | "styleSourceSelections"
  >,
  input: z.infer<typeof styleDeleteDeclarationsInput>
) => {
  const styleState = getRequiredStyleMutationState(state);
  assertStyleInstances(
    styleState.instances,
    input.deletions.map((deletion) => deletion.instanceId)
  );
  const { payload, styleKeys } = createStyleDeclarationDeletePayload({
    deletions: input.deletions.map((deletion) =>
      withValidatedBreakpoint(deletion, state.breakpoints)
    ),
    styleSources: styleState.styleSources,
    styleSourceSelections: styleState.styleSourceSelections.values(),
    styles: styleState.styles.values(),
  });
  return createRuntimeMutation({
    payload,
    result: { styleKeys },
    invalidatesNamespaces: ["styles"],
  });
};

export const updateSelectedStyleDeclarations = (
  state: Pick<
    BuilderState,
    | "breakpoints"
    | "instances"
    | "styles"
    | "styleSources"
    | "styleSourceSelections"
  >,
  input: z.infer<typeof selectedStyleUpdateDeclarationsInput>
) => {
  const styleState = getRequiredStyleMutationState(state);
  assertStyleInstances(
    styleState.instances,
    input.updates.map((update) => update.instanceId)
  );
  const exclusiveRootLocalIds = getFragmentExclusiveRootLocalStyleSourceIds({
    styleSources: styleState.styleSources.values(),
    styleSourceSelections: styleState.styleSourceSelections.values(),
  });
  const localSourceOwners = new Map<StyleSource["id"], Set<Instance["id"]>>();
  for (const selection of styleState.styleSourceSelections.values()) {
    for (const styleSourceId of selection.values) {
      if (styleState.styleSources.get(styleSourceId)?.type !== "local") {
        continue;
      }
      let owners = localSourceOwners.get(styleSourceId);
      if (owners === undefined) {
        owners = new Set();
        localSourceOwners.set(styleSourceId, owners);
      }
      owners.add(selection.instanceId);
    }
  }
  const updates = input.updates.map((update) => {
    const existingSource = styleState.styleSources.get(update.styleSourceId);
    const tag = getTagFromStyleId(update.styleSourceId);
    if (existingSource === undefined && tag === undefined) {
      return throwBuilderRuntimeError("NOT_FOUND", "Style source not found");
    }
    if (existingSource && tag && existingSource.type !== "tag") {
      return throwBuilderRuntimeError("CONFLICT", "Tag style id is in use");
    }
    const styleSource: StyleSource = existingSource ?? {
      type: "tag",
      id: update.styleSourceId,
      tag: tag!,
    };
    if (isStyleSourceLocked(styleSource)) {
      return throwBuilderRuntimeError("BAD_REQUEST", "Style source is locked");
    }
    assertValidKeyframesUpdate({
      property: update.property,
      value: update.value,
      state: update.state,
      isRootTarget:
        update.instanceId === ROOT_INSTANCE_ID &&
        styleSource.type === "local" &&
        exclusiveRootLocalIds.has(update.styleSourceId),
    });
    if (styleSource.type === "local") {
      const owners = localSourceOwners.get(update.styleSourceId);
      if (
        owners !== undefined &&
        Array.from(owners).some((ownerId) => ownerId !== update.instanceId)
      ) {
        return throwBuilderRuntimeError(
          "BAD_REQUEST",
          "Local style source belongs to another instance"
        );
      }
      if (owners === undefined) {
        localSourceOwners.set(
          update.styleSourceId,
          new Set([update.instanceId])
        );
      } else {
        owners.add(update.instanceId);
      }
    }
    return {
      ...withValidatedBreakpoint(update, state.breakpoints),
      styleSource,
    };
  });
  const { payload, styleKeys } = createSelectedStyleDeclarationUpdatePayload({
    updates,
    styleSources: styleState.styleSources,
    styleSourceSelections: styleState.styleSourceSelections.values(),
    styles: styleState.styles.values(),
  });
  return createRuntimeMutation({
    payload,
    result: { styleKeys },
    invalidatesNamespaces: ["styles", "styleSources", "styleSourceSelections"],
  });
};

export const deleteSelectedStyleDeclarations = (
  state: Pick<
    BuilderState,
    | "breakpoints"
    | "instances"
    | "styles"
    | "styleSources"
    | "styleSourceSelections"
  >,
  input: z.infer<typeof selectedStyleDeleteDeclarationsInput>
) => {
  const styleState = getRequiredStyleMutationState(state);
  assertStyleInstances(
    styleState.instances,
    input.deletions.map((deletion) => deletion.instanceId)
  );
  for (const deletion of input.deletions) {
    const styleSource = styleState.styleSources.get(deletion.styleSourceId);
    const tag = getTagFromStyleId(deletion.styleSourceId);
    if (styleSource === undefined && tag === undefined) {
      return throwBuilderRuntimeError("NOT_FOUND", "Style source not found");
    }
    if (styleSource && isStyleSourceLocked(styleSource)) {
      return throwBuilderRuntimeError("BAD_REQUEST", "Style source is locked");
    }
  }
  const { payload, styleKeys } = createSelectedStyleDeclarationDeletePayload({
    deletions: input.deletions.map((deletion) =>
      withValidatedBreakpoint(deletion, state.breakpoints)
    ),
    styles: styleState.styles.values(),
  });
  return createRuntimeMutation({
    payload,
    result: { styleKeys },
    invalidatesNamespaces: ["styles"],
  });
};

export const replaceStyleValues = (
  state: Pick<
    BuilderState,
    "pages" | "instances" | "styles" | "styleSources" | "styleSourceSelections"
  >,
  input: z.infer<typeof styleReplaceInput>
) => {
  const styleState = getRequiredStyleMutationState(state);
  assertValidKeyframesUpdate({
    property: input.property,
    value: input.toValue,
    isRootTarget: true,
  });
  const hasPageFilter =
    input.pageId !== undefined || input.pagePath !== undefined;
  const pages = hasPageFilter ? getSerializedPages(state) : undefined;
  const page =
    pages === undefined ? undefined : findSerializedPageByInput(pages, input);
  if (hasPageFilter && page === undefined) {
    return throwBuilderRuntimeError("NOT_FOUND", "Page not found");
  }
  const pageInstanceIds =
    page === undefined
      ? undefined
      : new Set(
          getInstanceDepths(styleState.instances, [page.rootInstanceId]).keys()
        );
  const { payload, styleKeys } = createStyleValueReplacementPayload({
    styles: styleState.styles.values(),
    styleSources: styleState.styleSources.values(),
    styleSourceSelections: styleState.styleSourceSelections.values(),
    instanceIds: pageInstanceIds,
    property: input.property,
    fromValue: input.fromValue,
    toValue: input.toValue,
  });
  return createRuntimeMutation({
    payload,
    result: { styleKeys },
    invalidatesNamespaces: ["styles"],
  });
};

const compileOptionalRegex = (pattern: string | undefined) => {
  if (pattern === undefined) {
    return;
  }
  try {
    return new RegExp(pattern);
  } catch {
    return throwBuilderRuntimeError("BAD_REQUEST", "Invalid scope regex");
  }
};

const assertCssVariableName = (name: string) => {
  const error = validateCssVariableNameWithStyles({ name, styles: [] });
  if (error !== undefined) {
    return throwBuilderRuntimeError("BAD_REQUEST", error.message);
  }
};

const assertKeyframesName = (name: string) => {
  const validation = validateKeyframesName(name);
  if (validation.success === false) {
    return throwBuilderRuntimeError("BAD_REQUEST", validation.error);
  }
};

export const listCssVariables = (
  state: Pick<
    BuilderState,
    "styles" | "props" | "styleSources" | "styleSourceSelections"
  >,
  input: {
    filter?: string;
    withUsage?: boolean;
  } & PaginatedOutputInput = {}
) => {
  if (state.props === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Props namespace is missing"
    );
  }
  const styleState = getRequiredStyleState(state);
  const serialized = serializeCssVariables({
    styles: styleState.styles.values(),
    props: state.props.values(),
    styleSourceSelections: styleState.styleSourceSelections.values(),
    filter: input.filter,
    withUsage: input.withUsage,
  });
  const { items, ...pagination } = paginateOutput({
    items: serialized.vars.map((variable) => ({
      name: variable.name,
      scope: variable.scope,
      usageCount: variable.usageCount,
      value: variable.value,
      valueLength: variable.value.length,
    })),
    cursor: input.cursor,
    limit: input.limit,
    filters: { filter: input.filter, withUsage: input.withUsage },
    verbose: input.verbose,
  });
  return { vars: items, ...pagination };
};

export const defineCssVariables = (
  state: Pick<
    BuilderState,
    "breakpoints" | "styles" | "styleSources" | "styleSourceSelections"
  >,
  input: z.infer<typeof cssVariableDefineInput>,
  context: { createId: () => string }
) => {
  const target = getCssVariableRootTarget(state, input.breakpoint);
  for (const [property, value] of Object.entries(input.vars)) {
    assertCssVariableName(property);
    assertNotKeyframesValue(value);
  }
  const styleState = getRequiredStyleState(state);
  const resultPayload = createCssVariableRootDefinePayload({
    rootInstanceId: target.rootInstanceId,
    vars: input.vars,
    styleSources: styleState.styleSources,
    styleSourceSelections: styleState.styleSourceSelections.values(),
    styles: styleState.styles.values(),
    overwrite: input.overwrite,
    breakpointId: target.breakpointId,
    createId: context.createId,
  });
  if (resultPayload.missingRootStyleSource) {
    return throwBuilderRuntimeError(
      "NOT_FOUND",
      "Local style source not found for instance"
    );
  }
  const conflict = resultPayload.conflicts.at(0);
  if (conflict !== undefined) {
    return throwBuilderRuntimeError(
      "CONFLICT",
      `CSS variable "${conflict}" already exists`
    );
  }
  return createRuntimeMutation({
    payload: resultPayload.payload,
    result: { names: Object.keys(input.vars), scope: ROOT_INSTANCE_ID },
    invalidatesNamespaces: ["styles", "styleSources", "styleSourceSelections"],
  });
};

export const deleteCssVariables = (
  state: Pick<
    BuilderState,
    "styles" | "props" | "styleSources" | "styleSourceSelections"
  >,
  input: z.infer<typeof cssVariableDeleteInput>
) => {
  for (const name of input.names) {
    assertCssVariableName(name);
  }
  if (state.props === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Props namespace is missing"
    );
  }
  const styleState = getRequiredStyleState(state);
  const { payload, styleKeys, referenced } = createCssVariableDeletePayload({
    names: input.names,
    styles: styleState.styles.values(),
    props: state.props.values(),
    force: input.force,
  });
  if (referenced.length > 0) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      `CSS variables are still referenced: ${referenced.join(", ")}`
    );
  }
  return createRuntimeMutation({
    payload,
    result: { names: input.names, styleKeys },
    invalidatesNamespaces: ["styles"],
  });
};

export const listGlobalKeyframes = (
  state: Pick<
    BuilderState,
    | "breakpoints"
    | "instances"
    | "props"
    | "styles"
    | "styleSources"
    | "styleSourceSelections"
  >,
  input: z.infer<typeof keyframesListInput> = {}
) => {
  const styleState = getRequiredStyleState(state);
  if (state.breakpoints === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Breakpoints namespace is missing"
    );
  }
  const breakpoints = state.breakpoints;
  if (
    input.breakpoint !== undefined &&
    breakpoints.has(input.breakpoint) === false
  ) {
    return throwBuilderRuntimeError("NOT_FOUND", "Breakpoint not found");
  }
  const rootLocalStyleSourceOrder = getRootLocalStyleSourceIds(styleState);
  const rootLocalStyleSourceRank = new Map(
    rootLocalStyleSourceOrder.map((id, index) => [id, index] as const)
  );
  const rootLocalStyleSourceIds = new Set(rootLocalStyleSourceOrder);
  const sortedBreakpoints = Array.from(breakpoints.values()).sort(compareMedia);
  const breakpointRank = new Map(
    sortedBreakpoints.map((breakpoint, index) => [breakpoint.id, index])
  );
  const styleList = Array.from(styleState.styles.values());
  const allRootDefinitions = styleList.filter(
    (
      styleDecl
    ): styleDecl is StyleDecl & {
      property: KeyframesProperty;
      value: KeyframesValue;
    } =>
      isGlobalRootKeyframeDefinition(
        styleDecl,
        rootLocalStyleSourceIds,
        breakpoints
      ) &&
      isKeyframesProperty(styleDecl.property) &&
      styleDecl.value.type === "keyframes" &&
      (input.includeHidden !== false || styleDecl.value.hidden !== true) &&
      (input.name === undefined ||
        getKeyframesName(styleDecl.property) === input.name)
  );
  const compareRootDecls = (left: StyleDecl, right: StyleDecl) => {
    const bpDiff =
      (breakpointRank.get(left.breakpointId) ?? -1) -
      (breakpointRank.get(right.breakpointId) ?? -1);
    if (bpDiff !== 0) {
      return bpDiff;
    }
    return (
      (rootLocalStyleSourceRank.get(left.styleSourceId) ?? -1) -
      (rootLocalStyleSourceRank.get(right.styleSourceId) ?? -1)
    );
  };
  let selectedDecls: Array<
    StyleDecl & { property: KeyframesProperty; value: KeyframesValue }
  >;
  if (input.breakpoint !== undefined) {
    const targetBreakpoint = input.breakpoint;
    const applicableBreakpointIds: Breakpoint["id"][] = [];
    for (const breakpoint of sortedBreakpoints) {
      if (doesBreakpointApplyTo(breakpoint.id, targetBreakpoint, breakpoints)) {
        applicableBreakpointIds.push(breakpoint.id);
      }
      if (breakpoint.id === targetBreakpoint) {
        break;
      }
    }
    const applicableRank = new Map(
      applicableBreakpointIds.map((id, index) => [id, index] as const)
    );
    const winners = new Map<
      string,
      StyleDecl & { property: KeyframesProperty; value: KeyframesValue }
    >();
    for (const decl of allRootDefinitions) {
      const declBpRank = applicableRank.get(decl.breakpointId);
      if (declBpRank === undefined) {
        continue;
      }
      const name = getKeyframesName(decl.property);
      const current = winners.get(name);
      if (current === undefined) {
        winners.set(name, decl);
        continue;
      }
      const currentBpRank = applicableRank.get(current.breakpointId) ?? -1;
      if (
        declBpRank > currentBpRank ||
        (declBpRank === currentBpRank &&
          (rootLocalStyleSourceRank.get(decl.styleSourceId) ?? -1) >=
            (rootLocalStyleSourceRank.get(current.styleSourceId) ?? -1))
      ) {
        winners.set(name, decl);
      }
    }
    selectedDecls = Array.from(winners.values()).sort((left, right) =>
      getKeyframesName(left.property).localeCompare(
        getKeyframesName(right.property)
      )
    );
  } else {
    selectedDecls = [...allRootDefinitions].sort((left, right) => {
      const nameDiff = getKeyframesName(left.property).localeCompare(
        getKeyframesName(right.property)
      );
      return nameDiff !== 0 ? nameDiff : compareRootDecls(left, right);
    });
  }
  const instanceIdsByStyleSourceId =
    input.withUsage === true
      ? collectInstanceIdsByStyleSourceId({
          instances: state.instances ?? new Map(),
          props: state.props ?? new Map(),
          styleSources: styleState.styleSources,
          styleSourceSelections: styleState.styleSourceSelections,
        })
      : undefined;
  const usageCache = new Map<
    string,
    { count: number; styleSourceIds: string[]; instanceIds: string[] }
  >();
  const getUsage = (name: string) => {
    const cached = usageCache.get(name);
    if (cached !== undefined) {
      return cached;
    }
    const { count, styleSourceIds, instanceIds } = collectGlobalKeyframeUsage({
      name,
      styles: styleList,
      styleSources: styleState.styleSources,
      breakpoints,
      instanceIdsByStyleSourceId: instanceIdsByStyleSourceId ?? new Map(),
    });
    const usage = {
      count,
      styleSourceIds: Array.from(styleSourceIds),
      instanceIds: Array.from(instanceIds),
    };
    usageCache.set(name, usage);
    return usage;
  };
  const keyframes = selectedDecls.map((decl) => {
    const name = getKeyframesName(decl.property);
    return projectOutput({
      input,
      compact: {
        name,
        property: decl.property,
        breakpoint: decl.breakpointId,
        styleSourceId: decl.styleSourceId,
        hidden: decl.value.hidden === true,
        stopCount: decl.value.value.length,
        ...(input.withUsage === true ? { usage: getUsage(name) } : {}),
      },
      expanded: () => ({ value: decl.value }),
    });
  });
  const { items, ...pagination } = paginateOutput({
    items: keyframes,
    cursor: input.cursor,
    limit: input.limit,
    filters: {
      name: input.name,
      breakpoint: input.breakpoint,
      includeHidden: input.includeHidden,
      withUsage: input.withUsage,
    },
    verbose: input.verbose,
    invalidCursorMessage: "Invalid keyframes cursor",
  });
  return { keyframes: items, ...pagination };
};

export const renameGlobalKeyframes = (
  state: Pick<
    BuilderState,
    "breakpoints" | "styles" | "styleSources" | "styleSourceSelections"
  >,
  input: z.infer<typeof keyframesRenameInput>
) => {
  assertKeyframesName(input.newName);
  const styleState = getRequiredStyleState(state);
  if (state.breakpoints === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Breakpoints namespace is missing"
    );
  }
  const result = createGlobalKeyframeRenamePayload({
    ...styleState,
    styles: styleState.styles.values(),
    breakpoints: state.breakpoints,
    oldName: input.oldName,
    newName: input.newName,
  });
  return createRuntimeMutation({
    payload: result.payload,
    result: {
      oldName: input.oldName,
      newName: input.newName,
      styleKeys: result.styleKeys,
      referenceCount: result.referenceCount,
    },
    invalidatesNamespaces: ["styles"],
  });
};

export const deleteGlobalKeyframes = (
  state: Pick<
    BuilderState,
    "breakpoints" | "styles" | "styleSources" | "styleSourceSelections"
  >,
  input: z.infer<typeof keyframesDeleteInput>
) => {
  const styleState = getRequiredStyleState(state);
  if (state.breakpoints === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Breakpoints namespace is missing"
    );
  }
  const result = createGlobalKeyframeDeletePayload({
    ...styleState,
    styles: styleState.styles.values(),
    breakpoints: state.breakpoints,
    names: input.names,
    breakpoint: input.breakpoint,
    force: input.force,
  });
  return createRuntimeMutation({
    payload: result.payload,
    result: {
      names: Array.from(new Set(input.names)),
      styleKeys: result.styleKeys,
      references: result.references,
    },
    invalidatesNamespaces: ["styles"],
  });
};

export const rewriteCssVariableRefs = (
  state: Pick<
    BuilderState,
    "styles" | "props" | "styleSources" | "styleSourceSelections"
  >,
  input: z.infer<typeof cssVariableRewriteRefsInput>
) => {
  for (const [fromName, toName] of Object.entries(input.map)) {
    assertCssVariableName(fromName);
    assertCssVariableName(toName);
  }
  if (state.props === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Props namespace is missing"
    );
  }
  const styleState = getRequiredStyleState(state);
  const { payload, styleKeys, propIds } =
    createCssVariableReferenceRewritePayload({
      replacements: input.map,
      scopeRegex: compileOptionalRegex(input.scopeRegex),
      styles: styleState.styles.values(),
      props: state.props.values(),
      styleSourceSelections: styleState.styleSourceSelections.values(),
    });
  return createRuntimeMutation({
    payload,
    result: { styleKeys, propIds },
    invalidatesNamespaces: ["styles", "props"],
  });
};

export const renameCssVariable = (
  state: Pick<
    BuilderState,
    "styles" | "props" | "styleSources" | "styleSourceSelections"
  >,
  input: z.infer<typeof cssVariableRenameInput>
) => {
  assertCssVariableName(input.oldName);
  const styleState = getRequiredStyleState(state);
  const nameError = validateCssVariableNameWithStyles({
    name: input.newName,
    currentProperty: input.oldName,
    styles: styleState.styles.values(),
  });
  if (nameError !== undefined) {
    return throwBuilderRuntimeError("BAD_REQUEST", nameError.message);
  }
  if (state.props === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Props namespace is missing"
    );
  }
  const { payload, styleKeys, propIds } = createCssVariableRenamePayload({
    oldName: input.oldName,
    newName: input.newName,
    styles: styleState.styles.values(),
    props: state.props.values(),
  });
  return createRuntimeMutation({
    payload,
    result: {
      oldName: input.oldName,
      newName: input.newName,
      styleKeys,
      propIds,
    },
    invalidatesNamespaces: ["styles", "props"],
  });
};

const getDesignTokenOrThrow = (
  styleSources: Iterable<StyleSource>,
  tokenId: StyleSource["id"]
) => {
  const token = findDesignToken(styleSources, tokenId);
  if (token === undefined) {
    return throwBuilderRuntimeError("NOT_FOUND", "Design token not found");
  }
  return token;
};

export const createDesignTokens = (
  state: Pick<
    BuilderState,
    "breakpoints" | "styles" | "styleSources" | "styleSourceSelections"
  >,
  input: z.infer<typeof designTokenCreateManyInput>,
  context: { createId: () => string }
) => {
  const styleState = getRequiredStyleState(state);
  const { payload, tokenIds, errors } = createDesignTokenCreatePayload({
    tokens: input.tokens.map((token) => ({
      ...token,
      styles: undefined,
      declarations: prepareDesignTokenStyleInputs(token, state.breakpoints),
    })),
    styleSources: new Map(styleState.styleSources),
    createId: context.createId,
  });
  const error = errors.at(0);
  if (error?.type === "duplicate-id") {
    return throwBuilderRuntimeError(
      "CONFLICT",
      "Design token id already exists"
    );
  }
  if (error?.type === "invalid-name") {
    return throwBuilderRuntimeError(
      "CONFLICT",
      error.error?.type === "minlength"
        ? "Design token name is required"
        : "Design token name already exists"
    );
  }
  return createRuntimeMutation({
    payload,
    result: { tokenIds },
    invalidatesNamespaces: ["styleSources", "styles"],
  });
};

export const createAttachedDesignTokens = (
  state: Pick<
    BuilderState,
    | "breakpoints"
    | "instances"
    | "styles"
    | "styleSources"
    | "styleSourceSelections"
  >,
  input: z.infer<typeof designTokenCreateAttachedInput>,
  context: { createId: () => string }
) => {
  const styleState = getRequiredStyleMutationState(state);
  assertStyleInstances(styleState.instances, input.instanceIds);
  const nextStyleSources = new Map(styleState.styleSources);
  const {
    payload: createPayload,
    tokenIds,
    errors,
  } = createDesignTokenCreatePayload({
    tokens: input.tokens.map((token) => ({
      ...token,
      styles: undefined,
      declarations: prepareDesignTokenStyleInputs(token, state.breakpoints),
    })),
    styleSources: nextStyleSources,
    createId: context.createId,
  });
  const error = errors.at(0);
  if (error?.type === "duplicate-id") {
    return throwBuilderRuntimeError(
      "CONFLICT",
      "Design token id already exists"
    );
  }
  if (error?.type === "invalid-name") {
    return throwBuilderRuntimeError(
      "CONFLICT",
      error.error?.type === "minlength"
        ? "Design token name is required"
        : "Design token name already exists"
    );
  }
  return createRuntimeMutation({
    payload: [
      ...createPayload,
      ...tokenIds.flatMap((tokenId) =>
        createStyleSourceSelectionAttachPayload({
          instanceIds: input.instanceIds,
          styleSourceSelections: styleState.styleSourceSelections.values(),
          styleSources: nextStyleSources,
          styleSourceId: tokenId,
          position: input.position,
        })
      ),
    ],
    result: { tokenIds },
    invalidatesNamespaces: ["styleSources", "styles", "styleSourceSelections"],
  });
};

export const updateDesignTokenStyles = (
  state: Pick<
    BuilderState,
    "breakpoints" | "styles" | "styleSources" | "styleSourceSelections"
  >,
  input: z.infer<typeof designTokenStyleUpdatesInput>
) => {
  const styleState = getRequiredStyleState(state);
  getDesignTokenOrThrow(styleState.styleSources.values(), input.designTokenId);
  const normalizedUpdates = prepareDesignTokenStyleInputs(
    { declarations: input.updates },
    state.breakpoints
  );
  const { payload, styleKeys } = createDesignTokenStyleUpdatePayload({
    designTokenId: input.designTokenId,
    updates: normalizedUpdates,
    styles: styleState.styles.values(),
  });
  return createRuntimeMutation({
    payload,
    result: { designTokenId: input.designTokenId, styleKeys },
    invalidatesNamespaces: ["styles"],
  });
};

export const deleteDesignTokenStyles = (
  state: Pick<
    BuilderState,
    "breakpoints" | "styles" | "styleSources" | "styleSourceSelections"
  >,
  input: z.infer<typeof designTokenStyleDeletionsInput>
) => {
  const styleState = getRequiredStyleState(state);
  getDesignTokenOrThrow(styleState.styleSources.values(), input.designTokenId);
  const deletions = input.deletions.map((deletion) =>
    withValidatedBreakpoint(deletion, state.breakpoints)
  );
  const { payload, styleKeys } = createDesignTokenStyleDeletePayload({
    designTokenId: input.designTokenId,
    deletions,
    styles: styleState.styles.values(),
  });
  return createRuntimeMutation({
    payload,
    result: { designTokenId: input.designTokenId, styleKeys },
    invalidatesNamespaces: ["styles"],
  });
};

export const attachDesignToken = (
  state: Pick<
    BuilderState,
    "instances" | "styles" | "styleSources" | "styleSourceSelections"
  >,
  input: z.infer<typeof designTokenAttachInput>
) => {
  const styleState = getRequiredStyleMutationState(state);
  getDesignTokenOrThrow(styleState.styleSources.values(), input.designTokenId);
  assertStyleInstances(styleState.instances, input.instanceIds);
  const payload = createStyleSourceSelectionAttachPayload({
    instanceIds: input.instanceIds,
    styleSourceSelections: styleState.styleSourceSelections.values(),
    styleSources: styleState.styleSources,
    styleSourceId: input.designTokenId,
    position: input.position,
  });
  return createRuntimeMutation({
    payload,
    result: { designTokenId: input.designTokenId },
    invalidatesNamespaces: ["styleSourceSelections"],
  });
};

export const detachDesignToken = (
  state: Pick<
    BuilderState,
    "instances" | "styles" | "styleSources" | "styleSourceSelections"
  >,
  input: z.infer<typeof designTokenDetachInput>
) => {
  const styleState = getRequiredStyleMutationState(state);
  getDesignTokenOrThrow(styleState.styleSources.values(), input.designTokenId);
  assertStyleInstances(styleState.instances, input.instanceIds);
  const payload = createStyleSourceSelectionDetachPayload({
    instanceIds: input.instanceIds,
    styleSourceSelections: styleState.styleSourceSelections.values(),
    styleSourceId: input.designTokenId,
  });
  return createRuntimeMutation({
    payload,
    result: { designTokenId: input.designTokenId },
    invalidatesNamespaces: ["styleSourceSelections"],
  });
};

export const extractDesignToken = (
  state: Pick<
    BuilderState,
    "instances" | "styles" | "styleSources" | "styleSourceSelections"
  >,
  input: z.infer<typeof designTokenExtractInput>,
  context: { createId: () => string }
) => {
  const styleState = getRequiredStyleMutationState(state);
  assertStyleInstances(styleState.instances, input.instanceIds);
  const tokenId = context.createId();
  const { payload, styleKeys } = createDesignTokenExtractionPayload({
    tokenId,
    tokenName: input.name,
    instanceIds: input.instanceIds,
    styleSources: styleState.styleSources,
    styleSourceSelections: styleState.styleSourceSelections.values(),
    styles: styleState.styles.values(),
    removeLocalProps: input.removeLocalProps,
  });
  return createRuntimeMutation({
    payload,
    result: { designTokenId: tokenId, styleKeys },
    invalidatesNamespaces: ["styles", "styleSources", "styleSourceSelections"],
  });
};
