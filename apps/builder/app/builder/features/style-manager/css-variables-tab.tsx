import { useState } from "react";
import {
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Flex,
  InputField,
  Label,
  PanelContent,
  ScrollAreaNative,
  Select,
  Text,
  css,
  cssVar,
  textVariants,
  theme,
} from "@webstudio-is/design-system";
import { cssVariableTypes, type CssVariableType } from "@webstudio-is/sdk";
import type { CustomProperty } from "@webstudio-is/css-engine";
import { DeleteCssVariableDialog } from "~/builder/shared/css-variable-utils";
import {
  CSS_VARIABLE_TYPE_LABELS,
  STYLE_MANAGER_COPY,
} from "./style-manager-copy";
import {
  defineRootCssVariable,
  deleteCssVariable,
  renameCssVariable,
  setCssVariableDefinitionType,
} from "./style-manager-actions";
import type {
  StyleManagerCssVariableDefinition,
  StyleManagerCssVariableEntry,
} from "./style-manager-state";
import { CssVariableDefinitionValueEditor } from "./style-value-control-map";

const NONE_TYPE_OPTION = "__none__";
const SUGGESTED_TYPE_PREFIX = "__suggested__:";

const variableCardStyle = css({
  borderRadius: theme.borderRadius[4],
  border: `1px solid ${cssVar("--border-default")}`,
  backgroundColor: cssVar("--background-primary"),
  padding: theme.spacing[4],
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing[3],
  minWidth: 0,
});

const definitionBoxStyle = css({
  borderRadius: theme.borderRadius[4],
  backgroundColor: cssVar("--background-secondary"),
  padding: theme.spacing[3],
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing[2],
  minWidth: 0,
});

const suggestedTypeHintStyle = css({
  all: "unset",
  ...textVariants.regular,
  boxSizing: "border-box",
  cursor: "pointer",
  backgroundColor: "transparent",
  color: cssVar("--foreground-secondary"),
  borderRadius: theme.borderRadius[2],
  "&:hover": {
    color: cssVar("--foreground-primary"),
    textDecoration: "underline",
  },
  "&:focus-visible": {
    color: cssVar("--foreground-primary"),
    outline: `1px solid ${cssVar("--border-focus")}`,
    outlineOffset: "2px",
  },
});

const getTypeSelectOptions = (suggestedType: CssVariableType | undefined) => {
  const options: string[] = [NONE_TYPE_OPTION];
  if (suggestedType !== undefined) {
    options.push(`${SUGGESTED_TYPE_PREFIX}${suggestedType}`);
  }
  for (const typeKey of cssVariableTypes) {
    options.push(typeKey);
  }
  return options;
};

const getTypeOptionLabel = (option: string): string => {
  if (option === NONE_TYPE_OPTION) {
    return STYLE_MANAGER_COPY.typeSelector.none;
  }
  if (option.startsWith(SUGGESTED_TYPE_PREFIX)) {
    const typeKey = option.slice(
      SUGGESTED_TYPE_PREFIX.length
    ) as CssVariableType;
    return STYLE_MANAGER_COPY.typeSelector.suggested(
      CSS_VARIABLE_TYPE_LABELS[typeKey]
    );
  }
  return CSS_VARIABLE_TYPE_LABELS[option as CssVariableType] ?? option;
};

const CssVariableDefinitionRow = ({
  definition,
}: {
  definition: StyleManagerCssVariableDefinition;
}) => {
  const options = getTypeSelectOptions(
    definition.type === undefined ? definition.suggestedType : undefined
  );
  const selectedValue = definition.type ?? NONE_TYPE_OPTION;
  const sourceLabel = definition.isRoot ? ":root" : definition.styleSourceName;
  const scopeMeta = [sourceLabel, definition.breakpointId, definition.state]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className={definitionBoxStyle()}>
      <Flex align="center" justify="between" gap="2" wrap="wrap">
        <Text color="subtle" truncate>
          {scopeMeta}
        </Text>
        {definition.type === undefined &&
          definition.suggestedType !== undefined && (
            <button
              type="button"
              className={suggestedTypeHintStyle()}
              onClick={() =>
                setCssVariableDefinitionType({
                  property: definition.property,
                  styleSourceId: definition.styleSourceId,
                  instanceId: definition.instanceIds[0],
                  breakpointId: definition.breakpointId,
                  state: definition.state,
                  type: definition.suggestedType,
                })
              }
            >
              {STYLE_MANAGER_COPY.typeSelector.suggested(
                CSS_VARIABLE_TYPE_LABELS[definition.suggestedType]
              )}
            </button>
          )}
      </Flex>

      <Flex direction="column" gap="2" css={{ minWidth: 0 }}>
        <Flex align="center" gap="2" wrap="wrap">
          <Label
            css={{
              minWidth: 36,
              flexShrink: 0,
            }}
          >
            {STYLE_MANAGER_COPY.typeSelector.label}
          </Label>
          <Box css={{ flexGrow: 1, minWidth: 110 }}>
            <Select
              fullWidth
              aria-label={`${definition.property} (${scopeMeta}) ${STYLE_MANAGER_COPY.typeSelector.label}`}
              options={options}
              value={selectedValue}
              getLabel={getTypeOptionLabel}
              onChange={(nextOption) => {
                if (nextOption === NONE_TYPE_OPTION) {
                  setCssVariableDefinitionType({
                    property: definition.property,
                    styleSourceId: definition.styleSourceId,
                    instanceId: definition.instanceIds[0],
                    breakpointId: definition.breakpointId,
                    state: definition.state,
                    type: null,
                  });
                  return;
                }
                const resolvedType = nextOption.startsWith(
                  SUGGESTED_TYPE_PREFIX
                )
                  ? (nextOption.slice(
                      SUGGESTED_TYPE_PREFIX.length
                    ) as CssVariableType)
                  : (nextOption as CssVariableType);
                setCssVariableDefinitionType({
                  property: definition.property,
                  styleSourceId: definition.styleSourceId,
                  instanceId: definition.instanceIds[0],
                  breakpointId: definition.breakpointId,
                  state: definition.state,
                  type: resolvedType,
                });
              }}
            />
          </Box>
        </Flex>

        <Box css={{ minWidth: 0 }}>
          <CssVariableDefinitionValueEditor
            property={definition.property}
            styleSourceId={definition.styleSourceId}
            instanceId={definition.instanceIds[0]}
            breakpointId={definition.breakpointId}
            state={definition.state}
            aria-label={`${definition.property} (${scopeMeta}) value`}
          />
        </Box>
      </Flex>
    </div>
  );
};

export type CssVariablesContentProps = {
  baseBreakpointId: string;
  filteredCssVariables: ReadonlyArray<StyleManagerCssVariableEntry>;
  createOpen: boolean;
  onCreateOpenChange: (open: boolean) => void;
  embedded?: boolean;
};

export const CssVariablesContent = ({
  baseBreakpointId,
  filteredCssVariables,
  createOpen,
  onCreateOpenChange,
  embedded = false,
}: CssVariablesContentProps) => {
  const [newVarName, setNewVarName] = useState("--");
  const [newVarValue, setNewVarValue] = useState("");
  const [newVarType, setNewVarType] = useState<string>(NONE_TYPE_OPTION);
  const [newVarError, setNewVarError] = useState<string>();

  const [renamingProperty, setRenamingProperty] = useState<
    CustomProperty | undefined
  >();
  const [renameInput, setRenameInput] = useState("");
  const [renameError, setRenameError] = useState<string>();
  const [deletingProperty, setDeletingProperty] = useState<
    { property: CustomProperty } | undefined
  >();

  const handleCreateVariable = () => {
    const trimmedValue = newVarValue.trim();
    if (trimmedValue.length === 0) {
      setNewVarError("Value cannot be empty");
      return;
    }
    const type =
      newVarType === NONE_TYPE_OPTION
        ? undefined
        : (newVarType as CssVariableType);
    const error = defineRootCssVariable({
      name: newVarName.trim(),
      value: trimmedValue,
      type,
      breakpointId: baseBreakpointId,
    });
    if (error !== undefined) {
      setNewVarError(error.message);
      return;
    }
    onCreateOpenChange(false);
    setNewVarName("--");
    setNewVarValue("");
    setNewVarType(NONE_TYPE_OPTION);
    setNewVarError(undefined);
  };

  const handleRenameVariable = () => {
    if (renamingProperty === undefined) {
      return;
    }
    const error = renameCssVariable(renamingProperty, renameInput.trim());
    if (error !== undefined) {
      setRenameError(error.message);
      return;
    }
    setRenamingProperty(undefined);
    setRenameInput("");
    setRenameError(undefined);
  };

  const listContent = (
    <Flex
      direction="column"
      gap="3"
      css={
        embedded
          ? undefined
          : {
              paddingInline: theme.panel.paddingInline,
              paddingTop: theme.spacing[4],
              paddingBottom: theme.spacing[6],
            }
      }
    >
      {filteredCssVariables.length === 0 ? (
        <Box css={{ paddingBlock: theme.spacing[6] }}>
          <Text color="subtle">{STYLE_MANAGER_COPY.empty.cssVariables}</Text>
        </Box>
      ) : (
        filteredCssVariables.map((entry) => (
          <div key={entry.property} className={variableCardStyle()}>
            <Flex align="center" justify="between" gap="2">
              <Flex
                direction="column"
                gap="1"
                css={{ minWidth: 0, flexGrow: 1 }}
              >
                <Flex align="center" gap="2" wrap="wrap">
                  <Text variant="monoBold" truncate>
                    {entry.property}
                  </Text>
                  {entry.isUnused && <Chip>Unused</Chip>}
                </Flex>
                <Text color="subtle">
                  {entry.usageCount}{" "}
                  {entry.usageCount === 1 ? "usage" : "usages"}
                </Text>
              </Flex>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    color="ghost"
                    css={{
                      flexShrink: 0,
                      minWidth: 24,
                      paddingInline: theme.spacing[2],
                    }}
                    aria-label={`${entry.property} actions`}
                  >
                    ...
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    onSelect={() => {
                      setRenamingProperty(entry.property);
                      setRenameInput(entry.property);
                      setRenameError(undefined);
                    }}
                  >
                    {STYLE_MANAGER_COPY.actions.rename}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    destructive
                    onSelect={() =>
                      setDeletingProperty({ property: entry.property })
                    }
                  >
                    {STYLE_MANAGER_COPY.actions.delete}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </Flex>

            <Flex direction="column" gap="2">
              {entry.definitions.map((definition) => (
                <CssVariableDefinitionRow
                  key={`${definition.styleSourceId}:${definition.breakpointId}:${definition.state ?? ""}`}
                  definition={definition}
                />
              ))}
            </Flex>
          </div>
        ))
      )}
    </Flex>
  );

  return (
    <>
      {embedded ? (
        listContent
      ) : (
        <ScrollAreaNative css={{ flexGrow: 1, minHeight: 0 }}>
          {listContent}
        </ScrollAreaNative>
      )}

      {/* Create CSS variable dialog */}
      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          onCreateOpenChange(open);
          if (open === false) {
            setNewVarName("--");
            setNewVarValue("");
            setNewVarType(NONE_TYPE_OPTION);
            setNewVarError(undefined);
          }
        }}
      >
        <DialogContent>
          <DialogTitle>{STYLE_MANAGER_COPY.create.cssVariable}</DialogTitle>
          <PanelContent as={Flex} direction="column" gap="3">
            <Flex direction="column" gap="1">
              <Label htmlFor="sm-new-var-name">Name</Label>
              <InputField
                id="sm-new-var-name"
                autoFocus
                text="mono"
                value={newVarName}
                color={newVarError ? "error" : undefined}
                onChange={(event) => {
                  setNewVarName(event.target.value);
                  setNewVarError(undefined);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    handleCreateVariable();
                  }
                }}
              />
            </Flex>
            <Flex direction="column" gap="1">
              <Label htmlFor="sm-new-var-value">Value</Label>
              <InputField
                id="sm-new-var-value"
                text="mono"
                value={newVarValue}
                onChange={(event) => {
                  setNewVarValue(event.target.value);
                  setNewVarError(undefined);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    handleCreateVariable();
                  }
                }}
              />
            </Flex>
            <Flex direction="column" gap="1">
              <Label>{STYLE_MANAGER_COPY.typeSelector.label}</Label>
              <Select
                fullWidth
                aria-label={STYLE_MANAGER_COPY.typeSelector.label}
                options={[NONE_TYPE_OPTION, ...cssVariableTypes]}
                value={newVarType}
                getLabel={getTypeOptionLabel}
                onChange={setNewVarType}
              />
            </Flex>
            {newVarError && (
              <Text color="destructive" variant="monoBold">
                {newVarError}
              </Text>
            )}
          </PanelContent>
          <DialogActions>
            <Button color="primary" onClick={handleCreateVariable}>
              {STYLE_MANAGER_COPY.actions.create}
            </Button>
            <DialogClose>
              <Button color="ghost">{STYLE_MANAGER_COPY.actions.cancel}</Button>
            </DialogClose>
          </DialogActions>
        </DialogContent>
      </Dialog>

      {/* Rename CSS variable dialog */}
      <Dialog
        open={renamingProperty !== undefined}
        onOpenChange={(open) => {
          if (open === false) {
            setRenamingProperty(undefined);
          }
        }}
      >
        <DialogContent>
          <DialogTitle>Rename CSS variable</DialogTitle>
          <PanelContent as={Flex} direction="column" gap="2">
            <InputField
              autoFocus
              text="mono"
              aria-label="Rename CSS variable"
              value={renameInput}
              color={renameError ? "error" : undefined}
              onChange={(event) => {
                setRenameInput(event.target.value);
                setRenameError(undefined);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  handleRenameVariable();
                }
              }}
            />
            {renameError && (
              <Text color="destructive" variant="monoBold">
                {renameError}
              </Text>
            )}
          </PanelContent>
          <DialogActions>
            <Button color="primary" onClick={handleRenameVariable}>
              {STYLE_MANAGER_COPY.actions.rename}
            </Button>
            <DialogClose>
              <Button color="ghost">{STYLE_MANAGER_COPY.actions.cancel}</Button>
            </DialogClose>
          </DialogActions>
        </DialogContent>
      </Dialog>

      <DeleteCssVariableDialog
        cssVariable={deletingProperty}
        onClose={() => setDeletingProperty(undefined)}
        onConfirm={(property) => deleteCssVariable(property)}
      />
    </>
  );
};
