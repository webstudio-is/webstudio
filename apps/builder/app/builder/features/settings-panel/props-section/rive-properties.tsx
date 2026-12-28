import { useEffect } from "react";
import { getPropRowField } from "@webstudio-is/sdk/runtime";
import { parseColor } from "@webstudio-is/css-data";
import { color, toValue, type StyleValue } from "@webstudio-is/css-engine";
import { ColorPickerControl } from "~/builder/features/style-panel/shared/color-picker";
import { TextControl } from "../controls/text";
import { getDefaultPropMetaForType } from "@webstudio-is/project-build/runtime";
import { OffsetInput } from "~/builder/features/style-panel/shared/keyframes/animation-keyframes";
import { NumberControl } from "../controls/number";
import { useStore } from "@nanostores/react";
import {
  Button,
  Flex,
  Select,
  Separator,
  Text,
  theme,
} from "@webstudio-is/design-system";
import { createId, type PropMeta } from "@webstudio-is/sdk";
import {
  rivePropertyRow,
  getRivePropertyTypes,
} from "@webstudio-is/sdk-components-react/rive-options";
import {
  $instancePropOptions,
  $isDesignMode,
  $selectedInstanceSelector,
} from "~/shared/nano-states";
import { executeRuntimeMutation } from "~/shared/instance-utils/data";
import { renderControl } from "../controls/combined";
import { PropertyLabelContext } from "../property-label";
import type { PropValue } from "../shared";
import { setPropPreview, type PropAndMeta } from "./use-props-logic";
import { PlayerControl } from "./animation/player-control";

const getValueMeta = (type: string, choices?: string[]): PropMeta => {
  if (choices?.length) {
    return {
      type: "string",
      control: "select",
      options: choices,
      required: false,
    };
  }
  if (type === "trigger" || type === "boolean") {
    return getDefaultPropMetaForType("boolean");
  }
  return getDefaultPropMetaForType(type === "number" ? "number" : "string");
};

const toHex = (style: StyleValue) => {
  const value = toValue(style);
  if (parseColor(value)) {
    return color.serialize(color.to(value, "srgb"), { format: "hex" });
  }
};

const RiveColor = ({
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

export const RiveProperties = ({
  instanceKey,
  instanceId,
  values,
  fields,
  onChange,
}: {
  instanceKey: string;
  instanceId: string;
  values: Map<string, unknown>;
  fields: PropAndMeta[];
  onChange: (name: string, value: PropValue) => void;
}) => {
  const design = useStore($isDesignMode);
  const selector = useStore($selectedInstanceSelector);
  const options = useStore($instancePropOptions).get(selector?.join(",") ?? "");
  const properties = getRivePropertyTypes(options ?? {});
  const available = new Set(design ? properties.keys() : []);
  const saved = new Map<string, PropAndMeta>();
  const rows = new Map<string, string>();
  const computed = new Map(values);
  const legacy = values.get("number") ?? options?.number?.value;
  if (typeof legacy === "string") {
    available.delete(legacy);
  }
  for (const item of fields.toReversed()) {
    const field = getPropRowField(item.propName, rivePropertyRow);
    if (!field || !item.prop) {
      continue;
    }
    saved.set(item.propName, item);
    if (item.prop.type !== "expression") {
      computed.set(item.propName, item.prop.value);
    }
    // In Content mode only the writable binding is passed through the capability filter.
    if (!design && ["start", "end", "value"].includes(field.field)) {
      const path = values.get(field.prefix + "name");
      if (typeof path === "string" && properties.has(path)) {
        rows.set(field.prefix, path);
      }
    }
    if (design && field.field === "name" && item.prop.type === "string") {
      rows.set(field.prefix, item.prop.value);
      available.delete(item.prop.value);
    }
  }
  const remove = (names: string[]) =>
    design &&
    executeRuntimeMutation({
      id: "instances.deleteProps",
      input: { deletions: names.map((name) => ({ instanceId, name })) },
    });
  if (!available.size && !rows.size) {
    return null;
  }
  return (
    <Flex
      direction="column"
      gap="2"
      css={{ paddingInline: theme.panel.paddingInline }}
    >
      <Separator />
      <Text variant="titles">Rive properties</Text>
      {[...rows].map(([prefix, name], index) => {
        const type = properties.get(name);
        const range = type === "number" || type === "color";
        const group = computed.get(prefix + "group");
        const animated = type && Boolean(group) && group !== "none";
        const choices =
          type === "enumType"
            ? options?.["riveEnum:" + name]?.options
            : type === "artboard"
              ? options?.artboard?.options
              : undefined;
        const field = (key: string, label: string) => {
          if (!type) {
            return null;
          }
          const propName = prefix + key;
          const prop = saved.get(propName)?.prop;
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
          if (type === "color" && key !== "group" && key !== "animation") {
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
                    <RiveColor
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
          if (key === "start" && !range) {
            return (
              <PropertyLabelContext.Provider value={label}>
                <NumberControl
                  {...control}
                  meta={{
                    type: "number",
                    control: "number",
                    required: false,
                    label,
                  }}
                  renderInput={(id, readOnly) => (
                    <OffsetInput
                      id={id}
                      label={label}
                      disabled={readOnly}
                      placeholder={0}
                      value={
                        typeof computedValue === "number"
                          ? computedValue
                          : undefined
                      }
                      onChange={(value) => {
                        if (value === undefined) {
                          remove([propName]);
                        } else {
                          onChange(propName, { type: "number", value });
                        }
                      }}
                    />
                  )}
                />
              </PropertyLabelContext.Provider>
            );
          }
          return (
            <PropertyLabelContext.Provider value={label} key={key}>
              {key === "group" || key === "animation" ? (
                <PlayerControl
                  component="Rive"
                  name={key}
                  prefix={prefix}
                  instanceId={instanceId}
                  values={computed}
                />
              ) : (
                renderControl({
                  ...control,
                  meta: { ...getValueMeta(type, choices), label },
                })
              )}
            </PropertyLabelContext.Provider>
          );
        };
        return (
          <Flex key={prefix} direction="column" gap="1">
            {index > 0 && <Separator />}
            <Flex justify="between" align="center" gap="2">
              <Text truncate title={name}>
                {name}
              </Text>
              {design && (
                <Button
                  type="button"
                  color="ghost"
                  onClick={() =>
                    remove(
                      [...saved.keys()].filter(
                        (key) =>
                          getPropRowField(key, rivePropertyRow)?.prefix ===
                          prefix
                      )
                    )
                  }
                >
                  Remove
                </Button>
              )}
            </Flex>
            {design && type && field("group", "Group")}
            {design && animated && field("animation", "Animation")}
            {animated && field("start", "Start")}
            {animated && range && field("end", "End")}
            {type &&
              (!animated || (!range && type !== "trigger")) &&
              field("value", "Value")}
            {animated && type === "artboard" && field("end", "End")}
          </Flex>
        );
      })}
      {available.size > 0 && (
        <Select
          fullWidth
          placeholder="Add property"
          value=""
          options={[...available]}
          onChange={(name) =>
            onChange("rive-" + createId("nano") + "-name", {
              type: "string",
              value: name,
            })
          }
        />
      )}
    </Flex>
  );
};
