import { useEffect, useRef, useState, type ReactNode } from "react";
import { useStore } from "@nanostores/react";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
  SectionTitle,
  SectionTitleButton,
  SectionTitleLabel,
  theme,
} from "@webstudio-is/design-system";
import { EllipsesIcon } from "@webstudio-is/icons";
import {
  getKeyframesName,
  hyphenateProperty,
  isKeyframesProperty,
  isValidKeyframesName,
  toValue,
  type CssProperty,
  type CssStyleMap,
  type KeyframesProperty,
  type KeyframesValue,
  type StyleValue,
} from "@webstudio-is/css-engine";
import { camelCaseProperty } from "@webstudio-is/css-data";
import { getStyleDeclKey, ROOT_INSTANCE_ID } from "@webstudio-is/sdk";
import { isStyleSourceLocked } from "@webstudio-is/project-build/runtime";
import {
  CollapsibleSectionRoot,
  useOpenState,
} from "~/builder/shared/collapsible-section";
import { $ephemeralStyles } from "~/canvas/stores";
import {
  createBatchUpdate,
  publishStyleUpdates,
  resetEphemeralStyles,
} from "../../shared/use-style-data";
import {
  getRootLocalStyleSourceIds,
  useComputedStyles,
} from "../../shared/model";
import { getDots } from "../../shared/style-section";
import {
  $rootKeyframeDeclarations,
  $visibleAdvancedGlobalKeyframes,
  $visibleAdvancedStyleDeclarations,
} from "./stores";
import {
  $styleBlockEditorOpenFor,
  getStyleBlockSelectionKey,
  openStyleBlockEditor,
} from "./style-block-editor-state";
import {
  $selectedBreakpoint,
  $selectedInstance,
  $selectedInstanceKey,
  $selectedOrLastStyleSourceSelector,
  $selectedStyleSource,
} from "~/shared/nano-states";
import {
  $breakpoints,
  $styleSourceSelections,
  $styleSources,
  $styles,
} from "~/shared/sync/data-stores";
import { useReadonly } from "../../shared/readonly";
import { StyleBlockEditor } from "./style-block-editor";
import {
  getOwnedEditableKeyframes,
  type ApplyKeyframesChanges,
} from "./keyframes-css";
import {
  getAllRootKeyframeNames,
  getInstanceIdsByStyleSourceId,
  getKeyframeReferences,
  hasOtherApplicableRootKeyframeDefinition,
  KeyframeRemovalDialog,
  renameGlobalKeyframeAcrossProject,
  type KeyframeReferences,
  type PendingKeyframeRemoval,
} from "../keyframes/global-keyframe-operations";
import type { ApplyChanges } from "~/builder/shared/css-editor/style-block-parse";
import { $settings, setSetting } from "~/builder/shared/client-settings";
import type { ComputedStyleDecl } from "~/shared/style-object-model";

// Only here to keep the same section module interface
export const properties = [];

const sourceVisibilityOptions = [
  { key: "showCascadedStyles", label: "Show cascaded styles" },
  { key: "showPresetStyles", label: "Show preset styles" },
  { key: "showGlobalVariables", label: "Show global variables" },
  { key: "showGlobalKeyframes", label: "Show global keyframes" },
] as const;

const AdvancedStyleSection = (props: {
  label: string;
  properties: Array<ComputedStyleDecl["property"]>;
  children: ReactNode;
  suffix?: ReactNode;
  suffixPlaceholder?: ReactNode;
  sticky?: boolean;
}) => {
  const { label, children, properties, suffix, suffixPlaceholder, sticky } =
    props;
  const [isOpen, setIsOpen] = useOpenState(label);
  const styles = useComputedStyles(properties);
  return (
    <CollapsibleSectionRoot
      isOpen={isOpen}
      onOpenChange={setIsOpen}
      fullWidth
      showSeparator={false}
      sticky={sticky}
      trigger={
        <SectionTitle
          dots={getDots(styles)}
          suffix={suffix}
          suffixPlaceholder={suffixPlaceholder}
        >
          <SectionTitleLabel>{label}</SectionTitleLabel>
        </SectionTitle>
      }
    >
      {children}
    </CollapsibleSectionRoot>
  );
};

export const Section = () => {
  const visibleAdvancedStyleDeclarations = useStore(
    $visibleAdvancedStyleDeclarations
  );
  const visibleAdvancedGlobalKeyframes = useStore(
    $visibleAdvancedGlobalKeyframes
  );
  const rootKeyframeDeclarations = useStore($rootKeyframeDeclarations);
  const readonly = useReadonly();
  const settings = useStore($settings);
  const selectedInstance = useStore($selectedInstance);
  const selectedInstanceKey = useStore($selectedInstanceKey);
  const selectedBreakpoint = useStore($selectedBreakpoint);
  const selectedStyleSource = useStore($selectedStyleSource);
  const styleSourceSelector = useStore($selectedOrLastStyleSourceSelector);
  const styles = useStore($styles);
  const editorOpenFor = useStore($styleBlockEditorOpenFor);
  const selectionKey = getStyleBlockSelectionKey();
  const isReadonly = readonly || isStyleSourceLocked(selectedStyleSource);
  const allowGlobalKeyframes =
    selectedInstance?.id === ROOT_INSTANCE_ID &&
    selectedStyleSource?.type === "local";
  const [pendingRemoval, setPendingRemoval] =
    useState<PendingKeyframeRemoval>();
  const [editorSyncVersion, setEditorSyncVersion] = useState(0);
  const hasActivePreviewRef = useRef(false);

  useEffect(() => {
    setPendingRemoval(undefined);
    return () => {
      if ($styleBlockEditorOpenFor.get()?.selectionKey === selectionKey) {
        $styleBlockEditorOpenFor.set(undefined);
      }
    };
  }, [selectionKey]);

  const blockDeclarations =
    selectedBreakpoint === undefined || styleSourceSelector === undefined
      ? []
      : Array.from(styles.values())
          .filter(
            (declaration) =>
              !isKeyframesProperty(declaration.property) &&
              declaration.styleSourceId === styleSourceSelector.styleSourceId &&
              declaration.breakpointId === selectedBreakpoint.id &&
              declaration.state === styleSourceSelector.state
          )
          .map(({ property, value }) => ({
            property: hyphenateProperty(property),
            value,
          }));

  const blockKeyframes =
    selectedBreakpoint === undefined || styleSourceSelector === undefined
      ? []
      : getOwnedEditableKeyframes(styles, {
          styleSourceId: styleSourceSelector.styleSourceId,
          breakpointId: selectedBreakpoint.id,
          allowGlobalNames: allowGlobalKeyframes,
        });

  const isCurrentSelection = () =>
    selectionKey !== undefined && selectionKey === getStyleBlockSelectionKey();

  const clearEphemeralPreview = () => {
    if (hasActivePreviewRef.current) {
      resetEphemeralStyles();
      hasActivePreviewRef.current = false;
    }
  };

  const applyMapChanges = <
    Property extends CssProperty,
    Value extends StyleValue,
  >(
    batch: ReturnType<typeof createBatchUpdate>,
    {
      oldMap,
      initialParsedMap,
      newMap,
      mentionedProperties,
      canDelete,
      stateless,
      canSet,
    }: {
      oldMap: ReadonlyMap<Property, Value>;
      initialParsedMap: ReadonlyMap<Property, Value>;
      newMap: ReadonlyMap<Property, Value>;
      mentionedProperties: ReadonlySet<Property>;
      canDelete: boolean;
      stateless?: boolean;
      canSet?: (property: Property, value: Value) => boolean;
    }
  ): { applied: Map<Property, Value>; hasChanges: boolean } => {
    const applied = new Map(oldMap);
    let hasChanges = false;
    const propertyOptions = stateless ? { stateless: true } : undefined;
    for (const [property] of oldMap) {
      if (
        canDelete &&
        initialParsedMap.has(property) &&
        !newMap.has(property) &&
        !mentionedProperties.has(property)
      ) {
        batch.deleteProperty(property, propertyOptions);
        applied.delete(property);
        hasChanges = true;
      }
    }
    for (const [property, value] of newMap) {
      if (canSet !== undefined && canSet(property, value) === false) {
        continue;
      }
      const previous = oldMap.get(property);
      const initialParsed = initialParsedMap.get(property);
      const isSameValue =
        initialParsed !== undefined &&
        toValue(initialParsed) === toValue(value);
      if (previous === undefined || !isSameValue) {
        batch.setProperty(property, propertyOptions)(value);
        applied.set(property, value);
        hasChanges = true;
      }
    }
    return { applied, hasChanges };
  };

  const applyKeyframeChanges = (
    batch: ReturnType<typeof createBatchUpdate>,
    keyframeChanges: ApplyKeyframesChanges
  ): {
    applied: Map<KeyframesProperty, KeyframesValue>;
    hasBatchChanges: boolean;
    shouldResync: boolean;
  } => {
    const applied = new Map(keyframeChanges.oldKeyframes);
    let hasBatchChanges = false;
    let shouldResync = false;
    if (
      !allowGlobalKeyframes ||
      selectedBreakpoint === undefined ||
      styleSourceSelector === undefined
    ) {
      return { applied, hasBatchChanges, shouldResync };
    }

    const removedProperties: KeyframesProperty[] = [];
    for (const [property] of keyframeChanges.oldKeyframes) {
      if (
        keyframeChanges.canDelete &&
        keyframeChanges.initialParsedKeyframes.has(property) &&
        !keyframeChanges.newKeyframes.has(property) &&
        !keyframeChanges.mentionedProperties.has(property)
      ) {
        removedProperties.push(property);
      }
    }

    const addedProperties: KeyframesProperty[] = [];
    for (const [property] of keyframeChanges.newKeyframes) {
      if (
        !keyframeChanges.oldKeyframes.has(property) &&
        isValidKeyframesName(getKeyframesName(property))
      ) {
        addedProperties.push(property);
      }
    }

    const breakpoints = $breakpoints.get();
    const currentStyles = $styles.get();
    const styleSources = $styleSources.get();
    const styleSourceSelections = $styleSourceSelections.get();
    const rootLocalStyleSourceIds = new Set(
      getRootLocalStyleSourceIds(styleSourceSelections, styleSources)
    );
    const allRootKeyframeNames = getAllRootKeyframeNames(
      currentStyles,
      rootLocalStyleSourceIds,
      breakpoints
    );

    // Pair removed + added global keyframes into project-wide renames only when
    // the target name does not already exist on any breakpoint and a unique
    // removed/added pair shares the exact same stop body.
    const remainingAdded = addedProperties.filter(
      (property) =>
        allRootKeyframeNames.has(getKeyframesName(property)) === false
    );
    const renamePairs: Array<{
      oldProperty: KeyframesProperty;
      newProperty: KeyframesProperty;
    }> = [];

    const removedBySerializedValue = new Map<string, KeyframesProperty[]>();
    for (const oldProperty of removedProperties) {
      const oldValue =
        keyframeChanges.initialParsedKeyframes.get(oldProperty) ??
        keyframeChanges.oldKeyframes.get(oldProperty);
      if (oldValue === undefined) {
        continue;
      }
      const serialized = toValue(oldValue);
      const list = removedBySerializedValue.get(serialized) ?? [];
      list.push(oldProperty);
      removedBySerializedValue.set(serialized, list);
    }
    const addedBySerializedValue = new Map<string, KeyframesProperty[]>();
    for (const newProperty of remainingAdded) {
      const value = keyframeChanges.newKeyframes.get(newProperty);
      if (value === undefined) {
        continue;
      }
      const serialized = toValue(value);
      const list = addedBySerializedValue.get(serialized) ?? [];
      list.push(newProperty);
      addedBySerializedValue.set(serialized, list);
    }
    const matchedRemoved = new Set<KeyframesProperty>();
    for (const [serialized, oldList] of removedBySerializedValue) {
      const newList = addedBySerializedValue.get(serialized);
      if (oldList.length === 1 && newList?.length === 1) {
        const [oldProperty] = oldList;
        const [newProperty] = newList;
        renamePairs.push({ oldProperty, newProperty });
        matchedRemoved.add(oldProperty);
      }
    }

    const handledNewProperties = new Set<KeyframesProperty>();
    for (const { oldProperty, newProperty } of renamePairs) {
      handledNewProperties.add(newProperty);
      const oldName = getKeyframesName(oldProperty);
      const newName = getKeyframesName(newProperty);
      const renamed = renameGlobalKeyframeAcrossProject(oldName, newName);
      if (renamed === false) {
        shouldResync = true;
        continue;
      }
      const newValue = keyframeChanges.newKeyframes.get(newProperty)!;
      applied.delete(oldProperty);
      applied.set(newProperty, newValue);
    }

    const deletionsToProcess = removedProperties.filter(
      (property) => matchedRemoved.has(property) === false
    );
    if (deletionsToProcess.length > 0) {
      const latestStyles = $styles.get();
      const instanceIdsByStyleSourceId = getInstanceIdsByStyleSourceId();
      const referencedProperties: KeyframesProperty[] = [];
      const references: KeyframeReferences[] = [];
      for (const property of deletionsToProcess) {
        const deletedKey = getStyleDeclKey({
          styleSourceId: styleSourceSelector.styleSourceId,
          breakpointId: selectedBreakpoint.id,
          state: undefined,
          property,
        });
        const name = getKeyframesName(property);
        const keyframeRefs = getKeyframeReferences(
          latestStyles,
          styleSources,
          breakpoints,
          name,
          instanceIdsByStyleSourceId
        );
        if (
          hasOtherApplicableRootKeyframeDefinition({
            styles: latestStyles,
            rootLocalStyleSourceIds,
            breakpoints,
            selectedBreakpointId: selectedBreakpoint.id,
            property,
            excludedKey: deletedKey,
          }) === false &&
          keyframeRefs.count > 0
        ) {
          referencedProperties.push(property);
          references.push(keyframeRefs);
        } else {
          batch.deleteProperty(property, { stateless: true });
          applied.delete(property);
          hasBatchChanges = true;
        }
      }
      if (referencedProperties.length > 0) {
        setPendingRemoval({
          action: "delete",
          properties: referencedProperties,
          references,
        });
      }
    }

    for (const [property, value] of keyframeChanges.newKeyframes) {
      if (
        handledNewProperties.has(property) ||
        isValidKeyframesName(getKeyframesName(property)) === false
      ) {
        continue;
      }
      const previous = keyframeChanges.oldKeyframes.get(property);
      const initialParsed =
        keyframeChanges.initialParsedKeyframes.get(property);
      const isSameValue =
        initialParsed !== undefined &&
        toValue(initialParsed) === toValue(value);
      if (previous === undefined || !isSameValue) {
        batch.setProperty(property, { stateless: true })(value);
        applied.set(property, value);
        hasBatchChanges = true;
      }
    }

    return { applied, hasBatchChanges, shouldResync };
  };

  const handleApplyDocument = ({
    styles: styleChanges,
    keyframes: keyframeChanges,
  }: {
    styles: ApplyChanges;
    keyframes?: ApplyKeyframesChanges;
  }) => {
    if (!isCurrentSelection() || isStyleSourceLocked(selectedStyleSource)) {
      return;
    }
    const batch = createBatchUpdate();
    const { applied: appliedStyles, hasChanges: hasStyleChanges } =
      applyMapChanges(batch, {
        oldMap: styleChanges.oldStyles,
        initialParsedMap: styleChanges.initialParsedStyles,
        newMap: styleChanges.newStyles,
        mentionedProperties: styleChanges.mentionedProperties,
        canDelete: styleChanges.canDelete,
      });

    const keyframeResult =
      keyframeChanges === undefined
        ? undefined
        : applyKeyframeChanges(batch, keyframeChanges);

    clearEphemeralPreview();
    if (hasStyleChanges || keyframeResult?.hasBatchChanges) {
      batch.publish({ listed: true });
    }
    if (keyframeResult?.shouldResync) {
      setEditorSyncVersion((version) => version + 1);
    }
    return {
      appliedStyles,
      appliedKeyframes: keyframeResult?.applied,
    };
  };

  const confirmKeyframeRemoval = () => {
    if (pendingRemoval === undefined) {
      return;
    }
    publishStyleUpdates(
      pendingRemoval.properties.map((property) => ({
        operation: "delete",
        property,
        stateless: true,
      }))
    );
    setPendingRemoval(undefined);
    setEditorSyncVersion((version) => version + 1);
  };

  const cancelKeyframeRemoval = () => {
    setPendingRemoval(undefined);
    setEditorSyncVersion((version) => version + 1);
  };

  const handlePreviewDocument = (preview?: {
    styles?: CssStyleMap;
    keyframes?: Map<KeyframesProperty, KeyframesValue>;
  }) => {
    const previewStyles = preview?.styles;
    const previewKeyframes = preview?.keyframes;
    if (previewStyles === undefined && previewKeyframes === undefined) {
      clearEphemeralPreview();
      return;
    }
    if (
      !isCurrentSelection() ||
      selectedBreakpoint === undefined ||
      selectedStyleSource === undefined ||
      styleSourceSelector === undefined ||
      isStyleSourceLocked(selectedStyleSource)
    ) {
      clearEphemeralPreview();
      return;
    }

    const ephemeralStyles: ReturnType<typeof $ephemeralStyles.get> = [];

    if (previewStyles !== undefined) {
      const savedStyles = new Map(
        blockDeclarations.map(({ property, value }) => [property, value])
      );
      for (const [property, value] of previewStyles) {
        if (value.type === "invalid") {
          continue;
        }
        const saved = savedStyles.get(property);
        if (saved === undefined || toValue(saved) !== toValue(value)) {
          ephemeralStyles.push({
            breakpointId: selectedBreakpoint.id,
            styleSourceId: styleSourceSelector.styleSourceId,
            state: styleSourceSelector.state,
            property: camelCaseProperty(property),
            value,
            listed: true,
          });
        }
      }
    }

    if (previewKeyframes !== undefined) {
      const savedKeyframes = new Map(
        blockKeyframes.map(({ property, value }) => [property, value])
      );
      for (const [property, value] of previewKeyframes) {
        if (
          !allowGlobalKeyframes ||
          !isValidKeyframesName(getKeyframesName(property))
        ) {
          continue;
        }
        const saved = savedKeyframes.get(property);
        if (saved === undefined || toValue(saved) !== toValue(value)) {
          ephemeralStyles.push({
            breakpointId: selectedBreakpoint.id,
            styleSourceId: styleSourceSelector.styleSourceId,
            state: undefined,
            property,
            value,
          });
        }
      }
      for (const { property, value } of blockKeyframes) {
        if (!previewKeyframes.has(property)) {
          ephemeralStyles.push({
            breakpointId: selectedBreakpoint.id,
            styleSourceId: styleSourceSelector.styleSourceId,
            state: undefined,
            property,
            value: { ...value, hidden: true },
          });
        }
      }
    }

    if (ephemeralStyles.length === 0) {
      clearEphemeralPreview();
      return;
    }
    hasActivePreviewRef.current = true;
    $ephemeralStyles.set(ephemeralStyles);
  };

  return (
    <>
      <AdvancedStyleSection
        label="Advanced"
        sticky={settings.stickyAdvancedSection}
        properties={blockDeclarations.map(({ property }) => property)}
        suffixPlaceholder={<SectionTitleButton prefix={<EllipsesIcon />} />}
        suffix={
          selectedInstanceKey !== undefined && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SectionTitleButton
                  aria-label="Advanced"
                  prefix={<EllipsesIcon />}
                />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                collisionPadding={16}
                css={{ width: theme.spacing[28] }}
              >
                {sourceVisibilityOptions.map(({ key, label }) => (
                  <DropdownMenuCheckboxItem
                    key={key}
                    checked={settings[key]}
                    onCheckedChange={(checked) =>
                      setSetting(key, checked === true)
                    }
                  >
                    {label}
                  </DropdownMenuCheckboxItem>
                ))}
                <DropdownMenuCheckboxItem
                  checked={settings.stickyAdvancedSection}
                  onCheckedChange={(checked) =>
                    setSetting("stickyAdvancedSection", checked === true)
                  }
                >
                  Pin section
                </DropdownMenuCheckboxItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )
        }
      >
        {selectedInstanceKey !== undefined && (
          <StyleBlockEditor
            key={`${selectionKey}:${editorSyncVersion}`}
            inline
            declarations={blockDeclarations}
            keyframes={blockKeyframes}
            globalKeyframes={visibleAdvancedGlobalKeyframes}
            keyframeSourceDeclarations={rootKeyframeDeclarations}
            allowGlobalKeyframes={allowGlobalKeyframes}
            sourceDeclarations={visibleAdvancedStyleDeclarations}
            readonly={isReadonly}
            onApplyDocument={handleApplyDocument}
            onPreviewDocument={handlePreviewDocument}
            onMaximize={openStyleBlockEditor}
            searchStickyTop={theme.spacing[14]}
          />
        )}
      </AdvancedStyleSection>
      {selectedInstanceKey !== undefined && (
        <StyleBlockEditor
          key={`${selectionKey}:${editorSyncVersion}`}
          declarations={blockDeclarations}
          keyframes={blockKeyframes}
          globalKeyframes={visibleAdvancedGlobalKeyframes}
          keyframeSourceDeclarations={rootKeyframeDeclarations}
          allowGlobalKeyframes={allowGlobalKeyframes}
          sourceDeclarations={visibleAdvancedStyleDeclarations}
          readonly={isReadonly}
          onApplyDocument={handleApplyDocument}
          onPreviewDocument={handlePreviewDocument}
          open={editorOpenFor?.selectionKey === selectionKey}
          onOpenChange={(open) =>
            $styleBlockEditorOpenFor.set(
              open && selectionKey !== undefined ? { selectionKey } : undefined
            )
          }
        />
      )}
      <KeyframeRemovalDialog
        pendingRemoval={pendingRemoval}
        onCancel={cancelKeyframeRemoval}
        onConfirm={confirmKeyframeRemoval}
      />
    </>
  );
};
