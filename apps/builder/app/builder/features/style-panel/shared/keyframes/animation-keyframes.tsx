import { Fragment, useId, useRef, useState, type ReactNode } from "react";
import {
  isValidSingleEasingValue,
  parseCssValue,
} from "@webstudio-is/css-data";
import {
  COMPOSITE_OPERATIONS,
  calcKeyframeOffsets,
  getKeyframeStopEntries,
  type StyleValue,
  type VarValue,
  toValue,
} from "@webstudio-is/css-engine";
import {
  Grid,
  Label,
  ResettableLabel,
  Select,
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
import {
  type AnimationKeyframe,
  type KeyframeCompositeOperation,
} from "@webstudio-is/sdk";
import { LocalStyleBlockEditor } from "~/builder/shared/css-editor/local-style-block-editor";
import { CssValueInput, type IntermediateStyleValue } from "../css-value-input";
import { moveItem } from "~/shared/array-utils";
import { findInsertionIndex } from "./keyframe-helpers";
import {
  AnimationTransforms,
  isHandledByAnimationTransforms,
} from "./animation-transforms";
import { EasingInput } from "./easing-input";

const unitOptions = [
  {
    id: "%" as const,
    label: "%",
    type: "unit" as const,
  },
];

const roundOffset = (value: number) => Math.round(value * 1000) / 10;

export const OffsetInput = ({
  id,
  label = "Offset",
  value,
  placeholder,
  disabled,
  onChange,
}: {
  id: string;
  label?: string;
  value: number | undefined;
  placeholder: number;
  disabled?: boolean;
  onChange: (value: number | undefined) => void;
}) => {
  const [intermediateValue, setIntermediateValue] = useState<
    StyleValue | IntermediateStyleValue
  >();

  return (
    <CssValueInput
      id={id}
      aria-label={label}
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

type KeyframeEasingStorage = "keyframe" | "style";

const isHandledCssEasingEntry = (
  property: string,
  styleValue: StyleValue
): boolean =>
  property === "animation-timing-function" &&
  isValidSingleEasingValue(toValue(styleValue));

const withoutStyleEasing = (
  styles: Record<string, StyleValue>
): Record<string, StyleValue> => {
  const nextStyles = { ...styles };
  delete nextStyles["animation-timing-function"];
  delete nextStyles.animationTimingFunction;
  return nextStyles;
};

const stripFinalKeyframeEasing = (
  items: AnimationKeyframe[]
): AnimationKeyframe[] => {
  const last = items.at(-1);
  if (last === undefined || last.easing === undefined) {
    return items;
  }
  const { easing: _removed, ...rest } = last;
  return [...items.slice(0, -1), rest];
};

const keyframeCompositeOptions: readonly KeyframeCompositeOperation[] = [
  "auto",
  ...COMPOSITE_OPERATIONS,
];

const Keyframe = ({
  itemId,
  value,
  index,
  offsetPlaceholder,
  disabled,
  getCssVars,
  getAvailableVariables,
  getAvailableUnitVariables,
  showEasing,
  easingStorage,
  showComposite,
  onChange,
  onResetPreview,
  onDelete,
}: {
  itemId: string;
  value: AnimationKeyframe;
  index: number;
  offsetPlaceholder: number;
  disabled?: boolean;
  getCssVars: () => Map<string, string>;
  getAvailableVariables: () => ReadonlyArray<{ value: string }>;
  getAvailableUnitVariables: () => VarValue[];
  showEasing?: boolean;
  easingStorage: KeyframeEasingStorage;
  showComposite?: boolean;
  onChange: (value: AnimationKeyframe, isEphemeral: boolean) => void;
  onResetPreview: () => void;
  onDelete: () => void;
}) => {
  const offsetId = useId();
  const easingId = useId();
  const compositeId = useId();
  const normalizedEntries = getKeyframeStopEntries(value.styles);
  const isCssEasing = showEasing === true && easingStorage === "style";
  const handledCssEasingEntry = isCssEasing
    ? normalizedEntries
        .filter(([property, styleValue]) =>
          isHandledCssEasingEntry(property, styleValue)
        )
        .at(-1)
    : undefined;
  const isHandledByControls = (property: string, styleValue: StyleValue) =>
    isHandledByAnimationTransforms(property, styleValue) ||
    (isCssEasing && isHandledCssEasingEntry(property, styleValue));
  const localStyles = new Map(
    normalizedEntries.filter(
      ([property, styleValue]) => !isHandledByControls(property, styleValue)
    )
  );
  const mergeStyles = (styles: Map<string, StyleValue>) => {
    const controlled = Object.fromEntries(
      normalizedEntries.filter(([property, styleValue]) =>
        isHandledByControls(property, styleValue)
      )
    );
    return { ...controlled, ...Object.fromEntries(styles) };
  };
  const easingValue =
    easingStorage === "style"
      ? handledCssEasingEntry === undefined
        ? undefined
        : toValue(handledCssEasingEntry[1]).trim()
      : value.easing;
  const handleOffsetChange = (offset: number | undefined) => {
    if (offset === undefined) {
      const { offset: _removed, ...rest } = value;
      onChange(rest, false);
      return;
    }
    onChange({ ...value, offset }, false);
  };
  const handleEasingChange = (
    easing: string | undefined,
    isEphemeral: boolean
  ) => {
    if (easing === undefined && isEphemeral) {
      onResetPreview();
      return;
    }
    if (easingStorage === "style") {
      if (easing === undefined && handledCssEasingEntry === undefined) {
        return;
      }
      const nextStyles = withoutStyleEasing(value.styles);
      if (easing !== undefined) {
        nextStyles["animation-timing-function"] = parseCssValue(
          "animation-timing-function",
          easing
        );
      }
      onChange({ ...value, styles: nextStyles }, isEphemeral);
      return;
    }
    if (easing === undefined) {
      const { easing: _removed, ...rest } = value;
      onChange(rest, false);
      return;
    }
    onChange({ ...value, easing }, isEphemeral);
  };
  const handleCompositeChange = (
    composite: KeyframeCompositeOperation | undefined,
    isEphemeral: boolean
  ) => {
    if (composite === undefined && isEphemeral) {
      onResetPreview();
      return;
    }
    const { composite: _removed, ...rest } = value;
    onChange(
      composite === undefined || composite === "auto"
        ? rest
        : { ...rest, composite },
      isEphemeral
    );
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
            <ResettableLabel
              htmlFor={offsetId}
              color={value.offset !== undefined ? "local" : "default"}
              resetDisabled={disabled}
              onReset={
                disabled || value.offset === undefined
                  ? undefined
                  : () => handleOffsetChange(undefined)
              }
            >
              Offset
            </ResettableLabel>
            <OffsetInput
              id={offsetId}
              value={value.offset}
              placeholder={offsetPlaceholder}
              disabled={disabled}
              onChange={handleOffsetChange}
            />
            {showEasing && (
              <>
                <ResettableLabel
                  htmlFor={easingId}
                  color={easingValue !== undefined ? "local" : "default"}
                  resetDisabled={disabled}
                  onReset={
                    disabled || easingValue === undefined
                      ? undefined
                      : () => handleEasingChange(undefined, false)
                  }
                >
                  Easing
                </ResettableLabel>
                <EasingInput
                  id={easingId}
                  aria-label="Easing"
                  value={easingValue}
                  defaultValue={
                    easingStorage === "style" ? undefined : "linear"
                  }
                  disabled={disabled}
                  getAvailableUnitVariables={getAvailableUnitVariables}
                  onChange={handleEasingChange}
                />
              </>
            )}
            {showComposite && (
              <>
                <ResettableLabel
                  htmlFor={compositeId}
                  color={value.composite !== undefined ? "local" : "default"}
                  resetDisabled={disabled}
                  onReset={
                    disabled || value.composite === undefined
                      ? undefined
                      : () => handleCompositeChange(undefined, false)
                  }
                >
                  Composite
                </ResettableLabel>
                <Select
                  id={compositeId}
                  aria-label="Composite"
                  disabled={disabled}
                  options={keyframeCompositeOptions}
                  value={value.composite ?? "auto"}
                  onItemHighlight={(composite) => {
                    handleCompositeChange(composite, true);
                  }}
                  onChange={(composite) => {
                    handleCompositeChange(composite, false);
                  }}
                />
              </>
            )}
          </Grid>

          <AnimationTransforms
            styles={value.styles}
            disabled={disabled}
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
        id={itemId}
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
              aria-label="Remove keyframe"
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
  title,
  header,
  getCssVars,
  getAvailableVariables,
  getAvailableUnitVariables,
  showEasing = false,
  easingStorage = "keyframe",
  showComposite = false,
  onChange,
}: {
  value: AnimationKeyframe[];
  disabled?: boolean;
  title?: ReactNode;
  header?: ReactNode;
  getCssVars: () => Map<string, string>;
  getAvailableVariables: () => ReadonlyArray<{ value: string }>;
  getAvailableUnitVariables: () => VarValue[];
  showEasing?: boolean;
  easingStorage?: KeyframeEasingStorage;
  showComposite?: boolean;
  onChange: ((value: undefined, isEphemeral: true) => void) &
    ((value: AnimationKeyframe[], isEphemeral: boolean) => void);
}) => {
  // To preserve focus and FloatingPanel state on reorder, add, and delete
  const nextKeyRef = useRef(keyframes.length);
  const keyRefs = useRef(
    Array.from({ length: keyframes.length }, (_, index) => index)
  );

  if (keyframes.length !== keyRefs.current.length) {
    if (keyframes.length > keyRefs.current.length) {
      while (keyRefs.current.length < keyframes.length) {
        keyRefs.current.push(nextKeyRef.current++);
      }
    } else {
      keyRefs.current = keyRefs.current.slice(0, keyframes.length);
    }
  }

  const offsets = calcKeyframeOffsets(keyframes);

  return (
    <div>
      <SectionTitle
        collapsible={false}
        data-state="open"
        suffix={
          <SectionTitleButton
            aria-label="Add keyframe stop"
            disabled={disabled}
            tabIndex={0}
            prefix={<PlusIcon />}
            onClick={() => {
              keyRefs.current = [...keyRefs.current, nextKeyRef.current++];
              onChange(
                [...keyframes, { offset: undefined, styles: {} }],
                false
              );
            }}
          />
        }
      >
        {title ?? <SectionTitleLabel>Keyframes</SectionTitleLabel>}
      </SectionTitle>
      {header}
      <InteractiveListArrowFocus>
        {keyframes.map((value, index) => {
          const stableKey = keyRefs.current[index];
          return (
            <Fragment key={stableKey}>
              <Keyframe
                itemId={String(stableKey)}
                value={value}
                index={index}
                offsetPlaceholder={offsets[index]}
                disabled={disabled}
                getCssVars={getCssVars}
                getAvailableVariables={getAvailableVariables}
                getAvailableUnitVariables={getAvailableUnitVariables}
                showEasing={
                  showEasing &&
                  (easingStorage === "style"
                    ? offsets[index] >= 0 && offsets[index] < 1
                    : index < keyframes.length - 1)
                }
                easingStorage={easingStorage}
                showComposite={showComposite}
                onChange={(newValue, isEphemeral) => {
                  let newValues = [...keyframes];
                  newValues[index] = newValue;

                  const { offset } = newValue;
                  if (offset === undefined || isEphemeral) {
                    onChange(newValues, isEphemeral);
                    return;
                  }

                  const insertionIndex = findInsertionIndex(newValues, index);
                  if (insertionIndex !== index) {
                    newValues = moveItem(newValues, index, insertionIndex);
                    keyRefs.current = moveItem(
                      keyRefs.current,
                      index,
                      insertionIndex
                    );
                  }

                  onChange(
                    easingStorage === "keyframe"
                      ? stripFinalKeyframeEasing(newValues)
                      : newValues,
                    isEphemeral
                  );
                }}
                onResetPreview={() => onChange(undefined, true)}
                onDelete={() => {
                  const newValues = [...keyframes];
                  newValues.splice(index, 1);
                  const nextKeys = [...keyRefs.current];
                  nextKeys.splice(index, 1);
                  keyRefs.current = nextKeys;
                  onChange(
                    easingStorage === "keyframe"
                      ? stripFinalKeyframeEasing(newValues)
                      : newValues,
                    false
                  );
                }}
              />
            </Fragment>
          );
        })}
      </InteractiveListArrowFocus>
    </div>
  );
};
