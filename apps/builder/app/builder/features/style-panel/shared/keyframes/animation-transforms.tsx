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
  property: string,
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
  const rotateZ = supportedRotate?.value[0] ?? {
    type: "unit",
    value: 0,
    unit: "deg",
  };

  const renderAxis = (property: "translate" | "scale", axis: "X" | "Y") => {
    const scale = property === "scale";
    const tuple = scale ? supportedScale : supportedTranslate;
    const linked = scale && isScaleLinked;
    const initial: TupleValue["value"][number] = scale
      ? { type: "unit", value: 100, unit: "%" }
      : { type: "unit", value: 0, unit: "px" };
    // A single scale applies to both axes. A single translation only moves X.
    const [x = initial, y = scale ? x : initial] = tuple?.value ?? [];
    const other = axis === "X" ? y : x;
    const update = (
      item: TupleValue["value"][number],
      options?: KeyframeStyleUpdateOptions
    ) => {
      onUpdate(
        property,
        {
          type: "tuple",
          value: linked ? [item, item] : axis === "X" ? [item, y] : [x, item],
        },
        options
      );
    };
    return (
      <CssValueInputContainer
        aria-label={`${scale ? "Scale" : "Translate"} ${axis}`}
        property={property}
        styleSource={tuple !== undefined ? "local" : "default"}
        icon={axis === "X" ? <XAxisIcon /> : <YAxisIcon />}
        disabled={disabled}
        getOptions={getAvailableUnitVariables}
        value={axis === "X" ? x : y}
        onUpdate={(value, options) => {
          const item = getSingleTupleItem(value);
          if (item !== undefined) {
            update(item, options);
          }
        }}
        onDelete={(options) => {
          if (options?.isEphemeral) {
            onDelete(property, options);
            return;
          }
          if (tuple === undefined) {
            return;
          }
          if (
            linked ||
            (scale ? isIdentityScaleAxis(other) : isZeroTranslateAxis(other))
          ) {
            onDelete(property, options);
            return;
          }
          update(initial, options);
        }}
      />
    );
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
          {renderAxis("translate", "X")}
          {renderAxis("translate", "Y")}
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
          {renderAxis("scale", "X")}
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
                    value: [supportedScale.value[0], supportedScale.value[0]],
                  });
                }
              }}
            />
          </EnhancedTooltip>
          {renderAxis("scale", "Y")}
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
