import { Fragment, useId, useRef, useState, type ReactNode } from "react";
import {
  calcKeyframeOffsets,
  type StyleValue,
  type CssProperty,
  type VarValue,
  toValue,
} from "@webstudio-is/css-engine";
import {
  Grid,
  Label,
  Tooltip,
  theme,
  SectionTitle,
  SectionTitleButton,
  SectionTitleLabel,
  FloatingPanel,
  InteractiveListItem,
  SmallIconButton,
  InteractiveListArrowFocus,
} from "@webstudio-is/design-system";
import { MinusIcon, PlusIcon } from "@webstudio-is/icons";
import type { AnimationKeyframe } from "@webstudio-is/sdk";
import { LocalStyleBlockEditor } from "~/builder/shared/css-editor/local-style-block-editor";
import { findInsertionIndex, moveItem } from "./keyframe-helpers";
import {
  AnimationTransforms,
  transformProperties,
  type KeyframeCssValueInputComponent,
  type KeyframeIntermediateStyleValue,
} from "./animation-transforms";

const unitOptions = [
  {
    id: "%" as const,
    label: "%",
    type: "unit" as const,
  },
];

const roundOffset = (value: number) => Math.round(value * 1000) / 10;

const OffsetInput = ({
  id,
  value,
  placeholder,
  disabled,
  CssValueInput,
  onChange,
}: {
  id: string;
  value: number | undefined;
  placeholder: number;
  disabled?: boolean;
  CssValueInput: KeyframeCssValueInputComponent;
  onChange: (value: number | undefined) => void;
}) => {
  const [intermediateValue, setIntermediateValue] = useState<
    StyleValue | KeyframeIntermediateStyleValue
  >();

  return (
    <CssValueInput
      id={id}
      disabled={disabled}
      placeholder={
        value === undefined ? `auto (${roundOffset(placeholder)}%)` : "auto"
      }
      getOptions={() => []}
      unitOptions={unitOptions}
      intermediateValue={intermediateValue}
      styleSource="default"
      /* same as offset has 0 - 100% */
      property={"opacity"}
      value={
        value !== undefined
          ? { type: "unit", value: roundOffset(value), unit: "%" }
          : undefined
      }
      onChange={(styleValue) => {
        if (styleValue === undefined) {
          setIntermediateValue(styleValue);
          return;
        }

        const clampedStyleValue = { ...styleValue };
        if (
          clampedStyleValue.type === "unit" &&
          clampedStyleValue.unit === "%"
        ) {
          clampedStyleValue.value = Math.min(
            100,
            Math.max(0, clampedStyleValue.value)
          );
        }

        setIntermediateValue(clampedStyleValue);
      }}
      onHighlight={(_styleValue) => {
        /* @todo: think about preview */
      }}
      onChangeComplete={(event) => {
        setIntermediateValue(undefined);

        if (event.value.type === "unit" && event.value.unit === "%") {
          onChange(Math.min(100, Math.max(0, event.value.value)) / 100);
          return;
        }

        setIntermediateValue({
          type: "invalid",
          value: toValue(event.value),
        });
      }}
      onAbort={() => {
        /* @todo: allow to change some ephemeral property to see the result in action */
      }}
      onReset={() => {
        setIntermediateValue(undefined);
        onChange(undefined);
      }}
    />
  );
};

const Keyframe = ({
  value,
  index,
  offsetPlaceholder,
  disabled,
  CssValueInput,
  getCssVars,
  getAvailableVariables,
  getAvailableUnitVariables,
  onChange,
  onResetPreview,
  onDelete,
}: {
  value: AnimationKeyframe;
  index: number;
  offsetPlaceholder: number;
  disabled?: boolean;
  CssValueInput: KeyframeCssValueInputComponent;
  getCssVars: () => Map<string, string>;
  getAvailableVariables: () => ReadonlyArray<{ value: string }>;
  getAvailableUnitVariables: () => VarValue[];
  onChange: (value: AnimationKeyframe, isEphemeral: boolean) => void;
  onResetPreview: () => void;
  onDelete: () => void;
}) => {
  const offsetId = useId();
  const localStyles = new Map(
    (Object.entries(value.styles) as [CssProperty, StyleValue][]).filter(
      ([property]) => !transformProperties.includes(property)
    )
  );
  const mergeStyles = (styles: Map<CssProperty, StyleValue>) => {
    const transforms = Object.fromEntries(
      (Object.entries(value.styles) as [CssProperty, StyleValue][]).filter(
        ([property]) => transformProperties.includes(property)
      )
    );
    return { ...transforms, ...Object.fromEntries(styles) };
  };

  return (
    <FloatingPanel
      title="Keyframe"
      content={
        <Grid css={{ paddingBlock: theme.panel.paddingBlock }}>
          <Grid
            gap={1}
            align="center"
            css={{
              gridTemplateColumns: `1fr ${theme.spacing[22]}`,
              paddingInline: theme.panel.paddingInline,
            }}
          >
            <Label htmlFor={offsetId}>Offset</Label>
            <OffsetInput
              id={offsetId}
              value={value.offset}
              placeholder={offsetPlaceholder}
              disabled={disabled}
              CssValueInput={CssValueInput}
              onChange={(offset) => {
                onChange({ ...value, offset }, false);
              }}
            />
          </Grid>

          <AnimationTransforms
            styles={value.styles}
            disabled={disabled}
            CssValueInput={CssValueInput}
            getAvailableUnitVariables={getAvailableUnitVariables}
            onUpdate={(property, newValue, options) => {
              const styles = { ...value.styles, [property]: newValue };
              onChange({ ...value, styles }, options?.isEphemeral ?? false);
            }}
            onDelete={(property, options) => {
              if (options?.isEphemeral === true) {
                onResetPreview();
                return;
              }
              const styles = { ...value.styles };
              delete styles[property];
              onChange({ ...value, styles }, false);
            }}
          />

          <LocalStyleBlockEditor
            styles={localStyles}
            placeholderText="Add styles"
            readonly={disabled}
            cssVars={getCssVars()}
            availableVariables={getAvailableVariables()}
            onPreview={(styles) => {
              if (styles === undefined) {
                onResetPreview();
              } else {
                onChange({ ...value, styles: mergeStyles(styles) }, true);
              }
            }}
            onApply={(styles) => {
              onChange({ ...value, styles: mergeStyles(styles) }, false);
            }}
          />
        </Grid>
      }
    >
      <InteractiveListItem
        id={offsetPlaceholder.toString()}
        index={index}
        label={
          <Label truncate>
            {value.offset !== undefined
              ? `${roundOffset(value.offset)}%`
              : `auto (${roundOffset(offsetPlaceholder)}%)`}
          </Label>
        }
        buttons={
          <Tooltip content="Remove keyframe">
            <SmallIconButton
              variant="destructive"
              disabled={disabled}
              tabIndex={-1}
              icon={<MinusIcon />}
              onClick={onDelete}
            />
          </Tooltip>
        }
      ></InteractiveListItem>
    </FloatingPanel>
  );
};

export const Keyframes = ({
  value: keyframes,
  disabled,
  header,
  CssValueInput,
  getCssVars,
  getAvailableVariables,
  getAvailableUnitVariables,
  onChange,
}: {
  value: AnimationKeyframe[];
  disabled?: boolean;
  header?: ReactNode;
  CssValueInput: KeyframeCssValueInputComponent;
  getCssVars: () => Map<string, string>;
  getAvailableVariables: () => ReadonlyArray<{ value: string }>;
  getAvailableUnitVariables: () => VarValue[];
  onChange: ((value: undefined, isEphemeral: true) => void) &
    ((value: AnimationKeyframe[], isEphemeral: boolean) => void);
}) => {
  // To preserve focus on children swap
  const keyRefs = useRef(
    Array.from({ length: keyframes.length }, (_, index) => index)
  );

  if (keyframes.length !== keyRefs.current.length) {
    keyRefs.current = Array.from(
      { length: keyframes.length },
      (_, index) => index
    );
  }

  const offsets = calcKeyframeOffsets(keyframes);

  return (
    <div>
      <SectionTitle
        collapsible={false}
        suffix={
          <SectionTitleButton
            disabled={disabled}
            tabIndex={0}
            prefix={<PlusIcon />}
            onClick={() => {
              onChange(
                [...keyframes, { offset: undefined, styles: {} }],
                false
              );
              keyRefs.current = [...keyRefs.current, keyframes.length];
            }}
          />
        }
      >
        <SectionTitleLabel>Keyframes</SectionTitleLabel>
      </SectionTitle>
      {header}
      <InteractiveListArrowFocus>
        {keyframes.map((value, index) => (
          <Fragment key={keyRefs.current[index]}>
            <Keyframe
              value={value}
              index={index}
              offsetPlaceholder={offsets[index]}
              disabled={disabled}
              CssValueInput={CssValueInput}
              getCssVars={getCssVars}
              getAvailableVariables={getAvailableVariables}
              getAvailableUnitVariables={getAvailableUnitVariables}
              onChange={(newValue, isEphemeral) => {
                let newValues = [...keyframes];
                newValues[index] = newValue;

                const { offset } = newValue;
                if (offset === undefined) {
                  onChange(newValues, isEphemeral);
                  return;
                }

                const insertionIndex = findInsertionIndex(newValues, index);
                newValues = moveItem(newValues, index, insertionIndex);
                keyRefs.current = moveItem(
                  keyRefs.current,
                  index,
                  insertionIndex
                );

                onChange(newValues, isEphemeral);
              }}
              onResetPreview={() => onChange(undefined, true)}
              onDelete={() => {
                const newValues = [...keyframes];
                newValues.splice(index, 1);
                onChange(newValues, false);
              }}
            />
          </Fragment>
        ))}
      </InteractiveListArrowFocus>
    </div>
  );
};
