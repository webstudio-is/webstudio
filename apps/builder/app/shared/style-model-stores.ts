import { computed, type ReadableAtom } from "nanostores";
import type { HtmlTags } from "@webstudio-is/html-data";
import { propertiesData } from "@webstudio-is/css-data";
import {
  hyphenateProperty,
  isKeyframesProperty,
  type CssProperty,
  type StyleValue,
} from "@webstudio-is/css-engine";
import {
  canonicalizeModeIds,
  deriveModeAttributeName,
  getHtmlTagFromInstance,
  rootComponent,
  ROOT_INSTANCE_ID,
  type Styles,
  type StyleSourceSelections,
  type Breakpoint,
  type Instance,
  type WsComponentMeta,
} from "@webstudio-is/sdk";
import type { InstancePath } from "@webstudio-is/project-build/runtime";
import {
  $registeredComponentMetas,
  $propsIndex,
  $styleManagerModes,
  $validSelectedModeIds,
} from "~/shared/nano-states";
import {
  $props,
  $styles,
  $styleSourceSelections,
  $styleSources,
} from "~/shared/sync/data-stores";
import {
  getPresetStyleDeclKey,
  indexNestedTagStyles,
  indexStyleSourceSelectionOrder,
  type StyleObjectModel,
} from "./style-object-model";

const propertyNameCollator = new Intl.Collator();

const $presetStyles = computed($registeredComponentMetas, (metas) => {
  const presetStyles = new Map<string, StyleValue>();
  for (const [component, meta] of metas) {
    for (const [tag, styles] of Object.entries(meta.presetStyle ?? {})) {
      for (const styleDecl of styles) {
        const key = getPresetStyleDeclKey({
          component,
          tag,
          state: styleDecl.state,
          property: styleDecl.property,
        });
        presetStyles.set(key, styleDecl.value);
      }
    }
  }
  return presetStyles;
});

const $indexedStyles = computed($styles, (styles) => ({
  styles,
  nestedTagStyles: indexNestedTagStyles(styles),
}));

const $indexedSelections = computed($styleSourceSelections, (selections) => ({
  selections,
  order: indexStyleSourceSelectionOrder(selections),
}));

const $tagStyleIds = computed($styleSources, (styleSources) => {
  const ids = new Map<string, string>();
  for (const source of styleSources.values()) {
    if (source.type === "tag") {
      ids.set(source.tag, source.id);
    }
  }
  return ids;
});

export const getDefinedStyles = ({
  instancePath,
  metas,
  matchingBreakpoints: matchingBreakpointsArray,
  styleSourceSelections,
  styles,
  tagStyleIds,
  instanceTags,
}: {
  instancePath: InstancePath;
  metas: Map<string, WsComponentMeta>;
  matchingBreakpoints: Breakpoint["id"][];
  styleSourceSelections: StyleSourceSelections;
  styles: Styles;
  tagStyleIds: Map<string, string>;
  instanceTags: Map<Instance["id"], HtmlTags>;
}) => {
  type Defined = {
    property: CssProperty;
    listed?: boolean;
  };

  const inheritedStyleSources = new Set();
  const instanceStyleSources = new Set();
  const matchingBreakpoints = new Set(matchingBreakpointsArray);
  const startingInstanceSelector = instancePath[0].instanceSelector;

  const instanceStyles = new Set<Defined>();
  const inheritedStyles = new Set<Defined>();
  const presetStyles = new Set<Defined>();

  for (const { instance } of instancePath) {
    const meta = metas.get(instance.component);
    for (const preset of Object.values(meta?.presetStyle ?? {})) {
      for (const styleDecl of preset) {
        presetStyles.add({ property: styleDecl.property });
      }
    }
    const styleSources = styleSourceSelections.get(instance.id)?.values;
    if (styleSources) {
      for (const styleSourceId of styleSources) {
        if (instance.id === startingInstanceSelector[0]) {
          instanceStyleSources.add(styleSourceId);
        } else {
          inheritedStyleSources.add(styleSourceId);
        }
      }
    }
    const tag = instanceTags.get(instance.id);
    const tagStyleId = tag ? tagStyleIds.get(tag) : undefined;
    if (tagStyleId) {
      if (instance.id === startingInstanceSelector[0]) {
        instanceStyleSources.add(tagStyleId);
      } else {
        inheritedStyleSources.add(tagStyleId);
      }
    }
  }
  for (const styleDecl of styles.values()) {
    if (
      isKeyframesProperty(styleDecl.property) ||
      styleDecl.value.type === "keyframes"
    ) {
      continue;
    }
    const property = hyphenateProperty(styleDecl.property);
    if (
      matchingBreakpoints.has(styleDecl.breakpointId) &&
      instanceStyleSources.has(styleDecl.styleSourceId)
    ) {
      instanceStyles.add({
        property,
        listed: styleDecl.listed,
      });
    }
    // custom properties are always inherited
    const inherited = propertiesData[property]?.inherited ?? true;
    if (
      matchingBreakpoints.has(styleDecl.breakpointId) &&
      inheritedStyleSources.has(styleDecl.styleSourceId) &&
      inherited
    ) {
      inheritedStyles.add({
        property,
        listed: styleDecl.listed,
      });
    }
  }

  // We are sorting by alphabet within each group.
  const sortByProperty = (a: { property: string }, b: { property: string }) => {
    return propertyNameCollator.compare(a.property, b.property);
  };

  return [
    ...Array.from(instanceStyles).sort(sortByProperty),
    ...Array.from(inheritedStyles).sort(sortByProperty),
    ...Array.from(presetStyles).sort(sortByProperty),
  ];
};

// Project indexes are shared. Tags, active modes and matching states must
// come from the requested occurrence, which can differ from canvas selection.
export const createStyleObjectModel = ({
  $instancePath,
  $matchingBreakpoints,
  $matchingStates,
  $matchingStatesByInstanceId,
}: {
  $instancePath: ReadableAtom<InstancePath | undefined>;
  $matchingBreakpoints: ReadableAtom<string[]>;
  $matchingStates: ReadableAtom<Set<string>>;
  $matchingStatesByInstanceId: ReadableAtom<Map<string, Set<string>>>;
}) => {
  const $instanceTags = computed(
    [$registeredComponentMetas, $propsIndex, $props, $instancePath],
    (metas, propsIndex, props, instancePath) => {
      const instanceTags = new Map<Instance["id"], HtmlTags>();
      if (instancePath === undefined) {
        return instanceTags;
      }
      for (const { instance } of instancePath) {
        const tag = getHtmlTagFromInstance({
          instance,
          metas,
          props,
          htmlTagsByInstanceId: propsIndex.htmlTagsByInstanceId,
        });
        if (tag !== undefined) {
          instanceTags.set(instance.id, tag as HtmlTags);
        }
      }
      return instanceTags;
    }
  );

  const $instanceComponents = computed($instancePath, (instancePath) => {
    const instanceComponents = new Map<Instance["id"], Instance["component"]>([
      [ROOT_INSTANCE_ID, rootComponent],
    ]);
    if (instancePath === undefined) {
      return instanceComponents;
    }
    // store only component for selected instance and ancestors
    // to avoid iterating over all instances in the project
    for (const { instance } of instancePath) {
      instanceComponents.set(instance.id, instance.component);
    }
    return instanceComponents;
  });

  const $activeModeIdsByInstanceId = computed(
    [$instancePath, $props, $styleManagerModes, $validSelectedModeIds],
    (instancePath, props, modes, selectedModeIds) => {
      const map = new Map<Instance["id"], readonly string[]>();
      if (modes.length === 0 || instancePath === undefined) {
        return map;
      }
      const modeByAttrAndValue = new Map<string, string>();
      const attrByModeId = new Map<string, string>();
      for (const mode of modes) {
        const attr = deriveModeAttributeName(mode.name);
        if (attr !== undefined) {
          modeByAttrAndValue.set(`${attr}=${mode.value}`, mode.id);
          attrByModeId.set(mode.id, attr);
        }
      }
      const propsByInstanceId = new Map<string, Map<string, string>>();
      for (const prop of props.values()) {
        if (prop.type === "string" && prop.name.startsWith("data-")) {
          let mapForInstance = propsByInstanceId.get(prop.instanceId);
          if (mapForInstance === undefined) {
            mapForInstance = new Map();
            propsByInstanceId.set(prop.instanceId, mapForInstance);
          }
          mapForInstance.set(prop.name, prop.value);
        }
      }
      // Walk root-to-leaf so nearer section mode attributes override outer ones.
      const activeByAttr = new Map<string, string>();
      for (const modeId of selectedModeIds) {
        const attr = attrByModeId.get(modeId);
        if (attr !== undefined) {
          activeByAttr.set(attr, modeId);
        }
      }
      for (let index = instancePath.length - 1; index >= 0; index -= 1) {
        const instanceId = instancePath[index].instance.id;
        const instanceAttrs = propsByInstanceId.get(instanceId);
        if (instanceAttrs !== undefined) {
          for (const [attr, value] of instanceAttrs) {
            const matchedModeId = modeByAttrAndValue.get(`${attr}=${value}`);
            if (matchedModeId !== undefined) {
              activeByAttr.set(attr, matchedModeId);
            }
          }
        }
        map.set(
          instanceId,
          canonicalizeModeIds(Array.from(activeByAttr.values()))
        );
      }
      return map;
    }
  );

  const $styleObjectModel = computed(
    [
      $indexedStyles,
      $tagStyleIds,
      $indexedSelections,
      $presetStyles,
      $instanceTags,
      $instanceComponents,
      $matchingBreakpoints,
      $matchingStates,
      $matchingStatesByInstanceId,
      $styleManagerModes,
      $validSelectedModeIds,
      $activeModeIdsByInstanceId,
    ],
    (
      { styles, nestedTagStyles },
      tagStyleIds,
      { selections: styleSourceSelections, order: styleSourceSelectionOrder },
      presetStyles,
      instanceTags,
      instanceComponents,
      matchingBreakpoints,
      matchingStates,
      matchingStatesByInstanceId,
      modes,
      selectedModeIds,
      activeModeIdsByInstanceId
    ): StyleObjectModel => {
      return {
        styles,
        nestedTagStyles,
        tagStyleIds,
        styleSourceSelections,
        styleSourceSelectionOrder,
        presetStyles,
        instanceTags,
        instanceComponents,
        matchingBreakpoints,
        matchingStates,
        matchingStatesByInstanceId,
        modes,
        selectedModeIds,
        activeModeIdsByInstanceId,
      };
    }
  );

  return { $instanceTags, $styleObjectModel };
};
