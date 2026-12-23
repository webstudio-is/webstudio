import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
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
  type CssStyleMap,
  type KeyframesProperty,
  type KeyframesValue,
} from "@webstudio-is/css-engine";
import { camelCaseProperty } from "@webstudio-is/css-data";
import { ROOT_INSTANCE_ID } from "@webstudio-is/sdk";
import {
  getRootLocalStyleSourceIds,
  isStyleSourceLocked,
} from "@webstudio-is/project-build/runtime";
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
import { getRootKeyframeNames, useComputedStyles } from "../../shared/model";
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
  applyPendingKeyframeChanges,
  getOwnedEditableKeyframes,
  type ApplyKeyframesChanges,
} from "./keyframes-css";
import {
  KeyframeRemovalDialog,
  partitionKeyframeRemovalReferences,
  renameGlobalKeyframeAcrossProject,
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

  const blockDeclarations = useMemo(
    () =>
      selectedBreakpoint === undefined || styleSourceSelector === undefined
        ? []
        : Array.from(styles.values()).flatMap((declaration) => {
            if (
              isKeyframesProperty(declaration.property) ||
              declaration.styleSourceId !== styleSourceSelector.styleSourceId ||
              declaration.breakpointId !== selectedBreakpoint.id ||
              declaration.state !== styleSourceSelector.state
            ) {
              return [];
            }
            return [
              {
                property: hyphenateProperty(declaration.property),
                value: declaration.value,
              },
            ];
          }),
    [styles, selectedBreakpoint, styleSourceSelector]
  );

  const blockDeclarationProperties = useMemo(
    () => blockDeclarations.map(({ property }) => property),
    [blockDeclarations]
  );

  const blockKeyframes = useMemo(
    () =>
      selectedBreakpoint === undefined || styleSourceSelector === undefined
        ? []
        : getOwnedEditableKeyframes(styles, {
            styleSourceId: styleSourceSelector.styleSourceId,
            breakpointId: selectedBreakpoint.id,
            allowGlobalNames: allowGlobalKeyframes,
          }),
    [styles, selectedBreakpoint, styleSourceSelector, allowGlobalKeyframes]
  );

  const isCurrentSelection = () =>
    selectionKey !== undefined && selectionKey === getStyleBlockSelectionKey();

  const clearEphemeralPreview = () => {
    if (hasActivePreviewRef.current) {
      resetEphemeralStyles();
      hasActivePreviewRef.current = false;
    }
  };

  const applyStyleChanges = (
    batch: ReturnType<typeof createBatchUpdate>,
    {
      oldStyles,
      initialParsedStyles,
      newStyles,
      mentionedProperties,
      canDelete,
    }: ApplyChanges
  ): { applied: CssStyleMap; hasChanges: boolean } => {
    const applied = new Map(oldStyles);
    let hasChanges = false;
    for (const [property] of oldStyles) {
      if (
        canDelete &&
        initialParsedStyles.has(property) &&
        !newStyles.has(property) &&
        !mentionedProperties.has(property)
      ) {
        batch.deleteProperty(property);
        applied.delete(property);
        hasChanges = true;
      }
    }
    for (const [property, value] of newStyles) {
      const previous = oldStyles.get(property);
      const initialParsed = initialParsedStyles.get(property);
      const isSameValue =
        initialParsed !== undefined &&
        toValue(initialParsed) === toValue(value);
      if (previous === undefined || !isSameValue) {
        batch.setProperty(property)(value);
        applied.set(property, value);
        hasChanges = true;
      }
    }
    return { applied, hasChanges };
  };

  const applyKeyframeChanges = (
    batch: ReturnType<typeof createBatchUpdate>,
    keyframeChanges: ApplyKeyframesChanges
  ) => {
    if (
      !allowGlobalKeyframes ||
      selectedBreakpoint === undefined ||
      styleSourceSelector === undefined
    ) {
      return {
        applied: new Map(keyframeChanges.oldKeyframes),
        hasBatchChanges: false,
        shouldResync: false,
      };
    }
    const breakpoints = $breakpoints.get();
    const styleSources = $styleSources.get();
    const rootLocalStyleSourceIds = new Set(
      getRootLocalStyleSourceIds({
        styleSources,
        styleSourceSelections: $styleSourceSelections.get(),
      })
    );
    return applyPendingKeyframeChanges(batch, keyframeChanges, {
      getAllRootKeyframeNames: () =>
        getRootKeyframeNames(
          $styles.get(),
          rootLocalStyleSourceIds,
          breakpoints,
          { includeHidden: true }
        ),
      renameKeyframe: renameGlobalKeyframeAcrossProject,
      resolveDeletions: (properties) => {
        const { referencedProperties, unreferencedProperties, references } =
          partitionKeyframeRemovalReferences({
            properties,
            styles: $styles.get(),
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
        }
        return unreferencedProperties;
      },
    });
  };

  const handleApplyDocument = ({
    styles: styleChanges,
    keyframes: keyframeChanges,
  }: {
    styles: ApplyChanges;
    keyframes?: ApplyKeyframesChanges;
  }) => {
    if (!isCurrentSelection() || isReadonly) {
      return;
    }
    const batch = createBatchUpdate();
    const { applied: appliedStyles, hasChanges: hasStyleChanges } =
      applyStyleChanges(batch, styleChanges);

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
      isReadonly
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
        if (isKeyframesProperty(property) || value.type === "invalid") {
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

  const sharedEditorProps = {
    declarations: blockDeclarations,
    keyframes: blockKeyframes,
    globalKeyframes: visibleAdvancedGlobalKeyframes,
    keyframeSourceDeclarations: rootKeyframeDeclarations,
    allowGlobalKeyframes,
    sourceDeclarations: visibleAdvancedStyleDeclarations,
    readonly: isReadonly,
    onApplyDocument: handleApplyDocument,
    onPreviewDocument: handlePreviewDocument,
  };

  return (
    <>
      <AdvancedStyleSection
        label="Advanced"
        sticky={settings.stickyAdvancedSection}
        properties={blockDeclarationProperties}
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
            {...sharedEditorProps}
            inline
            onMaximize={openStyleBlockEditor}
            searchStickyTop={theme.spacing[14]}
          />
        )}
      </AdvancedStyleSection>
      {selectedInstanceKey !== undefined && (
        <StyleBlockEditor
          key={`${selectionKey}:${editorSyncVersion}`}
          {...sharedEditorProps}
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
