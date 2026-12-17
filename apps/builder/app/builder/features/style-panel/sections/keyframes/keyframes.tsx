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
} from "@webstudio-is/css-data";
import {
  getKeyframesName,
  isKeyframesProperty,
  isLocalKeyframesName,
  isStatelessKeyframesState,
  isValidKeyframesName,
  LOCAL_KEYFRAMES_PREFIX,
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
} from "~/shared/nano-states";
import {
  $breakpoints,
  $instances,
  $styleSourceSelections,
  $styleSources,
  $styles,
} from "~/shared/sync/data-stores";
import { Keyframes } from "~/builder/shared/keyframes/animation-keyframes";
import { invalidKeyframeNameError } from "~/builder/shared/keyframes/keyframe-helpers";
import {
  getPriorityStyleValueSource,
  PropertyInfo,
} from "../../property-label";
import {
  $availableUnitVariables,
  $availableVariables,
  $cssVarsMap,
  $globalKeyframes,
  defaultKeyframesValue,
  doesBreakpointApplyTo,
  type GlobalKeyframe,
} from "../../shared/model";
import { useReadonly } from "../../shared/readonly";
import { getDots } from "../../shared/style-section";
import { useCommitOnUnmount } from "../../shared/use-commit-on-unmount";
import {
  publishStyleUpdates,
  resetEphemeralStyles,
} from "../../shared/use-style-data";
import { CssValueInput } from "../../shared/css-value-input";

export const properties = [] satisfies CssProperty[];

const label = "Keyframes";

const getNextKeyframeName = (existingNames: Iterable<string>): string => {
  const existing = new Set(existingNames);
  if (existing.has("animation") === false) {
    return "animation";
  }
  return getUniqueNameWithSuffix("animation", existing);
};

const setRootKeyframeDeclaration = (
  property: KeyframesProperty,
  value: KeyframesValue,
  options?: { isEphemeral?: boolean }
) => {
  publishStyleUpdates(
    [
      {
        operation: "set",
        property,
        value,
        stateless: true,
      },
    ],
    options
  );
};

const deleteRootKeyframeDeclaration = (property: KeyframesProperty) => {
  publishStyleUpdates([
    {
      operation: "delete",
      property,
      stateless: true,
    },
  ]);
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
    {
      id: "styles.deleteSelectedDeclarations",
      input: { deletions: selectedDeletions },
    },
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
  if (isValidKeyframesName(name) === false) {
    return invalidKeyframeNameError;
  }
  if (name.startsWith(LOCAL_KEYFRAMES_PREFIX)) {
    return "Names starting with `ws-kf-` are reserved for local keyframes.";
  }
  if (isLocalKeyframesName(name)) {
    return "This name is reserved for a unique local keyframe.";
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
              disabled={readonly || isLocal === false}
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
  const breakpoints = useStore($breakpoints);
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
      isStatelessKeyframesState(styleDecl.state)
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
  const dots = getDots(sectionDecls);
  const styleValueSourceColor = getPriorityStyleValueSource(sectionDecls);
  const hasResettableDeclarations = sectionDecls.some(
    ({ source }) => source.name === "local" || source.name === "overwritten"
  );

  const handleAdd = () => {
    setIsOpen(true);
    const nextName = getNextKeyframeName(allRootKeyframeNames);
    setRootKeyframeDeclaration(
      toKeyframesProperty(nextName),
      defaultKeyframesValue
    );
  };

  const handleReset = () => {
    if (readonly) {
      return;
    }
    const ownedProperties = globalKeyframes
      .filter((definition) => localKeyframeNames.has(definition.name))
      .map((definition) => definition.property);
    if (ownedProperties.length === 0) {
      return;
    }
    setOpenDefinitionName(undefined);
    setPendingDelete(undefined);
    publishStyleUpdates(
      ownedProperties.map((property) => ({
        operation: "delete",
        property,
        stateless: true,
      }))
    );
  };

  const handleRename = (oldName: string, newName: string): boolean => {
    const renamed = renameGlobalKeyframeAcrossProject(oldName, newName);
    if (renamed) {
      setOpenDefinitionName((current) =>
        current === oldName ? newName : current
      );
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
        styleDecl.value.hidden !== true &&
        isStatelessKeyframesState(styleDecl.state) &&
        doesBreakpointApplyTo(
          styleDecl.breakpointId,
          selectedBreakpoint.id,
          breakpoints
        )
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
            <ResettableLabel
              asChild
              color={styleValueSourceColor}
              onReset={hasResettableDeclarations ? handleReset : undefined}
              resetDisabled={readonly}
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
