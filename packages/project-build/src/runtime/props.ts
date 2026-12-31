import { z } from "zod";
import { ariaAttributes, attributesByTag } from "@webstudio-is/html-data";
import {
  reactPropsToStandardAttributes,
  showAttribute,
} from "@webstudio-is/react-sdk";
import {
  isValidSingleEasingValue,
  parseCssValue,
} from "@webstudio-is/css-data";
import { getExpressionValueKind } from "@webstudio-is/expression";
import {
  acceptToMimePatterns,
  isAnimationVariableId,
  decodeDataVariableId,
  doesAssetMatchMimePatterns,
  blockComponent,
  contentBlockSourceProp,
  createAnimationActionInput,
  findWritableContentBlockDocumentBindings,
  getExpressionBindingError,
  expressionBindingMode,
  type Instances,
  type Props,
  type AnimationAction,
  type Asset,
  prop as propSchema,
  type Instance,
  type Prop,
  type PropMeta,
  type WsComponentMeta,
} from "@webstudio-is/sdk";
import { componentMetas } from "@webstudio-is/sdk-components-registry/metas";
import {
  findDuplicateAnimationName,
  getObjectPropRow,
  getObjectPropPath,
  resolveAnimationIterations,
  validateJsonLd,
} from "@webstudio-is/sdk/runtime";
import type { BuilderState } from "../state/builder-state";
import type { BuilderPatchChange } from "../contracts/patch";
import {
  throwBuilderRuntimeError,
  throwBuilderValidationError,
  type SemanticValidationIssue,
} from "./errors";
import { getElementContentModel } from "./content-model";
import { replaceTextValue } from "./text-replacement";
import {
  addExpressionValidationIssues,
  getExpressionErrorMessages,
  unsupportedReadwriteExpressionError,
} from "./expression-validation";
import { runtimeGeneratedIdInput } from "./generated-id-input";
import { validateHtmlEmbedCode } from "./html-embed";
import { createRuntimeMutation } from "./mutation";
import { keyframesRenameInput } from "./style-utils";
import { findProp } from "./prop-utils";
import { updateAnimationConsumers } from "./animation-selection";
import { isDynamicPropType } from "./accessibility-analysis";

export const showAttributeMeta: PropMeta = {
  label: "Show",
  required: false,
  control: "boolean",
  type: "boolean",
  defaultValue: true,
  description:
    "Removes the instance from the DOM. Breakpoints have no effect on this setting.",
};

type Attribute = (typeof ariaAttributes)[number] & { defaultValue?: string };

const attributeToMeta = (attribute: Attribute): PropMeta => {
  const required = attribute.required ?? false;
  const description = attribute.description;
  if (attribute.type === "select") {
    const options = attribute.options ?? [];
    return {
      type: "string",
      control: options.length > 3 ? "select" : "radio",
      required,
      options,
      description,
      defaultValue: attribute.defaultValue,
    };
  }
  if (attribute.type === "url") {
    return { type: "string", control: "url", required, description };
  }
  if (attribute.type === "string") {
    return { type: "string", control: "text", required, description };
  }
  if (attribute.type === "number") {
    return { type: "number", control: "number", required, description };
  }
  if (attribute.type === "boolean") {
    return { type: "boolean", control: "boolean", required, description };
  }
  attribute.type satisfies never;
  throw Error("impossible case");
};

export const getInitialPropNames = (
  meta: WsComponentMeta | undefined,
  instancePropsMetas: Map<string, PropMeta>
) => {
  const initialPropNames = new Set<string>();
  for (const propName of meta?.initialProps ?? []) {
    const htmlName = reactPropsToStandardAttributes[propName];
    initialPropNames.add(
      htmlName && instancePropsMetas.has(htmlName) ? htmlName : propName
    );
  }
  for (const [propName, propMeta] of instancePropsMetas) {
    if (propName !== showAttribute && propMeta.required) {
      initialPropNames.add(propName);
    }
  }
  return initialPropNames;
};

export const getInstancePropsMetas = (
  meta: WsComponentMeta | undefined,
  tag: string | undefined,
  contentModePropNames: Set<string> | undefined
): Map<string, PropMeta> => {
  const propsMetas = new Map<Prop["name"], PropMeta>();
  const addAttributes = (attributes: readonly Attribute[] | undefined) => {
    if (attributes === undefined) {
      return;
    }
    for (const attribute of [...attributes].reverse()) {
      const propMeta = attributeToMeta(attribute);
      propsMetas.set(
        attribute.name,
        contentModePropNames?.has(attribute.name)
          ? { ...propMeta, contentMode: true }
          : propMeta
      );
    }
  };

  // Build from lowest to highest precedence, then reverse for display order.
  const element = getElementContentModel(tag);
  if (tag && element && meta?.htmlAttributes !== "hide") {
    if (element.categories.includes("html-element")) {
      addAttributes(ariaAttributes);
      addAttributes(attributesByTag["*"]);
    }
    addAttributes(attributesByTag[tag]);
  }
  for (const [name, propMeta] of Object.entries(meta?.props ?? {}).reverse()) {
    // Component props take precedence over their equivalent HTML attributes.
    const htmlName = reactPropsToStandardAttributes[name];
    const description = propsMetas.get(htmlName ?? name)?.description;
    if (htmlName) {
      propsMetas.delete(htmlName);
    }
    propsMetas.set(
      name,
      description && !propMeta.description
        ? { ...propMeta, description }
        : propMeta
    );
  }
  propsMetas.set(showAttribute, showAttributeMeta);
  return new Map(Array.from(propsMetas.entries()).reverse());
};

export const createPropValue = ({
  id,
  instanceId,
  name,
  type,
  value,
  required,
  mode,
}: {
  id: Prop["id"];
  instanceId: Instance["id"];
  name: Prop["name"];
  type: Prop["type"];
  value: unknown;
  required?: boolean;
  mode?: Extract<Prop, { type: "expression" }>["mode"];
}): Prop => {
  const expressionMode = type === "expression" ? (mode ?? "read") : undefined;
  const input = {
    id,
    instanceId,
    name,
    type,
    value,
    ...(required === undefined ? {} : { required }),
    ...(expressionMode === undefined ? {} : { mode: expressionMode }),
  };
  return propSchema.parse(input);
};

export const createPropBindingFromInput = ({
  id,
  instanceId,
  name,
  binding,
}: {
  id: Prop["id"];
  instanceId: Instance["id"];
  name: Prop["name"];
  binding:
    | Pick<Extract<Prop, { type: "expression" }>, "type" | "value" | "mode">
    | Pick<
        Extract<Prop, { type: "parameter" | "resource" | "action" }>,
        "type" | "value"
      >;
}): Prop =>
  createPropValue({
    id,
    instanceId,
    name,
    type: binding.type,
    value: binding.value,
    mode: binding.type === "expression" ? binding.mode : undefined,
  });

export const listPropExpressions = ({
  type,
  value,
}: {
  type: Prop["type"];
  value: unknown;
}) => {
  if (type === "expression" && typeof value === "string") {
    return [
      {
        expression: value,
        allowAssignment: false,
        variables: [] as string[],
        path: [] as string[],
      },
    ];
  }
  if (type !== "action" || Array.isArray(value) === false) {
    return [];
  }
  const actions = value as Extract<Prop, { type: "action" }>["value"];
  return actions.map((action, index) => ({
    expression: action.code,
    allowAssignment: true,
    variables: action.args,
    path: [String(index), "code"],
  }));
};

export const isReadOnlyBindingVariable = (identifier: string) =>
  isAnimationVariableId(decodeDataVariableId(identifier));

export const getPropValueErrors = ({
  type,
  value,
  mode,
}: {
  type: Prop["type"];
  value?: unknown;
  mode?: Extract<Prop, { type: "expression" }>["mode"];
}) => {
  if (type !== "expression") {
    return listPropExpressions({ type, value }).flatMap(
      ({ expression, allowAssignment, variables }) =>
        getExpressionErrorMessages({
          expression,
          allowAssignment,
          isReadOnly: isReadOnlyBindingVariable,
          availableVariables: new Set(variables),
        })
    );
  }
  const bindingError = getExpressionBindingError({
    value: String(value),
    mode,
  });
  return [
    ...(bindingError === undefined ? [] : [bindingError]),
    ...getExpressionErrorMessages({
      expression: String(value),
      isReadOnly: isReadOnlyBindingVariable,
    }),
  ];
};

export const isPrimitiveValue = (value: unknown) => {
  if (value === null || value === undefined) {
    return true;
  }
  const type = typeof value;
  return type === "string" || type === "number" || type === "boolean";
};

export const validatePrimitiveValue = (value: unknown, label: string) => {
  if (isPrimitiveValue(value) === false) {
    return `${label} expects a primitive value (string, number, boolean, null, or undefined), not an object, array, or function`;
  }
};

const propValueBaseInput = {
  propId: runtimeGeneratedIdInput,
  instanceId: z.string().describe("Instance id that owns the prop."),
  name: z.string().describe("Prop or HTML attribute name."),
  required: z.boolean().optional(),
};

const animationActionInput = createAnimationActionInput({
  parseCssValue,
  // Updates compare against the stored action so legacy values can move with their rows.
  deferIterationValidation: true,
  deferNameValidation: true,
});

const propValueInputVariants = [
  z.object({
    ...propValueBaseInput,
    type: z.literal("number"),
    value: z.number(),
  }),
  z.object({
    ...propValueBaseInput,
    type: z.literal("string"),
    value: z.string(),
  }),
  z.object({
    ...propValueBaseInput,
    type: z.literal("boolean"),
    value: z.boolean(),
  }),
  z.object({
    ...propValueBaseInput,
    type: z.literal("json"),
    value: z.unknown(),
  }),
  z.object({
    ...propValueBaseInput,
    type: z.literal("asset"),
    value: z.string().describe("Asset id."),
  }),
  z.object({
    ...propValueBaseInput,
    type: z.literal("page"),
    value: z.union([
      z.string().describe("Page id."),
      z.object({
        pageId: z.string(),
        instanceId: z.string(),
      }),
    ]),
  }),
  z.object({
    ...propValueBaseInput,
    type: z.literal("string[]"),
    value: z.array(z.string()),
  }),
  z.object({
    ...propValueBaseInput,
    type: z.literal("parameter"),
    value: z.string().describe("Data source id."),
  }),
  z.object({
    ...propValueBaseInput,
    type: z.literal("resource"),
    value: z.string().describe("Resource id."),
  }),
  z.object({
    ...propValueBaseInput,
    type: z.literal("expression"),
    value: z
      .string()
      .describe(
        "One Webstudio JavaScript expression, not a statement or function. Read webstudio://project/expressions for syntax and scope rules."
      ),
    mode: expressionBindingMode.optional(),
  }),
  z.object({
    ...propValueBaseInput,
    type: z.literal("action"),
    value: z.array(
      z.object({
        type: z.literal("execute"),
        args: z.array(z.string()),
        code: z.string(),
      })
    ),
  }),
  z.object({
    ...propValueBaseInput,
    type: z.literal("animationAction"),
    rename: keyframesRenameInput.optional(),
    value: animationActionInput.describe(
      "Animation action payload. Keyframe styles accept CSS strings or Webstudio style data; omitted timing defaults to an empty options object."
    ),
  }),
] as const;

const validatePropExpressions = (
  value:
    | Parameters<typeof getPropValueErrors>[0]
    | { type: "animationTimeline" },
  context: z.RefinementCtx
) => {
  if (value.type !== "animationTimeline") {
    addExpressionValidationIssues(context, getPropValueErrors(value), [
      "value",
    ]);
  }
};

export const propValueInput = z
  .discriminatedUnion("type", propValueInputVariants)
  .superRefine(validatePropExpressions);

const propUpdateInput = z
  .discriminatedUnion("type", [
    ...propValueInputVariants,
    z.strictObject({
      instanceId: propValueBaseInput.instanceId,
      name: z.literal("action"),
      type: z.literal("animationTimeline"),
      value: z.enum(["view", "scroll"]),
    }),
  ])
  .describe(
    'Direct prop value update. Match value to type: use type "string" for fixed text attributes such as placeholder, aria-label, alt, id, class, href, and title; use bind-props for dynamic expressions/resources/actions.'
  )
  .superRefine(validatePropExpressions);

export const dataPropBindingInput = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("expression"),
    value: z
      .string()
      .describe(
        "One Webstudio JavaScript expression. Read webstudio://project/expressions before using unfamiliar scope or syntax."
      ),
    mode: expressionBindingMode.optional(),
  }),
  z.object({ type: z.literal("parameter"), value: z.string() }),
  z.object({ type: z.literal("resource"), value: z.string() }),
]);

const actionPropBindingInput = z.object({
  type: z.literal("action"),
  value: z.array(
    z.object({
      type: z.literal("execute"),
      args: z.array(z.string()),
      code: z.string(),
    })
  ),
});

export const propBindingInput = z
  .object({
    propId: runtimeGeneratedIdInput,
    instanceId: z.string(),
    name: z
      .string()
      .describe(
        'Prop name. A bound "style" prop must evaluate to an object such as { color: themeColor }, never a CSS declaration string.'
      ),
    binding: z.discriminatedUnion("type", [
      ...dataPropBindingInput.options,
      actionPropBindingInput,
    ]),
  })
  .superRefine((value, context) => {
    addExpressionValidationIssues(
      context,
      getPropValueErrors({
        type: value.binding.type,
        value: value.binding.value,
        mode:
          value.binding.type === "expression" ? value.binding.mode : undefined,
      }),
      ["binding", "value"]
    );
    if (
      value.name === "style" &&
      value.binding.type === "expression" &&
      !["object", "unknown"].includes(
        getExpressionValueKind({ expression: value.binding.value })
      )
    ) {
      context.addIssue({
        code: "custom",
        path: ["binding", "value"],
        message:
          'A bound "style" prop must evaluate to an object keyed by style properties, for example { color: themeColor }.',
      });
    }
  });

export const propUpdatesInput = z.object({
  updates: z
    .array(propUpdateInput)
    .min(1)
    .describe(
      'Atomic batch of direct prop updates. Every item must be valid or the batch is rejected; split unrelated updates into smaller batches if you want easier recovery. For textarea placeholder use { "name": "placeholder", "type": "string", "value": "..." }.'
    ),
});

export const replacePropTextInput = z.object({
  find: z.string().min(1).describe("Fixed prop text to find."),
  replace: z.string().describe("Replacement fixed prop text."),
  match: z
    .enum(["exact", "substring"])
    .default("exact")
    .describe(
      'Use "exact" to replace complete prop values, or "substring" to replace every literal occurrence in matching prop values.'
    ),
  instanceIds: z
    .array(z.string())
    .min(1)
    .optional()
    .describe("Optional instance ids to limit the replacement scope."),
  names: z
    .array(z.string())
    .min(1)
    .optional()
    .describe(
      "Optional prop names to limit the replacement scope, such as href or code."
    ),
  limit: z
    .number()
    .int()
    .min(1)
    .max(200)
    .default(50)
    .describe("Maximum number of prop values to change."),
});

export type PropValueInput = z.infer<typeof propValueInput>;
export type PropValueUpdate =
  | Pick<Extract<Prop, { type: "number" }>, "type" | "value">
  | Pick<Extract<Prop, { type: "string" }>, "type" | "value">
  | Pick<Extract<Prop, { type: "boolean" }>, "type" | "value">
  | Pick<Extract<Prop, { type: "json" }>, "type" | "value">
  | Pick<Extract<Prop, { type: "string[]" }>, "type" | "value">
  | Pick<Extract<Prop, { type: "expression" }>, "type" | "value" | "mode">
  | Pick<Extract<Prop, { type: "asset" }>, "type" | "value">
  | Pick<Extract<Prop, { type: "page" }>, "type" | "value">
  | Pick<Extract<Prop, { type: "action" }>, "type" | "value">
  | Pick<Extract<Prop, { type: "animationAction" }>, "type" | "value">;

export const createStartingPropValueFromMeta = (
  meta: PropMeta,
  defaultBooleanValue: boolean
): PropValueUpdate | undefined => {
  if (meta.type === "string" && meta.control !== "file") {
    return {
      type: "string",
      value: meta.defaultValue ?? "",
    };
  }

  if (meta.type === "number") {
    return {
      type: "number",
      value: meta.defaultValue ?? 0,
    };
  }

  if (meta.type === "boolean") {
    return {
      type: "boolean",
      value: meta.defaultValue ?? defaultBooleanValue,
    };
  }

  if (meta.type === "string[]") {
    return {
      type: "string[]",
      value: meta.defaultValue ?? [],
    };
  }

  if (meta.type === "action") {
    return {
      type: "action",
      value: [],
    };
  }
};

export const getDefaultPropMetaForType = (type: Prop["type"]): PropMeta => {
  switch (type) {
    case "action":
      return { type: "action", control: "action", required: false };
    case "string":
      return { type: "string", control: "text", required: false };
    case "number":
      return { type: "number", control: "number", required: false };
    case "boolean":
      return { type: "boolean", control: "boolean", required: false };
    case "asset":
      return { type: "string", control: "file", required: false };
    case "page":
      return { type: "string", control: "url", required: false };
    case "animationAction":
      return {
        type: "animationAction",
        control: "animationAction",
        required: false,
      };
    case "string[]":
    case "json":
    case "expression":
    case "parameter":
    case "resource":
      throw new Error(
        `A prop with type ${type} must have a meta, we can't provide a default one because we need a list of options`
      );
    default:
      const unsupportedType: never = type;
      throw new Error(`Unsupported prop type: ${unsupportedType}`);
  }
};

export const createPropValueInputFromProp = (prop: Prop): PropValueInput => {
  const base = {
    instanceId: prop.instanceId,
    name: prop.name,
    required: prop.required,
  };
  switch (prop.type) {
    case "number":
      return { ...base, type: prop.type, value: prop.value };
    case "string":
      return { ...base, type: prop.type, value: prop.value };
    case "boolean":
      return { ...base, type: prop.type, value: prop.value };
    case "json":
      return { ...base, type: prop.type, value: prop.value };
    case "asset":
      return { ...base, type: prop.type, value: prop.value };
    case "page":
      return { ...base, type: prop.type, value: prop.value };
    case "string[]":
      return { ...base, type: prop.type, value: prop.value };
    case "parameter":
      return { ...base, type: prop.type, value: prop.value };
    case "resource":
      return { ...base, type: prop.type, value: prop.value };
    case "expression":
      return {
        ...base,
        type: prop.type,
        value: prop.value,
        mode: prop.mode,
      };
    case "action":
      return { ...base, type: prop.type, value: prop.value };
    case "animationAction":
      return { ...base, type: prop.type, value: prop.value };
    default:
      prop satisfies never;
      throw new Error("Unsupported prop type");
  }
};

export const propBindingsInput = z.object({
  bindings: z.array(propBindingInput).min(1),
});

export const propDeletionsInput = z.object({
  deletions: z
    .array(z.object({ instanceId: z.string(), name: z.string() }))
    .min(1),
});

type ValidatedPropInputResult =
  | { success: true; prop: Prop }
  | { success: false; errors: string[] };

type WithOptionalPropId<Input> = Input extends unknown
  ? Omit<Input, "propId"> & { propId?: Prop["id"] }
  : never;

type PropValueInputWithId = WithOptionalPropId<z.infer<typeof propValueInput>>;

type PropBindingInputWithId = Omit<
  z.infer<typeof propBindingInput>,
  "propId"
> & {
  propId?: Prop["id"];
};

const createMissingId = (): Prop["id"] => {
  throw new Error("createId is required when propId is not provided.");
};

export const createValidatedPropValueFromInput = (
  value: PropValueInputWithId,
  createId: () => Prop["id"] = createMissingId
): ValidatedPropInputResult => {
  const errors = getPropValueErrors(value);
  if (errors.length > 0) {
    return { success: false, errors };
  }
  return {
    success: true,
    prop: createPropValue({
      id: value.propId ?? createId(),
      instanceId: value.instanceId,
      name: value.name,
      type: value.type,
      value: value.value,
      required: value.required,
      mode: value.type === "expression" ? value.mode : undefined,
    }),
  };
};

export const createValidatedPropBindingFromInput = (
  binding: PropBindingInputWithId,
  createId: () => Prop["id"] = createMissingId
): ValidatedPropInputResult => {
  const errors = getPropValueErrors({
    type: binding.binding.type,
    value: binding.binding.value,
    mode:
      binding.binding.type === "expression" ? binding.binding.mode : undefined,
  });
  if (errors.length > 0) {
    return { success: false, errors };
  }
  return {
    success: true,
    prop: createPropBindingFromInput({
      id: binding.propId ?? createId(),
      instanceId: binding.instanceId,
      name: binding.name,
      binding: binding.binding,
    }),
  };
};

export const clonePropForInstance = ({
  prop,
  propId,
  instanceId,
}: {
  prop: Prop;
  propId: Prop["id"];
  instanceId: Instance["id"];
}): Prop => ({
  ...prop,
  id: propId,
  instanceId,
});

// Older projects can store duplicate props. Rendering uses the last value.
const getPreviousProp = (
  props: Iterable<Prop>,
  instanceId: string,
  name: string
) => {
  let result: Prop | undefined;
  for (const prop of props) {
    if (prop.instanceId === instanceId && prop.name === name) {
      result = prop;
    }
  }
  return result;
};

// A source replacement can supply new Alt explicitly or derive it from
// the selected asset. Otherwise no Alt from the previous source should remain.
const getStaleAltRemovals = (
  instances: Instances,
  props: Iterable<Prop>,
  updates: readonly Pick<Prop, "instanceId" | "name">[]
) => {
  const changed = new Set<string>();
  for (const { instanceId, name } of updates) {
    if (name !== "src") {
      continue;
    }
    const component = instances.get(instanceId)?.component;
    if (component && getMediaAssetPropNames(component).includes("alt")) {
      changed.add(instanceId);
    }
  }
  for (const { instanceId, name } of updates) {
    if (name === "alt") {
      changed.delete(instanceId);
    }
  }
  if (changed.size === 0) {
    return [];
  }
  return Array.from(props).flatMap(({ id, instanceId, name }) =>
    name === "alt" && changed.has(instanceId)
      ? [{ op: "remove" as const, path: [id] }]
      : []
  );
};

export const createPropUpsertPayload = ({
  instances,
  props,
  nextProps,
}: {
  instances: Instances;
  props: Iterable<Prop>;
  nextProps: Prop[];
}) => {
  const existingProps = Array.from(props);
  assertObjectProps({
    instances,
    props: new Map(existingProps.map((prop) => [prop.id, prop])),
    nextProps,
  });
  const removedPropIds = new Set<Prop["id"]>();
  const mediaUpdates: Prop[] = [];
  const patches = nextProps.flatMap((nextProp) => {
    const existing =
      existingProps.find((prop) => prop.id === nextProp.id) ??
      findProp(existingProps, nextProp.instanceId, nextProp.name);
    const prop =
      existing === undefined ? nextProp : { ...nextProp, id: existing.id };
    if (prop.name === "src") {
      const previous = getPreviousProp(existingProps, prop.instanceId, "src");
      if (previous?.type !== prop.type || previous.value !== prop.value) {
        mediaUpdates.push(prop);
      }
    } else if (prop.name === "alt") {
      mediaUpdates.push(prop);
    }
    const duplicateRemovals = existingProps
      .filter((existingProp) => existingProp.id !== prop.id)
      .filter((existingProp) => existingProp.instanceId === prop.instanceId)
      .filter((existingProp) => existingProp.name === prop.name)
      .flatMap((existingProp) => {
        if (removedPropIds.has(existingProp.id)) {
          return [];
        }
        removedPropIds.add(existingProp.id);
        return [
          {
            op: "remove" as const,
            path: [existingProp.id],
          },
        ];
      });
    return [
      ...duplicateRemovals,
      {
        op: existing === undefined ? ("add" as const) : ("replace" as const),
        path: [prop.id],
        value: prop,
      },
    ];
  });
  patches.push(...getStaleAltRemovals(instances, existingProps, mediaUpdates));
  return {
    propIds: patches.flatMap((patch) =>
      patch.op === "remove" ? [] : [String(patch.path[0])]
    ),
    payload:
      patches.length === 0 ? [] : [{ namespace: "props" as const, patches }],
  };
};

export const getMediaAssetPropNames = (
  component: Instance["component"]
): readonly string[] => {
  if (component === "Image") {
    return ["width", "height", "alt"];
  }
  const props = componentMetas.get(component)?.props;
  return props?.src?.control === "file" && props.alt?.control === "text"
    ? ["alt"]
    : [];
};

export const getPropAssetError = ({
  instance,
  prop,
  asset,
}: {
  instance: Instance;
  prop: Pick<Prop, "name" | "type">;
  asset: Asset | undefined;
}) => {
  // Pending uploads do not have an asset record yet.
  if (prop.type !== "asset" || asset === undefined) {
    return;
  }
  const meta = componentMetas.get(instance.component)?.props?.[prop.name];
  if (
    (instance.component === "Image" &&
      getMediaAssetPropNames(instance.component).includes(prop.name) &&
      asset.type !== "image") ||
    (meta?.control === "file" &&
      !doesAssetMatchMimePatterns(
        asset,
        acceptToMimePatterns(meta.accept ?? "")
      ))
  ) {
    return "This asset type is not allowed for this property.";
  }
};

export const getPropIdsToDelete = ({
  instanceComponent,
  instanceProps,
  propName,
}: {
  instanceComponent: string | undefined;
  instanceProps: Map<Prop["name"], Prop>;
  propName: Prop["name"];
}) => {
  const propIds = new Set<Prop["id"]>();
  const prop = instanceProps.get(propName);
  if (prop) {
    propIds.add(prop.id);
  }
  if (instanceComponent && propName === "src" && prop) {
    for (const name of getMediaAssetPropNames(instanceComponent)) {
      const metadata = instanceProps.get(name);
      if (metadata) {
        propIds.add(metadata.id);
      }
    }
  }
  return propIds;
};

export const getPropDeletePlan = ({
  instance,
  props,
  propName,
}: {
  instance: Instance;
  props: Iterable<Prop>;
  propName: Prop["name"];
}) => {
  const instanceProps = new Map<Prop["name"], Prop>();
  const propById = new Map<Prop["id"], Prop>();
  for (const prop of props) {
    if (prop.instanceId === instance.id) {
      instanceProps.set(prop.name, prop);
      propById.set(prop.id, prop);
    }
  }
  const propIds = getPropIdsToDelete({
    instanceComponent: instance.component,
    instanceProps,
    propName,
  });
  const resetSource =
    propName === "src" &&
    instanceProps.has("src") &&
    getMediaAssetPropNames(instance.component).includes("alt");
  const resourceIds = new Set<string>();
  for (const prop of propById.values()) {
    if (resetSource && (prop.name === "src" || prop.name === "alt")) {
      // Remove shadowed copies too. Dropping Alt implicitly must not
      // delete a resource another prop can still reference.
      propIds.add(prop.id);
      if (prop.name === "alt") {
        continue;
      }
    }
    if (propIds.has(prop.id) && prop.type === "resource") {
      resourceIds.add(prop.value);
    }
  }
  return { propIds, resourceIds };
};

export const createPropDeletePayload = ({
  deletions,
  instances,
  props,
}: {
  deletions: Array<{ instanceId: Instance["id"]; name: Prop["name"] }>;
  instances: Map<Instance["id"], Instance>;
  props: Iterable<Prop>;
}) => {
  const propList = Array.from(props);
  const propIds = new Set<string>();
  const resourceIds = new Set<string>();
  for (const deletion of deletions) {
    const instance = instances.get(deletion.instanceId);
    if (instance === undefined) {
      return {
        missingInstanceId: deletion.instanceId,
        propIds: [],
        resourceIds: [],
        payload: [],
      };
    }
    const plan = getPropDeletePlan({
      instance,
      props: propList,
      propName: deletion.name,
    });
    for (const propId of plan.propIds) {
      propIds.add(propId);
    }
    for (const resourceId of plan.resourceIds) {
      resourceIds.add(resourceId);
    }
  }
  const propIdList = Array.from(propIds);
  const resourceIdList = Array.from(resourceIds);
  return {
    propIds: propIdList,
    resourceIds: resourceIdList,
    payload: [
      ...(propIdList.length === 0
        ? []
        : [
            {
              namespace: "props" as const,
              patches: propIdList.map((propId) => ({
                op: "remove" as const,
                path: [propId],
              })),
            },
          ]),
      ...(resourceIdList.length === 0
        ? []
        : [
            {
              namespace: "resources" as const,
              patches: resourceIdList.map((resourceId) => ({
                op: "remove" as const,
                path: [resourceId],
              })),
            },
          ]),
    ],
  };
};

export const createPropRenamePayload = ({
  props,
  renames,
}: {
  props: Iterable<Prop>;
  renames: Array<{
    propId: Prop["id"];
    name: Prop["name"];
    propIdPrefix?: string;
  }>;
}) => {
  const propById = new Map(Array.from(props, (prop) => [prop.id, prop]));
  const patches = renames.flatMap(({ propId, name, propIdPrefix }) => {
    const prop = propById.get(propId);
    if (prop === undefined) {
      return [];
    }
    const nextProp = {
      ...prop,
      id: propIdPrefix === undefined ? prop.id : `${propIdPrefix}:${name}`,
      name,
    };
    return [
      { op: "remove" as const, path: [prop.id] },
      { op: "add" as const, path: [nextProp.id], value: nextProp },
    ];
  });
  return {
    propIds: patches.flatMap((patch) =>
      patch.op === "remove" ? [] : [String(patch.path[0])]
    ),
    payload:
      patches.length === 0 ? [] : [{ namespace: "props" as const, patches }],
  };
};

const getRequiredPropState = (
  state: Pick<BuilderState, "instances" | "props">
) => {
  if (state.instances === undefined || state.props === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Instance or props namespace is missing"
    );
  }
  return { instances: state.instances, props: state.props };
};

const assertRuntimeInstance = (
  instances: Map<Instance["id"], Instance>,
  instanceId: Instance["id"]
) => {
  if (instances.has(instanceId) === false) {
    return throwBuilderRuntimeError("NOT_FOUND", "Instance not found");
  }
};

const throwPropErrors = (errors: string[]) =>
  throwBuilderRuntimeError("BAD_REQUEST", errors.join("\n"));

const assertReadwritePropBindingsSupported = ({
  instances,
  props,
  nextProps,
}: {
  instances: Map<Instance["id"], Instance>;
  props: Map<Prop["id"], Prop>;
  nextProps: readonly Prop[];
}) => {
  const readwritePropIds = new Set(
    nextProps.flatMap((prop) =>
      prop.type === "expression" && prop.mode === "readwrite" ? [prop.id] : []
    )
  );
  if (readwritePropIds.size === 0) {
    return;
  }
  const nextPropsById = new Map(props);
  for (const prop of nextProps) {
    nextPropsById.set(prop.id, prop);
  }
  const writablePropIds = new Set(
    findWritableContentBlockDocumentBindings({
      instances,
      props: nextPropsById,
    }).props.map(({ propId }) => propId)
  );
  for (const propId of readwritePropIds) {
    if (writablePropIds.has(propId) === false) {
      return throwBuilderRuntimeError(
        "BAD_REQUEST",
        unsupportedReadwriteExpressionError
      );
    }
  }
};

const getObjectPropConflicts = (
  props: Iterable<Prop>,
  namespace: string,
  metas: [string, PropMeta][]
) => {
  const rows = new Map<string, { path?: string[]; hasValue: boolean }>();
  let rootValue = false;
  for (const prop of props) {
    if (prop.name === namespace) {
      rootValue = true;
      continue;
    }
    const row = getObjectPropRow(prop.name, metas);
    if (row?.namespace !== namespace) {
      continue;
    }
    const entry = rows.get(row.prefix) ?? { hasValue: false };
    if (
      row.field === "path" &&
      (prop.type === "string[]" || prop.type === "json")
    ) {
      entry.path = getObjectPropPath(prop.value);
    } else if (row.field !== "path" && row.field !== "object") {
      entry.hasValue = true;
    }
    rows.set(row.prefix, entry);
  }
  const configured = [...rows].filter(([, row]) => row.path?.length);
  const conflicts = new Map<
    string,
    { first: string; second: string; parent?: string }
  >();
  const record = (a: string, b: string, parent?: string) =>
    conflicts.set(JSON.stringify([namespace, ...[a, b].sort()]), {
      first: a,
      second: b,
      parent,
    });
  for (const [prefix] of configured) {
    if (rootValue) {
      record("", prefix, "");
    }
  }
  for (let i = 0; i < configured.length; i++) {
    const [leftId, left] = configured[i];
    for (let j = i + 1; j < configured.length; j++) {
      const [rightId, right] = configured[j];
      const a = left.path!;
      const b = right.path!;
      const shared = a
        .slice(0, Math.min(a.length, b.length))
        .every((part, index) => part === b[index]);
      if (
        shared &&
        (a.length === b.length ||
          (a.length < b.length ? left.hasValue : right.hasValue))
      ) {
        record(
          leftId,
          rightId,
          a.length === b.length
            ? undefined
            : a.length < b.length
              ? leftId
              : rightId
        );
      }
    }
  }
  return conflicts;
};

export const assertObjectProps = ({
  instances,
  props,
  nextProps,
}: {
  instances: Instances;
  props: Props;
  nextProps: readonly Prop[];
}) => {
  assertObjectPropStructure(instances, nextProps);
  const affected = new Set(nextProps.map((prop) => prop.instanceId));
  for (const instanceId of affected) {
    const instance = instances.get(instanceId);
    const meta = instance && componentMetas.get(instance.component);
    const allMetas = Object.entries(meta?.props ?? {});
    const objectMetas = allMetas.filter(
      ([, item]) => item.control === "object"
    );
    if (objectMetas.length === 0) {
      continue;
    }
    const before = [...props.values()].filter(
      (prop) => prop.instanceId === instanceId
    );
    const after = new Map(before.map((prop) => [prop.name, prop]));
    for (const prop of nextProps) {
      if (prop.instanceId === instanceId) {
        after.set(prop.name, prop);
      }
    }
    for (const [namespace] of objectMetas) {
      const existing = getObjectPropConflicts(before, namespace, allMetas);
      const next = getObjectPropConflicts(after.values(), namespace, allMetas);
      const conflict = [...next].find(([key, { first, second, parent }]) => {
        if (!existing.has(key)) {
          return true;
        }
        const blocked =
          parent === undefined
            ? [first, second]
            : [parent === first ? second : first];
        return nextProps.some((prop) => {
          if (prop.instanceId !== instanceId) {
            return false;
          }
          const row = getObjectPropRow(prop.name, allMetas);
          return row?.namespace === namespace && blocked.includes(row.prefix);
        });
      });
      if (conflict) {
        const { parent } = conflict[1];
        const parentName = parent === "" ? namespace : `${parent}value`;
        const bindingParent =
          parent !== undefined &&
          nextProps.some(
            (prop) =>
              prop.instanceId === instanceId &&
              prop.name === parentName &&
              prop.type === "expression"
          );
        const message = bindingParent
          ? "Remove the child property settings before binding this object."
          : "This property overlaps an existing property. Remove the existing setting first.";
        return throwBuilderValidationError(message, [
          {
            code: "NESTED_PROPERTY_CONFLICT",
            path: [],
            message,
            constraint: "NESTED_PROPERTY_CONFLICT",
          },
        ]);
      }
    }
  }
};

const assertObjectPropStructure = (
  instances: Instances,
  nextProps: readonly Prop[]
) => {
  for (const prop of nextProps) {
    const component = instances.get(prop.instanceId)?.component;
    const props = component ? componentMetas.get(component)?.props : undefined;
    const field = getObjectPropRow(
      prop.name,
      Object.entries(props ?? {})
    )?.field;
    if (
      (field === "path" &&
        !(
          (prop.type === "string[]" || prop.type === "json") &&
          getObjectPropPath(prop.value) !== undefined
        )) ||
      (field === "object" && prop.type !== "boolean")
    ) {
      return throwBuilderValidationError(
        "Object property paths must be fixed values.",
        [
          {
            code: "INVALID_OBJECT_PROPERTY_PATH",
            path: [],
            message: "Object property paths must be fixed values.",
            constraint: "INVALID_OBJECT_PROPERTY_PATH",
          },
        ]
      );
    }
  }
};

const assertGenericPropMutationAllowed = (
  instance: Instance,
  name: Prop["name"]
) => {
  if (
    instance.component === blockComponent &&
    name === contentBlockSourceProp
  ) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Use Content Block source operations to connect, switch, or disconnect its source."
    );
  }
};

const getHtmlEmbedCodeErrors = (instance: Instance, update: PropValueInput) => {
  if (
    instance.component !== "HtmlEmbed" ||
    update.name !== "code" ||
    update.type !== "string"
  ) {
    return [];
  }
  const error = validateHtmlEmbedCode(update.value);
  return error === undefined ? [] : [error.message];
};

const getJsonLdCodeErrors = (instance: Instance, update: PropValueInput) => {
  if (instance.component !== "JsonLd" || update.name !== "code") {
    return [];
  }
  if (isDynamicPropType(update.type)) {
    return [];
  }
  if (update.type !== "string") {
    return ['JSON-LD code must use prop type "string".'];
  }
  const result = validateJsonLd(update.value);
  return result.diagnostics
    .filter(({ severity }) => severity === "error")
    .map(({ path, message }) => `JSON-LD ${path}: ${message}`);
};

export const changeAnimationType = <T extends AnimationAction["type"]>(
  value: AnimationAction,
  type: T
) => {
  const { axis, isPinned, debug } = value;
  const animations = value.animations.map(({ timing, ...animation }) => {
    const { rangeStart: _start, rangeEnd: _end, ...sharedTiming } = timing;
    return { ...animation, timing: sharedTiming };
  });
  return {
    type,
    ...(axis === undefined ? {} : { axis }),
    ...(isPinned === undefined ? {} : { isPinned }),
    ...(debug === undefined ? {} : { debug }),
    animations,
  };
};

const getAnimationActionIssues = ({
  next,
  existing,
  updateIndex,
}: {
  next: AnimationAction;
  existing: AnimationAction | undefined;
  updateIndex: number;
}): SemanticValidationIssue[] => {
  const collectChanges = <T extends number | string>() => {
    const displaced = new Map<T, number>();
    const changed: Array<{ value: T; path: string[] }> = [];
    return {
      record({
        oldValue,
        value,
        path,
        transferOld = true,
      }: {
        oldValue: T | undefined;
        value: T | undefined;
        path: string[];
        transferOld?: boolean;
      }) {
        if (oldValue === value) {
          return;
        }
        if (transferOld && oldValue !== undefined) {
          displaced.set(oldValue, (displaced.get(oldValue) ?? 0) + 1);
        }
        if (value !== undefined) {
          changed.push({ value, path });
        }
      },
      added() {
        return changed.filter(({ value }) => {
          const count = displaced.get(value) ?? 0;
          if (!count) {
            return true;
          }
          displaced.set(value, count - 1);
          return false;
        });
      },
    };
  };

  const timingCollector = collectChanges<string>();
  const stopCollector = collectChanges<string>();
  const iterationsCollector = collectChanges<number | "infinite">();
  // Reserve existing fixed-duration loops before matching legacy timeline values.
  // Removing Duration can retain a loop, adding a fixed loop cannot consume a legacy one.
  let fixedLoops = next.animations.filter(
    ({ timing }) =>
      timing.iterations === "infinite" && timing.duration !== undefined
  ).length;
  const existingAnimations = existing?.animations ?? [];
  const animationCount = Math.max(
    existingAnimations.length,
    next.animations.length
  );

  for (
    let animationIndex = 0;
    animationIndex < animationCount;
    animationIndex += 1
  ) {
    const prevAnimation = existingAnimations[animationIndex];
    const nextAnimation = next.animations[animationIndex];
    const timingPath = [String(animationIndex), "timing"];
    timingCollector.record({
      oldValue: prevAnimation?.timing.easing?.trim(),
      value: nextAnimation?.timing.easing,
      path: [...timingPath, "easing"],
    });
    const timing = nextAnimation?.timing;
    const previous = prevAnimation?.timing;
    let oldValue = previous?.iterations;
    if (
      oldValue === "infinite" &&
      previous?.duration !== undefined &&
      fixedLoops > 0
    ) {
      fixedLoops--;
      oldValue = undefined;
    }
    iterationsCollector.record({
      oldValue,
      value:
        resolveAnimationIterations(
          timing?.iterations,
          timing?.duration !== undefined
        ) === undefined
          ? timing?.iterations
          : undefined,
      path: [...timingPath, "iterations"],
    });
    const prevKeyframes = prevAnimation?.keyframes ?? [];
    const nextKeyframes = nextAnimation?.keyframes ?? [];
    const prevLastIndex = prevKeyframes.length - 1;
    const nextLastIndex = nextKeyframes.length - 1;
    const stopCount = Math.max(prevLastIndex, nextLastIndex);
    for (let keyframeIndex = 0; keyframeIndex < stopCount; keyframeIndex += 1) {
      stopCollector.record({
        oldValue: prevKeyframes[keyframeIndex]?.easing?.trim(),
        value:
          keyframeIndex < nextLastIndex
            ? nextKeyframes[keyframeIndex]?.easing
            : undefined,
        path: [
          String(animationIndex),
          "keyframes",
          String(keyframeIndex),
          "easing",
        ],
        transferOld: keyframeIndex < prevLastIndex,
      });
    }
  }
  const prefix = ["updates", String(updateIndex), "value", "animations"];
  const issues: SemanticValidationIssue[] = [];
  const duplicate = findDuplicateAnimationName(
    next.animations,
    existingAnimations
  );
  if (duplicate) {
    issues.push({
      code: "DUPLICATE_ANIMATION_NAME",
      path: [...prefix, String(duplicate.index), "name"],
      message: duplicate.message,
      constraint: "unique_animation_name",
    });
  }
  for (const { value, path } of [
    ...timingCollector.added(),
    ...stopCollector.added(),
  ]) {
    if (!isValidSingleEasingValue(value)) {
      issues.push({
        code: "INVALID_EASING",
        path: [...prefix, ...path],
        message: `Invalid CSS easing value "${value}"`,
        constraint: "valid_css_easing",
      });
    }
  }
  for (const { path } of iterationsCollector.added()) {
    issues.push({
      code: "INVALID_ITERATIONS",
      path: [...prefix, ...path],
      message: "Operation input is invalid.",
      constraint: "valid_animation_iterations",
    });
  }
  return issues;
};

export const updateProps = (
  state: Pick<BuilderState, "instances" | "props" | "assets">,
  input: z.infer<typeof propUpdatesInput>,
  context: { createId: () => string }
) => {
  const { instances, props } = getRequiredPropState(state);
  const updatesByProp = new Map<string, (typeof input.updates)[number]>();
  for (const update of input.updates) {
    const key = JSON.stringify([update.instanceId, update.name]);
    updatesByProp.delete(key);
    updatesByProp.set(key, update);
  }
  const updates = [...updatesByProp.values()];
  const nextProps = updates.map((update, updateIndex) => {
    assertRuntimeInstance(instances, update.instanceId);
    const instance = instances.get(update.instanceId)!;
    assertGenericPropMutationAllowed(instance, update.name);
    if (update.type === "animationTimeline") {
      const existing = getPreviousProp(
        props.values(),
        update.instanceId,
        update.name
      );
      if (
        componentMetas.get(instance.component)?.props?.action?.control !==
          "animationAction" ||
        (existing && existing.type !== "animationAction")
      ) {
        return throwBuilderRuntimeError(
          "INVALID_INPUT",
          "Operation input is invalid."
        );
      }
      const current = existing?.value ?? { type: "view", animations: [] };
      return createPropValue({
        ...update,
        id: existing?.id ?? context.createId(),
        required: existing?.required,
        type: "animationAction",
        value:
          current.type === update.value
            ? current
            : changeAnimationType(current, update.value),
      });
    }
    const assetError = getPropAssetError({
      instance,
      prop: update,
      asset:
        update.type === "asset" ? state.assets?.get(update.value) : undefined,
    });
    if (assetError !== undefined) {
      return throwBuilderRuntimeError("BAD_REQUEST", assetError);
    }
    const htmlEmbedCodeErrors = getHtmlEmbedCodeErrors(instance, update);
    const codeErrors = [
      ...htmlEmbedCodeErrors,
      ...getJsonLdCodeErrors(instance, update),
    ];
    if (codeErrors.length > 0) {
      return throwPropErrors(codeErrors);
    }
    const existing = findProp(props.values(), update.instanceId, update.name);
    if (update.type === "animationAction") {
      const animationIssues = getAnimationActionIssues({
        next: update.value,
        existing:
          existing?.type === "animationAction" ? existing.value : undefined,
        updateIndex,
      });
      if (animationIssues.length > 0) {
        return throwBuilderValidationError(
          animationIssues[0].message,
          animationIssues
        );
      }
    }
    const nextProp = createValidatedPropValueFromInput(
      { ...update, propId: update.propId ?? existing?.id },
      context.createId
    );
    if (nextProp.success === false) {
      return throwPropErrors(nextProp.errors);
    }
    return nextProp.prop;
  });
  const changedInstances: Instances = new Map();
  for (const [index, source] of [...nextProps].entries()) {
    if (source.type === "animationAction") {
      const update = updates[index];
      updateAnimationConsumers({
        action: source,
        changedInstances,
        instances,
        props,
        nextProps,
        rename: update.type === "animationAction" ? update.rename : undefined,
      });
      continue;
    }
    const instance = instances.get(source.instanceId)!;
    const asset =
      source.type === "asset" ? state.assets?.get(source.value) : undefined;
    if (
      source.name !== "src" ||
      source.type !== "asset" ||
      (instance.component === "Image" &&
        asset !== undefined &&
        asset.type !== "image")
    ) {
      continue;
    }
    const previous = getPreviousProp(props.values(), instance.id, "src");
    for (const name of getMediaAssetPropNames(instance.component)) {
      const existing = findProp(props.values(), instance.id, name);
      if (
        (name === "alt"
          ? previous?.type === source.type && previous.value === source.value
          : isDynamicPropType(previous?.type) ||
            isDynamicPropType(existing?.type)) ||
        findProp(nextProps, instance.id, name)
      ) {
        continue;
      }
      nextProps.push(
        createPropValue({
          id: existing?.id ?? context.createId(),
          instanceId: instance.id,
          name,
          type: "asset",
          value: source.value,
          required: existing?.required,
        })
      );
    }
  }
  assertReadwritePropBindingsSupported({ instances, props, nextProps });
  const { payload: propChanges, propIds } = createPropUpsertPayload({
    instances,
    props: props.values(),
    nextProps,
  });
  const payload: BuilderPatchChange[] = propChanges;
  if (changedInstances.size) {
    payload.push({
      namespace: "instances",
      patches: Array.from(changedInstances, ([id, value]) => ({
        op: "replace" as const,
        path: [id],
        value,
      })),
    });
  }
  return createRuntimeMutation({
    payload,
    result: { propIds },
    invalidatesNamespaces: changedInstances.size
      ? ["props", "instances"]
      : ["props"],
  });
};

export const replacePropText = (
  state: Pick<BuilderState, "instances" | "props">,
  input: z.infer<typeof replacePropTextInput>
) => {
  const { instances, props } = getRequiredPropState(state);
  const instanceIds =
    input.instanceIds === undefined ? undefined : new Set(input.instanceIds);
  const names = input.names === undefined ? undefined : new Set(input.names);
  const matches: Array<{
    propId: string;
    instanceId: string;
    name: string;
    before: string;
    after: string;
  }> = [];
  let matchingPropCount = 0;
  for (const prop of props.values()) {
    if (
      prop.type !== "string" ||
      (instanceIds !== undefined &&
        instanceIds.has(prop.instanceId) === false) ||
      (names !== undefined && names.has(prop.name) === false)
    ) {
      continue;
    }
    const after = replaceTextValue(prop.value, input);
    if (after === prop.value) {
      continue;
    }
    matchingPropCount += 1;
    if (matches.length >= input.limit) {
      continue;
    }
    const instance = instances.get(prop.instanceId);
    if (instance?.component === "HtmlEmbed" && prop.name === "code") {
      const error = validateHtmlEmbedCode(after);
      if (error !== undefined) {
        return throwPropErrors([error.message]);
      }
    }
    if (instance?.component === "JsonLd" && prop.name === "code") {
      const result = validateJsonLd(after);
      if (result.success === false) {
        return throwPropErrors(
          result.diagnostics
            .filter(({ severity }) => severity === "error")
            .map(({ path, message }) => `JSON-LD ${path}: ${message}`)
        );
      }
    }
    matches.push({
      propId: prop.id,
      instanceId: prop.instanceId,
      name: prop.name,
      before: prop.value,
      after,
    });
  }
  const result = {
    changedCount: matches.length,
    matchingPropCount,
    truncated: matchingPropCount > matches.length,
    matches,
  };
  if (matches.length === 0) {
    return createRuntimeMutation({
      payload: [],
      result,
      invalidatesNamespaces: [],
    });
  }
  const nextProps = matches.map(({ propId, after }) => ({
    ...props.get(propId)!,
    value: after,
  })) as Prop[];
  assertObjectProps({ instances, props, nextProps });
  const derived = createPropUpsertPayload({
    instances,
    props: props.values(),
    nextProps: nextProps.slice(matches.length),
  });
  return createRuntimeMutation({
    payload: [
      {
        namespace: "props",
        patches: [
          ...matches.map(({ propId, after }) => ({
            op: "replace" as const,
            path: [propId, "value"],
            value: after,
          })),
          ...(derived.payload[0]?.patches ?? []),
          ...getStaleAltRemovals(
            instances,
            props.values(),
            matches.filter(
              ({ propId, instanceId, name }) =>
                (name !== "src" && name !== "alt") ||
                getPreviousProp(props.values(), instanceId, name)?.id === propId
            )
          ),
        ],
      },
    ],
    result,
    invalidatesNamespaces: ["props"],
  });
};

export const bindProps = (
  state: Pick<BuilderState, "instances" | "props">,
  input: z.infer<typeof propBindingsInput>,
  context: { createId: () => string }
) => {
  const { instances, props } = getRequiredPropState(state);
  const nextProps = input.bindings.map((binding) => {
    assertRuntimeInstance(instances, binding.instanceId);
    const instance = instances.get(binding.instanceId)!;
    assertGenericPropMutationAllowed(instance, binding.name);
    const existing = findProp(props.values(), binding.instanceId, binding.name);
    const nextProp = createValidatedPropBindingFromInput(
      { ...binding, propId: binding.propId ?? existing?.id },
      context.createId
    );
    if (nextProp.success === false) {
      return throwPropErrors(nextProp.errors);
    }
    return nextProp.prop;
  });
  assertReadwritePropBindingsSupported({ instances, props, nextProps });
  const { payload, propIds } = createPropUpsertPayload({
    instances,
    props: props.values(),
    nextProps,
  });
  return createRuntimeMutation({
    payload,
    result: { propIds },
    invalidatesNamespaces: ["props"],
  });
};

export const deleteProps = (
  state: Pick<BuilderState, "instances" | "props">,
  input: z.infer<typeof propDeletionsInput>
) => {
  const { instances, props } = getRequiredPropState(state);
  for (const deletion of input.deletions) {
    const instance = instances.get(deletion.instanceId);
    if (instance !== undefined) {
      assertGenericPropMutationAllowed(instance, deletion.name);
    }
  }
  const { missingInstanceId, payload, propIds } = createPropDeletePayload({
    instances,
    props: props.values(),
    deletions: input.deletions,
  });
  if (missingInstanceId !== undefined) {
    return throwBuilderRuntimeError("NOT_FOUND", "Instance not found");
  }
  return createRuntimeMutation({
    payload,
    result: { propIds },
    invalidatesNamespaces: ["props", "resources"],
  });
};
