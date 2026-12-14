import { type ComponentType, type ReactNode, useState } from "react";
import {
  PanelContent,
  EnhancedTooltip,
  Grid,
  ResettableLabel,
  SmallToggleButton,
} from "@webstudio-is/design-system";
import {
  toValue,
  type CssProperty,
  type KeywordValue,
  type StyleValue,
  type TupleValue,
  type Unit,
  type UnparsedValue,
  type VarValue,
} from "@webstudio-is/css-engine";
import {
  Link2Icon,
  Link2UnlinkedIcon,
  XAxisIcon,
  YAxisIcon,
  ZAxisRotateIcon,
} from "@webstudio-is/icons";

export type KeyframeStyleUpdateOptions = {
  isEphemeral?: boolean;
};

export type KeyframeIntermediateStyleValue = {
  type: "intermediate";
  value: string;
  unit?: Unit;
};

export type KeyframeCssValueInputProps = {
  id?: string;
  disabled?: boolean;
  placeholder?: string;
  icon?: ReactNode;
  styleSource: "local" | "default";
  property: CssProperty;
  value: StyleValue | undefined;
  intermediateValue: StyleValue | KeyframeIntermediateStyleValue | undefined;
  getOptions?: () => Array<KeywordValue | VarValue | UnparsedValue>;
  unitOptions?: Array<{ id: Unit; label: string; type: "unit" }>;
  onChange: (
    value: StyleValue | KeyframeIntermediateStyleValue | undefined
  ) => void;
  onHighlight: (value: StyleValue | undefined) => void;
  onChangeComplete: (event: { value: StyleValue }) => void;
  onAbort: () => void;
  onReset: () => void;
};

export type KeyframeCssValueInputComponent =
  ComponentType<KeyframeCssValueInputProps>;

const isTupleItem = (value: StyleValue): value is TupleValue["value"][number] =>
  value.type === "unit" || value.type === "var" || value.type === "unparsed";

export const transformProperties: CssProperty[] = [
  "translate",
  "scale",
  "rotate",
  "opacity",
];

// gap linked gap
const CONTROLS_GAP = 4 + 16 + 4;

const TransformValueInput = ({
  CssValueInput,
  property,
  styleSource,
  icon,
  disabled,
  getOptions,
  value,
  onUpdate,
  onDelete,
}: {
  CssValueInput: KeyframeCssValueInputComponent;
  property: CssProperty;
  styleSource: "local" | "default";
  icon?: ReactNode;
  disabled?: boolean;
  getOptions: () => Array<VarValue>;
  value: StyleValue;
  onUpdate: (style: StyleValue, options?: KeyframeStyleUpdateOptions) => void;
  onDelete: (options?: KeyframeStyleUpdateOptions) => void;
}) => {
  const [intermediateValue, setIntermediateValue] = useState<
    StyleValue | KeyframeIntermediateStyleValue
  >();

  return (
    <CssValueInput
      property={property}
      styleSource={styleSource}
      icon={icon}
      disabled={disabled}
      getOptions={getOptions}
      value={value}
      intermediateValue={intermediateValue}
      onChange={(styleValue) => {
        if (disabled) {
          return;
        }
        setIntermediateValue(styleValue);
        if (styleValue === undefined) {
          onDelete({ isEphemeral: true });
          return;
        }
        if (styleValue.type !== "intermediate") {
          onUpdate(styleValue, { isEphemeral: true });
        }
      }}
      onHighlight={(styleValue) => {
        if (disabled) {
          return;
        }
        if (styleValue !== undefined) {
          onUpdate(styleValue, { isEphemeral: true });
        } else {
          onDelete({ isEphemeral: true });
        }
      }}
      onChangeComplete={(event) => {
        if (disabled) {
          return;
        }
        onUpdate(event.value, { isEphemeral: false });
        setIntermediateValue(undefined);
      }}
      onAbort={() => {
        if (disabled) {
          return;
        }
        onDelete({ isEphemeral: true });
      }}
      onReset={() => {
        if (disabled) {
          return;
        }
        setIntermediateValue(undefined);
        onDelete();
      }}
    />
  );
};

export const AnimationTransforms = ({
  styles,
  disabled,
  CssValueInput,
  getAvailableUnitVariables,
  onUpdate,
  onDelete,
}: {
  styles: Record<CssProperty, undefined | StyleValue>;
  disabled?: boolean;
  CssValueInput: KeyframeCssValueInputComponent;
  getAvailableUnitVariables: () => VarValue[];
  onUpdate: (
    property: CssProperty,
    value: StyleValue,
    options?: KeyframeStyleUpdateOptions
  ) => void;
  onDelete: (
    property: CssProperty,
    options?: KeyframeStyleUpdateOptions
  ) => void;
}) => {
  const [isScaleLinked, setIsScaleLinked] = useState(
    styles.scale?.type !== "tuple" ||
      toValue(styles.scale.value[0]) === toValue(styles.scale.value[1])
  );
  let translateX: StyleValue = { type: "unit", value: 0, unit: "px" };
  let translateY: StyleValue = { type: "unit", value: 0, unit: "px" };
  if (styles.translate?.type === "tuple") {
    [translateX, translateY = translateY] = styles.translate.value;
  }
  let scaleX: StyleValue = { type: "unit", value: 100, unit: "%" };
  let scaleY: StyleValue = { type: "unit", value: 100, unit: "%" };
  if (styles.scale?.type === "tuple") {
    [scaleX, scaleY = scaleY] = styles.scale.value;
  }
  let rotateZ: StyleValue = { type: "unit", value: 0, unit: "deg" };
  if (styles.rotate?.type === "tuple") {
    if (isTupleItem(styles.rotate.value[0])) {
      rotateZ = styles.rotate.value[0];
    }
  }
  return (
    <PanelContent as={Grid} gap={2}>
      <Grid gap={1}>
        <ResettableLabel
          color={styles.translate !== undefined ? "local" : "default"}
          resetDisabled={disabled}
          onReset={
            disabled || styles.translate === undefined
              ? undefined
              : () => onDelete("translate")
          }
        >
          Translate
        </ResettableLabel>
        <Grid columns={2} css={{ gap: CONTROLS_GAP }}>
          <TransformValueInput
            CssValueInput={CssValueInput}
            property="translate"
            styleSource={styles.translate ? "local" : "default"}
            icon={<XAxisIcon />}
            disabled={disabled}
            getOptions={getAvailableUnitVariables}
            value={translateX}
            onUpdate={(value, options) => {
              if (value.type === "tuple") {
                onUpdate(
                  "translate",
                  { type: "tuple", value: [value.value[0], translateY] },
                  options
                );
              } else if (isTupleItem(value)) {
                onUpdate(
                  "translate",
                  { type: "tuple", value: [value, translateY] },
                  options
                );
              }
            }}
            onDelete={(options) => {
              const value = styles.translate ?? {
                type: "tuple",
                value: [translateX, translateY],
              };
              onUpdate("translate", value, options);
            }}
          />
          <TransformValueInput
            CssValueInput={CssValueInput}
            property="translate"
            styleSource={styles.translate ? "local" : "default"}
            icon={<YAxisIcon />}
            disabled={disabled}
            getOptions={getAvailableUnitVariables}
            value={translateY}
            onUpdate={(value, options) => {
              if (value.type === "tuple") {
                onUpdate(
                  "translate",
                  { type: "tuple", value: [translateX, value.value[0]] },
                  options
                );
              } else if (isTupleItem(value)) {
                onUpdate(
                  "translate",
                  { type: "tuple", value: [translateX, value] },
                  options
                );
              }
            }}
            onDelete={(options) => {
              const value = styles.translate ?? {
                type: "tuple",
                value: [translateX, translateY],
              };
              onUpdate("translate", value, options);
            }}
          />
        </Grid>
      </Grid>

      <Grid gap={1}>
        <ResettableLabel
          color={styles.scale !== undefined ? "local" : "default"}
          resetDisabled={disabled}
          onReset={
            disabled || styles.scale === undefined
              ? undefined
              : () => onDelete("scale")
          }
        >
          Scale
        </ResettableLabel>
        <Grid
          gap={1}
          align="center"
          css={{ gridTemplateColumns: "1fr 16px 1fr" }}
        >
          <TransformValueInput
            CssValueInput={CssValueInput}
            property="scale"
            styleSource={styles.scale ? "local" : "default"}
            icon={<XAxisIcon />}
            disabled={disabled}
            getOptions={getAvailableUnitVariables}
            value={scaleX}
            onUpdate={(value, options) => {
              if (value.type === "tuple") {
                const newValue: StyleValue = {
                  type: "tuple",
                  value: isScaleLinked
                    ? [value.value[0], value.value[0]]
                    : [value.value[0], scaleY],
                };
                onUpdate("scale", newValue, options);
              } else if (isTupleItem(value)) {
                const newValue: StyleValue = {
                  type: "tuple",
                  value: isScaleLinked ? [value, value] : [value, scaleY],
                };
                onUpdate("scale", newValue, options);
              }
            }}
            onDelete={(options) => {
              if (isScaleLinked) {
                onDelete("scale", options);
              } else {
                const value = styles.scale ?? {
                  type: "tuple",
                  value: [scaleX, scaleY],
                };
                onUpdate("scale", value, options);
              }
            }}
          />
          <EnhancedTooltip
            content={isScaleLinked ? "Unlink scale axes" : "Link scale axes"}
          >
            <SmallToggleButton
              variant="normal"
              disabled={disabled}
              icon={isScaleLinked ? <Link2Icon /> : <Link2UnlinkedIcon />}
              pressed={isScaleLinked}
              onPressedChange={(isPressed) => {
                if (disabled) {
                  return;
                }
                setIsScaleLinked(isPressed);
                if (isPressed) {
                  onUpdate("scale", {
                    type: "tuple",
                    value: [scaleX, scaleX],
                  });
                }
              }}
            />
          </EnhancedTooltip>
          <TransformValueInput
            CssValueInput={CssValueInput}
            property="scale"
            styleSource={styles.scale ? "local" : "default"}
            icon={<YAxisIcon />}
            disabled={disabled}
            getOptions={getAvailableUnitVariables}
            value={scaleY}
            onUpdate={(value, options) => {
              if (value.type === "tuple") {
                const newValue: StyleValue = {
                  type: "tuple",
                  value: isScaleLinked
                    ? [value.value[0], value.value[0]]
                    : [scaleX, value.value[0]],
                };
                onUpdate("scale", newValue, options);
              } else if (isTupleItem(value)) {
                const newValue: StyleValue = {
                  type: "tuple",
                  value: isScaleLinked ? [value, value] : [scaleX, value],
                };
                onUpdate("scale", newValue, options);
              }
            }}
            onDelete={(options) => {
              if (isScaleLinked) {
                onDelete("scale", options);
              } else {
                const value = styles.scale ?? {
                  type: "tuple",
                  value: [scaleX, scaleY],
                };
                onUpdate("scale", value, options);
              }
            }}
          />
        </Grid>
      </Grid>

      <Grid columns={2} css={{ gap: CONTROLS_GAP }}>
        <Grid gap={1}>
          <ResettableLabel
            color={styles.rotate !== undefined ? "local" : "default"}
            resetDisabled={disabled}
            onReset={
              disabled || styles.rotate === undefined
                ? undefined
                : () => onDelete("rotate")
            }
          >
            Rotate
          </ResettableLabel>
          <TransformValueInput
            CssValueInput={CssValueInput}
            property="rotate"
            styleSource={styles.rotate ? "local" : "default"}
            icon={<ZAxisRotateIcon />}
            disabled={disabled}
            getOptions={getAvailableUnitVariables}
            value={rotateZ}
            onUpdate={(value, options) => {
              if (value.type === "tuple" && isTupleItem(value.value[0])) {
                const [rotateZ] = value.value;
                onUpdate(
                  "rotate",
                  { type: "tuple", value: [rotateZ] },
                  options
                );
              } else if (isTupleItem(value)) {
                // for scrabbing
                onUpdate("rotate", { type: "tuple", value: [value] }, options);
              } else {
                onDelete("rotate", options);
              }
            }}
            onDelete={(options) => onDelete("rotate", options)}
          />
        </Grid>
        <Grid gap={1}>
          <ResettableLabel
            color={styles.opacity !== undefined ? "local" : "default"}
            resetDisabled={disabled}
            onReset={
              disabled || styles.opacity === undefined
                ? undefined
                : () => onDelete("opacity")
            }
          >
            Opacity
          </ResettableLabel>
          <TransformValueInput
            CssValueInput={CssValueInput}
            property="opacity"
            styleSource={styles.opacity ? "local" : "default"}
            disabled={disabled}
            getOptions={getAvailableUnitVariables}
            value={styles.opacity ?? { type: "unit", value: 100, unit: "%" }}
            onUpdate={(value, options) => {
              onUpdate("opacity", value, options);
            }}
            onDelete={(options) => onDelete("opacity", options)}
          />
        </Grid>
      </Grid>
    </PanelContent>
  );
};
