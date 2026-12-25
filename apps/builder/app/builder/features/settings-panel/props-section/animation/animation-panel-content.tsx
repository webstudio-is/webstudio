import {
  forwardRef,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import {
  Box,
  FloatingPanel,
  Grid,
  IconButton,
  InputField,
  PanelContent,
  ResettableLabel,
  ScrollArea,
  SectionTitleLabel,
  Select,
  theme,
  toast,
  ToggleGroup,
  ToggleGroupButton,
  Tooltip,
} from "@webstudio-is/design-system";

import {
  type DurationUnitValue,
  durationUnitValue,
  type RangeUnitValue,
  rangeUnitValue,
  type IterationsUnitValue,
  type ScrollAnimation,
  scrollAnimation,
  type ViewAnimation,
  viewAnimation,
} from "@webstudio-is/sdk";
import { propertyDescriptions } from "@webstudio-is/css-data";
import {
  ANIMATION_DIRECTIONS,
  COMPOSITE_OPERATIONS,
  toValue,
  type StyleValue,
} from "@webstudio-is/css-engine";
import { Keyframes } from "~/builder/features/style-panel/shared/keyframes/animation-keyframes";
import { AnimationNameControl } from "~/builder/features/style-panel/shared/keyframes/animation-name";
import {
  EasingInput,
  ValidatedCssValueInput,
} from "~/builder/features/style-panel/shared/keyframes/easing-input";

import {
  EllipsesIcon,
  RangeContain50Icon,
  RangeContainIcon,
  RangeCoverIcon,
} from "@webstudio-is/icons";
import {
  $availableUnitVariables,
  $availableVariables,
  $cssVarsMap,
} from "~/builder/features/style-panel/shared/model";
import isEqual from "fast-deep-equal";
import { FieldLabel } from "../../property-label";

const RotateIcon180 = ({ children }: { children: React.ReactNode }) => {
  return (
    <Box
      css={{
        transform: "rotate(180deg)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {children}
    </Box>
  );
};

const fillModeDescriptions: Record<
  NonNullable<ViewAnimation["timing"]["fill"]>,
  string
> = {
  both: "The animation state is applied before and after the active period. Set if unsure whether it's In or Out",
  backwards:
    "The animation state is applied before the active period. Prefered for In Animations",
  forwards:
    "The animation state is applied after the active period. Prefered for Out Animations",
  none: "No animation is applied before or after the active period",
};

const fillModeNames = Object.keys(fillModeDescriptions) as NonNullable<
  ViewAnimation["timing"]["fill"]
>[];

/**
 * https://developer.mozilla.org/en-US/docs/Web/CSS/animation-range-start
 *
 * <timeline-range-name>
 **/
const viewTimelineRangeName = {
  entry:
    "Animates during the subject element entry (starts entering → fully visible)",
  exit: "Animates during the subject element exit (starts exiting → fully hidden)",
  contain:
    "Animates only while the subject element is fully in view (fullly visible after entering → starts exiting)",
  cover:
    "Animates entire time the subject element is visible (starts entering → ends after exiting)",
  "entry-crossing":
    "Animates as the subject element enters (leading edge → trailing edge enters view)",
  "exit-crossing":
    "Animates as the subject element exits (leading edge → trailing edge leaves view)",
};

/**
 * Scroll does not support https://drafts.csswg.org/scroll-animations/#named-ranges
 * However, for simplicity and type unification with the view, we will use the names "start" and "end,"
 * which will be transformed as follows:
 * - "start" → `calc(0% + range)`
 * - "end" → `calc(100% - range)`
 */
const scrollTimelineRangeName = {
  start: "Distance from the top of the scroll container where animation begins",
  end: "Distance from the bottom of the scroll container where animation ends",
};

const RangeValueInput = ({
  value,
  onChange,
  disabled,
}: {
  value: RangeUnitValue;
  disabled?: boolean;
  onChange: (value: RangeUnitValue | undefined, isEphemeral: boolean) => void;
}) => (
  <ValidatedCssValueInput
    value={value}
    property="margin-left" /* allows negative values */
    disabled={disabled}
    onValidate={(styleValue) => {
      const parsedValue = rangeUnitValue.safeParse(styleValue);
      return parsedValue.success
        ? { success: true, data: parsedValue.data }
        : { success: false };
    }}
    onChange={onChange}
  />
);

const DurationInput = ({
  id,
  ariaLabel,
  disabled,
  placeholder,
  value,
  onChange,
}: {
  id?: string;
  ariaLabel?: string;
  disabled?: boolean;
  placeholder?: string;
  value: DurationUnitValue | undefined;
  onChange: (
    value: DurationUnitValue | undefined,
    isEphemeral: boolean
  ) => void;
}) => (
  <ValidatedCssValueInput
    id={id}
    aria-label={ariaLabel}
    disabled={disabled}
    placeholder={placeholder}
    value={value}
    property="animation-duration"
    onValidate={(styleValue, rawValue) => {
      if (rawValue.toLowerCase() === "auto") {
        return { success: true, data: undefined };
      }
      const parsedValue = durationUnitValue.safeParse(styleValue);
      return parsedValue.success
        ? { success: true, data: parsedValue.data }
        : { success: false };
    }}
    onChange={onChange}
  />
);

const IterationStartInput = ({
  id,
  value,
  onChange,
}: {
  id?: string;
  value: number | undefined;
  onChange: (value: number | undefined, isEphemeral: boolean) => void;
}) => {
  const styleValue: StyleValue | undefined =
    value === undefined ? undefined : { type: "unit", value, unit: "number" };

  return (
    <ValidatedCssValueInput
      id={id}
      aria-label="Iteration start"
      value={styleValue}
      placeholder="0"
      property="animation-iteration-count"
      getOptions={() => []}
      onValidate={(parsedStyleValue, rawValue) => {
        if (rawValue.trim() === "") {
          return { success: true, data: undefined };
        }
        if (
          parsedStyleValue.type === "unit" &&
          parsedStyleValue.unit === "number" &&
          Number.isFinite(parsedStyleValue.value) &&
          parsedStyleValue.value >= 0
        ) {
          return {
            success: true,
            data:
              parsedStyleValue.value === 0 ? undefined : parsedStyleValue.value,
          };
        }
        return { success: false };
      }}
      onChange={onChange}
    />
  );
};

const hasCustomAnimationSettings = (
  timing: (ScrollAnimation | ViewAnimation)["timing"]
) =>
  timing.direction !== undefined ||
  timing.endDelay !== undefined ||
  timing.iterationStart !== undefined ||
  timing.composite !== undefined;

const AnimationSettingsTriggerButton = forwardRef<
  HTMLButtonElement,
  Omit<ComponentProps<typeof IconButton>, "value" | "onChange"> & {
    value: ScrollAnimation | ViewAnimation;
    onReset: () => void;
  }
>(({ value, onReset, ...props }, ref) => (
  <Tooltip content="Animation settings">
    <IconButton
      aria-label="Animation settings"
      {...props}
      ref={ref}
      variant={hasCustomAnimationSettings(value.timing) ? "local" : "default"}
      onClick={(event) => {
        if (event.altKey) {
          onReset();
          return;
        }
        props.onClick?.(event);
      }}
    >
      <EllipsesIcon />
    </IconButton>
  </Tooltip>
));

const createAnimationChangeHandler = (
  type: AnimationPanelContentProps["type"],
  onChange: AnimationPanelContentProps["onChange"]
) => {
  const animationSchema = type === "scroll" ? scrollAnimation : viewAnimation;
  return (rawValue: unknown, isEphemeral: boolean) => {
    if (rawValue === undefined) {
      onChange(undefined, true);
      return;
    }

    const parsedValue = animationSchema.safeParse(rawValue);
    if (parsedValue.success) {
      onChange(parsedValue.data, isEphemeral);
      return;
    }

    console.error(parsedValue.error.format());
    toast.error("Animation schema is incompatible, try fix");
  };
};

const createTimingFieldUpdater = (
  value: ScrollAnimation | ViewAnimation,
  handleChange: (rawValue: unknown, isEphemeral: boolean) => void
) => {
  return <Key extends keyof (ScrollAnimation | ViewAnimation)["timing"]>(
    key: Key,
    nextValue: (ScrollAnimation | ViewAnimation)["timing"][Key] | undefined,
    isEphemeral: boolean
  ) => {
    if (nextValue === undefined && isEphemeral) {
      handleChange(undefined, true);
      return;
    }
    if (nextValue === undefined) {
      const nextTiming = { ...value.timing };
      delete nextTiming[key];
      handleChange({ ...value, timing: nextTiming }, isEphemeral);
      return;
    }
    handleChange(
      { ...value, timing: { ...value.timing, [key]: nextValue } },
      isEphemeral
    );
  };
};

export const AnimationSettingsPopover = ({
  type,
  value,
  onChange,
}: AnimationPanelContentProps) => {
  const directionId = useId();
  const endDelayId = useId();
  const iterationStartId = useId();
  const compositeId = useId();
  const isEndDelayEnabled =
    value.timing.duration !== undefined &&
    (value.timing.duration.type !== "unit" ||
      Number.isFinite(value.timing.duration.value));
  const handleChange = createAnimationChangeHandler(type, onChange);
  const updateTimingField = createTimingFieldUpdater(value, handleChange);

  const resetSettings = () => {
    const {
      direction: _direction,
      endDelay: _endDelay,
      iterationStart: _iterationStart,
      composite: _composite,
      ...restTiming
    } = value.timing;
    handleChange({ ...value, timing: restTiming }, false);
  };

  return (
    <FloatingPanel
      title="Animation settings"
      placement="bottom-within"
      content={
        <PanelContent as={Grid} gap={2}>
          <Grid gap={1} align="center" columns={2}>
            <FieldLabel
              htmlFor={directionId}
              resettable={value.timing.direction !== undefined}
              onReset={() => updateTimingField("direction", undefined, false)}
            >
              Direction
            </FieldLabel>
            <Select
              id={directionId}
              aria-label="Direction"
              options={ANIMATION_DIRECTIONS}
              value={value.timing.direction ?? "normal"}
              onItemHighlight={(direction) => {
                if (direction === undefined) {
                  handleChange(undefined, true);
                  return;
                }
                updateTimingField(
                  "direction",
                  direction === "normal" ? undefined : direction,
                  true
                );
              }}
              onChange={(direction) => {
                updateTimingField(
                  "direction",
                  direction === "normal" ? undefined : direction,
                  false
                );
              }}
            />
          </Grid>

          <Grid gap={1} align="center" columns={2}>
            <FieldLabel
              htmlFor={endDelayId}
              description="Requires a duration."
              resettable={value.timing.endDelay !== undefined}
              onReset={() => updateTimingField("endDelay", undefined, false)}
            >
              End delay
            </FieldLabel>
            <DurationInput
              id={endDelayId}
              ariaLabel="End delay"
              placeholder="0ms"
              disabled={!isEndDelayEnabled}
              value={value.timing.endDelay}
              onChange={(endDelay, isEphemeral) => {
                updateTimingField("endDelay", endDelay, isEphemeral);
              }}
            />
          </Grid>

          <Grid gap={1} align="center" columns={2}>
            <FieldLabel
              htmlFor={iterationStartId}
              resettable={value.timing.iterationStart !== undefined}
              onReset={() =>
                updateTimingField("iterationStart", undefined, false)
              }
            >
              Iteration start
            </FieldLabel>
            <IterationStartInput
              id={iterationStartId}
              value={value.timing.iterationStart}
              onChange={(iterationStart, isEphemeral) => {
                updateTimingField(
                  "iterationStart",
                  iterationStart,
                  isEphemeral
                );
              }}
            />
          </Grid>

          <Grid gap={1} align="center" columns={2}>
            <FieldLabel
              htmlFor={compositeId}
              resettable={value.timing.composite !== undefined}
              onReset={() => updateTimingField("composite", undefined, false)}
            >
              Composite
            </FieldLabel>
            <Select
              id={compositeId}
              aria-label="Composite"
              options={COMPOSITE_OPERATIONS}
              value={value.timing.composite ?? "replace"}
              onItemHighlight={(composite) => {
                if (composite === undefined) {
                  handleChange(undefined, true);
                  return;
                }
                updateTimingField(
                  "composite",
                  composite === "replace" ? undefined : composite,
                  true
                );
              }}
              onChange={(composite) => {
                updateTimingField(
                  "composite",
                  composite === "replace" ? undefined : composite,
                  false
                );
              }}
            />
          </Grid>
        </PanelContent>
      }
    >
      <AnimationSettingsTriggerButton value={value} onReset={resetSettings} />
    </FloatingPanel>
  );
};

const IterationsInput = ({
  value,
  onChange,
  allowInfinite,
}: {
  value: IterationsUnitValue | undefined;
  onChange: (
    value: IterationsUnitValue | undefined,
    isEphemeral: boolean
  ) => void;
  allowInfinite: boolean;
}) => {
  const styleValue: StyleValue | undefined =
    value === undefined || (value === "infinite" && !allowInfinite)
      ? { type: "unit", value: 1, unit: "number" }
      : value === "infinite"
        ? { type: "keyword", value: "infinite" }
        : { type: "unit", value, unit: "number" };

  return (
    <ValidatedCssValueInput
      value={styleValue}
      placeholder="1"
      property="animation-iteration-count"
      getOptions={() => [
        ...(allowInfinite
          ? [{ type: "keyword" as const, value: "infinite" }]
          : []),
        ...$availableUnitVariables.get(),
      ]}
      onValidate={(styleValue, rawValue) => {
        if (rawValue === "auto") {
          return { success: true, data: undefined };
        }
        if (allowInfinite && rawValue === "infinite") {
          return { success: true, data: "infinite" as const };
        }
        if (styleValue.type === "unit" && styleValue.unit === "number") {
          const numValue = styleValue.value;
          if (Number.isFinite(numValue) && numValue >= 0) {
            return { success: true, data: numValue };
          }
        }
        return { success: false };
      }}
      onChange={onChange}
    />
  );
};

type AnimationPanelContentProps = {
  type: "scroll" | "view";
  value: ScrollAnimation | ViewAnimation;

  onChange: ((
    value: ScrollAnimation | ViewAnimation,
    isEphemeral: boolean
  ) => void) &
    ((value: undefined, isEphemeral: true) => void);
};

const defaultViewRangeStart: NonNullable<
  ViewAnimation["timing"]["rangeStart"]
> = ["cover", { type: "unit", value: 0, unit: "%" }];

const defaultViewRangeEnd: NonNullable<ViewAnimation["timing"]["rangeEnd"]> = [
  "cover",
  { type: "unit", value: 100, unit: "%" },
];

const defaultScrollRangeStart: NonNullable<
  ScrollAnimation["timing"]["rangeStart"]
> = ["start", { type: "unit", value: 0, unit: "%" }];

const defaultScrollRangeEnd: NonNullable<
  ScrollAnimation["timing"]["rangeEnd"]
> = ["end", { type: "unit", value: 0, unit: "%" }];

const PanelContainer = ({ children }: { children: ReactNode }) => {
  return (
    <ScrollArea>
      <Grid gap={2} css={{ paddingBlock: theme.panel.paddingBlock }}>
        {children}
      </Grid>
    </ScrollArea>
  );
};

const simplifiedRanges = [
  [
    "cover 0%",
    <RangeCoverIcon />,
    ["cover", { type: "unit", unit: "%", value: 0 }],
    "the subject just begins to appear in view",
  ],
  [
    "contain 0%",
    <RangeContainIcon />,
    ["contain", { type: "unit", unit: "%", value: 0 }],
    "when the subject becomes fully visible",
  ],
  [
    "contain 50%",
    <RangeContain50Icon />,
    ["contain", { type: "unit", unit: "%", value: 50 }],
    "when the subject is centered in the view",
  ],

  [
    "contain 100%",
    <RotateIcon180>
      <RangeContainIcon />
    </RotateIcon180>,
    ["contain", { type: "unit", unit: "%", value: 100 }],
    "when the subject begins to leave the view but is still fully visible",
  ],

  [
    "cover 100%",
    <RotateIcon180>
      <RangeCoverIcon />
    </RotateIcon180>,
    ["cover", { type: "unit", unit: "%", value: 100 }],
    "when the subject is completely out of view",
  ],
] as const;

const simplifiedStartRanges = simplifiedRanges.slice(0, -1);
const simplifiedEndRanges = simplifiedRanges.slice(1);

const isRangeEqual = (
  rangeA:
    | Readonly<ViewAnimation["timing"]["rangeStart"]>
    | Readonly<ScrollAnimation["timing"]["rangeStart"]>,
  rangeB:
    | Readonly<ViewAnimation["timing"]["rangeStart"]>
    | Readonly<ScrollAnimation["timing"]["rangeStart"]>
): boolean => {
  if (isEqual(rangeA, rangeB)) {
    return true;
  }

  if (rangeA === undefined || rangeB === undefined) {
    return false;
  }

  const rangeAValue = `${rangeA[0]} ${toValue(rangeA[1])}`;
  const rangeBValue = `${rangeB[0]} ${toValue(rangeB[1])}`;

  const rangesMap = {
    "entry 0%": "cover 0%",
    "entry 100%": "contain 0%",
    "exit 0%": "contain 100%",
    "exit 100%": "cover 100%",
    "cover 50%": "contain 50%",
  };

  return (
    (rangesMap[rangeAValue as keyof typeof rangesMap] ?? rangeAValue) ===
    (rangesMap[rangeBValue as keyof typeof rangesMap] ?? rangeBValue)
  );
};

export const AnimationPanelContent = ({
  onChange,
  value,
  type,
}: AnimationPanelContentProps) => {
  const isScrollAnimation = type === "scroll";
  const effectiveRangeStart =
    value.timing.rangeStart ??
    (isScrollAnimation ? defaultScrollRangeStart : defaultViewRangeStart);
  const effectiveRangeEnd =
    value.timing.rangeEnd ??
    (isScrollAnimation ? defaultScrollRangeEnd : defaultViewRangeEnd);

  const startRangeIndex = simplifiedStartRanges.findIndex(([, , range]) =>
    isRangeEqual(range, effectiveRangeStart)
  );

  const startRangeValue = simplifiedStartRanges[startRangeIndex]?.[0];

  const endRangeIndex = simplifiedEndRanges.findIndex(([, , range]) =>
    isRangeEqual(range, effectiveRangeEnd)
  );

  const endRangeValue = simplifiedEndRanges[endRangeIndex]?.[0];

  const [isAdvancedRangeStart, setIsAdvancedRangeStart] = useState(false);

  const [isAdvancedRangeEnd, setIsAdvancedRangeEnd] = useState(false);

  const showAdvancedRangeStart =
    isAdvancedRangeStart || startRangeValue === undefined;

  const showAdvancedRangeEnd =
    isAdvancedRangeEnd || endRangeValue === undefined;

  const timelineRangeDescriptions = isScrollAnimation
    ? scrollTimelineRangeName
    : viewTimelineRangeName;

  const timelineRangeNames = Object.keys(timelineRangeDescriptions);

  const isRangeEndEnabled = value.timing.duration === undefined;
  const isRangeStartEnabled = value.timing.delay === undefined;

  const handleChange = createAnimationChangeHandler(type, onChange);
  const updateTimingField = createTimingFieldUpdater(value, handleChange);
  // This panel unmounts on close. Only the active global reference is saved.
  const localStops = useRef(value.keyframes);
  const clearKeyframeName = () => {
    const { keyframeName: _removed, ...rest } = value;
    handleChange({ ...rest, keyframes: localStops.current }, false);
  };

  // Flex is used to allow the Keyframes to overflow without setting
  // gridTemplateRows: auto auto 1fr
  return (
    <PanelContainer>
      <Grid
        gap={1}
        align="center"
        css={{ paddingInline: theme.panel.paddingInline }}
      >
        <FieldLabel description="A meaningful label to identify this animation">
          Name
        </FieldLabel>
        <InputField
          css={{
            width: "100%",
            fontWeight: `inherit`,
          }}
          value={value.name}
          placeholder="Enter animation name"
          onChange={(event) => {
            const name = event.currentTarget.value;

            const newValue = {
              ...value,
              name,
            };

            handleChange(newValue, false);
          }}
        />
      </Grid>

      <Grid
        align={"center"}
        css={{
          columnGap: theme.spacing[6],
          rowGap: theme.spacing[2],
          gridTemplateColumns: "1fr 1fr",
          paddingInline: theme.panel.paddingInline,
          flexShrink: 0,
        }}
      >
        <FieldLabel
          description="Controls how styles apply before and after the animation"
          resettable={value.timing.fill !== undefined}
          onReset={() => updateTimingField("fill", undefined, false)}
        >
          Fill mode
        </FieldLabel>
        <FieldLabel
          description="Controls how fast the animation moves at different times"
          resettable={value.timing.easing !== undefined}
          onReset={() => updateTimingField("easing", undefined, false)}
        >
          Easing
        </FieldLabel>

        <Select
          options={fillModeNames}
          value={value.timing.fill ?? fillModeNames[0]}
          onItemHighlight={(fillModeName) => {
            if (fillModeName === undefined) {
              handleChange(undefined, true);
              return;
            }

            updateTimingField("fill", fillModeName, true);
          }}
          getDescription={(fillModeName: string) => (
            <Box
              css={{
                width: theme.spacing[28],
              }}
            >
              {
                fillModeDescriptions[
                  fillModeName as keyof typeof fillModeDescriptions
                ]
              }
            </Box>
          )}
          onChange={(fillModeName) => {
            updateTimingField("fill", fillModeName, false);
          }}
        />
        <EasingInput
          value={value.timing.easing}
          defaultValue="linear"
          onChange={(easing, isEphemeral) => {
            updateTimingField("easing", easing, isEphemeral);
          }}
        />
      </Grid>

      <Grid gap="2" css={{ paddingInline: theme.panel.paddingInline }}>
        <Grid
          css={{
            gridTemplateColumns: "1.1fr 2fr",
          }}
          gap={2}
          align={"center"}
        >
          <FieldLabel
            description="When the animation ends, based on how much of the subject is visible"
            resettable={value.timing.rangeEnd !== undefined}
            onReset={() => {
              setIsAdvancedRangeEnd(false);
              updateTimingField("rangeEnd", undefined, false);
            }}
          >
            Range end
          </FieldLabel>
          {!isScrollAnimation && (
            <ToggleGroup
              value={showAdvancedRangeEnd ? "advanced" : (endRangeValue ?? "")}
              type="single"
            >
              {simplifiedEndRanges.map(
                ([toggleValue, icon, range, description], index) => (
                  <Tooltip
                    key={toggleValue}
                    content={`The animation ends ${description}`}
                    variant="wrapped"
                  >
                    <ToggleGroupButton
                      disabled={
                        !isRangeEndEnabled ||
                        (!showAdvancedRangeStart && index < startRangeIndex)
                      }
                      value={toggleValue}
                      onClick={() => {
                        setIsAdvancedRangeEnd(false);
                        handleChange(
                          {
                            ...value,
                            timing: {
                              ...value.timing,
                              rangeStart: value.timing.rangeStart,
                              rangeEnd: range,
                            },
                          },
                          false
                        );
                      }}
                    >
                      {icon}
                    </ToggleGroupButton>
                  </Tooltip>
                )
              )}

              <Tooltip content="Set custom range">
                <ToggleGroupButton
                  disabled={!isRangeEndEnabled}
                  onClick={() => {
                    setIsAdvancedRangeEnd(true);
                  }}
                  value="advanced"
                >
                  <EllipsesIcon />
                </ToggleGroupButton>
              </Tooltip>
            </ToggleGroup>
          )}
          {(isScrollAnimation || showAdvancedRangeEnd) && (
            <Grid
              css={{
                gridColumn: "2 / -1",
                gridTemplateColumns: "1.5fr 1fr",
              }}
              gap={2}
            >
              <Select
                disabled={!isRangeEndEnabled}
                options={timelineRangeNames}
                value={effectiveRangeEnd[0]}
                getDescription={(timelineRangeName: string) => (
                  <Box
                    css={{
                      width: theme.spacing[28],
                    }}
                  >
                    {
                      timelineRangeDescriptions[
                        timelineRangeName as keyof typeof timelineRangeDescriptions
                      ]
                    }
                  </Box>
                )}
                onItemHighlight={(timelineRangeName) => {
                  if (timelineRangeName === undefined) {
                    handleChange(undefined, true);
                    return;
                  }
                  handleChange(
                    {
                      ...value,
                      timing: {
                        ...value.timing,
                        rangeEnd: [timelineRangeName, effectiveRangeEnd[1]],
                        rangeStart: value.timing.rangeStart,
                      },
                    },
                    true
                  );
                }}
                onChange={(timelineRangeName) => {
                  handleChange(
                    {
                      ...value,
                      timing: {
                        ...value.timing,
                        rangeEnd: [timelineRangeName, effectiveRangeEnd[1]],
                        rangeStart: value.timing.rangeStart,
                      },
                    },
                    false
                  );
                }}
              />

              <RangeValueInput
                disabled={!isRangeEndEnabled}
                value={effectiveRangeEnd[1]}
                onChange={(rangeEnd, isEphemeral) => {
                  if (rangeEnd === undefined && isEphemeral) {
                    handleChange(undefined, true);
                    return;
                  }

                  handleChange(
                    {
                      ...value,
                      timing: {
                        ...value.timing,
                        rangeEnd: [effectiveRangeEnd[0], rangeEnd],
                      },
                    },
                    isEphemeral
                  );
                }}
              />
            </Grid>
          )}

          <FieldLabel
            description="When the animation begins, based on how much of the subject is visible"
            resettable={value.timing.rangeStart !== undefined}
            onReset={() => {
              setIsAdvancedRangeStart(false);
              updateTimingField("rangeStart", undefined, false);
            }}
          >
            Range start
          </FieldLabel>

          {!isScrollAnimation && (
            <ToggleGroup
              value={
                showAdvancedRangeStart ? "advanced" : (startRangeValue ?? "")
              }
              type="single"
            >
              {simplifiedStartRanges.map(
                ([toggleValue, icon, range, description], index) => (
                  <Tooltip
                    key={toggleValue}
                    content={`The animation starts ${description}`}
                    variant="wrapped"
                  >
                    <ToggleGroupButton
                      key={toggleValue}
                      disabled={!isRangeStartEnabled}
                      value={toggleValue}
                      onClick={() => {
                        setIsAdvancedRangeStart(false);
                        handleChange(
                          {
                            ...value,
                            timing: {
                              ...value.timing,
                              rangeStart: range,
                              rangeEnd:
                                endRangeIndex < index
                                  ? simplifiedEndRanges[index][2]
                                  : value.timing.rangeEnd,
                            },
                          },
                          false
                        );
                      }}
                    >
                      {icon}
                    </ToggleGroupButton>
                  </Tooltip>
                )
              )}

              <Tooltip content="Set custom range">
                <ToggleGroupButton
                  disabled={!isRangeStartEnabled}
                  onClick={() => {
                    setIsAdvancedRangeStart(true);
                  }}
                  value="advanced"
                >
                  <EllipsesIcon />
                </ToggleGroupButton>
              </Tooltip>
            </ToggleGroup>
          )}

          {(isScrollAnimation || showAdvancedRangeStart) && (
            <Grid
              css={{
                gridColumn: "2 / -1",
                gridTemplateColumns: "1.5fr 1fr",
              }}
              gap={2}
            >
              <Select
                disabled={!isRangeStartEnabled}
                options={timelineRangeNames}
                value={effectiveRangeStart[0]}
                getDescription={(timelineRangeName: string) => (
                  <Box
                    css={{
                      width: theme.spacing[28],
                    }}
                  >
                    {
                      timelineRangeDescriptions[
                        timelineRangeName as keyof typeof timelineRangeDescriptions
                      ]
                    }
                  </Box>
                )}
                onItemHighlight={(timelineRangeName) => {
                  if (timelineRangeName === undefined) {
                    handleChange(undefined, true);
                    return;
                  }

                  handleChange(
                    {
                      ...value,
                      timing: {
                        ...value.timing,
                        rangeStart: [timelineRangeName, effectiveRangeStart[1]],
                        rangeEnd: value.timing.rangeEnd,
                      },
                    },
                    true
                  );
                }}
                onChange={(timelineRangeName) => {
                  handleChange(
                    {
                      ...value,
                      timing: {
                        ...value.timing,
                        rangeStart: [timelineRangeName, effectiveRangeStart[1]],
                        rangeEnd: value.timing.rangeEnd,
                      },
                    },
                    false
                  );
                }}
              />
              <RangeValueInput
                disabled={!isRangeStartEnabled}
                value={effectiveRangeStart[1]}
                onChange={(rangeStart, isEphemeral) => {
                  if (rangeStart === undefined && isEphemeral) {
                    handleChange(undefined, true);
                    return;
                  }

                  handleChange(
                    {
                      ...value,
                      timing: {
                        ...value.timing,
                        rangeStart: [effectiveRangeStart[0], rangeStart],
                      },
                    },
                    isEphemeral
                  );
                }}
              />
            </Grid>
          )}
        </Grid>
        <Grid gap="2" columns="3">
          <Box>
            <FieldLabel
              description="Sets a fixed duration instead of using range end."
              resettable={value.timing.duration !== undefined}
              onReset={() => updateTimingField("duration", undefined, false)}
            >
              Duration
            </FieldLabel>
            <DurationInput
              value={value.timing.duration}
              onChange={(duration, isEphemeral) => {
                updateTimingField("duration", duration, isEphemeral);
              }}
            />
          </Box>

          <Box>
            <FieldLabel
              description="Sets a fixed delay before the animation starts instead of using range start."
              resettable={value.timing.delay !== undefined}
              onReset={() => updateTimingField("delay", undefined, false)}
            >
              Delay
            </FieldLabel>
            <DurationInput
              value={value.timing.delay}
              onChange={(delay, isEphemeral) => {
                updateTimingField("delay", delay, isEphemeral);
              }}
            />
          </Box>

          <Box>
            <FieldLabel
              description="Number of times the animation should repeat. Use 'infinite' for continuous loop. Requires duration to be set."
              resettable={value.timing.iterations !== undefined}
              onReset={() => updateTimingField("iterations", undefined, false)}
            >
              Iterations
            </FieldLabel>
            <IterationsInput
              allowInfinite={value.timing.duration !== undefined}
              value={value.timing.iterations}
              onChange={(iterations, isEphemeral) => {
                updateTimingField("iterations", iterations, isEphemeral);
              }}
            />
          </Box>
        </Grid>
      </Grid>

      <Keyframes
        value={value.keyframeName !== undefined ? [] : value.keyframes}
        showEasing
        showComposite
        title={
          <ResettableLabel
            asChild
            color={
              value.keyframeName !== undefined || value.keyframes.length > 0
                ? "local"
                : "default"
            }
            description={propertyDescriptions.animationName}
            onReset={
              value.keyframeName !== undefined ? clearKeyframeName : undefined
            }
          >
            <SectionTitleLabel>Keyframes</SectionTitleLabel>
          </ResettableLabel>
        }
        header={
          <Box
            css={{
              paddingInline: theme.panel.paddingInline,
              paddingBottom: theme.spacing[3],
            }}
          >
            <AnimationNameControl
              keyframeName={value.keyframeName ?? "none"}
              draftKey={value.keyframes.length}
              onSelectName={(keyframeName) => {
                if (value.keyframeName === undefined) {
                  localStops.current = value.keyframes;
                }
                handleChange({ ...value, keyframeName, keyframes: [] }, false);
              }}
              onClearName={clearKeyframeName}
            />
          </Box>
        }
        getCssVars={() => $cssVarsMap.get()}
        getAvailableVariables={() => $availableVariables.get()}
        getAvailableUnitVariables={() => $availableUnitVariables.get()}
        onChange={(keyframes, isEphemeral) => {
          if (keyframes === undefined) {
            handleChange(undefined, true);
            return;
          }

          const { keyframeName: _removed, ...rest } = value;
          handleChange(
            {
              ...rest,
              keyframes:
                value.keyframeName === undefined
                  ? keyframes
                  : [...localStops.current, ...keyframes],
            },
            isEphemeral
          );
        }}
      />
    </PanelContainer>
  );
};
