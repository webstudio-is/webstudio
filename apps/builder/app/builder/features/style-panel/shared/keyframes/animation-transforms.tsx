import { useEffect, useId, useRef, useState } from "react";
import equal from "fast-deep-equal";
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
  type VarValue,
} from "@webstudio-is/css-engine";
import {
  Link2Icon,
  Link2UnlinkedIcon,
  XAxisIcon,
  YAxisIcon,
  ZAxisRotateIcon,
} from "@webstudio-is/icons";
import { CssValueInputContainer } from "../css-value-input";

export type KeyframeStyleUpdateOptions = {
  isEphemeral?: boolean;
};

const isTupleItem = (value: StyleValue): value is TupleValue["value"][number] =>
  value.type === "unit" || value.type === "var" || value.type === "unparsed";

const isSupportedAxisTuple = (
  value: StyleValue | undefined
): value is TupleValue =>
  value?.type === "tuple" &&
  value.value.length >= 1 &&
  value.value.length <= 2 &&
  value.value.every(isTupleItem);

const isSupportedRotateValue = (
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
    case "scale":
      return isSupportedAxisTuple(value);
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
  const supportedTranslate = isSupportedAxisTuple(styles.translate)
    ? styles.translate
    : undefined;
  const supportedScale = isSupportedAxisTuple(styles.scale)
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
  const rotateInputId = useId();
  const opacityInputId = useId();
  const prevSupportedScaleRef = useRef(supportedScale);
  useEffect(() => {
    if (equal(prevSupportedScaleRef.current, supportedScale)) {
      return;
    }
    prevSupportedScaleRef.current = supportedScale;
    if (supportedScale === undefined || supportedScale.value.length === 1) {
      setIsScaleLinked(true);
    } else if (
      areScaleAxesEqual(supportedScale.value[0], supportedScale.value[1]) ===
      false
    ) {
      setIsScaleLinked(false);
    }
  }, [supportedScale]);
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
    (axis: "x" | "y") => (options?: KeyframeStyleUpdateOptions) => {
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
    (axis: "x" | "y") => (options?: KeyframeStyleUpdateOptions) => {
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
          <CssValueInputContainer
            aria-label="Translate X"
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
          <CssValueInputContainer
            aria-label="Translate Y"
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
          <CssValueInputContainer
            aria-label="Scale X"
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
              aria-label={
                isScaleLinked ? "Unlink scale axes" : "Link scale axes"
              }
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
          <CssValueInputContainer
            aria-label="Scale Y"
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
            htmlFor={rotateInputId}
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
          <CssValueInputContainer
            id={rotateInputId}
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
            htmlFor={opacityInputId}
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
          <CssValueInputContainer
            id={opacityInputId}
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
