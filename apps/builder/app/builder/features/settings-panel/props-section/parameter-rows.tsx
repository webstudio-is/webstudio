import type { ReactNode } from "react";
import { sentenceCase } from "change-case";
import type { Prop, PropMeta } from "@webstudio-is/sdk";
import {
  getPropRowField,
  type ObjectPropNode,
} from "@webstudio-is/sdk/runtime";
import type { PropValueInput } from "@webstudio-is/project-build/runtime";
import { parseShaderParameters } from "@webstudio-is/sdk-components-react/shader-options";
import {
  ColorThumb,
  Flex,
  FloatingPanel,
  InteractiveListArrowFocus,
  InteractiveListItem,
  Label,
  SectionTitleButton,
  SmallIconButton,
  Text,
  theme,
  useSortable,
} from "@webstudio-is/design-system";
import { MinusIcon, PlusIcon } from "@webstudio-is/icons";
import { executeRuntimeMutationSequence } from "~/shared/instance-utils/data";
import type { ObjectContext } from "./object-control";

// Only an edited, reflected input needs a declaration in published projects.
// This also lets a group or binding be the first change to an input.
export const initializeParameter = (
  context: ObjectContext,
  name: string,
  meta: PropMeta,
  source?: Prop,
  wasReflected = false
): PropValueInput[] => {
  if (!wasReflected && !context.options?.parameters?.options.includes(name)) {
    return [];
  }
  const base = parseShaderParameters(source?.value ?? "{}");
  if (!base || Object.hasOwn(base, name)) {
    return [];
  }
  return [
    {
      instanceId: context.instanceId,
      name: "parameters",
      type: "string",
      value: JSON.stringify({ ...base, [name]: meta.defaultValue }),
    },
  ];
};

type Rows = {
  context: ObjectContext;
  node: ObjectPropNode;
  render: (name: string, label: string) => ReactNode;
  maxColors?: number;
};
export const stopFields = (
  { saved, namespace, instanceId }: ObjectContext,
  prefix: string
) =>
  [...saved.keys()]
    .filter((name) => getPropRowField(name, namespace)?.prefix === prefix)
    .map((name) => ({ instanceId, name }));
const humanize = (name: string) =>
  sentenceCase(name.startsWith("u_") ? name.slice(2) : name) || name;

export const parameterGroups = (properties: Record<string, PropMeta>) => {
  const palettes = new Map<string, string[]>();
  const entries = new Set<string>();
  for (const [name, meta] of Object.entries(properties)) {
    // Only the SDK's indexed CSS color controls are palette slots.
    const index = meta.control === "color" ? name.indexOf("[") : -1;
    const key = index === -1 ? name : name.slice(0, index);
    entries.add(key);
    if (index !== -1) {
      const slots = palettes.get(key) ?? [];
      slots.push(name);
      palettes.set(key, slots);
    }
  }
  return { entries, palettes };
};

export const ParameterRows = ({ context, node, render, maxColors }: Rows) => {
  const { entries, palettes } = parameterGroups(
    context.options?.[context.namespace]?.properties ?? {}
  );
  return [...entries].map((name) => {
    const slots = palettes.get(name);
    if (!slots) {
      return render(name, humanize(name));
    }
    return (
      <Palette
        key={name}
        name={name}
        slots={slots}
        context={context}
        node={node}
        render={render}
        maxColors={name === "u_colors" ? maxColors : undefined}
      />
    );
  });
};

const Palette = ({
  context,
  node,
  render,
  maxColors,
  name,
  slots,
}: Rows & { name: string; slots: string[] }) => {
  const { namespace, instanceId, saved, computed } = context;
  const properties = context.options![namespace].properties!;
  const label = humanize(name);
  const items = slots.map((key, index) => ({ id: key, index }));
  const prefix = node.children.get(name)?.prefix;
  const editable = Boolean(
    maxColors && (!prefix || saved.get(prefix + "value")?.type !== "expression")
  );
  const defaults = slots.map((key) => String(properties[key].defaultValue));
  // Move paths instead of copying computed values so bindings and timelines travel with a stop.
  const change = (indices: number[]) => {
    if (!editable || !indices.length || indices.length > maxColors!) {
      return;
    }
    const row = prefix ?? context.createRowPrefix(namespace);
    if (!row) {
      return;
    }
    const updates: PropValueInput[] = [];
    const deletions: { instanceId: string; name: string }[] = [];
    if (!prefix) {
      updates.push({
        instanceId,
        name: row + "path",
        type: "string[]",
        value: [name],
      });
    }
    updates.push({
      instanceId,
      name: row + "value",
      type: "string[]",
      value: indices.map((i) => defaults[i] ?? defaults.at(-1)!),
    });
    slots.forEach((key, i) => {
      const current = node.children.get(key)?.prefix;
      if (!current) {
        return;
      }
      const next = indices.indexOf(i);
      if (next === -1) {
        deletions.push(...stopFields(context, current));
      } else if (next !== i) {
        updates.push({
          instanceId,
          name: current + "path",
          type: "string[]",
          value: [name + "[" + next + "]"],
        });
      }
    });
    executeRuntimeMutationSequence([
      ...(deletions.length
        ? [{ id: "instances.deleteProps" as const, input: { deletions } }]
        : []),
      { id: "instances.updateProps", input: { updates } },
    ]);
  };
  const order = items.map((item) => item.index);
  const { dragItemId, placementIndicator, sortableRefCallback } = useSortable({
    items: editable ? items : [],
    onSort: (next, previous) => {
      order.splice(next, 0, ...order.splice(previous, 1));
      change(order);
    },
  });
  return (
    <Flex direction="column" gap="1">
      <Flex align="center" justify="between">
        <Text>{label}</Text>
        {editable && (
          <SectionTitleButton
            aria-label="Add"
            prefix={<PlusIcon />}
            disabled={slots.length >= maxColors!}
            onClick={() => change([...order, -1])}
          />
        )}
      </Flex>
      <InteractiveListArrowFocus dragItemId={dragItemId}>
        <Flex direction="column" ref={sortableRefCallback}>
          {slots.map((key, index) => {
            const field = node.children.get(key)?.prefix;
            const value = String(
              (field && computed.get(field + "value")) ?? defaults[index]
            );
            const title = label + " " + (index + 1);
            return (
              <FloatingPanel
                placement="bottom-within"
                key={key}
                title={title}
                content={
                  <Flex
                    direction="column"
                    css={{ padding: theme.panel.paddingInline }}
                  >
                    {render(key, title)}
                  </Flex>
                }
              >
                <InteractiveListItem
                  id={key}
                  draggable={editable}
                  index={index}
                  active={dragItemId === key}
                  label={<Label truncate>{value}</Label>}
                  thumbnail={<ColorThumb color={value} />}
                  buttons={
                    editable ? (
                      <SmallIconButton
                        aria-label="Remove"
                        variant="destructive"
                        icon={<MinusIcon />}
                        disabled={slots.length === 1}
                        onClick={() => change(order.filter((i) => i !== index))}
                      />
                    ) : undefined
                  }
                />
              </FloatingPanel>
            );
          })}
          {placementIndicator}
        </Flex>
      </InteractiveListArrowFocus>
    </Flex>
  );
};
