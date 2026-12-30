import {
  getShaderEffect,
  normalizeShaderName,
  parseShader,
} from "@webstudio-is/sdk-components-react/shader-options";
import { getObjectPropOwner, getPropRowField } from "@webstudio-is/sdk/runtime";
import { getAncestorReferenceMeta } from "@webstudio-is/sdk-components-registry/metas";
import { getShaderNumberProps } from "./shader-number-props";
import { ObjectControl } from "./object-control";
import { ParameterRows, initializeParameter } from "./parameter-rows";
import { useMemo, useState } from "react";
import { parseError } from "~/shared/error/error-parse";
import { atom, computed } from "nanostores";
import { useStore } from "@nanostores/react";
import { matchSorter } from "match-sorter";
import {
  createId,
  getRootLocalStyleSourceIds,
  type AnimationAction,
  type Instance,
  type Prop,
  blockComponent,
  contentBlockSourceProp,
  toAssetReferenceRuntimeData,
  descendantComponent,
  rootComponent,
} from "@webstudio-is/sdk";
import {
  theme,
  Combobox,
  Separator,
  Flex,
  Box,
  Grid,
  toast,
} from "@webstudio-is/design-system";
import {
  isAttributeNameSafe,
  reactPropsToStandardAttributes,
  showAttribute,
  standardAttributesToReactProps,
} from "@webstudio-is/react-sdk";
import {
  $propValuesByInstanceSelector,
  $propsIndex,
  $isDesignMode,
  $isContentMode,
  $selectedBreakpoint,
} from "~/shared/nano-states";
import {
  $assetFolders,
  $assets,
  $breakpoints,
  $instances,
  $props,
  $styleSourceSelections,
  $styleSources,
  $styles,
} from "~/shared/sync/data-stores";
import { CollapsibleSectionWithAddButton } from "~/builder/shared/collapsible-section";
import {
  $selectedInstance,
  $selectedInstanceKey,
  $selectedInstanceSelector,
  getInstanceKey,
} from "~/shared/nano-states";
import { renderControl } from "../controls/combined";
import { FormActionControl } from "../controls/form-action";
import {
  setPropPreview,
  usePropsLogic,
  type PropAndMeta,
} from "./use-props-logic";
import { isReducedMotionMediaCondition } from "@webstudio-is/css-engine";
import {
  AnimationSection,
  createAnimationBreakpointState,
} from "./animation/animation-section";
import {
  $selectedInstanceInitialPropNames,
  $selectedInstancePropsMetas,
} from "../shared";
import { executeRuntimeMutation } from "~/shared/instance-utils/data";
import { ContentBlockSourceSection } from "../controls/content-block-source-section";
import {
  $externalContentRoots,
  findExternalContentRootEntryBySelector,
} from "~/shared/external-content-mutations";
import { updateExternalContentFrontmatter } from "~/shared/external-content-roots";
import {
  getSelectedContentBlockDocumentBindingPath,
  getSelectedContentBlockExpressionMode,
  getFrontmatterWriteTarget,
} from "~/shared/content-block-document";
import {
  type AnimationRename,
  createMdxAssetReferenceValues,
  findProp,
  getApplicableBreakpointIds,
  getRootKeyframeNames,
} from "@webstudio-is/project-build/runtime";
import { resolveAssetValueReferences } from "@webstudio-is/content-engine";
import type { PropValue } from "../shared";

type Item = {
  name: string;
  label?: string;
  description?: string;
};

const itemToString = (item: Item | null) => item?.label || item?.name || "";

const matchOrSuggestToCreate = (
  search: string,
  items: Array<Item>,
  itemToString: (item: Item) => string
): Array<Item> => {
  if (search.trim() === "") {
    return items;
  }
  const matched = matchSorter(items, search, {
    keys: [itemToString],
  });
  if (
    itemToString(matched[0]).toLocaleLowerCase() !==
    search.toLocaleLowerCase().trim()
  ) {
    matched.unshift({
      name: search.trim(),
      label: `Create attribute: "${search.trim()}"`,
    });
  }
  return matched;
};

const shouldShowPropertiesSection = ({
  isDesignMode,
  isContentMode,
  hasProperties,
}: {
  isDesignMode: boolean;
  isContentMode: boolean;
  hasProperties: boolean;
}) => {
  return isDesignMode || (isContentMode && hasProperties);
};

const shouldRenderPropsSectionContainer = ({
  component,
  propsMetasSize,
  hasVisibleProps,
  isContentMode,
  isDesignMode,
}: {
  component: Instance["component"];
  propsMetasSize: number;
  hasVisibleProps: boolean;
  isContentMode: boolean;
  isDesignMode: boolean;
}) => {
  if (component === rootComponent) {
    return false;
  }
  if (component === blockComponent) {
    return isDesignMode || (isContentMode && hasVisibleProps);
  }
  return propsMetasSize > 0 || (isContentMode && hasVisibleProps);
};

const findExpressionPropByStandardName = ({
  props,
  instanceId,
  propName,
}: {
  props: readonly Prop[];
  instanceId: Instance["id"];
  propName: Prop["name"];
}) => {
  const findExpression = (name: string) => {
    const prop = findProp(props, instanceId, name);
    return prop?.type === "expression" ? prop : undefined;
  };
  const reactPropName = standardAttributesToReactProps[propName];
  return (
    findExpression(propName) ??
    (reactPropName === undefined ? undefined : findExpression(reactPropName))
  );
};

const shouldWriteBoundValue = (
  isContentMode: boolean,
  update: PropValue
): update is Exclude<PropValue, { type: "expression" }> =>
  isContentMode && update.type !== "expression";

const getStandaloneInitialProps = ({
  component,
  addedProps,
  initialProps,
}: {
  component: Instance["component"];
  addedProps: PropAndMeta[];
  initialProps: PropAndMeta[];
}) => {
  const hasVisibleFormActionControl =
    component === "ResourceForm" &&
    [...addedProps, ...initialProps].some(
      (item) => item.meta.control === "form-action"
    );
  if (component === "Rive") {
    const legacy = ["timeline", "number", "value", "startValue", "endValue"];
    if (
      !initialProps.some((item) => legacy.includes(item.propName) && item.prop)
    ) {
      return initialProps.filter((item) => !legacy.includes(item.propName));
    }
  }
  return initialProps.filter(
    (item) =>
      item.propName !== "successRedirect" || !hasVisibleFormActionControl
  );
};

const isLegacyPlayerProp = (component: string, name: string) => {
  if (
    ["Video", "Lottie", "Rive", "Shader"].includes(component) &&
    ["group", "animation", "timeline"].includes(name)
  ) {
    return true;
  }
  return (
    (component === "Rive" &&
      ["number", "value", "startValue", "endValue"].includes(name)) ||
    (component === "Shader" &&
      ["parameter", "startValue", "endValue"].includes(name))
  );
};

const renderProperty = (
  {
    propsLogic: logic,
    propValues,
    propValuesByInstanceSelector,
    component,
    instanceId,
    selectedInstanceKey,
  }: PropsSectionProps,
  item: PropAndMeta
) => {
  const { prop, propName, meta } = item;
  if (isLegacyPlayerProp(component, propName)) {
    return;
  }
  if (component === blockComponent && propName === contentBlockSourceProp) {
    return (
      <Box key={propName} css={{ paddingInline: theme.panel.paddingInline }}>
        <ContentBlockSourceSection
          blockInstanceId={instanceId}
          renderScope={selectedInstanceKey}
        />
      </Box>
    );
  }
  const targetInstanceId = item.instanceId ?? instanceId;
  const targetPropValues =
    item.instanceSelector === undefined
      ? propValues
      : (propValuesByInstanceSelector.get(
          getInstanceKey(item.instanceSelector)
        ) ?? propValues);

  const shader =
    component === "Shader" ? targetPropValues.get("shader") : undefined;
  const effect = getShaderEffect(shader);
  if (
    (component === "Shader" && propName === "src" && shader !== "File") ||
    (propName === "code" && (effect || shader === "File")) ||
    (component === "Shader" && propName === "parameters")
  ) {
    return;
  }

  if (component === "ResourceForm" && meta.control === "form-action") {
    const redirect = logic.initialProps.find(
      (item) => item.propName === "successRedirect"
    );
    return (
      <FormActionControl
        key={propName}
        instanceId={targetInstanceId}
        meta={meta}
        prop={prop}
        propName={propName}
        computedValue={targetPropValues.get(propName) ?? meta.defaultValue}
        onChange={(value) => logic.handleChange({ prop, propName }, value)}
        successRedirect={
          redirect?.meta.control === "url"
            ? {
                instanceId: targetInstanceId,
                meta: redirect.meta,
                prop: redirect.prop,
                propName: redirect.propName,
                computedValue:
                  targetPropValues.get(redirect.propName) ??
                  redirect.meta.defaultValue,
                onChange: (value) =>
                  logic.handleChangeByPropName(redirect.propName, value),
              }
            : undefined
        }
      />
    );
  }

  if (meta.control === "object") {
    const parameters =
      component === "Shader" && propName === "parameterOverrides"
        ? logic.initialProps.find((item) => item.propName === "parameters")
        : undefined;
    const sourceBinding =
      !effect && !prop && parameters?.prop?.type === "expression"
        ? parameters.prop
        : undefined;
    return (
      <ObjectControl
        key={propName}
        resetProp={
          !effect &&
          parameters?.prop?.type === "string" &&
          !parseShader({ parameters: parameters.prop.value })
            ? parameters.prop.name
            : undefined
        }
        getNumberProps={
          propName === "parameterOverrides" &&
          effect &&
          typeof shader === "string"
            ? (name) => getShaderNumberProps(shader, name)
            : undefined
        }
        renderProperties={
          parameters
            ? (context, node, render) => (
                <ParameterRows
                  context={context}
                  node={node}
                  render={render}
                  maxColors={effect?.maxColorCount}
                />
              )
            : undefined
        }
        initialUpdates={
          parameters && !effect
            ? (context, name, meta) =>
                initializeParameter(context, name, meta, parameters.prop)
            : undefined
        }
        resetBinding={
          sourceBinding
            ? (value) =>
                logic.handleChangeByPropName("parameters", {
                  type: "string",
                  value:
                    typeof value === "string"
                      ? value
                      : JSON.stringify(value ?? {}),
                })
            : undefined
        }
        missingMessage={
          (component === "Rive" || component === "Lottie") && meta.rowFields
            ? (path, options) => {
                const legacyNumber = targetPropValues.get("number");
                const name = path.join("/");
                if (
                  component === "Rive" &&
                  propName === "modelProperties" &&
                  typeof legacyNumber === "string" &&
                  options.number?.options.includes(legacyNumber) &&
                  (legacyNumber === name || legacyNumber.startsWith(name + "/"))
                ) {
                  return;
                }
                return "This property is not available in the selected file.";
              }
            : undefined
        }
        instanceKey={selectedInstanceKey}
        instanceId={targetInstanceId}
        namespace={propName}
        canEditRow={logic.canEditRow}
        createRowPrefix={logic.createRowPrefix}
        meta={meta}
        values={targetPropValues}
        fields={item.fields ?? []}
        prop={prop ?? sourceBinding}
        onChange={logic.handleChangeByPropName}
      />
    );
  }

  const shaderSelect = component === "Shader" && propName === "shader";
  const control = renderControl({
    key: shaderSelect ? `${selectedInstanceKey}:${propName}` : propName,
    separatorAfter: shaderSelect ? "File" : undefined,
    normalizeOption: shaderSelect ? normalizeShaderName : undefined,
    instanceId: targetInstanceId,
    numberProps:
      propName === "progress" &&
      (component === "Video" || component === "Lottie")
        ? { min: 0, max: 1, step: "any", increment: 0.01 }
        : undefined,
    getOptionLabel:
      propName === "playState" &&
      (component === "Video" || component === "Lottie")
        ? (value) =>
            value === "running"
              ? "Running"
              : value === "paused"
                ? "Paused"
                : value
        : undefined,
    meta,
    prop,
    computedProps: targetPropValues,
    computedValue:
      targetPropValues.get(propName) ??
      // support legacy html props with react names
      targetPropValues.get(standardAttributesToReactProps[propName]) ??
      (propName === "speed" ? effect?.speed : undefined) ??
      meta.defaultValue,
    propName,
    onPreview: shaderSelect
      ? (value) =>
          setPropPreview(
            selectedInstanceKey,
            propName,
            value === undefined
              ? undefined
              : {
                  id: propName,
                  instanceId: targetInstanceId,
                  name: propName,
                  type: "string",
                  value,
                }
          )
      : undefined,
    onChange: (propValue) => {
      logic.handleChange({ prop, propName }, propValue);
    },
  });
  return control === undefined ? undefined : (
    <Box key={propName} css={{ paddingInline: theme.panel.paddingInline }}>
      {control}
    </Box>
  );
};

const forbiddenProperties = new Set(["style"]);

const $availableProps = computed(
  [
    $selectedInstance,
    $props,
    $selectedInstancePropsMetas,
    $selectedInstanceInitialPropNames,
  ],
  (instance, props, propsMetas, initialPropNames) => {
    const availableProps = new Map<Item["name"], Item>();
    for (const [name, { label, description }] of propsMetas) {
      if (
        name === showAttribute ||
        (instance && isLegacyPlayerProp(instance.component, name))
      ) {
        continue;
      }
      availableProps.set(name, { name, label, description });
    }
    if (instance === undefined) {
      return [];
    }
    // remove initial props
    for (const name of initialPropNames) {
      availableProps.delete(name);
    }
    const objects = [...propsMetas].filter(
      ([, meta]) => meta.control === "object"
    );
    // remove defined props
    for (const prop of props.values()) {
      if (prop.instanceId === instance.id) {
        const owner = propsMetas.has(prop.name)
          ? undefined
          : getObjectPropOwner(prop.name, objects);
        if (owner) {
          availableProps.delete(owner);
        }
        availableProps.delete(prop.name);
        availableProps.delete(reactPropsToStandardAttributes[prop.name]);
      }
    }
    return Array.from(availableProps.values());
  }
);

const AddPropertyOrAttribute = ({
  onPropSelected,
}: {
  onPropSelected: (propName: string) => void;
}) => {
  const [value, setValue] = useState("");
  const [isValid, setIsValid] = useState(true);
  return (
    <Flex
      css={{ height: theme.spacing[13] }}
      direction="column"
      justify="center"
    >
      <Combobox<Item>
        autoFocus
        color={isValid ? undefined : "error"}
        placeholder="Select or create"
        // lazily load available props to not bloat component renders
        getItems={() => $availableProps.get()}
        itemToString={itemToString}
        onItemSelect={(item) => {
          if (
            forbiddenProperties.has(item.name) ||
            isAttributeNameSafe(item.name) === false
          ) {
            setIsValid(false);
            return;
          }
          setIsValid(true);
          onPropSelected(item.name);
        }}
        match={matchOrSuggestToCreate}
        value={{ name: "", label: value }}
        onChange={(value) => {
          setValue(value ?? "");
        }}
        getDescription={(item) => {
          return (
            <Box css={{ width: theme.spacing[28] }}>
              {item?.description ?? "No description available"}
            </Box>
          );
        }}
      />
    </Flex>
  );
};

type PropsSectionProps = {
  propsLogic: ReturnType<typeof usePropsLogic>;
  propValues: Map<string, unknown>;
  propValuesByInstanceSelector: Map<string, Map<string, unknown>>;
  component: Instance["component"];
  instanceId: string;
  selectedInstanceKey: string;
};

type ConnectedAnimationSectionProps = {
  animationAction: PropAndMeta;
  selectedBreakpointId: string;
  onChange: ((value: undefined, isEphemeral: true) => void) &
    ((
      value: AnimationAction,
      isEphemeral: boolean,
      rename?: AnimationRename
    ) => void);
};

const $rootKeyframeStyleData = computed(
  [$styles, $styleSources, $styleSourceSelections],
  (styles, styleSources, styleSourceSelections) => ({
    styles,
    rootLocalStyleSourceIds: new Set(
      getRootLocalStyleSourceIds({ styleSources, styleSourceSelections })
    ),
  })
);
const $emptyRootKeyframeStyleData = atom<
  ReturnType<typeof $rootKeyframeStyleData.get> | undefined
>(undefined);

const ConnectedAnimationSection = (props: ConnectedAnimationSectionProps) => {
  const breakpoints = useStore($breakpoints);
  const isSelectedReducedMotion = isReducedMotionMediaCondition(
    breakpoints.get(props.selectedBreakpointId)?.condition
  );
  const rootKeyframeStyleData = useStore(
    isSelectedReducedMotion
      ? $rootKeyframeStyleData
      : $emptyRootKeyframeStyleData
  );

  const breakpointState = useMemo(() => {
    const reducedMotionKeyframeNames =
      rootKeyframeStyleData === undefined
        ? undefined
        : getRootKeyframeNames(
            rootKeyframeStyleData.styles,
            rootKeyframeStyleData.rootLocalStyleSourceIds,
            new Set(
              getApplicableBreakpointIds(
                breakpoints,
                props.selectedBreakpointId
              ).filter((breakpointId) =>
                isReducedMotionMediaCondition(
                  breakpoints.get(breakpointId)?.condition
                )
              )
            ),
            { includeHidden: false }
          );

    return createAnimationBreakpointState({
      breakpoints,
      selectedBreakpointId: props.selectedBreakpointId,
      reducedMotionKeyframeNames,
    });
  }, [breakpoints, props.selectedBreakpointId, rootKeyframeStyleData]);

  return <AnimationSection {...props} {...breakpointState} />;
};

// A UI componet with minimum logic that can be demoed in Storybook etc.
export const PropsSection = (props: PropsSectionProps) => {
  const { propsLogic: logic } = props;
  const [addingProp, setAddingProp] = useState(false);
  const isDesignMode = useStore($isDesignMode);
  const isContentMode = useStore($isContentMode);
  const selectedBreakpoint = useStore($selectedBreakpoint);

  const addedProps = logic.addedProps;
  const initialProps = logic.initialProps;
  const hasProperties = addedProps.length > 0 || initialProps.length > 0;
  const hasItems = hasProperties || (isDesignMode && addingProp);

  const animationAction = logic.initialProps.find(
    (prop) => prop.meta.type === "animationAction"
  );

  const hasAnimation = animationAction !== undefined;

  const showPropertiesSection = shouldShowPropertiesSection({
    isDesignMode,
    isContentMode,
    hasProperties,
  });

  return hasAnimation && selectedBreakpoint?.id !== undefined ? (
    <>
      <ConnectedAnimationSection
        animationAction={animationAction}
        selectedBreakpointId={selectedBreakpoint.id}
        onChange={(value, isEphemeral, rename?: AnimationRename) => {
          const name = animationAction.propName;
          setPropPreview(
            props.selectedInstanceKey,
            name,
            isEphemeral && value !== undefined
              ? {
                  id: createId("nano"),
                  instanceId: props.instanceId,
                  name,
                  type: "animationAction",
                  value,
                }
              : undefined
          );

          if (isEphemeral || value === undefined) {
            return;
          }

          isEphemeral satisfies false;

          try {
            logic.handleChangeByPropName(animationAction.propName, {
              type: "animationAction",
              value,
              ...(rename && { rename }),
            });
          } catch (error) {
            toast.error(parseError(error).message);
          }
        }}
      />
    </>
  ) : (
    <>
      <Grid
        css={{
          paddingBottom: theme.panel.paddingBlock,
        }}
      >
        {logic.systemProps.map((item) => renderProperty(props, item))}
      </Grid>

      <Separator />
      {showPropertiesSection && (
        <CollapsibleSectionWithAddButton
          label="Properties & attributes"
          fullWidth
          onAdd={isDesignMode ? () => setAddingProp(true) : undefined}
          hasItems={hasItems}
        >
          <Flex gap="1" direction="column">
            {isDesignMode && addingProp && (
              <Box css={{ paddingInline: theme.panel.paddingInline }}>
                <AddPropertyOrAttribute
                  onPropSelected={(propName) => {
                    setAddingProp(false);
                    logic.handleAdd(propName);
                  }}
                />
              </Box>
            )}
            {addedProps.map((item) => renderProperty(props, item))}
            {getStandaloneInitialProps({
              component: props.component,
              addedProps,
              initialProps,
            }).map((item) => renderProperty(props, item))}
          </Flex>
        </CollapsibleSectionWithAddButton>
      )}
    </>
  );
};

export const __testing__ = {
  shouldShowPropertiesSection,
  shouldRenderPropsSectionContainer,
  findExpressionPropByStandardName,
  shouldWriteBoundValue,
  getStandaloneInitialProps,
};

const $propValues = computed(
  [$propValuesByInstanceSelector, $selectedInstanceKey],
  (propValuesByInstanceSelector, instanceKey) =>
    propValuesByInstanceSelector.get(instanceKey ?? "")
);

export const PropsSectionContainer = ({
  selectedInstance: instance,
  selectedInstanceKey,
}: {
  selectedInstance: Instance;
  selectedInstanceKey: string;
}) => {
  const { propsByInstanceId } = useStore($propsIndex);
  const propValues = useStore($propValues);
  const propValuesByInstanceSelector = useStore($propValuesByInstanceSelector);
  const selectedInstanceSelector = useStore($selectedInstanceSelector);
  const externalContentRoots = useStore($externalContentRoots);
  const assets = useStore($assets);
  const assetFolders = useStore($assetFolders);

  const logic = usePropsLogic({
    instance,
    props: propsByInstanceId.get(instance.id) ?? [],

    updateProp: (update) => {
      const originalProp = findExpressionPropByStandardName({
        props: propsByInstanceId.get(instance.id) ?? [],
        instanceId: instance.id,
        propName: update.name,
      });
      const externalEntry =
        selectedInstanceSelector === undefined
          ? undefined
          : findExternalContentRootEntryBySelector(
              externalContentRoots,
              selectedInstanceSelector
            );
      const candidateRoot = externalEntry?.[1];
      const persistedUpdate =
        update.type === "expression"
          ? {
              ...update,
              mode:
                selectedInstanceSelector === undefined
                  ? "read"
                  : getSelectedContentBlockExpressionMode({
                      expression: update.value,
                      instanceSelector: selectedInstanceSelector,
                      instances: $instances.get(),
                      props: $props.get(),
                      sourceBlockInstanceId:
                        candidateRoot?.sourceBlockInstanceId,
                      renderedBlockInstanceId: candidateRoot?.blockInstanceId,
                    }),
            }
          : update;
      if (
        originalProp?.type === "expression" &&
        shouldWriteBoundValue($isContentMode.get(), persistedUpdate)
      ) {
        const path =
          selectedInstanceSelector === undefined
            ? undefined
            : getSelectedContentBlockDocumentBindingPath({
                binding: originalProp,
                instanceSelector: selectedInstanceSelector,
                instances: $instances.get(),
                props: $props.get(),
                sourceBlockInstanceId: candidateRoot?.sourceBlockInstanceId,
                renderedBlockInstanceId: candidateRoot?.blockInstanceId,
              });
        if (path !== undefined && externalEntry === undefined) {
          toast.error("The MDX content source is not ready for editing.");
          return;
        }
        if (path === undefined || externalEntry === undefined) {
          executeRuntimeMutation({
            id: "instances.updateProps",
            input: { updates: [persistedUpdate] },
          });
          return;
        }
        const [rootKey, externalRoot] = externalEntry;
        let targetPath: readonly string[] = path;
        let nextValue: unknown = update.value;
        let nextResolvedValue: unknown = update.value;
        if (update.type === "asset" && externalRoot.identity !== undefined) {
          const sourceAsset = assets.get(externalRoot.identity.assetId);
          const targetAsset = assets.get(update.value);
          const reference =
            sourceAsset === undefined || targetAsset === undefined
              ? undefined
              : createMdxAssetReferenceValues({
                  source: sourceAsset,
                  assets: assets.values(),
                  assetFolders,
                }).get(targetAsset.id);
          if (reference !== undefined && targetAsset !== undefined) {
            targetPath =
              path.length > 1 && path.at(-1) === "src"
                ? path.slice(0, -1)
                : path;
            nextValue = { $ref: reference };
            nextResolvedValue = resolveAssetValueReferences({
              value: nextValue,
              references: [
                {
                  path: [],
                  assetId: targetAsset.id,
                  structured: true,
                },
              ],
              runtimeAssets: {
                [targetAsset.id]: toAssetReferenceRuntimeData(
                  targetAsset,
                  window.location.origin
                ),
              },
            });
          }
        }
        if (externalRoot.document === undefined) {
          toast.error("The MDX content source is not ready for editing.");
          return;
        }
        if (
          getFrontmatterWriteTarget({
            assetId: externalRoot.assetId ?? "",
            sources: externalRoot.frontmatterSources,
            value: externalRoot.document.frontmatter.properties,
            path: targetPath,
          }) === undefined
        ) {
          toast.error("Open the referenced file to edit this value.");
          return;
        }
        if (update.type === "asset" && typeof nextValue !== "object") {
          toast.error(
            "The selected Asset cannot be referenced from this file."
          );
          return;
        }
        void updateExternalContentFrontmatter({
          rootKey,
          path: targetPath,
          value: nextValue,
          resolvedValue: nextResolvedValue,
        }).catch((error) => {
          toast.error(parseError(error).message);
        });
        return;
      }
      const owner = getObjectPropOwner(
        update.name,
        $selectedInstancePropsMetas.get()
      );
      const row = owner ? getPropRowField(update.name, owner) : undefined;
      const replacesGroup =
        row?.field === "value"
          ? row.prefix + "group"
          : (["Video", "Lottie"].includes(instance.component) &&
                ["progress", "playState"].includes(update.name)) ||
              (instance.component === "Rive" && update.name === "autoplay") ||
              (instance.component === "Shader" &&
                ["speed", "frame"].includes(update.name))
            ? "group"
            : undefined;
      const group =
        replacesGroup &&
        findProp(
          propsByInstanceId.get(instance.id) ?? [],
          instance.id,
          replacesGroup
        );
      const disconnect =
        group &&
        replacesGroup &&
        (group.type !== "string" || group.value !== "none") &&
        getAncestorReferenceMeta(instance.component, replacesGroup);
      executeRuntimeMutation({
        id: "instances.updateProps",
        input: {
          updates: [
            ...(disconnect
              ? [
                  {
                    instanceId: instance.id,
                    name: replacesGroup,
                    type: "string" as const,
                    value: "none",
                  },
                ]
              : []),
            persistedUpdate,
          ],
        },
      });
    },
  });

  const propsMetas = useStore($selectedInstancePropsMetas);
  const isContentMode = useStore($isContentMode);
  const isDesignMode = useStore($isDesignMode);
  const hasVisibleProps =
    logic.systemProps.length > 0 ||
    logic.initialProps.length > 0 ||
    logic.addedProps.length > 0;
  if (
    shouldRenderPropsSectionContainer({
      component: instance.component,
      propsMetasSize: propsMetas.size,
      hasVisibleProps,
      isContentMode,
      isDesignMode,
    }) === false
  ) {
    return;
  }

  return (
    <fieldset
      style={{ display: "contents" }}
      disabled={instance.component === descendantComponent}
    >
      <PropsSection
        propsLogic={logic}
        propValues={propValues ?? new Map()}
        propValuesByInstanceSelector={propValuesByInstanceSelector}
        component={instance.component}
        instanceId={instance.id}
        selectedInstanceKey={selectedInstanceKey}
      />
    </fieldset>
  );
};
