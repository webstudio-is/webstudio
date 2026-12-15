import { useEffect, useId, useState } from "react";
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
  InputField,
  InteractiveListArrowFocus,
  InteractiveListItem,
  Label,
  PanelContent,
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
} from "@webstudio-is/css-data";
import {
  getKeyframesName,
  isKeyframesProperty,
  isLocalKeyframesName,
  isValidKeyframesName,
  toKeyframesProperty,
  type CssProperty,
  type KeyframesProperty,
  type KeyframesValue,
  type StyleValue,
} from "@webstudio-is/css-engine";
import {
  getStyleDeclKey,
  ROOT_INSTANCE_ID,
  type StyleDecl,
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
  $selectedBreakpoint,
  $selectedInstance,
  $selectedOrLastStyleSourceSelector,
  $selectedStyleSource,
} from "~/shared/nano-states";
import {
  $instances,
  $styleSourceSelections,
  $styleSources,
  $styles,
} from "~/shared/sync/data-stores";
import { Keyframes } from "~/builder/shared/keyframes/animation-keyframes";
import { PropertySectionLabel } from "../../property-label";
import {
  $availableUnitVariables,
  $availableVariables,
  $cssVarsMap,
  $globalKeyframes,
  type GlobalKeyframe,
} from "../../shared/model";
import { useReadonly } from "../../shared/readonly";
import { getDots } from "../../shared/style-section";
import { resetEphemeralStyles } from "../../shared/use-style-data";
import { CssValueInput } from "../../shared/css-value-input";

export const properties = [] satisfies CssProperty[];

const label = "Keyframes";

const defaultKeyframesValue: KeyframesValue = {
  type: "keyframes",
  value: [
    { offset: 0, styles: {} },
    { offset: 1, styles: {} },
  ],
};

const getNextKeyframeName = (existingNames: Iterable<string>): string => {
  const existing = new Set(existingNames);
  if (existing.has("animation") === false) {
    return "animation";
  }
  return getUniqueNameWithSuffix("animation", existing);
};

const isStatelessDecl = (styleDecl: Pick<StyleDecl, "state">): boolean =>
  styleDecl.state === undefined || styleDecl.state === "";

const setRootKeyframeDeclaration = (
  property: KeyframesProperty,
  value: KeyframesValue,
  options?: { isEphemeral?: boolean }
) => {
  const selectedBreakpoint = $selectedBreakpoint.get();
  const selectedStyleSource = $selectedStyleSource.get();
  const styleSourceSelector = $selectedOrLastStyleSourceSelector.get();
  if (
    selectedBreakpoint === undefined ||
    selectedStyleSource === undefined ||
    styleSourceSelector === undefined
  ) {
    return;
  }
  if (isStyleSourceLocked(selectedStyleSource)) {
    if (options?.isEphemeral) {
      $ephemeralStyles.set([]);
    }
    return;
  }
  if (options?.isEphemeral) {
    $ephemeralStyles.set([
      {
        breakpointId: selectedBreakpoint.id,
        styleSourceId: styleSourceSelector.styleSourceId,
        state: undefined,
        property,
        value,
      },
    ]);
    return;
  }
  $ephemeralStyles.set([]);
  const update = {
    instanceId: ROOT_INSTANCE_ID,
    breakpoint: selectedBreakpoint.id,
    property,
    value,
  };
  const operation: RuntimeMutationOperation =
    selectedStyleSource.type === "local"
      ? {
          id: "styles.updateDeclarations",
          input: { updates: [update] },
        }
      : {
          id: "styles.updateSelectedDeclarations",
          input: {
            updates: [{ ...update, styleSourceId: selectedStyleSource.id }],
          },
        };
  executeRuntimeMutationSequence([operation]);
};

const deleteRootKeyframeDeclaration = (property: KeyframesProperty) => {
  const selectedBreakpoint = $selectedBreakpoint.get();
  const selectedStyleSource = $selectedStyleSource.get();
  if (
    selectedBreakpoint === undefined ||
    selectedStyleSource === undefined ||
    isStyleSourceLocked(selectedStyleSource)
  ) {
    return;
  }
  $ephemeralStyles.set([]);
  const deletion = {
    instanceId: ROOT_INSTANCE_ID,
    breakpoint: selectedBreakpoint.id,
    property,
  };
  const operation: RuntimeMutationOperation =
    selectedStyleSource.type === "local"
      ? {
          id: "styles.deleteDeclarations",
          input: { deletions: [deletion] },
        }
      : {
          id: "styles.deleteSelectedDeclarations",
          input: {
            deletions: [{ ...deletion, styleSourceId: selectedStyleSource.id }],
          },
        };
  executeRuntimeMutationSequence([operation]);
};

const countKeyframeReferences = (
  styles: ReadonlyMap<string, StyleDecl>,
  name: string
): number => {
  let count = 0;
  for (const styleDecl of styles.values()) {
    if (
      collectAnimationNamesInStyleValue(
        styleDecl.property,
        styleDecl.value
      ).has(name)
    ) {
      count += 1;
    }
  }
  return count;
};

const renameGlobalKeyframeAcrossProject = (
  oldName: string,
  newName: string
): boolean => {
  const styles = $styles.get();
  const styleSources = $styleSources.get();
  const styleSourceSelections = $styleSourceSelections.get();
  const instances = $instances.get();
  const rootStyleSourceIds = new Set(
    styleSourceSelections.get(ROOT_INSTANCE_ID)?.values ?? []
  );

  const oldProperty = toKeyframesProperty(oldName);
  const newProperty = toKeyframesProperty(newName);
  const rootDeclarationsToRename: StyleDecl[] = [];

  for (const styleDecl of styles.values()) {
    if (
      rootStyleSourceIds.has(styleDecl.styleSourceId) &&
      styleDecl.property === oldProperty &&
      styleDecl.value.type === "keyframes" &&
      isStatelessDecl(styleDecl)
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
    if (getAnimationRewritableProperty(styleDecl.property) === undefined) {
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

  const selectedDeletions = rootDeclarationsToRename.map((styleDecl) => ({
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

  for (const { styleDecl, nextValue } of referenceUpdates) {
    const styleSource = styleSources.get(styleDecl.styleSourceId);
    const state =
      styleDecl.state !== undefined && styleDecl.state !== ""
        ? styleDecl.state
        : undefined;
    if (styleSource?.type === "tag") {
      selectedUpdates.push({
        instanceId: ROOT_INSTANCE_ID,
        styleSourceId: styleDecl.styleSourceId,
        breakpoint: styleDecl.breakpointId,
        ...(state !== undefined ? { state } : {}),
        property: styleDecl.property,
        value: nextValue,
        ...(styleDecl.listed !== undefined ? { listed: styleDecl.listed } : {}),
      });
      continue;
    }
    const instanceId = instanceIdByStyleSourceId.get(styleDecl.styleSourceId);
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
    }
  }

  $ephemeralStyles.set([]);
  const operations: RuntimeMutationOperation[] = [
    {
      id: "styles.deleteSelectedDeclarations",
      input: { deletions: selectedDeletions },
    },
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
  const [isInvalid, setIsInvalid] = useState(false);

  useEffect(() => {
    setInputValue(name);
    setIsInvalid(false);
  }, [name]);

  const commitName = (rawName: string) => {
    const trimmed = rawName.trim();
    if (trimmed === name) {
      setInputValue(name);
      setIsInvalid(false);
      return;
    }
    if (
      isValidKeyframesName(trimmed) === false ||
      isLocalKeyframesName(trimmed) ||
      existingGlobalNames.has(trimmed)
    ) {
      setIsInvalid(true);
      return;
    }
    setIsInvalid(false);
    const renamed = onRename(trimmed);
    setInputValue(renamed ? trimmed : name);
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
      <InputField
        id={inputId}
        disabled={disabled}
        value={inputValue}
        color={isInvalid ? "error" : undefined}
        onChange={(event) => {
          setInputValue(event.target.value);
          setIsInvalid(false);
        }}
        onBlur={() => {
          commitName(inputValue);
        }}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Enter") {
            commitName(inputValue);
          }
          if (event.key === "Escape") {
            setInputValue(name);
            setIsInvalid(false);
          }
        }}
      />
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
              CssValueInput={CssValueInput}
              getCssVars={() => $cssVarsMap.get()}
              getAvailableVariables={() => $availableVariables.get()}
              getAvailableUnitVariables={() => $availableUnitVariables.get()}
              onChange={(nextKeyframes, isEphemeral) => {
                if (nextKeyframes === undefined && isEphemeral) {
                  resetEphemeralStyles();
                  return;
                }
                if (nextKeyframes !== undefined) {
                  setRootKeyframeDeclaration(
                    property,
                    { ...value, value: nextKeyframes },
                    { isEphemeral }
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
              disabled={readonly}
              tabIndex={-1}
              icon={isHidden ? <EyeClosedIcon /> : <EyeOpenIcon />}
              onPressedChange={() => {
                setRootKeyframeDeclaration(property, {
                  ...value,
                  hidden: !isHidden,
                });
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

export const Section = () => {
  const [isOpen, setIsOpen] = useOpenState(label);
  const [openDefinitionName, setOpenDefinitionName] = useState<string>();
  const [pendingDelete, setPendingDelete] = useState<{
    name: string;
    property: KeyframesProperty;
    referenceCount: number;
  }>();
  const readonly = useReadonly();
  const selectedInstance = useStore($selectedInstance);
  const selectedBreakpoint = useStore($selectedBreakpoint);
  const styleSourceSelector = useStore($selectedOrLastStyleSourceSelector);
  const styleSourceSelections = useStore($styleSourceSelections);
  const styles = useStore($styles);
  const globalKeyframes = useStore($globalKeyframes);

  useEffect(() => {
    setOpenDefinitionName(undefined);
    setPendingDelete(undefined);
  }, [selectedInstance?.id]);

  const rootStyleSourceIds = new Set(
    styleSourceSelections.get(ROOT_INSTANCE_ID)?.values ?? []
  );

  const allRootKeyframeNames = new Set<string>();
  for (const styleDecl of styles.values()) {
    if (
      rootStyleSourceIds.has(styleDecl.styleSourceId) &&
      isKeyframesProperty(styleDecl.property) &&
      isStatelessDecl(styleDecl)
    ) {
      const name = getKeyframesName(styleDecl.property);
      if (isLocalKeyframesName(name) === false) {
        allRootKeyframeNames.add(name);
      }
    }
  }

  const localKeyframeNames = new Set<string>();
  if (selectedBreakpoint !== undefined && styleSourceSelector !== undefined) {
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
  const sectionProperties = globalKeyframes.map(
    (definition) => definition.property
  );
  const dots = getDots(sectionDecls);

  const handleAdd = () => {
    setIsOpen(true);
    const nextName = getNextKeyframeName(allRootKeyframeNames);
    setRootKeyframeDeclaration(
      toKeyframesProperty(nextName),
      defaultKeyframesValue
    );
    setOpenDefinitionName(nextName);
  };

  const handleRename = (oldName: string, newName: string): boolean => {
    const renamed = renameGlobalKeyframeAcrossProject(oldName, newName);
    if (renamed && openDefinitionName === oldName) {
      setOpenDefinitionName(newName);
    }
    return renamed;
  };

  const handleDelete = (definition: GlobalKeyframe) => {
    if (selectedBreakpoint === undefined || styleSourceSelector === undefined) {
      return;
    }
    const deletedKey = getStyleDeclKey({
      styleSourceId: styleSourceSelector.styleSourceId,
      breakpointId: selectedBreakpoint.id,
      state: undefined,
      property: definition.property,
    });
    let hasOtherRootDefinition = false;
    for (const [key, styleDecl] of styles) {
      if (
        key !== deletedKey &&
        rootStyleSourceIds.has(styleDecl.styleSourceId) &&
        styleDecl.property === definition.property &&
        styleDecl.value.type === "keyframes" &&
        isStatelessDecl(styleDecl)
      ) {
        hasOtherRootDefinition = true;
        break;
      }
    }
    if (hasOtherRootDefinition === false) {
      const referenceCount = countKeyframeReferences(styles, definition.name);
      if (referenceCount > 0) {
        setPendingDelete({
          name: definition.name,
          property: definition.property,
          referenceCount,
        });
        return;
      }
    }
    if (openDefinitionName === definition.name) {
      setOpenDefinitionName(undefined);
    }
    deleteRootKeyframeDeclaration(definition.property);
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
                disabled={readonly}
                prefix={<PlusIcon />}
                onClick={handleAdd}
              />
            }
          >
            {sectionProperties.length > 0 ? (
              <PropertySectionLabel
                label={label}
                description={undefined}
                properties={
                  sectionProperties as [CssProperty, ...CssProperty[]]
                }
              />
            ) : (
              <SectionTitleLabel>{label}</SectionTitleLabel>
            )}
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
                  readonly={readonly}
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
        open={pendingDelete !== undefined}
        onOpenChange={(open) => {
          if (open === false) {
            setPendingDelete(undefined);
          }
        }}
      >
        <DialogContent
          onKeyDown={(event) => {
            event.stopPropagation();
          }}
        >
          <DialogTitle>Delete confirmation</DialogTitle>
          <PanelContent as={Flex} gap="3" direction="column">
            <Text>
              {pendingDelete === undefined
                ? ""
                : `"${pendingDelete.name}" is referenced by ${pendingDelete.referenceCount} animation ${pendingDelete.referenceCount === 1 ? "style" : "styles"}. Deleting it will stop those animations from playing.`}
            </Text>
          </PanelContent>
          <DialogActions>
            <Button
              autoFocus
              color="destructive"
              onClick={() => {
                if (pendingDelete !== undefined) {
                  if (openDefinitionName === pendingDelete.name) {
                    setOpenDefinitionName(undefined);
                  }
                  deleteRootKeyframeDeclaration(pendingDelete.property);
                }
                setPendingDelete(undefined);
              }}
            >
              Delete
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
