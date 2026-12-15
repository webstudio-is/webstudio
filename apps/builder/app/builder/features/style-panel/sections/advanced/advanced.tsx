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
  getKeyframesName,
  hyphenateProperty,
  isKeyframesProperty,
  toValue,
  type CssStyleMap,
  type KeyframesProperty,
  type KeyframesValue,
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
  executeRuntimeMutationSequence,
  type RuntimeMutationOperation,
} from "~/shared/instance-utils/data";
import {
  createBatchUpdate,
  resetEphemeralStyles,
} from "../../shared/use-style-data";
import { useComputedStyles } from "../../shared/model";
import { getDots } from "../../shared/style-section";
import { $visibleAdvancedStyleDeclarations } from "./stores";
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
  isEligibleKeyframesName,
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
  const previewPropertiesRef = useRef(new Set<string>());
  const previewLocalStylesRef = useRef<CssStyleMap | undefined>();
  const previewKeyframesRef = useRef<
    Map<KeyframesProperty, KeyframesValue> | undefined
  >();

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

  const isCurrentSelection = () =>
    selectionKey !== undefined && selectionKey === getStyleBlockSelectionKey();

  const handleApplyBlock = ({
    oldStyles,
    initialParsedStyles,
    newStyles,
    mentionedProperties,
    canDelete,
  }: ApplyChanges) => {
    if (!isCurrentSelection() || isStyleSourceLocked(selectedStyleSource)) {
      return;
    }
    const batch = createBatchUpdate();
    const appliedStyles = new Map(oldStyles);
    for (const [property] of oldStyles) {
      if (
        canDelete &&
        !newStyles.has(property) &&
        !mentionedProperties.has(property)
      ) {
        batch.deleteProperty(property);
        appliedStyles.delete(property);
      }
    }
    for (const [property, value] of newStyles) {
      const previous = oldStyles.get(property);
      const initialParsed = initialParsedStyles.get(property);
      if (
        previous === undefined ||
        initialParsed === undefined ||
        toValue(initialParsed) !== toValue(value)
      ) {
        batch.setProperty(property)(value);
        appliedStyles.set(property, value);
      }
    }
    batch.publish({ listed: true });
    return appliedStyles;
  };

  const handleApplyKeyframes = ({
    oldKeyframes,
    initialParsedKeyframes,
    newKeyframes,
    mentionedProperties,
    canDelete,
  }: ApplyKeyframesChanges) => {
    if (
      !isCurrentSelection() ||
      selectedInstance === undefined ||
      selectedBreakpoint === undefined ||
      selectedStyleSource === undefined ||
      styleSourceSelector === undefined ||
      isStyleSourceLocked(selectedStyleSource)
    ) {
      return;
    }
    const appliedKeyframes = new Map(oldKeyframes);
    const deletions: Array<{
      instanceId: string;
      breakpoint: string;
      property: KeyframesProperty;
    }> = [];
    const updates: Array<{
      instanceId: string;
      breakpoint: string;
      property: KeyframesProperty;
      value: KeyframesValue;
    }> = [];

    for (const [property] of oldKeyframes) {
      if (
        canDelete &&
        !newKeyframes.has(property) &&
        !mentionedProperties.has(property)
      ) {
        deletions.push({
          instanceId: selectedInstance.id,
          breakpoint: selectedBreakpoint.id,
          property,
        });
        appliedKeyframes.delete(property);
      }
    }
    for (const [property, value] of newKeyframes) {
      const name = getKeyframesName(property);
      if (!isEligibleKeyframesName(name, allowGlobalKeyframes)) {
        continue;
      }
      const previous = oldKeyframes.get(property);
      const initialParsed = initialParsedKeyframes.get(property);
      if (
        previous === undefined ||
        initialParsed === undefined ||
        toValue(initialParsed) !== toValue(value)
      ) {
        updates.push({
          instanceId: selectedInstance.id,
          breakpoint: selectedBreakpoint.id,
          property,
          value,
        });
        appliedKeyframes.set(property, value);
      }
    }

    const operations: RuntimeMutationOperation[] = [];
    if (updates.length > 0) {
      operations.push({
        id:
          selectedStyleSource.type === "local"
            ? "styles.updateDeclarations"
            : "styles.updateSelectedDeclarations",
        input: {
          updates:
            selectedStyleSource.type === "local"
              ? updates
              : updates.map((update) => ({
                  ...update,
                  styleSourceId: selectedStyleSource.id,
                })),
        },
      });
    }
    if (deletions.length > 0) {
      operations.push({
        id:
          selectedStyleSource.type === "local"
            ? "styles.deleteDeclarations"
            : "styles.deleteSelectedDeclarations",
        input: {
          deletions:
            selectedStyleSource.type === "local"
              ? deletions
              : deletions.map((deletion) => ({
                  ...deletion,
                  styleSourceId: selectedStyleSource.id,
                })),
        },
      });
    }

    if (operations.length > 0) {
      $ephemeralStyles.set([]);
      executeRuntimeMutationSequence(operations);
    }
    return appliedKeyframes;
  };

  const publishCombinedPreview = () => {
    const previewStyles = previewLocalStylesRef.current;
    const previewKeyframes = previewKeyframesRef.current;
    if (previewStyles === undefined && previewKeyframes === undefined) {
      if (previewPropertiesRef.current.size > 0) {
        resetEphemeralStyles();
        previewPropertiesRef.current.clear();
      }
      return;
    }
    if (
      !isCurrentSelection() ||
      selectedBreakpoint === undefined ||
      selectedStyleSource === undefined ||
      styleSourceSelector === undefined ||
      isStyleSourceLocked(selectedStyleSource)
    ) {
      if (previewPropertiesRef.current.size > 0) {
        resetEphemeralStyles();
        previewPropertiesRef.current.clear();
      }
      return;
    }

    const ephemeralStyles: ReturnType<typeof $ephemeralStyles.get> = [];
    const previewKeys = new Set<string>();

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
          previewKeys.add(`style:${property}`);
        }
      }
    }

    if (previewKeyframes !== undefined) {
      const savedKeyframes = new Map(
        blockKeyframes.map(({ property, value }) => [property, value])
      );
      for (const [property, value] of previewKeyframes) {
        const name = getKeyframesName(property);
        if (!isEligibleKeyframesName(name, allowGlobalKeyframes)) {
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
          previewKeys.add(`keyframes:${property}`);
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
          previewKeys.add(`keyframes:${property}`);
        }
      }
    }

    if (previewKeys.size === 0) {
      if (previewPropertiesRef.current.size > 0) {
        resetEphemeralStyles();
      }
      previewPropertiesRef.current = previewKeys;
      return;
    }
    if (
      previewKeys.size !== previewPropertiesRef.current.size ||
      [...previewKeys].some((key) => !previewPropertiesRef.current.has(key))
    ) {
      resetEphemeralStyles();
    }
    previewPropertiesRef.current = previewKeys;
    $ephemeralStyles.set(ephemeralStyles);
  };

  const handlePreviewBlock = (previewStyles?: CssStyleMap) => {
    previewLocalStylesRef.current = previewStyles;
    publishCombinedPreview();
  };

  const handlePreviewKeyframes = (
    previewKeyframes?: Map<KeyframesProperty, KeyframesValue>
  ) => {
    previewKeyframesRef.current = previewKeyframes;
    publishCombinedPreview();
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
            allowGlobalKeyframes={allowGlobalKeyframes}
            sourceDeclarations={visibleAdvancedStyleDeclarations}
            readonly={isReadonly}
            onApply={handleApplyBlock}
            onPreview={handlePreviewBlock}
            onApplyKeyframes={handleApplyKeyframes}
            onPreviewKeyframes={handlePreviewKeyframes}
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
          allowGlobalKeyframes={allowGlobalKeyframes}
          sourceDeclarations={visibleAdvancedStyleDeclarations}
          readonly={isReadonly}
          onApply={handleApplyBlock}
          onPreview={handlePreviewBlock}
          onApplyKeyframes={handleApplyKeyframes}
          onPreviewKeyframes={handlePreviewKeyframes}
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
