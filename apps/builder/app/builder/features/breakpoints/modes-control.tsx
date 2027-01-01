import { Fragment, useMemo, useState } from "react";
import { useStore } from "@nanostores/react";
import {
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Flex,
  IconButton,
  InputField,
  PanelContent,
  PanelTitle,
  Popover,
  PopoverContent,
  PopoverSeparator,
  PopoverTrigger,
  Separator,
  Text,
  theme,
  toast,
} from "@webstudio-is/design-system";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  PlusIcon,
  SettingsIcon,
  TrashIcon,
} from "@webstudio-is/icons";
import {
  ROOT_INSTANCE_ID,
  deriveModeAttributeName,
  isSafeModeAttributeValue,
  type StyleManagerMode,
} from "@webstudio-is/sdk";
import {
  getStyleModeDeleteImpact,
  type StyleModeDeleteImpact,
} from "@webstudio-is/project-build/runtime";
import {
  $selectedInstance,
  $styleManagerModes,
  $styleManagerSettings,
  $validSelectedModeIds,
  toggleSelectedMode,
} from "~/shared/nano-states";
import { $projectSettings, $props, $styles } from "~/shared/sync/data-stores";
import { executeRuntimeMutation } from "~/shared/instance-utils/data";
import { STYLE_MANAGER_COPY } from "../style-manager/style-manager-copy";

type ModeGroup = {
  attribute: string;
  label: string;
  modes: StyleManagerMode[];
};

const groupModesByAttribute = (
  modes: readonly StyleManagerMode[]
): ModeGroup[] => {
  const groups = new Map<string, ModeGroup>();
  for (const mode of modes) {
    const attribute = deriveModeAttributeName(mode.name) ?? `data-${mode.name}`;
    let group = groups.get(attribute);
    if (group === undefined) {
      group = { attribute, label: mode.name, modes: [] };
      groups.set(attribute, group);
    }
    group.modes.push(mode);
  }
  return Array.from(groups.values());
};

const ModeDeleteConfirmationDialog = ({
  impact,
  onCancel,
  onConfirm,
}: {
  impact: StyleModeDeleteImpact | undefined;
  onCancel: () => void;
  onConfirm: (modeId: string) => void;
}) => {
  return (
    <Dialog
      open={impact !== undefined}
      onOpenChange={(isOpen) => {
        if (!isOpen) {
          onCancel();
        }
      }}
    >
      <DialogContent>
        <DialogTitle>{STYLE_MANAGER_COPY.modes.deleteTitle}</DialogTitle>
        {impact && (
          <Flex gap="2" direction="column" css={{ padding: theme.spacing[5] }}>
            <Text>
              {STYLE_MANAGER_COPY.modes.deleteBody(
                `${impact.modeName}=${impact.modeValue}`
              )}
            </Text>
            <Text color="subtle">
              {STYLE_MANAGER_COPY.modes.deleteImpact(
                impact.singleDeclarationCount,
                impact.combinedDeclarationCount
              )}
            </Text>
          </Flex>
        )}
        <DialogActions>
          <Button
            color="destructive"
            onClick={() => {
              if (impact) {
                onConfirm(impact.modeId);
              }
            }}
          >
            {STYLE_MANAGER_COPY.actions.delete}
          </Button>
          <Button autoFocus onClick={onCancel}>
            {STYLE_MANAGER_COPY.actions.cancel}
          </Button>
        </DialogActions>
      </DialogContent>
    </Dialog>
  );
};

const ModeEditorRow = ({
  mode,
  index,
  total,
  isSiteDefault,
  onToggleSiteDefault,
  onMove,
  onRequestDelete,
}: {
  mode: StyleManagerMode;
  index: number;
  total: number;
  isSiteDefault: boolean;
  onToggleSiteDefault: () => void;
  onMove: (nextIndex: number) => void;
  onRequestDelete: () => void;
}) => {
  const [name, setName] = useState(mode.name);
  const [value, setValue] = useState(mode.value);

  const derivedAttr = deriveModeAttributeName(name);
  const isNameValid = derivedAttr !== undefined;
  const isValueValid = isSafeModeAttributeValue(value.trim());

  const commit = () => {
    const trimmedName = name.trim();
    const trimmedValue = value.trim();
    if (trimmedName === mode.name && trimmedValue === mode.value) {
      return;
    }
    if (
      !deriveModeAttributeName(trimmedName) ||
      !isSafeModeAttributeValue(trimmedValue)
    ) {
      setName(mode.name);
      setValue(mode.value);
      return;
    }
    try {
      const mutation = executeRuntimeMutation({
        id: "styleManager.updateMode",
        input: {
          modeId: mode.id,
          name: trimmedName,
          value: trimmedValue,
        },
      });
      const unrewritten = mutation?.result.unrewrittenReferences ?? [];
      if (unrewritten.length > 0) {
        toast.warn(
          `${unrewritten.length} custom code or binding references were not automatically rewritten.`
        );
      }
    } catch (error) {
      setName(mode.name);
      setValue(mode.value);
      toast.error(
        error instanceof Error ? error.message : "Could not update mode."
      );
    }
  };

  return (
    <Flex direction="column" gap="2">
      <Flex gap="1" align="center">
        <InputField
          aria-label="Mode name"
          placeholder={STYLE_MANAGER_COPY.modes.namePlaceholder}
          value={name}
          color={isNameValid ? undefined : "error"}
          onChange={(event) => setName(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              commit();
            }
          }}
        />
        <InputField
          aria-label="Mode value"
          placeholder={STYLE_MANAGER_COPY.modes.valuePlaceholder}
          value={value}
          color={isValueValid ? undefined : "error"}
          onChange={(event) => setValue(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              commit();
            }
          }}
        />
        <IconButton
          aria-label={STYLE_MANAGER_COPY.modes.moveUp}
          disabled={index === 0}
          onClick={() => onMove(index - 1)}
        >
          <ArrowUpIcon />
        </IconButton>
        <IconButton
          aria-label={STYLE_MANAGER_COPY.modes.moveDown}
          disabled={index === total - 1}
          onClick={() => onMove(index + 1)}
        >
          <ArrowDownIcon />
        </IconButton>
        <IconButton
          aria-label={`Delete mode ${mode.name} ${mode.value}`}
          onClick={onRequestDelete}
        >
          <TrashIcon />
        </IconButton>
      </Flex>
      <Flex justify="between" align="center" gap="2">
        <Text variant="mono" color="subtle" truncate>
          {derivedAttr ? `[${derivedAttr}="${value.trim()}"]` : ""}
        </Text>
        <Flex as="label" align="center" gap="1" css={{ cursor: "pointer" }}>
          <Checkbox
            checked={isSiteDefault}
            onCheckedChange={onToggleSiteDefault}
            aria-label={`${STYLE_MANAGER_COPY.modes.siteDefault} ${mode.name} ${mode.value}`}
          />
          <Text color="subtle">{STYLE_MANAGER_COPY.modes.siteDefault}</Text>
        </Flex>
      </Flex>
    </Flex>
  );
};

export const ModesControl = ({
  showElementScope = false,
}: {
  showElementScope?: boolean;
}) => {
  const settings = useStore($styleManagerSettings);
  const modes = useStore($styleManagerModes);
  const selectedModeIds = useStore($validSelectedModeIds);
  const selectedInstance = useStore($selectedInstance);
  const propsMap = useStore($props);
  const [manageOpen, setManageOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newValue, setNewValue] = useState("");
  const [deleteImpact, setDeleteImpact] = useState<
    StyleModeDeleteImpact | undefined
  >();

  const groupedModes = useMemo(() => groupModesByAttribute(modes), [modes]);
  const selectedModeById = useMemo(
    () => new Map(modes.map((mode) => [mode.id, mode])),
    [modes]
  );

  const activeSummary = useMemo(() => {
    if (selectedModeIds.length === 0) {
      return STYLE_MANAGER_COPY.modes.label;
    }
    return selectedModeIds
      .map((id) => {
        const mode = selectedModeById.get(id);
        return mode ? `${mode.name}:${mode.value}` : undefined;
      })
      .filter((label): label is string => label !== undefined)
      .join(" + ");
  }, [selectedModeIds, selectedModeById]);

  const elementModeProps = useMemo(() => {
    const map = new Map<string, string>();
    if (
      !showElementScope ||
      !selectedInstance ||
      selectedInstance.id === ROOT_INSTANCE_ID
    ) {
      return map;
    }
    for (const prop of propsMap.values()) {
      if (
        prop.instanceId === selectedInstance.id &&
        prop.type === "string" &&
        prop.name.startsWith("data-")
      ) {
        map.set(prop.name, prop.value);
      }
    }
    return map;
  }, [showElementScope, selectedInstance, propsMap]);

  const handleCreateMode = () => {
    const trimmedName = newName.trim();
    const trimmedValue = newValue.trim();
    if (!trimmedName || !trimmedValue) {
      return;
    }
    try {
      executeRuntimeMutation({
        id: "styleManager.createMode",
        input: { name: trimmedName, value: trimmedValue },
      });
      setNewName("");
      setNewValue("");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not create mode."
      );
    }
  };

  const handleToggleSiteDefault = (mode: StyleManagerMode) => {
    const attr = deriveModeAttributeName(mode.name);
    if (!attr) {
      return;
    }
    const current = settings.siteModeIds;
    const isCurrentlyDefault = current.includes(mode.id);
    const next = isCurrentlyDefault
      ? current.filter((id) => id !== mode.id)
      : [
          ...current.filter((id) => {
            const other = selectedModeById.get(id);
            return (
              other !== undefined &&
              deriveModeAttributeName(other.name) !== attr
            );
          }),
          mode.id,
        ];
    executeRuntimeMutation({
      id: "styleManager.setSiteModes",
      input: { modeIds: next },
    });
  };

  const handleSetElementMode = (
    attribute: string,
    value: string | undefined
  ) => {
    if (!selectedInstance || selectedInstance.id === ROOT_INSTANCE_ID) {
      return;
    }
    if (value === undefined) {
      executeRuntimeMutation({
        id: "instances.deleteProps",
        input: {
          deletions: [{ instanceId: selectedInstance.id, name: attribute }],
        },
      });
      return;
    }
    executeRuntimeMutation({
      id: "instances.updateProps",
      input: {
        updates: [
          {
            instanceId: selectedInstance.id,
            name: attribute,
            type: "string",
            value,
          },
        ],
      },
    });
  };

  const handleRequestDelete = (modeId: string) => {
    const projectSettings = $projectSettings.get();
    if (!projectSettings) {
      return;
    }
    const impact = getStyleModeDeleteImpact(
      { projectSettings, styles: $styles.get() },
      modeId
    );
    setDeleteImpact(impact);
  };

  const handleConfirmDelete = (modeId: string) => {
    executeRuntimeMutation({
      id: "styleManager.deleteMode",
      input: { modeId, force: true },
    });
    setDeleteImpact(undefined);
  };

  return (
    <Flex align="center" gap="1">
      {modes.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              color="ghost"
              state={selectedModeIds.length > 0 ? "pressed" : "auto"}
              aria-label={STYLE_MANAGER_COPY.modes.label}
            >
              {activeSummary}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent css={{ width: theme.spacing[30] }}>
            {groupedModes.map((group, groupIndex) => (
              <Fragment key={group.attribute}>
                {groupIndex > 0 && <DropdownMenuSeparator />}
                <DropdownMenuLabel>
                  {group.label} ({group.attribute})
                </DropdownMenuLabel>
                {group.modes.map((mode) => (
                  <DropdownMenuCheckboxItem
                    key={mode.id}
                    checked={selectedModeIds.includes(mode.id)}
                    onSelect={(event) => {
                      event.preventDefault();
                      toggleSelectedMode(mode.id);
                    }}
                  >
                    <Flex justify="between" grow gap="2">
                      <Text truncate>{mode.value}</Text>
                      {settings.siteModeIds.includes(mode.id) && (
                        <Text color="subtle">
                          {STYLE_MANAGER_COPY.modes.siteDefault}
                        </Text>
                      )}
                    </Flex>
                  </DropdownMenuCheckboxItem>
                ))}
              </Fragment>
            ))}
            {showElementScope &&
              selectedInstance &&
              selectedInstance.id !== ROOT_INSTANCE_ID &&
              groupedModes.length > 0 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>
                    {STYLE_MANAGER_COPY.modes.elementScope}
                  </DropdownMenuLabel>
                  {groupedModes.map((group) => {
                    const currentVal = elementModeProps.get(group.attribute);
                    return (
                      <Fragment key={`element:${group.attribute}`}>
                        <DropdownMenuCheckboxItem
                          checked={currentVal === undefined}
                          onSelect={() =>
                            handleSetElementMode(group.attribute, undefined)
                          }
                        >
                          {group.label}: {STYLE_MANAGER_COPY.modes.inherit}
                        </DropdownMenuCheckboxItem>
                        {group.modes.map((mode) => (
                          <DropdownMenuCheckboxItem
                            key={`element:${mode.id}`}
                            checked={currentVal === mode.value}
                            onSelect={() =>
                              handleSetElementMode(group.attribute, mode.value)
                            }
                          >
                            {group.label}: {mode.value}
                          </DropdownMenuCheckboxItem>
                        ))}
                      </Fragment>
                    );
                  })}
                </>
              )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      <Popover open={manageOpen} onOpenChange={setManageOpen} modal>
        <PopoverTrigger asChild>
          <Button
            type="button"
            color="ghost"
            aria-label={STYLE_MANAGER_COPY.modes.manage}
            prefix={<SettingsIcon />}
          >
            {STYLE_MANAGER_COPY.modes.manage}
          </Button>
        </PopoverTrigger>
        <PopoverContent css={{ width: theme.spacing[33] }}>
          <Flex direction="column">
            <PanelTitle css={{ paddingInline: theme.panel.paddingInline }}>
              {STYLE_MANAGER_COPY.modes.manage}
            </PanelTitle>
            <Separator />
            <PanelContent as={Flex} direction="column" gap="2">
              <Flex gap="1" align="center">
                <InputField
                  aria-label="New mode name"
                  placeholder={STYLE_MANAGER_COPY.modes.namePlaceholder}
                  value={newName}
                  onChange={(event) => setNewName(event.target.value)}
                />
                <InputField
                  aria-label="New mode value"
                  placeholder={STYLE_MANAGER_COPY.modes.valuePlaceholder}
                  value={newValue}
                  onChange={(event) => setNewValue(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      handleCreateMode();
                    }
                  }}
                />
                <IconButton
                  aria-label={STYLE_MANAGER_COPY.create.mode}
                  disabled={!newName.trim() || !newValue.trim()}
                  onClick={handleCreateMode}
                >
                  <PlusIcon />
                </IconButton>
              </Flex>
            </PanelContent>
            <Separator />
            <Box css={{ overflow: "auto", maxHeight: "60vh" }}>
              {modes.map((mode, index) => (
                <Fragment key={mode.id}>
                  <PanelContent as={Box}>
                    <ModeEditorRow
                      mode={mode}
                      index={index}
                      total={modes.length}
                      isSiteDefault={settings.siteModeIds.includes(mode.id)}
                      onToggleSiteDefault={() => handleToggleSiteDefault(mode)}
                      onMove={(nextIndex) => {
                        executeRuntimeMutation({
                          id: "styleManager.updateMode",
                          input: { modeId: mode.id, index: nextIndex },
                        });
                      }}
                      onRequestDelete={() => handleRequestDelete(mode.id)}
                    />
                  </PanelContent>
                  {index < modes.length - 1 && <PopoverSeparator />}
                </Fragment>
              ))}
              {modes.length === 0 && (
                <Text color="subtle" css={{ margin: theme.spacing[7] }}>
                  {STYLE_MANAGER_COPY.empty.modes}
                </Text>
              )}
            </Box>
          </Flex>
        </PopoverContent>
      </Popover>

      <ModeDeleteConfirmationDialog
        impact={deleteImpact}
        onCancel={() => setDeleteImpact(undefined)}
        onConfirm={handleConfirmDelete}
      />
    </Flex>
  );
};
