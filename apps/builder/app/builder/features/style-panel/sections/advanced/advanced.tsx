import { useEffect, useRef, type ReactNode } from "react";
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
  getKeyframesId,
  hyphenateProperty,
  isAllowedKeyframesScope,
  isKeyframesProperty,
  toValue,
  type CssProperty,
  type CssStyleMap,
  type KeyframesProperty,
  type KeyframesValue,
  type StyleValue,
} from "@webstudio-is/css-engine";
import { camelCaseProperty } from "@webstudio-is/css-data";
import { ROOT_INSTANCE_ID } from "@webstudio-is/sdk";
import { isStyleSourceLocked } from "@webstudio-is/project-build/runtime";
import {
  CollapsibleSectionRoot,
  useOpenState,
} from "~/builder/shared/collapsible-section";
import { $ephemeralStyles } from "~/canvas/stores";
import {
  createBatchUpdate,
  resetEphemeralStyles,
} from "../../shared/use-style-data";
import { useComputedStyles } from "../../shared/model";
import { getDots } from "../../shared/style-section";
import {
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
import { $styles } from "~/shared/sync/data-stores";
import { useReadonly } from "../../shared/readonly";
import { StyleBlockEditor } from "./style-block-editor";
import {
  getOwnedEditableKeyframes,
  getOwnedGlobalKeyframePropertiesByName,
  getOwnedLocalKeyframeProperties,
  type ApplyKeyframesChanges,
} from "./keyframes-css";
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
    selectedStyleSource?.type !== "tag";
  const hasActivePreviewRef = useRef(false);

  useEffect(() => {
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

  const ownedLocalKeyframeProperties =
    styleSourceSelector === undefined
      ? new Set<KeyframesProperty>()
      : getOwnedLocalKeyframeProperties(
          styles,
          styleSourceSelector.styleSourceId
        );

  const ownedGlobalKeyframePropertiesByName =
    styleSourceSelector === undefined
      ? new Map<string, KeyframesProperty>()
      : getOwnedGlobalKeyframePropertiesByName(
          styles,
          styleSourceSelector.styleSourceId
        );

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
  ): Map<Property, Value> => {
    const applied = new Map(oldMap);
    const propertyOptions = stateless ? { stateless: true } : undefined;
    for (const [property] of oldMap) {
      if (
        canDelete &&
        !newMap.has(property) &&
        !mentionedProperties.has(property)
      ) {
        batch.deleteProperty(property, propertyOptions);
        applied.delete(property);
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
        toValue(initialParsed) === toValue(value) &&
        (initialParsed.type !== "keyframes" ||
          value.type !== "keyframes" ||
          initialParsed.name === value.name);
      if (previous === undefined || !isSameValue) {
        batch.setProperty(property, propertyOptions)(value);
        applied.set(property, value);
      }
    }
    return applied;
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
    const appliedStyles = applyMapChanges(batch, {
      oldMap: styleChanges.oldStyles,
      initialParsedMap: styleChanges.initialParsedStyles,
      newMap: styleChanges.newStyles,
      mentionedProperties: styleChanges.mentionedProperties,
      canDelete: styleChanges.canDelete,
    });

    const appliedKeyframes =
      keyframeChanges === undefined
        ? undefined
        : applyMapChanges(batch, {
            oldMap: keyframeChanges.oldKeyframes,
            initialParsedMap: keyframeChanges.initialParsedKeyframes,
            newMap: keyframeChanges.newKeyframes,
            mentionedProperties: keyframeChanges.mentionedProperties,
            canDelete: keyframeChanges.canDelete,
            stateless: true,
            canSet: (property, value) =>
              isAllowedKeyframesScope(
                getKeyframesId(property),
                value,
                allowGlobalKeyframes
              ),
          });

    clearEphemeralPreview();
    batch.publish({ listed: true });
    return { appliedStyles, appliedKeyframes };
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
        const id = getKeyframesId(property);
        if (!isAllowedKeyframesScope(id, value, allowGlobalKeyframes)) {
          continue;
        }
        const saved = savedKeyframes.get(property);
        if (
          saved === undefined ||
          toValue(saved) !== toValue(value) ||
          saved.name !== value.name
        ) {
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
            key={selectionKey}
            inline
            declarations={blockDeclarations}
            keyframes={blockKeyframes}
            localKeyframeProperties={ownedLocalKeyframeProperties}
            globalKeyframePropertiesByName={ownedGlobalKeyframePropertiesByName}
            globalIdNamespace={styleSourceSelector?.styleSourceId}
            globalKeyframes={visibleAdvancedGlobalKeyframes}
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
          key={selectionKey}
          declarations={blockDeclarations}
          keyframes={blockKeyframes}
          localKeyframeProperties={ownedLocalKeyframeProperties}
          globalKeyframePropertiesByName={ownedGlobalKeyframePropertiesByName}
          globalIdNamespace={styleSourceSelector?.styleSourceId}
          globalKeyframes={visibleAdvancedGlobalKeyframes}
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
    </>
  );
};
