import { type ReactNode, useState } from "react";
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
  type StyleValue,
  type TupleValue,
  type Unit,
  type VarValue,
} from "@webstudio-is/css-engine";
import {
  Link2Icon,
  Link2UnlinkedIcon,
  XAxisIcon,
  YAxisIcon,
  ZAxisRotateIcon,
} from "@webstudio-is/icons";
import { CssValueInput } from "../css-value-input";

export type KeyframeStyleUpdateOptions = {
  isEphemeral?: boolean;
};

export type KeyframeIntermediateStyleValue = {
  type: "intermediate";
  value: string;
  unit?: Unit;
};

const isTupleItem = (value: StyleValue): value is TupleValue["value"][number] =>
  value.type === "unit" || value.type === "var" || value.type === "unparsed";

export const isSupportedTranslateValue = (
  value: StyleValue | undefined
): value is TupleValue =>
  value?.type === "tuple" &&
  value.value.length >= 1 &&
  value.value.length <= 2 &&
  value.value.every(isTupleItem);

export const isSupportedScaleValue = (
  value: StyleValue | undefined
): value is TupleValue =>
  value?.type === "tuple" &&
  value.value.length >= 1 &&
  value.value.length <= 2 &&
  value.value.every(isTupleItem);

export const isSupportedRotateValue = (
  value: StyleValue | undefined
): value is TupleValue =>
  value?.type === "tuple" &&
  value.value.length === 1 &&
  isTupleItem(value.value[0]);

export const isHandledByAnimationTransforms = (
  property: CssProperty,
  value: StyleValue | undefined
): boolean => {
  if (value === undefined) {
    return false;
  }
  switch (property) {
    case "translate":
      return isSupportedTranslateValue(value);
    case "scale":
      return isSupportedScaleValue(value);
    case "rotate":
      return isSupportedRotateValue(value);
    case "opacity":
      return true;
    default:
      return false;
  }
};

const getSingleTupleItem = (
  value: StyleValue
): TupleValue["value"][number] | undefined => {
  if (value.type === "tuple") {
    return value.value.length === 1 && isTupleItem(value.value[0])
      ? value.value[0]
      : undefined;
  }
  return isTupleItem(value) ? value : undefined;
};

const isNoneKeywordValue = (value: StyleValue): boolean =>
  (value.type === "keyword" && value.value.toLowerCase() === "none") ||
  (value.type === "tuple" &&
    value.value.length === 1 &&
    value.value[0].type === "keyword" &&
    value.value[0].value.toLowerCase() === "none");

const isZeroTranslateAxis = (value: StyleValue) =>
  value.type === "unit" && value.value === 0;

const getScaleNumericValue = (value: StyleValue): number | undefined => {
  if (value.type !== "unit") {
    return undefined;
  }
  if (value.unit === "number") {
    return value.value;
  }
  if (value.unit === "%") {
    return value.value / 100;
  }
  return undefined;
};

const isIdentityScaleAxis = (value: StyleValue) =>
  getScaleNumericValue(value) === 1;

const areScaleAxesEqual = (left: StyleValue, right: StyleValue) => {
  if (toValue(left) === toValue(right)) {
    return true;
  }
  const leftNumber = getScaleNumericValue(left);
  const rightNumber = getScaleNumericValue(right);
  return leftNumber !== undefined && leftNumber === rightNumber;
};

// gap linked gap
const CONTROLS_GAP = 4 + 16 + 4;

const TransformValueInput = ({
  property,
  styleSource,
  icon,
  disabled,
  getOptions,
  value,
  onUpdate,
  onDelete,
}: {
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
  getAvailableUnitVariables,
  onUpdate,
  onDelete,
}: {
  styles: Record<CssProperty, undefined | StyleValue>;
  disabled?: boolean;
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
  const supportedTranslate = isSupportedTranslateValue(styles.translate)
    ? styles.translate
    : undefined;
  const supportedScale = isSupportedScaleValue(styles.scale)
    ? styles.scale
    : undefined;
  const supportedRotate = isSupportedRotateValue(styles.rotate)
    ? styles.rotate
    : undefined;
  const [isScaleLinked, setIsScaleLinked] = useState(
    supportedScale === undefined ||
      supportedScale.value.length === 1 ||
      areScaleAxesEqual(supportedScale.value[0], supportedScale.value[1])
  );
  const defaultTranslateAxis: StyleValue = {
    type: "unit",
    value: 0,
    unit: "px",
  };
  let translateX: StyleValue = defaultTranslateAxis;
  let translateY: StyleValue = defaultTranslateAxis;
  if (supportedTranslate !== undefined) {
    [translateX, translateY = translateY] = supportedTranslate.value;
  }
  const defaultScaleAxis: StyleValue = { type: "unit", value: 100, unit: "%" };
  let scaleX: StyleValue = defaultScaleAxis;
  let scaleY: StyleValue = defaultScaleAxis;
  if (supportedScale !== undefined) {
    [scaleX, scaleY = scaleX] = supportedScale.value;
  }
  let rotateZ: StyleValue = { type: "unit", value: 0, unit: "deg" };
  if (supportedRotate !== undefined) {
    rotateZ = supportedRotate.value[0];
  }
  const handleTranslateDelete =
    (axis: "x" | "y") => (options?: { isEphemeral?: boolean }) => {
      if (options?.isEphemeral === true) {
        onDelete("translate", options);
        return;
      }
      if (supportedTranslate === undefined) {
        return;
      }
      const nextX = axis === "x" ? defaultTranslateAxis : translateX;
      const nextY = axis === "y" ? defaultTranslateAxis : translateY;
      if (isZeroTranslateAxis(nextX) && isZeroTranslateAxis(nextY)) {
        onDelete("translate", options);
        return;
      }
      onUpdate("translate", { type: "tuple", value: [nextX, nextY] }, options);
    };

  const handleScaleDelete =
    (axis: "x" | "y") => (options?: { isEphemeral?: boolean }) => {
      if (options?.isEphemeral === true) {
        onDelete("scale", options);
        return;
      }
      if (supportedScale === undefined) {
        return;
      }
      if (isScaleLinked) {
        onDelete("scale", options);
        return;
      }
      const nextX = axis === "x" ? defaultScaleAxis : scaleX;
      const nextY = axis === "y" ? defaultScaleAxis : scaleY;
      if (isIdentityScaleAxis(nextX) && isIdentityScaleAxis(nextY)) {
        onDelete("scale", options);
        return;
      }
      onUpdate("scale", { type: "tuple", value: [nextX, nextY] }, options);
    };

  return (
    <PanelContent as={Grid} gap={2}>
      <Grid gap={1}>
        <ResettableLabel
          color={supportedTranslate !== undefined ? "local" : "default"}
          resetDisabled={disabled}
          onReset={
            disabled || supportedTranslate === undefined
              ? undefined
              : () => onDelete("translate")
          }
        >
          Translate
        </ResettableLabel>
        <Grid columns={2} css={{ gap: CONTROLS_GAP }}>
          <TransformValueInput
            property="translate"
            styleSource={supportedTranslate !== undefined ? "local" : "default"}
            icon={<XAxisIcon />}
            disabled={disabled}
            getOptions={getAvailableUnitVariables}
            value={translateX}
            onUpdate={(value, options) => {
              const item = getSingleTupleItem(value);
              if (item !== undefined) {
                onUpdate(
                  "translate",
                  { type: "tuple", value: [item, translateY] },
                  options
                );
              }
            }}
            onDelete={handleTranslateDelete("x")}
          />
          <TransformValueInput
            property="translate"
            styleSource={supportedTranslate !== undefined ? "local" : "default"}
            icon={<YAxisIcon />}
            disabled={disabled}
            getOptions={getAvailableUnitVariables}
            value={translateY}
            onUpdate={(value, options) => {
              const item = getSingleTupleItem(value);
              if (item !== undefined) {
                onUpdate(
                  "translate",
                  { type: "tuple", value: [translateX, item] },
                  options
                );
              }
            }}
            onDelete={handleTranslateDelete("y")}
          />
        </Grid>
      </Grid>

      <Grid gap={1}>
        <ResettableLabel
          color={supportedScale !== undefined ? "local" : "default"}
          resetDisabled={disabled}
          onReset={
            disabled || supportedScale === undefined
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
            property="scale"
            styleSource={supportedScale !== undefined ? "local" : "default"}
            icon={<XAxisIcon />}
            disabled={disabled}
            getOptions={getAvailableUnitVariables}
            value={scaleX}
            onUpdate={(value, options) => {
              const item = getSingleTupleItem(value);
              if (item !== undefined) {
                const newValue: StyleValue = {
                  type: "tuple",
                  value: isScaleLinked ? [item, item] : [item, scaleY],
                };
                onUpdate("scale", newValue, options);
              }
            }}
            onDelete={handleScaleDelete("x")}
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
                if (isPressed && supportedScale !== undefined) {
                  onUpdate("scale", {
                    type: "tuple",
                    value: [scaleX, scaleX],
                  });
                }
              }}
            />
          </EnhancedTooltip>
          <TransformValueInput
            property="scale"
            styleSource={supportedScale !== undefined ? "local" : "default"}
            icon={<YAxisIcon />}
            disabled={disabled}
            getOptions={getAvailableUnitVariables}
            value={scaleY}
            onUpdate={(value, options) => {
              const item = getSingleTupleItem(value);
              if (item !== undefined) {
                const newValue: StyleValue = {
                  type: "tuple",
                  value: isScaleLinked ? [item, item] : [scaleX, item],
                };
                onUpdate("scale", newValue, options);
              }
            }}
            onDelete={handleScaleDelete("y")}
          />
        </Grid>
      </Grid>

      <Grid columns={2} css={{ gap: CONTROLS_GAP }}>
        <Grid gap={1}>
          <ResettableLabel
            color={supportedRotate !== undefined ? "local" : "default"}
            resetDisabled={disabled}
            onReset={
              disabled || supportedRotate === undefined
                ? undefined
                : () => onDelete("rotate")
            }
          >
            Rotate
          </ResettableLabel>
          <TransformValueInput
            property="rotate"
            styleSource={supportedRotate !== undefined ? "local" : "default"}
            icon={<ZAxisRotateIcon />}
            disabled={disabled}
            getOptions={getAvailableUnitVariables}
            value={rotateZ}
            onUpdate={(value, options) => {
              const item = getSingleTupleItem(value);
              if (item !== undefined) {
                onUpdate("rotate", { type: "tuple", value: [item] }, options);
              } else if (
                options?.isEphemeral === true ||
                (isNoneKeywordValue(value) && supportedRotate !== undefined)
              ) {
                onDelete("rotate", options);
              }
            }}
            onDelete={(options) => {
              if (
                options?.isEphemeral === true ||
                supportedRotate !== undefined
              ) {
                onDelete("rotate", options);
              }
            }}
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
            property="opacity"
            styleSource={styles.opacity ? "local" : "default"}
            disabled={disabled}
            getOptions={getAvailableUnitVariables}
            value={styles.opacity ?? { type: "unit", value: 100, unit: "%" }}
            onUpdate={(value, options) => {
              onUpdate("opacity", value, options);
            }}
            onDelete={(options) => {
              if (
                options?.isEphemeral === true ||
                styles.opacity !== undefined
              ) {
                onDelete("opacity", options);
              }
            }}
          />
        </Grid>
      </Grid>
    </PanelContent>
  );
};
