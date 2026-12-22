import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useStore } from "@nanostores/react";
import {
  Button,
  Flex,
  FloatingPanel,
  Grid,
  InputErrorsTooltip,
  InputField,
  InteractiveListArrowFocus,
  InteractiveListItem,
  Label,
  ResettableLabel,
  ScrollAreaNative,
  SectionTitle,
  SectionTitleButton,
  SectionTitleLabel,
  SmallIconButton,
  SmallToggleButton,
  theme,
  Tooltip,
} from "@webstudio-is/design-system";
import {
  EyeClosedIcon,
  EyeOpenIcon,
  MinusIcon,
  PlusIcon,
  SearchIcon,
} from "@webstudio-is/icons";
import { validateKeyframesName } from "@webstudio-is/css-data";
import {
  getKeyframesName,
  toKeyframesProperty,
  type CssProperty,
  type KeyframesProperty,
} from "@webstudio-is/css-engine";
import { getStyleDeclKey, ROOT_INSTANCE_ID } from "@webstudio-is/sdk";
import {
  getRootLocalStyleSourceIds,
  getUniqueNameWithSuffix,
} from "@webstudio-is/project-build/runtime";
import {
  CollapsibleSectionRoot,
  useOpenState,
} from "~/builder/shared/collapsible-section";
import {
  $selectedBreakpoint,
  $selectedInstance,
  $selectedOrLastStyleSourceSelector,
  $selectedStyleSource,
} from "~/shared/nano-states";
import {
  $breakpoints,
  $project,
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
  type GlobalKeyframe,
} from "../../shared/model";
import { useReadonly } from "../../shared/readonly";
import { getDots } from "../../shared/style-section";
import { useCommitOnUnmount } from "../../shared/use-commit-on-unmount";
import {
  publishStyleUpdates,
  resetEphemeralStyles,
  setProperty,
} from "../../shared/use-style-data";
import { $isCommandPanelOpen } from "../../../command-panel/command-state";
import {
  findGlobalKeyframeUsages,
  getAllRootKeyframeNames,
  KeyframeRemovalDialog,
  partitionKeyframeRemovalReferences,
  renameGlobalKeyframeAcrossProject,
  type PendingKeyframeRemoval,
} from "./global-keyframe-operations";

export const properties = [] satisfies CssProperty[];

const label = "Keyframes";
const keyframesPageSize = 20;
const emptyStringSet: ReadonlySet<string> = new Set();

const getClampedVisibleCount = (count: number, totalCount: number): number =>
  Math.min(count, Math.max(keyframesPageSize, totalCount));

const getRevealedVisibleCount = (
  count: number,
  keyframes: readonly GlobalKeyframe[],
  targetName: string
): number => {
  const clamped = getClampedVisibleCount(count, keyframes.length);
  const targetIndex = keyframes.findIndex((item) => item.name === targetName);
  return targetIndex === -1 ? clamped : Math.max(clamped, targetIndex + 1);
};

const getNextKeyframeName = (existingNames: Iterable<string>): string => {
  const existing = new Set(existingNames);
  if (existing.has("animation") === false) {
    return "animation";
  }
  return getUniqueNameWithSuffix("animation", existing);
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

  const commitName = (rawName: string) => {
    const trimmed = rawName.trim();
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

  const {
    commitNow: commitPendingName,
    cancel: cancelPendingCommit,
    targetKey,
  } = useCommitOnUnmount(
    disabled || inputValue.trim() === name
      ? undefined
      : () => commitName(inputValue)
  );

  const [synced, setSynced] = useState({ targetKey, value: name });
  if (synced.targetKey !== targetKey || synced.value !== name) {
    setSynced({ targetKey, value: name });
    setInputValue(name);
    setError(undefined);
  }

  const commitOrNormalize = () => {
    if (inputValue.trim() === name) {
      cancelPendingCommit();
      setInputValue(name);
      setError(undefined);
      return;
    }
    commitPendingName();
  };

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
          onBlur={commitOrNormalize}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Enter") {
              commitOrNormalize();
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
      titleSuffix={
        <Tooltip content="Find usages" side="bottom">
          <Button
            type="button"
            color="ghost"
            prefix={<SearchIcon />}
            aria-label="Find usages"
            onClick={() => findGlobalKeyframeUsages(name)}
          />
        </Tooltip>
      }
      open={isOpen}
      onOpenChange={onOpenChange}
      onInteractOutside={(event) => {
        const target = event.detail.originalEvent.target;
        if (
          $isCommandPanelOpen.get() ||
          (target instanceof Element && target.closest("[cmdk-root]") !== null)
        ) {
          event.preventDefault();
        }
      }}
      content={
        <ScrollAreaNative css={{ minHeight: 0 }}>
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
        </ScrollAreaNative>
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
              aria-label={isHidden ? "Show keyframe" : "Hide keyframe"}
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
              aria-label="Delete keyframe"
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

const KeyframesSection = () => {
  const [isOpen, setIsOpen] = useOpenState(label);
  const [visibleCount, setVisibleCount] = useState(keyframesPageSize);
  const [openDefinitionName, setOpenDefinitionName] = useState<string>();
  const [pendingRemoval, setPendingRemoval] =
    useState<PendingKeyframeRemoval>();
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const nextItemKeyRef = useRef(0);
  const itemKeyByNameRef = useRef(new Map<string, number>());
  const readonly = useReadonly();
  const project = useStore($project);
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

  const getItemKey = (name: string) => {
    let key = itemKeyByNameRef.current.get(name);
    if (key === undefined) {
      nextItemKeyRef.current += 1;
      key = nextItemKeyRef.current;
      itemKeyByNameRef.current.set(name, key);
    }
    return key;
  };

  useEffect(() => {
    const activeNames = new Set(globalKeyframes.map((item) => item.name));
    for (const name of itemKeyByNameRef.current.keys()) {
      if (activeNames.has(name) === false) {
        itemKeyByNameRef.current.delete(name);
      }
    }
  }, [globalKeyframes]);

  const isRootLocalSource =
    selectedInstance?.id === ROOT_INSTANCE_ID &&
    selectedStyleSource?.type === "local";
  const effectiveReadonly = readonly || isRootLocalSource === false;

  const clampedVisibleCount = getClampedVisibleCount(
    visibleCount,
    globalKeyframes.length
  );
  const visibleKeyframes = globalKeyframes.slice(0, clampedVisibleCount);
  const hasMoreKeyframes = globalKeyframes.length > clampedVisibleCount;
  const isOpenDefinitionVisible =
    openDefinitionName === undefined ||
    visibleKeyframes.some((item) => item.name === openDefinitionName);

  useEffect(() => {
    setVisibleCount(keyframesPageSize);
  }, [
    project?.id,
    selectedInstance?.id,
    selectedBreakpoint?.id,
    selectedStyleSource?.id,
  ]);

  useEffect(() => {
    setPendingRemoval(undefined);
  }, [
    project?.id,
    selectedInstance?.id,
    selectedBreakpoint?.id,
    selectedStyleSource?.id,
  ]);

  useEffect(() => {
    if ($keyframesFocusRequest.get() === undefined) {
      setOpenDefinitionName(undefined);
    }
  }, [project?.id, selectedInstance?.id]);

  useEffect(() => {
    setVisibleCount((count) =>
      getClampedVisibleCount(count, globalKeyframes.length)
    );
  }, [globalKeyframes.length]);

  useEffect(() => {
    if (isOpenDefinitionVisible === false) {
      setOpenDefinitionName((current) =>
        current === openDefinitionName ? undefined : current
      );
    }
  }, [isOpenDefinitionVisible, openDefinitionName]);

  useEffect(() => {
    if (
      focusRequest === undefined ||
      selectedInstance?.id !== ROOT_INSTANCE_ID
    ) {
      return;
    }
    setIsOpen(true);
    const focusName = focusRequest.name;
    if (
      focusName !== undefined &&
      globalKeyframes.some((item) => item.name === focusName)
    ) {
      setVisibleCount((count) =>
        getRevealedVisibleCount(count, globalKeyframes, focusName)
      );
      setOpenDefinitionName(focusName);
    } else {
      setOpenDefinitionName(undefined);
      addButtonRef.current?.scrollIntoView?.({ block: "nearest" });
      addButtonRef.current?.focus();
    }
    $keyframesFocusRequest.set(undefined);
  }, [focusRequest, globalKeyframes, selectedInstance?.id, setIsOpen]);

  const rootLocalStyleSourceIds = useMemo(
    () =>
      new Set(
        getRootLocalStyleSourceIds({ styleSources, styleSourceSelections })
      ),
    [styleSources, styleSourceSelections]
  );
  const hasOpenDefinition = openDefinitionName !== undefined;
  const allRootKeyframeNames = useMemo(
    () =>
      hasOpenDefinition
        ? getAllRootKeyframeNames(styles, rootLocalStyleSourceIds, breakpoints)
        : emptyStringSet,
    [hasOpenDefinition, styles, rootLocalStyleSourceIds, breakpoints]
  );

  const localKeyframeNames = useMemo(() => {
    if (
      isOpen === false ||
      isRootLocalSource === false ||
      selectedBreakpoint === undefined ||
      styleSourceSelector === undefined
    ) {
      return emptyStringSet;
    }
    const names = new Set<string>();
    for (const definition of globalKeyframes) {
      const key = getStyleDeclKey({
        styleSourceId: styleSourceSelector.styleSourceId,
        breakpointId: selectedBreakpoint.id,
        state: undefined,
        property: definition.property,
      });
      if (styles.has(key)) {
        names.add(definition.name);
      }
    }
    return names;
  }, [
    isOpen,
    isRootLocalSource,
    selectedBreakpoint,
    styleSourceSelector,
    globalKeyframes,
    styles,
  ]);

  const {
    sectionDecls,
    dots,
    styleValueSourceColor,
    hasResettableDeclarations,
  } = useMemo(() => {
    const decls = globalKeyframes.map((definition) => definition.declaration);
    return {
      sectionDecls: decls,
      dots: getDots(decls),
      styleValueSourceColor: getPriorityStyleValueSource(decls),
      hasResettableDeclarations: decls.some(
        ({ source }) => source.name === "local" || source.name === "overwritten"
      ),
    };
  }, [globalKeyframes]);

  const handleAdd = () => {
    if (effectiveReadonly) {
      return;
    }
    setIsOpen(true);
    const nextName = getNextKeyframeName(
      getAllRootKeyframeNames(
        $styles.get(),
        rootLocalStyleSourceIds,
        $breakpoints.get()
      )
    );
    setProperty(toKeyframesProperty(nextName))(defaultKeyframesValue, {
      stateless: true,
    });
    const nextKeyframes = $globalKeyframes.get();
    setVisibleCount((count) =>
      getRevealedVisibleCount(count, nextKeyframes, nextName)
    );
  };

  const handleReset = () => {
    if (
      effectiveReadonly ||
      selectedBreakpoint === undefined ||
      styleSourceSelector === undefined
    ) {
      return;
    }
    const currentStyles = $styles.get();
    const ownedProperties = globalKeyframes
      .filter((definition) =>
        currentStyles.has(
          getStyleDeclKey({
            styleSourceId: styleSourceSelector.styleSourceId,
            breakpointId: selectedBreakpoint.id,
            state: undefined,
            property: definition.property,
          })
        )
      )
      .map((definition) => definition.property);
    if (ownedProperties.length === 0) {
      return;
    }
    const { references } = partitionKeyframeRemovalReferences({
      properties: ownedProperties,
      styles,
      styleSources,
      rootLocalStyleSourceIds,
      breakpoints,
      styleSourceId: styleSourceSelector.styleSourceId,
      selectedBreakpointId: selectedBreakpoint.id,
    });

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
      const existingKey = itemKeyByNameRef.current.get(oldName);
      if (existingKey !== undefined) {
        itemKeyByNameRef.current.delete(oldName);
        itemKeyByNameRef.current.set(newName, existingKey);
      }
      const nextKeyframes = $globalKeyframes.get();
      setVisibleCount((count) =>
        getRevealedVisibleCount(count, nextKeyframes, newName)
      );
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
    const { referencedProperties, references } =
      partitionKeyframeRemovalReferences({
        properties: [definition.property],
        styles,
        styleSources,
        rootLocalStyleSourceIds,
        breakpoints,
        styleSourceId: styleSourceSelector.styleSourceId,
        selectedBreakpointId: selectedBreakpoint.id,
      });
    if (referencedProperties.length > 0) {
      setPendingRemoval({
        action: "delete",
        properties: referencedProperties,
        references,
      });
      return;
    }
    removeKeyframes([definition.property]);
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
                aria-label="Add keyframe"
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
          <>
            <InteractiveListArrowFocus>
              <Flex direction="column">
                {visibleKeyframes.map((definition, index) => (
                  <GlobalKeyframeItem
                    key={getItemKey(definition.name)}
                    definition={definition}
                    index={index}
                    existingGlobalNames={allRootKeyframeNames}
                    isLocal={localKeyframeNames.has(definition.name)}
                    isOpen={openDefinitionName === definition.name}
                    readonly={effectiveReadonly}
                    onOpenChange={(open) => {
                      setOpenDefinitionName((current) =>
                        open
                          ? definition.name
                          : current === definition.name
                            ? undefined
                            : current
                      );
                    }}
                    onRename={handleRename}
                    onDelete={handleDelete}
                  />
                ))}
              </Flex>
            </InteractiveListArrowFocus>
            {hasMoreKeyframes && (
              <Flex
                justify="center"
                css={{ paddingInline: theme.panel.paddingInline }}
              >
                <Button
                  color="ghost"
                  type="button"
                  onClick={() =>
                    setVisibleCount((count) =>
                      Math.min(
                        globalKeyframes.length,
                        getClampedVisibleCount(count, globalKeyframes.length) +
                          keyframesPageSize
                      )
                    )
                  }
                >
                  Show more
                </Button>
              </Flex>
            )}
          </>
        )}
      </CollapsibleSectionRoot>

      <KeyframeRemovalDialog
        pendingRemoval={pendingRemoval}
        onCancel={() => setPendingRemoval(undefined)}
        onConfirm={confirmRemoval}
      />
    </>
  );
};

export const Section = () => {
  const selectedInstance = useStore($selectedInstance);
  // show global Keyframes section only on Global Root
  if (selectedInstance?.id !== ROOT_INSTANCE_ID) {
    return null;
  }
  return <KeyframesSection />;
};
