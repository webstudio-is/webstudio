import { useCallback, useEffect, useId, useRef, type ReactNode } from "react";
import type { PropValueInput } from "@webstudio-is/project-build/runtime";
import {
  getObjectPropTree,
  getPropRowField,
  type ObjectPropNode,
} from "@webstudio-is/sdk/runtime";
import { parseColor } from "@webstudio-is/css-data";
import { color, toValue, type StyleValue } from "@webstudio-is/css-engine";
import { ColorPickerControl } from "~/builder/features/style-panel/shared/color-picker";
import { TextControl } from "../controls/text";
import { ChevronRightIcon, MinusIcon, PlusIcon } from "@webstudio-is/icons";
import { formatJsonValue } from "~/builder/shared/variable-value-preview";
import { useBindableControl } from "../controls/use-bindable-control";
import { BindableExpressionControl } from "~/builder/shared/bindable-expression";
import type { PropOptions } from "@webstudio-is/react-sdk/runtime";
import { useStore } from "@nanostores/react";
import {
  Box,
  Button,
  Flex,
  FloatingPanel,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  SectionTitleButton,
  Separator,
  SmallIconButton,
  Text,
  theme,
} from "@webstudio-is/design-system";
import {
  prop as propSchema,
  type Prop,
  type PropMeta,
} from "@webstudio-is/sdk";
import {
  $instancePropOptions,
  $isDesignMode,
  $selectedInstanceSelector,
} from "~/shared/nano-states";
import { executeRuntimeMutation } from "~/shared/instance-utils/data";
import { renderControl } from "../controls/combined";
import { PropertyLabel, PropertyLabelContext } from "../property-label";
import { ResponsiveLayout, type PropValue, type ControlProps } from "../shared";
import { setPropPreview } from "./use-props-logic";

const toHex = (style: StyleValue) => {
  const value = toValue(style);
  if (parseColor(value)) {
    return color.serialize(color.to(value, "srgb"), { format: "hex" });
  }
};

const ObjectColor = ({
  instanceKey,
  instanceId,
  name,
  previewPath,
  text,
  disabled,
  onChange,
  onReset,
}: {
  instanceKey: string;
  instanceId: string;
  name: string;
  previewPath?: { name: string; value: string };
  text: string;
  disabled: boolean;
  onChange: (value: PropValue) => void;
  onReset: () => void;
}) => {
  const parsed = parseColor(text);
  const path = previewPath?.name;
  const clear = useCallback(() => {
    setPropPreview(instanceKey, name);
    if (path) {
      setPropPreview(instanceKey, path);
    }
  }, [instanceKey, name, path]);
  useEffect(() => clear, [clear]);
  return (
    <ColorPickerControl
      property="color"
      currentColor={parsed ?? { type: "keyword", value: "transparent" }}
      value={parsed ?? { type: "unparsed", value: text }}
      disabled={disabled}
      onChange={(style) => {
        const value = toHex(style);
        if (!value || (parsed && value === toHex(parsed))) {
          clear();
          return;
        }
        if (path && previewPath) {
          setPropPreview(instanceKey, path, {
            id: path,
            instanceId,
            name: path,
            type: "string[]",
            value: [previewPath.value],
          });
        }
        setPropPreview(instanceKey, name, {
          id: name,
          instanceId,
          name,
          type: "string",
          value,
        });
      }}
      onAbort={clear}
      onChangeComplete={(style) => {
        clear();
        const value = toHex(style);
        if (value) {
          onChange({ type: "string", value });
        }
      }}
      onReset={() => {
        clear();
        onReset();
      }}
    />
  );
};

type ObjectMeta = Extract<PropMeta, { control: "object" }>;

type ObjectControlBindings = {
  getNumberProps?: (name: string) => ControlProps<"number">["numberProps"];
  renderProperties?: (
    context: ObjectContext,
    node: ObjectPropNode,
    render: (name: string, label: string) => ReactNode
  ) => ReactNode;
  initialUpdates?: (
    context: ObjectContext,
    name: string,
    meta: PropMeta,
    wasReflected?: boolean
  ) => PropValueInput[];
  resetProp?: string;
  resetBinding?: (value: unknown) => void;
  missingMessage?: (path: string[], options: PropOptions) => ReactNode;
  instanceKey: string;
  instanceId: string;
  namespace: string;
  canEditRow: (namespace: string, prefix: string) => boolean;
  createRowPrefix: (namespace: string) => string | undefined;
  onChange: (name: string, value: PropValue) => void;
};

export type ObjectContext = ObjectControlBindings & {
  options?: PropOptions;
  design: boolean;
  saved: Map<string, Prop>;
  computed: Map<string, unknown>;
  remove: (names: string[]) => void;
};

export const ObjectControl = ({
  values,
  fields,
  meta,
  prop,
  ...bindings
}: ObjectControlBindings & {
  values: Map<string, unknown>;
  fields: Prop[];
  meta: ObjectMeta;
  prop?: Prop;
}) => {
  const { namespace, instanceId } = bindings;
  const design = useStore($isDesignMode);
  const selector = useStore($selectedInstanceSelector);
  const options = useStore($instancePropOptions).get(selector?.join(",") ?? "");
  const properties = options?.[namespace]?.properties ?? meta.properties;
  const saved = new Map<string, Prop>();
  const computed = new Map(values);
  const paths = new Map<string, unknown>();

  if (prop) {
    saved.set(namespace, prop);
  }
  for (const item of fields) {
    saved.set(item.name, item);
    if (item.type !== "expression" && item.type !== "asset") {
      computed.set(item.name, item.value);
    }
    if (design) {
      paths.set(item.name, item.value);
    } else {
      // Content mode only exposes writable leaves, not their path props.
      const field = getPropRowField(item.name, namespace);
      if (field) {
        const key = field.prefix + "path";
        paths.set(key, values.get(key));
      }
    }
  }
  const node = getObjectPropTree({
    namespace,
    values: paths,
  });
  if (design && bindings.missingMessage && !options?.[namespace]?.properties) {
    return null;
  }
  if (
    !(design && bindings.renderProperties) &&
    !prop &&
    !node.prefix &&
    !node.children.size &&
    !Object.keys(properties).length
  ) {
    return null;
  }
  const remove = (names: string[]) => {
    if (design && names.length) {
      executeRuntimeMutation({
        id: "instances.deleteProps",
        input: { deletions: names.map((name) => ({ instanceId, name })) },
      });
    }
  };
  return (
    <Box css={{ paddingInline: design ? theme.panel.paddingInline : 0 }}>
      <ObjectPanel
        context={{ ...bindings, options, design, saved, computed, remove }}
        node={node}
        properties={properties}
        path={[]}
        label={meta.label ?? namespace}
      />
    </Box>
  );
};

const ObjectPanel = ({
  context,
  node,
  properties,
  path,
  label,
  labelId,
}: {
  context: ObjectContext;
  node: ObjectPropNode;
  properties: Record<string, PropMeta>;
  path: string[];
  label: string;
  labelId?: string;
}) => {
  const id = useId();
  const pending = useRef(new Map<string, string>());
  const previewState = useRef(
    new Map<string, { initial: PropValueInput[]; auxiliary: Prop[] }>()
  );
  const {
    namespace,
    design,
    instanceKey,
    instanceId,
    computed,
    saved,
    onChange,
    remove,
  } = context;
  const marker = saved.keys().next().value;
  const pendingPrefix = useRef<string>();
  if (design && path.length && !node.prefix && !pendingPrefix.current) {
    pendingPrefix.current = context.createRowPrefix(namespace);
  }
  const prefix = node.prefix ?? pendingPrefix.current;
  const target = path.length ? (prefix ? prefix + "value" : "") : namespace;
  const changeTarget = (value: PropValue) => {
    if (path.length && !prefix) {
      return;
    }
    if (!path.length || node.prefix) {
      onChange(target, value);
      return;
    }
    executeRuntimeMutation({
      id: "instances.updateProps",
      input: {
        updates: [
          { instanceId, name: prefix + "path", type: "string[]", value: path },
          { instanceId, name: target, ...value },
        ],
      },
    });
  };
  const prop = saved.get(target);
  const binding = useBindableControl({
    boundExpression: prop?.type === "expression" ? prop : undefined,
    fallbackExpression: "{}",
  });
  const available = Object.keys(properties).filter(
    (key) => !node.children.has(key)
  );
  const add = (name: string) => {
    const prefix = context.createRowPrefix(namespace);
    if (!prefix) {
      return;
    }
    const branch = properties[name].control === "object";
    executeRuntimeMutation({
      id: "instances.updateProps",
      input: {
        updates: [
          {
            instanceId,
            name: prefix + "path",
            type: "string[]",
            value: [...path, name],
          },
          ...(branch
            ? [
                {
                  instanceId,
                  name: prefix + "object",
                  type: "boolean" as const,
                  value: true,
                },
              ]
            : []),
        ],
      },
    });
  };
  const all =
    design &&
    (Boolean(context.renderProperties && !path.length) ||
      context.options?.[namespace]?.properties !== undefined);
  const names = all
    ? [...new Set([...Object.keys(properties), ...node.children.keys()])]
    : [...node.children.keys()];
  const renderRow = (name: string, display?: string) => {
    const child = node.children.get(name) ?? {
      children: new Map(),
      prefix: undefined,
    };
    const meta = Object.hasOwn(properties, name) ? properties[name] : undefined;
    const missingMessage =
      !meta && context.options?.[namespace]?.properties !== undefined
        ? context.missingMessage?.([...path, name], context.options)
        : undefined;
    if (!design && !meta) {
      return null;
    }
    const title = display ?? meta?.label ?? name;
    const childLabelId = `${id}-${encodeURIComponent(name)}`;
    let prefix = child.prefix;
    if (all && meta && !prefix) {
      prefix = pending.current.get(name) ?? context.createRowPrefix(namespace);
      if (prefix) {
        pending.current.set(name, prefix);
      }
    }
    const renderValue = () => {
      if (!meta || !prefix) {
        return null;
      }
      const propName = prefix + "value";
      const prop = saved.get(propName);
      if (!design && !prop) {
        return;
      }
      const computedValue = prop
        ? computed.get(propName)
        : (computed.get(propName) ?? meta.defaultValue);
      const onChangeValue = (value: PropValue) => {
        const initial = all
          ? context.initialUpdates?.(
              context,
              name,
              meta,
              Boolean(previewState.current.get(propName)?.initial.length)
            )
          : undefined;
        if (!all || (child.prefix && !initial?.length)) {
          onChange(propName, value);
          return;
        }
        const row = child.prefix ?? context.createRowPrefix(namespace);
        if (!row) {
          return;
        }
        const updates = [...(initial ?? [])];
        if (!child.prefix) {
          updates.push({
            instanceId,
            name: row + "path",
            type: "string[]",
            value: [...path, name],
          });
        }
        updates.push({ instanceId, name: row + "value", ...value });
        executeRuntimeMutation({
          id: "instances.updateProps",
          input: { updates },
        });
      };
      const control = {
        numberProps:
          meta.control === "number"
            ? context.getNumberProps?.(name)
            : undefined,
        instanceId,
        previewScope: instanceKey,
        onNumberPreview: (value: number | undefined) => {
          let preview = previewState.current.get(propName);
          if (!preview) {
            if (value === undefined) {
              return;
            }
            const auxiliary: Prop[] = [];
            const initial = all
              ? (context.initialUpdates?.(context, name, meta) ?? [])
              : [];
            for (const update of initial) {
              const parsed = propSchema.safeParse({
                ...update,
                id: update.name,
              });
              if (parsed.success) {
                auxiliary.push(parsed.data);
              }
            }
            if (!child.prefix) {
              const pathName = prefix + "path";
              auxiliary.push({
                id: pathName,
                instanceId,
                name: pathName,
                type: "string[]",
                value: [...path, name],
              });
            }
            preview = { initial, auxiliary };
            previewState.current.set(propName, preview);
          }
          const previews: Prop[] = [...preview.auxiliary];
          previews.push({
            id: propName,
            instanceId,
            name: propName,
            type: "number",
            value: value ?? 0,
          });
          setPropPreview(
            instanceKey,
            previews.map((preview) => [
              preview.name,
              value === undefined ? undefined : preview,
            ])
          );
          if (value === undefined) {
            previewState.current.delete(propName);
          }
        },
        propName,
        prop,
        computedValue,
        onChange: onChangeValue,
      };
      if (meta.control === "color") {
        return (
          <TextControl
            {...control}
            meta={{
              type: "string",
              control: "text",
              required: false,
              label: title,
            }}
            renderInput={(readOnly) => (
              <ObjectColor
                instanceKey={instanceKey}
                instanceId={instanceId}
                name={propName}
                previewPath={
                  child.prefix
                    ? undefined
                    : { name: prefix + "path", value: name }
                }
                text={typeof computedValue === "string" ? computedValue : ""}
                disabled={readOnly}
                onChange={control.onChange}
                onReset={() => remove([propName])}
              />
            )}
          />
        );
      }
      return renderControl({ ...control, meta: { ...meta, label: title } });
    };
    const removeChild = () => {
      const prefixes = new Set<string>();
      const collect = (node: ObjectPropNode) => {
        if (node.prefix) {
          prefixes.add(node.prefix);
        }
        node.children.forEach(collect);
      };
      collect(child);
      remove(
        [...saved.keys()].filter((key) =>
          prefixes.has(getPropRowField(key, namespace)?.prefix ?? "")
        )
      );
    };
    const editable = !prefix || context.canEditRow(namespace, prefix);
    const nested =
      meta?.control === "object" ||
      child.children.size > 0 ||
      (prefix && computed.get(prefix + "object") === true);
    const nestedPanel = nested && editable && (
      <ObjectPanel
        key={name}
        context={context}
        node={child}
        properties={meta?.control === "object" ? meta.properties : {}}
        path={[...path, name]}
        label={title}
        labelId={childLabelId}
      />
    );
    if (!design && nestedPanel) {
      return nestedPanel;
    }
    const value = editable && !nested && renderValue();
    return (
      <Flex key={name} direction="column" gap="1">
        {name !== names[0] && <Separator />}
        <Flex justify="between" align="center" gap="2">
          {value ? (
            <Box css={{ flex: "1 1 0%", minWidth: 0 }}>
              <PropertyLabelContext.Provider
                value={{
                  label: title,
                  description: meta?.description,
                  hasDefault:
                    meta?.defaultValue !== undefined ||
                    context.options?.[namespace]?.properties !== undefined,
                }}
              >
                {value}
              </PropertyLabelContext.Provider>
            </Box>
          ) : (
            nestedPanel || (
              <Text
                id={childLabelId}
                truncate
                title={title}
                css={{ minWidth: 0 }}
              >
                {title}
              </Text>
            )
          )}
          {design && !(all && value) && node.children.has(name) && (
            <SmallIconButton
              type="button"
              variant="destructive"
              aria-label="Remove"
              aria-describedby={value ? undefined : childLabelId}
              aria-description={value ? title : undefined}
              icon={<MinusIcon />}
              onClick={removeChild}
            />
          )}
        </Flex>
        {design && missingMessage && (
          <Text role="alert" color="destructive" variant="tiny">
            {missingMessage}
          </Text>
        )}
      </Flex>
    );
  };
  const content = (
    <Flex
      direction="column"
      gap="2"
      css={{
        flexShrink: 0,
        paddingInline:
          design || path.length === 0 ? theme.panel.paddingInline : 0,
        paddingBlock:
          design || path.length === 0 ? theme.panel.paddingBlock : 0,
      }}
    >
      {!design && path.length > 0 && (
        <Text truncate title={label} css={{ minWidth: 0 }}>
          {label}
        </Text>
      )}
      {design && names.length === 0 && (
        <Text color="moreSubtle">No properties added.</Text>
      )}
      {all && !path.length && context.renderProperties
        ? context.renderProperties(context, node, renderRow)
        : names.map((name) => renderRow(name))}
    </Flex>
  );
  if (!design) {
    return content;
  }
  const boundValue = computed.get(prop?.name ?? target);
  const size =
    prop && boundValue && typeof boundValue === "object"
      ? Object.keys(boundValue).length
      : names.length;
  const panel = (
    <FloatingPanel
      placement="bottom-within"
      title={label}
      titleSuffix={
        !prop &&
        !all && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <SectionTitleButton
                tabIndex={0}
                aria-label="Add property"
                disabled={!available.length}
                prefix={<PlusIcon />}
              />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" collisionPadding={16}>
              {available.map((name) => (
                <DropdownMenuItem key={name} onSelect={() => add(name)}>
                  {properties[name].label ?? name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )
      }
      content={
        <Box css={{ overflow: "auto", flex: "1 1 auto", minHeight: 0 }}>
          {!prop && content}
          {prop && (
            <Text
              variant="mono"
              css={{
                whiteSpace: "pre-wrap",
                overflowWrap: "anywhere",
                padding: theme.panel.paddingInline,
              }}
            >
              {formatJsonValue(boundValue)}
            </Text>
          )}
        </Box>
      }
    >
      <Button
        type="button"
        color="ghost"
        aria-describedby={labelId}
        suffix={<ChevronRightIcon aria-hidden />}
      >
        {size} {size === 1 ? "property" : "properties"}
      </Button>
    </FloatingPanel>
  );
  const control = (
    <BindableExpressionControl
      {...binding}
      showBinding={
        (!path.length || Boolean(prefix)) &&
        (node.children.size === 0 || Boolean(prop)) &&
        binding.showBinding
      }
      value={boundValue}
      onChangeValue={(value) => changeTarget({ type: "json", value })}
      onChangeExpression={(value) =>
        changeTarget({ type: "expression", value })
      }
      onRemove={context.resetBinding ?? (() => remove([target]))}
      renderControl={() => panel}
    />
  );
  if (path.length > 0) {
    return (
      <Flex
        align="center"
        justify="between"
        gap="2"
        css={{ flex: "1 1 0%", minWidth: 0 }}
      >
        <Text id={labelId} truncate title={label} css={{ minWidth: 0 }}>
          {label}
        </Text>
        <Box css={{ flexShrink: 0 }}>{control}</Box>
      </Flex>
    );
  }
  return (
    <ResponsiveLayout
      fitContent
      label={
        <PropertyLabelContext.Provider value={{ label }}>
          <PropertyLabel
            name={context.resetProp ?? marker ?? namespace}
            metaName={namespace}
            onDelete={() =>
              context.resetProp
                ? remove([context.resetProp])
                : context.resetBinding
                  ? context.resetBinding(boundValue)
                  : remove(prop ? [target] : [...saved.keys()])
            }
          />
        </PropertyLabelContext.Provider>
      }
    >
      <Flex justify="end">{control}</Flex>
    </ResponsiveLayout>
  );
};
