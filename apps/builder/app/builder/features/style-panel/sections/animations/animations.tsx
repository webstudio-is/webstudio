import { useEffect, useId, useState } from "react";
import { useStore } from "@nanostores/react";
import { matchSorter } from "match-sorter";
import {
  ComboboxAnchor,
  ComboboxContent,
  ComboboxListbox,
  ComboboxListboxItem,
  ComboboxRoot,
  ComboboxScrollArea,
  Flex,
  FloatingPanel,
  Grid,
  InputField,
  InteractiveListArrowFocus,
  InteractiveListItem,
  Label,
  NestedInputButton,
  ScrollArea,
  SectionTitle,
  SectionTitleButton,
  SmallIconButton,
  SmallToggleButton,
  theme,
  useCombobox,
} from "@webstudio-is/design-system";
import {
  EyeClosedIcon,
  EyeOpenIcon,
  MinusIcon,
  PlusIcon,
} from "@webstudio-is/icons";
import { keywordValues, propertyDescriptions } from "@webstudio-is/css-data";
import {
  isValidKeyframesName,
  toKeyframesProperty,
  type CssProperty,
  type KeyframesValue,
  type StyleValue,
} from "@webstudio-is/css-engine";
import { getStyleDeclKey } from "@webstudio-is/sdk";
import { getUniqueNameWithSuffix } from "@webstudio-is/project-build/runtime";
import {
  CollapsibleSectionRoot,
  useOpenState,
} from "~/builder/shared/collapsible-section";
import {
  $selectedBreakpoint,
  $selectedInstance,
  $selectedOrLastStyleSourceSelector,
} from "~/shared/nano-states";
import { $styles } from "~/shared/sync/data-stores";
import { Keyframes } from "~/builder/shared/keyframes/animation-keyframes";
import { PropertyLabel, PropertySectionLabel } from "../../property-label";
import {
  $availableKeyframeNames,
  $availableKeyframes,
  $availableUnitVariables,
  $availableVariables,
  $cssVarsMap,
  useComputedStyleDecl,
  type AvailableKeyframe,
} from "../../shared/model";
import { useReadonly } from "../../shared/readonly";
import { getDots } from "../../shared/style-section";
import {
  createBatchUpdate,
  deleteProperty,
  resetEphemeralStyles,
  setProperty,
} from "../../shared/use-style-data";
import {
  CssValueInput,
  type IntermediateStyleValue,
} from "../../shared/css-value-input";

export const properties = ["animation-name"] satisfies [
  CssProperty,
  ...CssProperty[],
];

const label = "Animations";

const defaultKeyframesValue: KeyframesValue = {
  type: "keyframes",
  value: [
    { offset: 0, styles: {} },
    { offset: 1, styles: {} },
  ],
};

const getNextAnimationName = (existingNames: Iterable<string>): string => {
  const existing = new Set(existingNames);
  if (existing.has("animation") === false) {
    return "animation";
  }
  return getUniqueNameWithSuffix("animation", existing);
};

const AnimationNameControl = () => {
  const readonly = useReadonly();
  const computedStyleDecl = useComputedStyleDecl("animation-name");
  const value = computedStyleDecl.cascadedValue;
  const setValue = setProperty("animation-name");
  const [intermediateValue, setIntermediateValue] = useState<
    StyleValue | IntermediateStyleValue
  >();

  return (
    <CssValueInput
      styleSource={computedStyleDecl.source.name}
      property="animation-name"
      disabled={readonly}
      placeholder="animation1, animation2"
      value={value}
      intermediateValue={intermediateValue}
      getOptions={() => [
        ...$availableKeyframeNames.get().map((name) => ({
          type: "unparsed" as const,
          value: name,
        })),
        ...(keywordValues["animation-name"] ?? []).map((keyword) => ({
          type: "keyword" as const,
          value: keyword,
        })),
        ...$availableVariables.get(),
      ]}
      onChange={(styleValue) => {
        setIntermediateValue(styleValue);
        if (styleValue === undefined) {
          deleteProperty("animation-name", { isEphemeral: true });
          return;
        }
        if (styleValue.type !== "intermediate") {
          setValue(styleValue, { isEphemeral: true });
        }
      }}
      onHighlight={(styleValue) => {
        if (styleValue !== undefined) {
          setValue(styleValue, { isEphemeral: true });
        } else {
          deleteProperty("animation-name", { isEphemeral: true });
        }
      }}
      onChangeComplete={({ value }) => {
        setIntermediateValue(undefined);
        setValue(value);
      }}
      onAbort={() => {
        deleteProperty("animation-name", { isEphemeral: true });
      }}
      onReset={() => {
        setIntermediateValue(undefined);
        deleteProperty("animation-name");
      }}
    />
  );
};

const KeyframeNameCombobox = ({
  name,
  suggestions,
  existingLocalNames,
  disabled,
  onRename,
}: {
  name: string;
  suggestions: string[];
  existingLocalNames: ReadonlySet<string>;
  disabled: boolean;
  onRename: (nextName: string) => void;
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
      existingLocalNames.has(trimmed)
    ) {
      setIsInvalid(true);
      return;
    }
    setIsInvalid(false);
    setInputValue(trimmed);
    onRename(trimmed);
  };

  const {
    items,
    isOpen,
    getComboboxProps,
    getToggleButtonProps,
    getInputProps,
    getMenuProps,
    getItemProps,
    closeMenu,
  } = useCombobox<string>({
    inputId,
    getItems: () => suggestions,
    value: inputValue,
    selectedItem: name,
    itemToString: (item) => item ?? "",
    onItemSelect: (selected) => {
      commitName(selected);
    },
    onChange: (nextValue) => {
      setInputValue(nextValue ?? "");
      setIsInvalid(false);
    },
    match: (search, itemsToFilter, itemToString) =>
      search === ""
        ? itemsToFilter
        : matchSorter(itemsToFilter, search, { keys: [itemToString] }),
  });

  const inputProps = getInputProps({
    onBlur: () => {
      if (isOpen === false) {
        commitName(inputValue);
      }
    },
    onKeyDown: (event) => {
      event.stopPropagation();
      if (event.key === "Enter" && isOpen === false) {
        commitName(inputValue);
      }
      if (event.key === "Escape") {
        setInputValue(name);
        setIsInvalid(false);
        closeMenu();
      }
    },
  });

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
      <ComboboxRoot open={isOpen && items.length > 0}>
        <div {...getComboboxProps()}>
          <ComboboxAnchor>
            <InputField
              {...inputProps}
              id={inputId}
              disabled={disabled}
              color={isInvalid ? "error" : undefined}
              suffix={
                suggestions.length > 0 ? (
                  <NestedInputButton
                    {...(disabled ? {} : getToggleButtonProps())}
                    disabled={disabled}
                    data-state={isOpen ? "open" : "closed"}
                    tabIndex={-1}
                  />
                ) : undefined
              }
            />
          </ComboboxAnchor>
          <ComboboxContent align="end" sideOffset={5}>
            <ComboboxListbox {...getMenuProps()}>
              <ComboboxScrollArea>
                {items.map((item, index) => (
                  <ComboboxListboxItem
                    {...getItemProps({ item, index })}
                    key={item}
                    selected={item === name}
                  >
                    {item}
                  </ComboboxListboxItem>
                ))}
              </ComboboxScrollArea>
            </ComboboxListbox>
          </ComboboxContent>
        </div>
      </ComboboxRoot>
    </Grid>
  );
};

const KeyframeDefinitionItem = ({
  definition,
  index,
  suggestions,
  existingLocalNames,
  isLocal,
  isOpen,
  readonly,
  onOpenChange,
  onRename,
}: {
  definition: AvailableKeyframe;
  index: number;
  suggestions: string[];
  existingLocalNames: ReadonlySet<string>;
  isLocal: boolean;
  isOpen: boolean;
  readonly: boolean;
  onOpenChange: (open: boolean) => void;
  onRename: (oldName: string, newName: string) => void;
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
            <KeyframeNameCombobox
              name={name}
              suggestions={suggestions}
              existingLocalNames={existingLocalNames}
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
                  setProperty(property)(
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
                setProperty(property)({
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
                deleteProperty(property);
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
  const readonly = useReadonly();
  const selectedInstance = useStore($selectedInstance);
  const selectedBreakpoint = useStore($selectedBreakpoint);
  const styleSourceSelector = useStore($selectedOrLastStyleSourceSelector);
  const styles = useStore($styles);
  const availableKeyframes = useStore($availableKeyframes);
  const animationNameDecl = useComputedStyleDecl("animation-name");

  useEffect(() => {
    setOpenDefinitionName(undefined);
  }, [selectedInstance?.id]);

  const instanceDefinitions = availableKeyframes.filter(
    (definition) =>
      selectedInstance !== undefined &&
      definition.declaration.source.instanceId === selectedInstance.id
  );

  const localKeyframeNames = new Set<string>();
  if (selectedBreakpoint !== undefined && styleSourceSelector !== undefined) {
    for (const definition of instanceDefinitions) {
      const key = getStyleDeclKey({
        styleSourceId: styleSourceSelector.styleSourceId,
        breakpointId: selectedBreakpoint.id,
        state: styleSourceSelector.state,
        property: definition.property,
      });
      if (styles.has(key)) {
        localKeyframeNames.add(definition.name);
      }
    }
  }

  const inScopeNames = availableKeyframes.map((definition) => definition.name);
  const sectionDecls = [
    animationNameDecl,
    ...instanceDefinitions.map((definition) => definition.declaration),
  ];
  const sectionProperties: [CssProperty, ...CssProperty[]] = [
    "animation-name",
    ...instanceDefinitions.map((definition) => definition.property),
  ];
  const dots = getDots(sectionDecls);

  const handleAdd = () => {
    setIsOpen(true);
    const nextName = getNextAnimationName(inScopeNames);
    setProperty(toKeyframesProperty(nextName))(defaultKeyframesValue);
    setOpenDefinitionName(nextName);
  };

  const handleRename = (oldName: string, newName: string) => {
    const existing = instanceDefinitions.find((item) => item.name === oldName);
    if (existing === undefined) {
      return;
    }
    const batch = createBatchUpdate();
    if (localKeyframeNames.has(oldName)) {
      batch.deleteProperty(toKeyframesProperty(oldName));
    }
    batch.setProperty(toKeyframesProperty(newName))(existing.value);
    batch.publish();
    if (openDefinitionName === oldName) {
      setOpenDefinitionName(newName);
    }
  };

  return (
    <CollapsibleSectionRoot
      fullWidth
      label={label}
      isOpen={isOpen}
      onOpenChange={setIsOpen}
      trigger={
        <SectionTitle
          inactive={dots.length === 0}
          collapsible
          dots={dots}
          suffix={
            <SectionTitleButton
              disabled={readonly}
              prefix={<PlusIcon />}
              onClick={handleAdd}
            />
          }
        >
          <PropertySectionLabel
            label={label}
            description={propertyDescriptions.animation}
            properties={sectionProperties}
          />
        </SectionTitle>
      }
    >
      <Flex gap={1} direction="column">
        {instanceDefinitions.length > 0 && (
          <InteractiveListArrowFocus>
            <Flex direction="column">
              {instanceDefinitions.map((definition, index) => (
                <KeyframeDefinitionItem
                  key={definition.name}
                  definition={definition}
                  index={index}
                  suggestions={inScopeNames}
                  existingLocalNames={localKeyframeNames}
                  isLocal={localKeyframeNames.has(definition.name)}
                  isOpen={openDefinitionName === definition.name}
                  readonly={readonly}
                  onOpenChange={(open) => {
                    setOpenDefinitionName(open ? definition.name : undefined);
                  }}
                  onRename={handleRename}
                />
              ))}
            </Flex>
          </InteractiveListArrowFocus>
        )}
        <Grid
          css={{
            paddingInline: theme.panel.paddingInline,
            gridTemplateColumns: `1fr ${theme.spacing[23]}`,
          }}
        >
          <PropertyLabel
            label="Name"
            description={propertyDescriptions.animationName}
            properties={["animation-name"]}
          />
          <AnimationNameControl />
        </Grid>
      </Flex>
    </CollapsibleSectionRoot>
  );
};

export const __testing__ = {
  getNextAnimationName,
};
