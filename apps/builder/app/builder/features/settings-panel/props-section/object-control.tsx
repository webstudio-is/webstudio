import { useEffect, useId, type ReactNode } from "react";
import {
  getObjectPropTree,
  getObjectPropField,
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
import type { Prop, PropMeta } from "@webstudio-is/sdk";
import {
  $instancePropOptions,
  $isDesignMode,
  $selectedInstanceSelector,
} from "~/shared/nano-states";
import { executeRuntimeMutation } from "~/shared/instance-utils/data";
import { renderControl } from "../controls/combined";
import { PropertyLabel, PropertyLabelContext } from "../property-label";
import { ResponsiveLayout, type PropValue } from "../shared";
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
  text,
  disabled,
  onChange,
  onReset,
}: {
  instanceKey: string;
  instanceId: string;
  name: string;
  text: string;
  disabled: boolean;
  onChange: (value: PropValue) => void;
  onReset: () => void;
}) => {
  const parsed = parseColor(text);
  useEffect(() => () => setPropPreview(instanceKey, name), [instanceKey, name]);
  const clear = () => setPropPreview(instanceKey, name);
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

export type ObjectLeafProps = {
  context: ObjectContext;
  prefix: string;
  path: string[];
  meta: PropMeta;
  field: (key: string, label: string) => ReactNode;
};

type ObjectContext = {
  renderLeaf?: (props: ObjectLeafProps) => ReactNode;
  missingMessage?: (path: string[], options: PropOptions) => ReactNode;
  options?: PropOptions;
  instanceKey: string;
  instanceId: string;
  namespace: string;
  canEditRow: (namespace: string, prefix: string) => boolean;
  createRowPrefix: (namespace: string) => string | undefined;
  rootMeta: ObjectMeta;
  design: boolean;
  saved: Map<string, Prop>;
  computed: Map<string, unknown>;
  onChange: (name: string, value: PropValue) => void;
  remove: (names: string[]) => void;
};

export const ObjectControl = ({
  instanceKey,
  instanceId,
  renderLeaf,
  missingMessage,
  namespace,
  canEditRow,
  createRowPrefix,
  values,
  fields,
  onChange,
  meta,
  prop,
}: Pick<
  ObjectContext,
  | "instanceKey"
  | "instanceId"
  | "renderLeaf"
  | "missingMessage"
  | "namespace"
  | "onChange"
  | "canEditRow"
  | "createRowPrefix"
> & {
  values: Map<string, unknown>;
  fields: Prop[];
  meta: ObjectMeta;
  prop?: Prop;
}) => {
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
    if (item.type !== "expression") {
      computed.set(item.name, item.value);
    }
    if (design) {
      paths.set(item.name, item.value);
    } else {
      // Content mode only exposes writable leaves, not their path props.
      const field = getObjectPropField(item.name, namespace, meta);
      if (field) {
        for (const key of ["path", "name"]) {
          paths.set(field.prefix + key, values.get(field.prefix + key));
        }
      }
    }
  }
  const node = getObjectPropTree({
    namespace,
    legacyNamespace: meta.legacyNamespace,
    values: paths,
  });
  if (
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
        context={{
          instanceKey,
          instanceId,
          renderLeaf,
          missingMessage,
          options,
          namespace,
          canEditRow,
          createRowPrefix,
          rootMeta: meta,
          design,
          saved,
          computed,
          onChange,
          remove,
        }}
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
  const {
    namespace,
    renderLeaf,
    design,
    instanceKey,
    instanceId,
    computed,
    saved,
    onChange,
    remove,
  } = context;
  const marker = saved.keys().next().value;
  const target = path.length && node.prefix ? node.prefix + "value" : namespace;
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
  const content = (
    <Flex
      direction="column"
      gap="2"
      css={{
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
      {design && node.children.size === 0 && (
        <Text color="moreSubtle">No properties added.</Text>
      )}
      {[...node.children].map(([name, child], index) => {
        const meta = Object.hasOwn(properties, name)
          ? properties[name]
          : undefined;
        const missingMessage =
          !meta && context.options?.[namespace]?.properties !== undefined
            ? context.missingMessage?.([...path, name], context.options)
            : undefined;
        if (!design && !meta) {
          return null;
        }
        const title = meta?.label ?? name;
        const childLabelId = `${id}-${index}`;
        const prefix = child.prefix;
        const field = (key: string, label: string) => {
          if (!meta || !prefix) {
            return null;
          }
          const propName = prefix + key;
          const prop = saved.get(propName);
          if (!design && !prop) {
            return;
          }
          const computedValue = computed.get(propName);
          const control = {
            instanceId,
            propName,
            prop,
            computedValue,
            onChange: (value: PropValue) => onChange(propName, value),
          };
          if (meta.control === "color") {
            return (
              <PropertyLabelContext.Provider value={label} key={key}>
                <TextControl
                  {...control}
                  meta={{
                    type: "string",
                    control: "text",
                    required: false,
                    label,
                  }}
                  renderInput={(readOnly) => (
                    <ObjectColor
                      instanceKey={instanceKey}
                      instanceId={instanceId}
                      name={propName}
                      text={
                        typeof computedValue === "string" ? computedValue : ""
                      }
                      disabled={readOnly}
                      onChange={control.onChange}
                      onReset={() => remove([propName])}
                    />
                  )}
                />
              </PropertyLabelContext.Provider>
            );
          }
          return (
            <PropertyLabelContext.Provider value={label} key={key}>
              {renderControl({ ...control, meta: { ...meta, label } })}
            </PropertyLabelContext.Provider>
          );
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
              prefixes.has(
                getObjectPropField(key, namespace, context.rootMeta)?.prefix ??
                  ""
              )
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
        return (
          <Flex key={name} direction="column" gap="1">
            {index > 0 && <Separator />}
            <Flex justify="between" align="center" gap="2">
              {nestedPanel || (
                <Text
                  id={childLabelId}
                  truncate
                  title={title}
                  css={{ minWidth: 0 }}
                >
                  {title}
                </Text>
              )}
              {design && (
                <SmallIconButton
                  type="button"
                  variant="destructive"
                  aria-label="Remove"
                  aria-describedby={childLabelId}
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
            {editable &&
              !nested &&
              meta &&
              prefix &&
              (renderLeaf
                ? renderLeaf({
                    context,
                    prefix,
                    path: [...path, name],
                    meta,
                    field,
                  })
                : field("value", "Value"))}
          </Flex>
        );
      })}
    </Flex>
  );
  if (!design) {
    return content;
  }
  const boundValue = computed.get(target);
  const size =
    prop && boundValue && typeof boundValue === "object"
      ? Object.keys(boundValue).length
      : node.children.size;
  const panel = (
    <FloatingPanel
      title={label}
      titleSuffix={
        !prop && (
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
        prop ? (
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
        ) : (
          content
        )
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
        (node.children.size === 0 || Boolean(prop)) && binding.showBinding
      }
      value={boundValue}
      onChangeValue={(value) => onChange(target, { type: "json", value })}
      onChangeExpression={(value) =>
        onChange(target, { type: "expression", value })
      }
      onRemove={() => remove([target])}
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
        <PropertyLabelContext.Provider value={label}>
          <PropertyLabel
            name={marker ?? namespace}
            onDelete={() => remove([...saved.keys()])}
          />
        </PropertyLabelContext.Provider>
      }
    >
      <Flex justify="end">{control}</Flex>
    </ResponsiveLayout>
  );
};
