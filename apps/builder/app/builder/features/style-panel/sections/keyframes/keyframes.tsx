import { useEffect, useId, useRef, useState } from "react";
import { useStore } from "@nanostores/react";
import {
  Button,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  DialogTitle,
  Flex,
  FloatingPanel,
  Grid,
  InputErrorsTooltip,
  InputField,
  InteractiveListArrowFocus,
  InteractiveListItem,
  Label,
  PanelContent,
  ResettableLabel,
  ScrollArea,
  SectionTitle,
  SectionTitleButton,
  SectionTitleLabel,
  SmallIconButton,
  SmallToggleButton,
  Text,
  theme,
  toast,
} from "@webstudio-is/design-system";
import {
  EyeClosedIcon,
  EyeOpenIcon,
  MinusIcon,
  PlusIcon,
} from "@webstudio-is/icons";
import {
  collectAnimationNamesInStyleValue,
  getAnimationRewritableProperty,
  renameAnimationNamesInStyleValue,
  validateKeyframesName,
} from "@webstudio-is/css-data";
import {
  getKeyframesName,
  isKeyframesProperty,
  isStatelessKeyframesState,
  toKeyframesProperty,
  type CssProperty,
  type KeyframesProperty,
  type StyleValue,
} from "@webstudio-is/css-engine";
import {
  getHtmlTagFromInstance,
  getStyleDeclKey,
  ROOT_INSTANCE_ID,
  type Breakpoint,
  type Instance,
  type StyleDecl,
  type StyleSource,
} from "@webstudio-is/sdk";
import {
  getUniqueNameWithSuffix,
  isStyleSourceLocked,
} from "@webstudio-is/project-build/runtime";
import {
  CollapsibleSectionRoot,
  useOpenState,
} from "~/builder/shared/collapsible-section";
import { $ephemeralStyles } from "~/canvas/stores";
import {
  executeRuntimeMutationSequence,
  type RuntimeMutationOperation,
} from "~/shared/instance-utils/data";
import {
  $propsIndex,
  $registeredComponentMetas,
  $selectedBreakpoint,
  $selectedInstance,
  $selectedOrLastStyleSourceSelector,
  $selectedStyleSource,
} from "~/shared/nano-states";
import {
  $breakpoints,
  $instances,
  $props,
  $styleSourceSelections,
  $styleSources,
  $styles,
} from "~/shared/sync/data-stores";
import { Keyframes } from "../../shared/keyframes/animation-keyframes";
import {
  getPriorityStyleValueSource,
  PropertyInfo,
} from "../../property-label";
import {
  $availableUnitVariables,
  $availableVariables,
  $cssVarsMap,
  $globalKeyframes,
  $keyframesFocusRequest,
  defaultKeyframesValue,
  doesBreakpointApplyTo,
  getRootLocalStyleSourceIds,
  type GlobalKeyframe,
} from "../../shared/model";
import { useReadonly } from "../../shared/readonly";
import { getDots } from "../../shared/style-section";
import {
  InstanceList,
  showInstance,
} from "../../../command-panel/shared/instance-list";
import {
  $commandContent,
  closeCommandPanel,
  openCommandPanel,
} from "../../../command-panel/command-state";
import { useCommitOnUnmount } from "../../shared/use-commit-on-unmount";
import {
  publishStyleUpdates,
  resetEphemeralStyles,
  setProperty,
} from "../../shared/use-style-data";

export const properties = [] satisfies CssProperty[];

const label = "Keyframes";

const getNextKeyframeName = (existingNames: Iterable<string>): string => {
  const existing = new Set(existingNames);
  if (existing.has("animation") === false) {
    return "animation";
  }
  return getUniqueNameWithSuffix("animation", existing);
};

type KeyframeReferences = {
  name: string;
  count: number;
  instanceIds: Set<Instance["id"]>;
};

const getKeyframeReferences = (
  styles: ReadonlyMap<string, StyleDecl>,
  styleSources: ReadonlyMap<string, StyleSource>,
  breakpoints: ReadonlyMap<string, Breakpoint>,
  name: string,
  instanceIdsByStyleSourceId: ReadonlyMap<string, ReadonlySet<Instance["id"]>>
): KeyframeReferences => {
  let count = 0;
  const instanceIds = new Set<Instance["id"]>();
  for (const styleDecl of styles.values()) {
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
    for (const instanceId of instanceIdsByStyleSourceId.get(
      styleDecl.styleSourceId
    ) ?? []) {
      instanceIds.add(instanceId);
    }
  }
  return { name, count, instanceIds };
};

type PendingKeyframeRemoval = {
  action: "delete" | "reset";
  properties: KeyframesProperty[];
  references: KeyframeReferences[];
};

const showKeyframeUsages = (
  instanceIds: Set<Instance["id"]>,
  onSelect: () => void
) => {
  $commandContent.set(
    <InstanceList
      instanceIds={instanceIds}
      onSelect={(instanceId) => {
        showInstance(instanceId, "style");
        closeCommandPanel();
        onSelect();
      }}
    />
  );
  openCommandPanel();
};

const renameGlobalKeyframeAcrossProject = (
  oldName: string,
  newName: string
): boolean => {
  const breakpoints = $breakpoints.get();
  const styles = $styles.get();
  const styleSources = $styleSources.get();
  const styleSourceSelections = $styleSourceSelections.get();
  const instances = $instances.get();
  const rootLocalStyleSourceIds = new Set(
    getRootLocalStyleSourceIds(styleSourceSelections, styleSources)
  );
  const oldProperty = toKeyframesProperty(oldName);
  const newProperty = toKeyframesProperty(newName);

  const rootDeclarationsToRename: StyleDecl[] = [];

  for (const styleDecl of styles.values()) {
    if (
      rootLocalStyleSourceIds.has(styleDecl.styleSourceId) &&
      breakpoints.has(styleDecl.breakpointId) &&
      styleDecl.property === oldProperty &&
      styleDecl.value.type === "keyframes" &&
      isStatelessKeyframesState(styleDecl.state)
    ) {
      const styleSource = styleSources.get(styleDecl.styleSourceId);
      if (styleSource !== undefined && isStyleSourceLocked(styleSource)) {
        toast.error(
          "Cannot rename keyframes defined in a locked style source."
        );
        return false;
      }
      rootDeclarationsToRename.push(styleDecl);
    }
  }

  if (rootDeclarationsToRename.length === 0) {
    return false;
  }

  const renameMap = new Map([[oldName, newName]]);
  const referenceUpdates: Array<{
    styleDecl: StyleDecl;
    nextValue: StyleValue;
  }> = [];

  for (const styleDecl of styles.values()) {
    if (
      breakpoints.has(styleDecl.breakpointId) === false ||
      getAnimationRewritableProperty(styleDecl.property) === undefined
    ) {
      continue;
    }
    const nextValue = renameAnimationNamesInStyleValue(
      styleDecl.property,
      styleDecl.value,
      renameMap
    );
    if (nextValue === styleDecl.value) {
      continue;
    }
    const styleSource = styleSources.get(styleDecl.styleSourceId);
    if (styleSource !== undefined && isStyleSourceLocked(styleSource)) {
      toast.error(
        "Cannot rename keyframes referenced by a locked style source."
      );
      return false;
    }
    referenceUpdates.push({ styleDecl, nextValue });
  }

  const instanceIdByStyleSourceId = new Map<string, string>();
  for (const selection of styleSourceSelections.values()) {
    if (
      selection.instanceId !== ROOT_INSTANCE_ID &&
      instances.has(selection.instanceId) === false
    ) {
      continue;
    }
    for (const styleSourceId of selection.values) {
      if (instanceIdByStyleSourceId.has(styleSourceId) === false) {
        instanceIdByStyleSourceId.set(styleSourceId, selection.instanceId);
      }
    }
  }

  const selectedDeletions: Array<{
    instanceId: string;
    styleSourceId: string;
    breakpoint: string;
    state?: string;
    property: string;
  }> = rootDeclarationsToRename.map((styleDecl) => ({
    instanceId: ROOT_INSTANCE_ID,
    styleSourceId: styleDecl.styleSourceId,
    breakpoint: styleDecl.breakpointId,
    property: oldProperty,
  }));

  const selectedUpdates: Array<{
    instanceId: string;
    styleSourceId: string;
    breakpoint: string;
    state?: string;
    property: string;
    value: StyleValue;
    listed?: boolean;
  }> = rootDeclarationsToRename.map((styleDecl) => ({
    instanceId: ROOT_INSTANCE_ID,
    styleSourceId: styleDecl.styleSourceId,
    breakpoint: styleDecl.breakpointId,
    property: newProperty,
    value: styleDecl.value,
  }));

  const unattachedTokenUpdates = new Map<
    string,
    Array<{
      breakpoint: string;
      state?: string;
      property: string;
      value: StyleValue;
    }>
  >();
  const unattachedTokenDeletions = new Map<
    string,
    Array<{
      breakpoint: string;
      state?: string;
      property: string;
    }>
  >();

  for (const { styleDecl, nextValue } of referenceUpdates) {
    const styleSource = styleSources.get(styleDecl.styleSourceId);
    const state = isStatelessKeyframesState(styleDecl.state)
      ? undefined
      : styleDecl.state;
    const isAnimationShorthand =
      getAnimationRewritableProperty(styleDecl.property) === "animation";
    const instanceId =
      styleSource?.type === "tag"
        ? ROOT_INSTANCE_ID
        : instanceIdByStyleSourceId.get(styleDecl.styleSourceId);
    if (instanceId !== undefined) {
      selectedUpdates.push({
        instanceId,
        styleSourceId: styleDecl.styleSourceId,
        breakpoint: styleDecl.breakpointId,
        ...(state !== undefined ? { state } : {}),
        property: styleDecl.property,
        value: nextValue,
        ...(styleDecl.listed !== undefined ? { listed: styleDecl.listed } : {}),
      });
      if (isAnimationShorthand) {
        selectedDeletions.push({
          instanceId,
          styleSourceId: styleDecl.styleSourceId,
          breakpoint: styleDecl.breakpointId,
          ...(state !== undefined ? { state } : {}),
          property: styleDecl.property,
        });
      }
      continue;
    }
    if (styleSource?.type === "token") {
      let tokenUpdates = unattachedTokenUpdates.get(styleDecl.styleSourceId);
      if (tokenUpdates === undefined) {
        tokenUpdates = [];
        unattachedTokenUpdates.set(styleDecl.styleSourceId, tokenUpdates);
      }
      tokenUpdates.push({
        breakpoint: styleDecl.breakpointId,
        ...(state !== undefined ? { state } : {}),
        property: styleDecl.property,
        value: nextValue,
      });
      if (isAnimationShorthand) {
        let tokenDeletions = unattachedTokenDeletions.get(
          styleDecl.styleSourceId
        );
        if (tokenDeletions === undefined) {
          tokenDeletions = [];
          unattachedTokenDeletions.set(styleDecl.styleSourceId, tokenDeletions);
        }
        tokenDeletions.push({
          breakpoint: styleDecl.breakpointId,
          ...(state !== undefined ? { state } : {}),
          property: styleDecl.property,
        });
      }
    }
  }

  $ephemeralStyles.set([]);
  // Run deletions before updates inside the atomic sequence so shorthands that
  // stay unexpanded (e.g. due to var()) are rewritten rather than deleted after
  // update, while expanded shorthands leave no stale `animation` declaration.
  const operations: RuntimeMutationOperation[] = [
    ...(selectedDeletions.length > 0
      ? [
          {
            id: "styles.deleteSelectedDeclarations" as const,
            input: { deletions: selectedDeletions },
          },
        ]
      : []),
    ...Array.from(
      unattachedTokenDeletions,
      ([designTokenId, deletions]): RuntimeMutationOperation => ({
        id: "designTokens.deleteStyles",
        input: { designTokenId, deletions },
      })
    ),
    {
      id: "styles.updateSelectedDeclarations",
      input: { updates: selectedUpdates },
    },
    ...Array.from(
      unattachedTokenUpdates,
      ([designTokenId, updates]): RuntimeMutationOperation => ({
        id: "designTokens.updateStyles",
        input: { designTokenId, updates },
      })
    ),
  ];

  executeRuntimeMutationSequence(operations);
  return true;
};

const getGlobalKeyframeNameError = (
  name: string,
  existingGlobalNames: ReadonlySet<string>
): string | undefined => {
  const validation = validateKeyframesName(name);
  if (validation.success === false) {
    return validation.error;
  }
  if (existingGlobalNames.has(name)) {
    return "A global keyframe with this name already exists.";
  }
  return undefined;
};

const KeyframeNameInput = ({
  name,
  existingGlobalNames,
  disabled,
  onRename,
}: {
  name: string;
  existingGlobalNames: ReadonlySet<string>;
  disabled: boolean;
  onRename: (nextName: string) => boolean;
}) => {
  const inputId = useId();
  const [inputValue, setInputValue] = useState(name);
  const [error, setError] = useState<string>();

  useEffect(() => {
    setInputValue(name);
    setError(undefined);
  }, [name]);

  const commitName = (rawName: string) => {
    const trimmed = rawName.trim();
    if (trimmed === name) {
      setInputValue(name);
      setError(undefined);
      return;
    }
    const validationError = getGlobalKeyframeNameError(
      trimmed,
      existingGlobalNames
    );
    if (validationError !== undefined) {
      setError(validationError);
      return;
    }
    setError(undefined);
    const renamed = onRename(trimmed);
    setInputValue(renamed ? trimmed : name);
  };

  const { cancel: cancelPendingCommit } = useCommitOnUnmount(
    disabled || inputValue.trim() === name
      ? undefined
      : () => commitName(inputValue)
  );

  return (
    <Grid
      gap={1}
      align="center"
      css={{
        gridTemplateColumns: `1fr ${theme.spacing[22]}`,
        paddingInline: theme.panel.paddingInline,
      }}
    >
      <Label htmlFor={inputId}>Name</Label>
      <InputErrorsTooltip errors={error ? [error] : undefined}>
        <InputField
          id={inputId}
          disabled={disabled}
          value={inputValue}
          color={error ? "error" : undefined}
          onChange={(event) => {
            setInputValue(event.target.value);
            setError(undefined);
          }}
          onBlur={() => {
            cancelPendingCommit();
            commitName(inputValue);
          }}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Enter") {
              cancelPendingCommit();
              commitName(inputValue);
            }
            if (event.key === "Escape") {
              cancelPendingCommit();
              setInputValue(name);
              setError(undefined);
            }
          }}
        />
      </InputErrorsTooltip>
    </Grid>
  );
};

const GlobalKeyframeItem = ({
  definition,
  index,
  existingGlobalNames,
  isLocal,
  isOpen,
  readonly,
  onOpenChange,
  onRename,
  onDelete,
}: {
  definition: GlobalKeyframe;
  index: number;
  existingGlobalNames: ReadonlySet<string>;
  isLocal: boolean;
  isOpen: boolean;
  readonly: boolean;
  onOpenChange: (open: boolean) => void;
  onRename: (oldName: string, newName: string) => boolean;
  onDelete: (definition: GlobalKeyframe) => void;
}) => {
  const { name, property, value } = definition;
  const isHidden = value.hidden === true;

  return (
    <FloatingPanel
      title={name}
      open={isOpen}
      onOpenChange={onOpenChange}
      content={
        <ScrollArea>
          <Grid gap={2} css={{ paddingBlock: theme.panel.paddingBlock }}>
            <KeyframeNameInput
              name={name}
              existingGlobalNames={existingGlobalNames}
              disabled={readonly}
              onRename={(nextName) => onRename(name, nextName)}
            />
            <Keyframes
              value={value.value}
              disabled={readonly}
              getCssVars={() => $cssVarsMap.get()}
              getAvailableVariables={() => $availableVariables.get()}
              getAvailableUnitVariables={() => $availableUnitVariables.get()}
              onChange={(nextKeyframes, isEphemeral) => {
                if (nextKeyframes === undefined && isEphemeral) {
                  resetEphemeralStyles();
                  return;
                }
                if (nextKeyframes !== undefined) {
                  setProperty(property)(
                    { ...value, value: nextKeyframes },
                    { isEphemeral, stateless: true }
                  );
                }
              }}
            />
          </Grid>
        </ScrollArea>
      }
    >
      <InteractiveListItem
        id={name}
        index={index}
        hidden={isHidden}
        label={<Label truncate>{name}</Label>}
        buttons={
          <>
            <SmallToggleButton
              variant="normal"
              pressed={isHidden}
              disabled={readonly || isLocal === false}
              tabIndex={-1}
              icon={isHidden ? <EyeClosedIcon /> : <EyeOpenIcon />}
              onPressedChange={() => {
                setProperty(property)(
                  {
                    ...value,
                    hidden: !isHidden,
                  },
                  { stateless: true }
                );
              }}
            />
            <SmallIconButton
              variant="destructive"
              disabled={readonly || isLocal === false}
              tabIndex={-1}
              icon={<MinusIcon />}
              onClick={() => {
                onDelete(definition);
              }}
            />
          </>
        }
      />
    </FloatingPanel>
  );
};

const getInstanceIdsByStyleSourceId = (): Map<string, Set<Instance["id"]>> => {
  const instances = $instances.get();
  const props = $props.get();
  const propsIndex = $propsIndex.get();
  const metas = $registeredComponentMetas.get();
  const styleSourceSelections = $styleSourceSelections.get();
  const styleSources = $styleSources.get();
  const instanceIdsByStyleSourceId = new Map<string, Set<Instance["id"]>>();
  const addStyleSourceInstance = (
    styleSourceId: string,
    instanceId: Instance["id"]
  ) => {
    const instanceIds =
      instanceIdsByStyleSourceId.get(styleSourceId) ?? new Set();
    instanceIds.add(instanceId);
    instanceIdsByStyleSourceId.set(styleSourceId, instanceIds);
  };
  for (const selection of styleSourceSelections.values()) {
    if (instances.has(selection.instanceId) === false) {
      continue;
    }
    for (const styleSourceId of selection.values) {
      addStyleSourceInstance(styleSourceId, selection.instanceId);
    }
  }
  const tagStyleIdByTag = new Map<string, string>();
  for (const styleSource of styleSources.values()) {
    if (styleSource.type === "tag") {
      tagStyleIdByTag.set(styleSource.tag, styleSource.id);
    }
  }
  if (tagStyleIdByTag.size > 0) {
    for (const instance of instances.values()) {
      const tag = getHtmlTagFromInstance({
        instance,
        metas,
        props,
        htmlTagsByInstanceId: propsIndex.htmlTagsByInstanceId,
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

export const Section = () => {
  const [isOpen, setIsOpen] = useOpenState(label);
  const [openDefinitionName, setOpenDefinitionName] = useState<string>();
  const [pendingRemoval, setPendingRemoval] =
    useState<PendingKeyframeRemoval>();
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const readonly = useReadonly();
  const selectedInstance = useStore($selectedInstance);
  const selectedBreakpoint = useStore($selectedBreakpoint);
  const selectedStyleSource = useStore($selectedStyleSource);
  const styleSourceSelector = useStore($selectedOrLastStyleSourceSelector);
  const breakpoints = useStore($breakpoints);
  const styleSourceSelections = useStore($styleSourceSelections);
  const styleSources = useStore($styleSources);
  const styles = useStore($styles);
  const globalKeyframes = useStore($globalKeyframes);
  const focusRequest = useStore($keyframesFocusRequest);

  const isRootLocalSource =
    selectedInstance?.id === ROOT_INSTANCE_ID &&
    selectedStyleSource?.type === "local";
  const effectiveReadonly = readonly || isRootLocalSource === false;

  useEffect(() => {
    setPendingRemoval(undefined);
    if ($keyframesFocusRequest.get() === undefined) {
      setOpenDefinitionName(undefined);
    }
  }, [selectedInstance?.id]);

  useEffect(() => {
    if (
      focusRequest === undefined ||
      selectedInstance?.id !== ROOT_INSTANCE_ID
    ) {
      return;
    }
    setIsOpen(true);
    if (
      focusRequest.name !== undefined &&
      globalKeyframes.some((item) => item.name === focusRequest.name)
    ) {
      setOpenDefinitionName(focusRequest.name);
    } else {
      setOpenDefinitionName(undefined);
      addButtonRef.current?.scrollIntoView?.({ block: "nearest" });
      addButtonRef.current?.focus();
    }
    $keyframesFocusRequest.set(undefined);
  }, [focusRequest, globalKeyframes, selectedInstance?.id, setIsOpen]);

  const rootLocalStyleSourceIds = new Set(
    getRootLocalStyleSourceIds(styleSourceSelections, styleSources)
  );
  const allRootKeyframeNames = new Set<string>();
  for (const styleDecl of styles.values()) {
    if (
      rootLocalStyleSourceIds.has(styleDecl.styleSourceId) &&
      breakpoints.has(styleDecl.breakpointId) &&
      isKeyframesProperty(styleDecl.property) &&
      styleDecl.value.type === "keyframes" &&
      isStatelessKeyframesState(styleDecl.state)
    ) {
      allRootKeyframeNames.add(getKeyframesName(styleDecl.property));
    }
  }

  const localKeyframeNames = new Set<string>();
  if (
    isRootLocalSource &&
    selectedBreakpoint !== undefined &&
    styleSourceSelector !== undefined
  ) {
    for (const definition of globalKeyframes) {
      const key = getStyleDeclKey({
        styleSourceId: styleSourceSelector.styleSourceId,
        breakpointId: selectedBreakpoint.id,
        state: undefined,
        property: definition.property,
      });
      if (styles.has(key)) {
        localKeyframeNames.add(definition.name);
      }
    }
  }

  const sectionDecls = globalKeyframes.map(
    (definition) => definition.declaration
  );
  const dots = getDots(sectionDecls);
  const styleValueSourceColor = getPriorityStyleValueSource(sectionDecls);
  const hasResettableDeclarations = sectionDecls.some(
    ({ source }) => source.name === "local" || source.name === "overwritten"
  );

  const handleAdd = () => {
    if (effectiveReadonly) {
      return;
    }
    setIsOpen(true);
    const nextName = getNextKeyframeName(allRootKeyframeNames);
    setProperty(toKeyframesProperty(nextName))(defaultKeyframesValue, {
      stateless: true,
    });
  };

  const handleReset = () => {
    if (effectiveReadonly) {
      return;
    }
    const ownedProperties = globalKeyframes
      .filter((definition) => localKeyframeNames.has(definition.name))
      .map((definition) => definition.property);
    if (ownedProperties.length === 0) {
      return;
    }
    const instanceIdsByStyleSourceId = getInstanceIdsByStyleSourceId();
    const references = globalKeyframes
      .filter((definition) => ownedProperties.includes(definition.property))
      .filter((definition) => {
        const key = getStyleDeclKey({
          styleSourceId: styleSourceSelector!.styleSourceId,
          breakpointId: selectedBreakpoint!.id,
          state: undefined,
          property: definition.property,
        });
        return (
          hasOtherApplicableRootDefinition(definition.property, key) === false
        );
      })
      .map((definition) =>
        getKeyframeReferences(
          styles,
          styleSources,
          breakpoints,
          definition.name,
          instanceIdsByStyleSourceId
        )
      )
      .filter((reference) => reference.count > 0);

    if (references.length > 0) {
      setPendingRemoval({
        action: "reset",
        properties: ownedProperties,
        references,
      });
      return;
    }
    removeKeyframes(ownedProperties);
  };

  const handleRename = (oldName: string, newName: string): boolean => {
    if (effectiveReadonly) {
      return false;
    }
    const renamed = renameGlobalKeyframeAcrossProject(oldName, newName);
    if (renamed) {
      setOpenDefinitionName((current) =>
        current === oldName ? newName : current
      );
    }
    return renamed;
  };

  const handleDelete = (definition: GlobalKeyframe) => {
    if (
      effectiveReadonly ||
      selectedBreakpoint === undefined ||
      styleSourceSelector === undefined
    ) {
      return;
    }
    const deletedKey = getStyleDeclKey({
      styleSourceId: styleSourceSelector.styleSourceId,
      breakpointId: selectedBreakpoint.id,
      state: undefined,
      property: definition.property,
    });
    const references = getKeyframeReferences(
      styles,
      styleSources,
      breakpoints,
      definition.name,
      getInstanceIdsByStyleSourceId()
    );
    if (
      hasOtherApplicableRootDefinition(definition.property, deletedKey) ===
        false &&
      references.count > 0
    ) {
      setPendingRemoval({
        action: "delete",
        properties: [definition.property],
        references: [references],
      });
      return;
    }
    removeKeyframes([definition.property]);
  };

  const hasOtherApplicableRootDefinition = (
    property: KeyframesProperty,
    excludedKey: string
  ) => {
    for (const [key, styleDecl] of styles) {
      if (
        key !== excludedKey &&
        rootLocalStyleSourceIds.has(styleDecl.styleSourceId) &&
        styleDecl.property === property &&
        styleDecl.value.type === "keyframes" &&
        styleDecl.value.hidden !== true &&
        isStatelessKeyframesState(styleDecl.state) &&
        doesBreakpointApplyTo(
          styleDecl.breakpointId,
          selectedBreakpoint!.id,
          breakpoints
        )
      ) {
        return true;
      }
    }
    return false;
  };

  const removeKeyframes = (properties: KeyframesProperty[]) => {
    if (
      properties.some(
        (property) => getKeyframesName(property) === openDefinitionName
      )
    ) {
      setOpenDefinitionName(undefined);
    }
    publishStyleUpdates(
      properties.map((property) => ({
        operation: "delete",
        property,
        stateless: true,
      }))
    );
  };

  const confirmRemoval = () => {
    if (pendingRemoval === undefined) {
      return;
    }
    removeKeyframes(pendingRemoval.properties);
    setPendingRemoval(undefined);
  };

  return (
    <>
      <CollapsibleSectionRoot
        fullWidth
        label={label}
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        trigger={
          <SectionTitle
            inactive={dots.length === 0}
            collapsible={dots.length !== 0}
            dots={dots}
            suffix={
              <SectionTitleButton
                ref={addButtonRef}
                disabled={effectiveReadonly}
                prefix={<PlusIcon />}
                onClick={handleAdd}
              />
            }
          >
            <ResettableLabel
              asChild
              color={styleValueSourceColor}
              onReset={hasResettableDeclarations ? handleReset : undefined}
              resetDisabled={effectiveReadonly}
              content={
                sectionDecls.length > 0 ? (
                  <PropertyInfo
                    title={label}
                    property={sectionDecls[0].property}
                    description={undefined}
                    styles={sectionDecls}
                  />
                ) : undefined
              }
            >
              <SectionTitleLabel>{label}</SectionTitleLabel>
            </ResettableLabel>
          </SectionTitle>
        }
      >
        {globalKeyframes.length > 0 && (
          <InteractiveListArrowFocus>
            <Flex direction="column">
              {globalKeyframes.map((definition, index) => (
                <GlobalKeyframeItem
                  key={definition.name}
                  definition={definition}
                  index={index}
                  existingGlobalNames={allRootKeyframeNames}
                  isLocal={localKeyframeNames.has(definition.name)}
                  isOpen={openDefinitionName === definition.name}
                  readonly={effectiveReadonly}
                  onOpenChange={(open) => {
                    setOpenDefinitionName(open ? definition.name : undefined);
                  }}
                  onRename={handleRename}
                  onDelete={handleDelete}
                />
              ))}
            </Flex>
          </InteractiveListArrowFocus>
        )}
      </CollapsibleSectionRoot>

      <Dialog
        open={pendingRemoval !== undefined}
        onOpenChange={(open) => {
          if (open === false) {
            setPendingRemoval(undefined);
          }
        }}
      >
        <DialogContent
          onKeyDown={(event) => {
            event.stopPropagation();
          }}
        >
          <DialogTitle>
            {pendingRemoval?.action === "reset"
              ? "Reset keyframes?"
              : "Delete confirmation"}
          </DialogTitle>
          <PanelContent as={Flex} gap="3" direction="column">
            {pendingRemoval?.action === "reset" ? (
              <>
                <Flex direction="column" gap="2">
                  {pendingRemoval.references.map((reference) => (
                    <Flex
                      key={reference.name}
                      align="center"
                      justify="between"
                      gap="2"
                    >
                      <Text>
                        {reference.name} is referenced by {reference.count}{" "}
                        animation {reference.count === 1 ? "style" : "styles"}.
                      </Text>
                      <Button
                        color="ghost"
                        disabled={reference.instanceIds.size === 0}
                        onClick={() =>
                          showKeyframeUsages(reference.instanceIds, () =>
                            setPendingRemoval(undefined)
                          )
                        }
                      >
                        Find usages
                      </Button>
                    </Flex>
                  ))}
                </Flex>
                <Text>
                  Resetting these keyframes will stop the listed animations from
                  playing.
                </Text>
              </>
            ) : pendingRemoval?.action === "delete" ? (
              <>
                <Text>
                  "{pendingRemoval.references[0]?.name}" is referenced by{" "}
                  {pendingRemoval.references[0]?.count} animation{" "}
                  {pendingRemoval.references[0]?.count === 1
                    ? "style"
                    : "styles"}
                  . Deleting it will stop those animations from playing.
                </Text>
                <Button
                  color="ghost"
                  disabled={
                    pendingRemoval.references[0]?.instanceIds.size === 0
                  }
                  onClick={() =>
                    showKeyframeUsages(
                      pendingRemoval.references[0]?.instanceIds ?? new Set(),
                      () => setPendingRemoval(undefined)
                    )
                  }
                >
                  Find usages
                </Button>
              </>
            ) : null}
          </PanelContent>
          <DialogActions>
            <Button autoFocus color="destructive" onClick={confirmRemoval}>
              {pendingRemoval?.action === "reset" ? "Reset" : "Delete"}
            </Button>
            <DialogClose>
              <Button color="ghost">Cancel</Button>
            </DialogClose>
          </DialogActions>
        </DialogContent>
      </Dialog>
    </>
  );
};
