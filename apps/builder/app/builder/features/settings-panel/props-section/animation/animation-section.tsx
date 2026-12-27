import isEqual from "fast-deep-equal";
import { forwardRef, useState, type ComponentProps } from "react";
import {
  PanelContent,
  nestedSelectButtonUnitless,
  Grid,
  theme,
  Select,
  Separator,
  Box,
  toast,
  ToggleGroup,
  Tooltip,
  ToggleGroupButton,
  Text,
  Switch,
  FloatingPanel,
  IconButton,
} from "@webstudio-is/design-system";
import {
  type AnimationAction,
  type AnimationActionScroll,
  type Breakpoint,
  createAnimationActionInput,
  type InsetUnitValue,
  insetUnitValue,
} from "@webstudio-is/sdk";
import {
  createAnimationBreakpointMatcher,
  findDuplicateAnimationName,
  isRangeUnit,
} from "@webstudio-is/sdk/runtime";
import {
  parseAuthoredMediaCondition,
  parseCssValue,
} from "@webstudio-is/css-data";
import * as csstree from "css-tree";
import {
  ArrowDownIcon,
  ArrowRightIcon,
  EllipsesIcon,
} from "@webstudio-is/icons";
import {
  compareMedia,
  matchMedia,
  isReducedMotionMediaCondition,
  toValue,
  type StyleValue,
} from "@webstudio-is/css-engine";
import {
  type AnimationRename,
  getApplicableBreakpointIds,
  isBaseWidthBreakpoint,
} from "@webstudio-is/project-build/runtime";
import {
  CssValueInput,
  type IntermediateStyleValue,
} from "~/builder/features/style-panel/shared/css-value-input";
import { buildOptions } from "~/builder/features/style-panel/shared/css-value-input/unit-select-options";
import { FieldLabel } from "../../property-label";
import type { PropAndMeta } from "../use-props-logic";
import { AnimationsSelect } from "./animations-select";
import { SubjectSelect } from "./subject-select";

const animationTypeDescription: Record<AnimationAction["type"], string> = {
  scroll:
    "Scroll-based animations are triggered and controlled by the user’s scroll position.",
  view: "View-based animations occur when an element enters or exits the viewport. They rely on the element’s visibility rather than the scroll position.",
};

const insetDescription =
  "Adjusts the animation’s start/end position relative to the scrollport. Positive values move it inward (delaying start or hastening end), while negative values move it outward (starting animation before visibility or continuing after disappearance).";

const animationTypes = Object.keys(
  animationTypeDescription
) as AnimationAction["type"][];

const defaultActionValue: AnimationAction = {
  type: "view",
  animations: [],
};

const animationActionInput = createAnimationActionInput({
  parseCssValue,
  deferNameValidation: true,
});

const animationAxisDescription: Record<
  Exclude<NonNullable<AnimationAction["axis"]>, "block" | "inline">,
  { icon: React.ReactNode; label: string; description: React.ReactNode }
> = {
  /*
  // We decided to not support block and inline axis, as mostly not used
  block: {
    icon: <ArrowDownIcon />,
    label: "Block axis",
    description:
      "Uses the scroll progress along the block axis (depends on writing mode, usually vertical in English).",
  },
  inline: {
    icon: <ArrowRightIcon />,
    label: "Inline axis",
    description:
      "Uses the scroll progress along the inline axis (depends on writing mode, usually horizontal in English).",
  },
  */

  y: {
    label: "Y axis",
    icon: <ArrowDownIcon />,
    description: "The scrollbar on the vertical axis of the scroller element.",
  },
  x: {
    label: "X axis",
    icon: <ArrowRightIcon />,
    description:
      "The scrollbar on the horizontal axis of the scroller element.",
  },
};

/**
 * Support for block and inline axis is removed, as it is not widely used.
 */
const convertAxisToXY = (axis: NonNullable<AnimationAction["axis"]>) => {
  switch (axis) {
    case "block":
      return "y";
    case "inline":
      return "x";
    default:
      return axis;
  }
};

const animationSourceDescriptions: Record<
  NonNullable<AnimationActionScroll["source"]>,
  string
> = {
  nearest: "Selects the scrolling container that affects the current element.",
  root: "Selects the scrolling element of the document.",
  closest: "Selects the nearest ancestor element that is scrollable.",
};

const InsetValueInput = ({
  value,
  onChange,
}: {
  value: InsetUnitValue;
  onChange: ((value: undefined, isEphemeral: true) => void) &
    ((value: InsetUnitValue, isEphemeral: boolean) => void);
}) => {
  const [intermediateValue, setIntermediateValue] = useState<
    StyleValue | IntermediateStyleValue
  >();

  const handleEphemeralChange = (styleValue: unknown | undefined) => {
    if (styleValue === undefined) {
      onChange(undefined, true);
      return;
    }

    const parsedResult = insetUnitValue.safeParse(styleValue);

    if (parsedResult.success) {
      onChange(parsedResult.data, true);
      return;
    }

    onChange(undefined, true);
  };

  return (
    <CssValueInput
      styleSource="default"
      value={value}
      /* marginLeft to allow negative values  */
      property="margin-left"
      defaultUnit="%"
      unitOptions={buildOptions(
        "margin-left",
        value,
        nestedSelectButtonUnitless
      ).filter((option) => isRangeUnit(option.id))}
      intermediateValue={intermediateValue}
      onChange={(styleValue) => {
        setIntermediateValue(styleValue);

        if (styleValue?.type !== "intermediate") {
          handleEphemeralChange(styleValue);
        }
      }}
      getOptions={() => [
        {
          value: "auto",
          type: "keyword",
          description:
            "Pick the child element’s viewTimelineInset property or use the scrolling element’s scroll-padding, depending on the selected axis.",
        },
      ]}
      onHighlight={(value) => {
        handleEphemeralChange(value);
      }}
      onChangeComplete={(event) => {
        const parsedValue = insetUnitValue.safeParse(event.value);
        if (parsedValue.success) {
          onChange(parsedValue.data, false);
          setIntermediateValue(undefined);
          return;
        }

        setIntermediateValue({
          type: "invalid",
          value: toValue(event.value),
        });
      }}
      onAbort={() => {
        handleEphemeralChange(undefined);
      }}
      onReset={() => {
        handleEphemeralChange(undefined);
        setIntermediateValue(undefined);
      }}
    />
  );
};

const animationSources = Object.keys(
  animationSourceDescriptions
) as NonNullable<AnimationActionScroll["source"]>[];

const changeAnimationType = <T extends AnimationAction["type"]>(
  value: AnimationAction,
  type: T
) => {
  const { axis, isPinned, debug } = value;
  const animations = value.animations.map(({ timing, ...animation }) => {
    const { rangeStart: _start, rangeEnd: _end, ...sharedTiming } = timing;
    return { ...animation, timing: sharedTiming };
  });
  return {
    type,
    ...(axis === undefined ? {} : { axis }),
    ...(isPinned === undefined ? {} : { isPinned }),
    ...(debug === undefined ? {} : { debug }),
    animations,
  };
};

const AnimationConfig = ({
  value,
  onChange,
}: {
  value: AnimationAction;
  onChange: ((value: AnimationAction, isEphemeral: boolean) => void) &
    ((value: undefined, isEphemeral: true) => void);
}) => {
  return (
    <PanelContent as={Grid} gap={2}>
      <Grid gap={1} align="center" columns={2}>
        <FieldLabel
          description="Type of the timeline defines how the animation is triggered."
          resettable={value.type !== "view"}
          onReset={() => onChange(changeAnimationType(value, "view"), false)}
        >
          Type
        </FieldLabel>
        <Select
          options={animationTypes}
          value={value.type}
          getDescription={(animationType) => (
            <Box css={{ width: theme.spacing[28] }}>
              {animationTypeDescription[animationType]}
            </Box>
          )}
          onChange={(typeValue) => {
            if (typeValue !== value.type) {
              onChange(changeAnimationType(value, typeValue), false);
            }
          }}
        />
      </Grid>

      <Grid gap={1} align="center" columns={2}>
        <FieldLabel
          description="Axis determines whether an animation progresses based on an element’s visibility along the horizontal or vertical direction."
          resettable={value.axis !== undefined}
          onReset={() => {
            const { axis: _removed, ...rest } = value;
            onChange(rest, false);
          }}
        >
          Axis
        </FieldLabel>
        <ToggleGroup
          css={{ justifySelf: "end" }}
          type="single"
          value={convertAxisToXY(value.axis ?? ("y" as const))}
          onValueChange={(axis: keyof typeof animationAxisDescription) =>
            onChange({ ...value, axis: convertAxisToXY(axis) }, false)
          }
        >
          {Object.entries(animationAxisDescription).map(
            ([key, { icon, label, description }]) => (
              <Tooltip
                key={key}
                variant="wrapped"
                content={
                  <Grid gap={1}>
                    <Text variant={"titles"}>{label}</Text>
                    <Text>{description}</Text>
                  </Grid>
                }
              >
                <ToggleGroupButton value={key}>{icon}</ToggleGroupButton>
              </Tooltip>
            )
          )}
        </ToggleGroup>
      </Grid>

      {value.type === "scroll" && (
        <Grid gap={1} align="center" columns={2}>
          <FieldLabel
            description="The scroll source is the element whose scrolling behavior drives the animation's progress."
            resettable={value.source !== undefined}
            onReset={() => {
              const { source: _removed, ...rest } = value;
              onChange(rest, false);
            }}
          >
            Scroll source
          </FieldLabel>
          <Select
            options={animationSources}
            value={value.source ?? "nearest"}
            getDescription={(animationSource) => (
              <Box css={{ width: theme.spacing[28] }}>
                {animationSourceDescriptions[animationSource]}
              </Box>
            )}
            onChange={(source) => onChange({ ...value, source }, false)}
          />
        </Grid>
      )}

      {value.type === "view" && (
        <Grid gap={1} align="center" columns={2}>
          <FieldLabel
            description="The subject is the element whose visibility determines the animation’s progress."
            resettable={value.subject !== undefined}
            onReset={() => {
              const { subject: _removed, ...rest } = value;
              onChange(rest, false);
            }}
          >
            Subject
          </FieldLabel>
          <SubjectSelect value={value} onChange={onChange} />
        </Grid>
      )}

      {value.type === "view" && (
        <Grid gap={1} align={"center"} css={{ gridTemplateColumns: "1fr 1fr" }}>
          <FieldLabel
            description={insetDescription}
            resettable={value.insetStart !== undefined}
            onReset={() => {
              const { insetStart: _removed, ...rest } = value;
              onChange(rest, false);
            }}
          >
            {value.axis === "inline" || value.axis === "x"
              ? "Left inset"
              : "Top inset"}
          </FieldLabel>
          <FieldLabel
            description={insetDescription}
            resettable={value.insetEnd !== undefined}
            onReset={() => {
              const { insetEnd: _removed, ...rest } = value;
              onChange(rest, false);
            }}
          >
            {value.axis === "inline" || value.axis === "x"
              ? "Right inset"
              : "Bottom inset"}
          </FieldLabel>
          <InsetValueInput
            value={value.insetStart ?? { type: "keyword", value: "auto" }}
            onChange={(insetStart, isEphemeral) => {
              if (insetStart === undefined) {
                onChange(undefined, true);
                return;
              }
              onChange({ ...value, insetStart }, isEphemeral);
            }}
          />
          <InsetValueInput
            value={value.insetEnd ?? { type: "keyword", value: "auto" }}
            onChange={(insetEnd, isEphemeral) => {
              if (insetEnd === undefined) {
                onChange(undefined, true);
                return;
              }
              onChange({ ...value, insetEnd }, isEphemeral);
            }}
          />
        </Grid>
      )}
    </PanelContent>
  );
};

const AnimationConfigButton = forwardRef<
  HTMLButtonElement,
  Omit<ComponentProps<typeof IconButton>, "value" | "onChange"> & {
    value: AnimationAction;
    onChange: ((value: AnimationAction, isEphemeral: boolean) => void) &
      ((value: undefined, isEphemeral: true) => void);
  }
>(({ value, onChange, ...props }, ref) => {
  const { animations: defaultAnimations, ...defaultValue } = defaultActionValue;
  const { animations, ...newValue } = value;
  return (
    <Tooltip content="Advanced transform options">
      <IconButton
        aria-label="Advanced transform options"
        {...props}
        ref={ref}
        variant={isEqual(defaultValue, newValue) ? "default" : "local"}
        onClick={(event) => {
          if (event.altKey) {
            onChange(
              {
                type: "view",
                animations:
                  value.type === "view"
                    ? value.animations
                    : changeAnimationType(value, "view").animations,
              },
              false
            );
            return;
          }
          props.onClick?.(event);
        }}
      >
        <EllipsesIcon />
      </IconButton>
    </Tooltip>
  );
});

// Only inherit widths guaranteed by the selected condition. Strict comparisons
// use the same bounds since a viewport may have a fractional CSS pixel width.
const getAnimationWidthBounds = (condition: string) => {
  const ast = parseAuthoredMediaCondition(condition);
  if (ast?.children.size !== 1) {
    return;
  }
  let minWidth = 0;
  let maxWidth = Number.MAX_SAFE_INTEGER;
  let hasWidth = false;
  let conjunction = true;
  const include = (
    node: csstree.CssNode | null,
    comparison: string,
    reversed = false
  ) => {
    if (node?.type !== "Dimension" || node.unit.toLowerCase() !== "px") {
      return;
    }
    const width = Number(node.value);
    hasWidth = true;
    if (comparison === "=" || comparison.startsWith(">") !== reversed) {
      minWidth = Math.max(minWidth, width);
    }
    if (comparison === "=" || comparison.startsWith("<") !== reversed) {
      maxWidth = Math.min(maxWidth, width);
    }
  };
  csstree.walk(ast, (node) => {
    if (
      (node.type === "MediaQuery" && node.modifier?.toLowerCase() === "not") ||
      (node.type === "Condition" &&
        node.children
          .toArray()
          .some(
            (child) =>
              child.type === "Identifier" && child.name.toLowerCase() !== "and"
          ))
    ) {
      conjunction = false;
    }
    if (node.type === "Feature") {
      switch (node.name.toLowerCase()) {
        case "min-width":
          include(node.value, ">=");
          break;
        case "max-width":
          include(node.value, "<=");
          break;
        case "width":
          include(node.value, "=");
          break;
      }
    }
    if (node.type === "FeatureRange") {
      if (
        node.left.type === "Identifier" &&
        node.left.name.toLowerCase() === "width"
      ) {
        include(node.middle, node.leftComparison);
      } else if (
        node.middle.type === "Identifier" &&
        node.middle.name.toLowerCase() === "width"
      ) {
        include(node.left, node.leftComparison, true);
        if (node.rightComparison) {
          include(node.right, node.rightComparison);
        }
      }
    }
  });
  if (conjunction && hasWidth && minWidth <= maxWidth) {
    return { minWidth, maxWidth };
  }
};

export const createAnimationBreakpointState = ({
  breakpoints,
  selectedBreakpointId,
  reducedMotionKeyframeNames,
}: {
  breakpoints: ReadonlyMap<string, Breakpoint>;
  selectedBreakpointId: string | undefined;
  reducedMotionKeyframeNames?: ReadonlySet<string>;
}) => {
  const reducedMotionBreakpointIds = new Set<string>();
  let baseBreakpointId: string | undefined;
  for (const breakpoint of breakpoints.values()) {
    if (isBaseWidthBreakpoint(breakpoint)) {
      baseBreakpointId ??= breakpoint.id;
    } else if (isReducedMotionMediaCondition(breakpoint.condition)) {
      reducedMotionBreakpointIds.add(breakpoint.id);
    }
  }
  const isReducedMotionBreakpoint =
    selectedBreakpointId !== undefined &&
    reducedMotionBreakpointIds.has(selectedBreakpointId);
  const applicableBreakpointIds =
    selectedBreakpointId === undefined
      ? []
      : getApplicableBreakpointIds(breakpoints, selectedBreakpointId);

  if (isReducedMotionBreakpoint) {
    const condition = breakpoints.get(selectedBreakpointId)?.condition;
    const range = condition && getAnimationWidthBounds(condition);
    if (range) {
      // Only inherit widths that cover the entire selected condition.
      const widths = Array.from(breakpoints.values())
        .filter(
          (bp) =>
            bp.id !== baseBreakpointId &&
            matchMedia(bp, range.minWidth) &&
            matchMedia(bp, range.maxWidth)
        )
        .sort(compareMedia);
      applicableBreakpointIds.splice(
        baseBreakpointId === undefined ? 0 : 1,
        0,
        ...widths.map((bp) => bp.id)
      );
    }
  }

  const { isEnabled } = createAnimationBreakpointMatcher({
    matchingBreakpointIds: applicableBreakpointIds,
    reducedMotionBreakpointIds,
    prefersReducedMotion: isReducedMotionBreakpoint,
  });

  const isAnimationEnabled = (
    enabled: [breakpointId: string, enabled: boolean][] | undefined,
    keyframeName?: string
  ): boolean | undefined =>
    isEnabled(
      enabled,
      keyframeName !== undefined &&
        reducedMotionKeyframeNames?.has(keyframeName) === true
    );

  return {
    baseBreakpointId,
    isReducedMotionBreakpoint,
    reducedMotionBreakpointIds,
    isAnimationEnabled,
  };
};

export const AnimationSection = ({
  animationAction: animationActionProp,
  onChange,
  isAnimationEnabled,
  selectedBreakpointId,
  baseBreakpointId,
  isReducedMotionBreakpoint = false,
  reducedMotionBreakpointIds,
}: {
  animationAction: PropAndMeta;
  onChange: ((value: undefined, isEphemeral: true) => void) &
    ((
      value: AnimationAction,
      isEphemeral: boolean,
      rename?: AnimationRename
    ) => void);
  isAnimationEnabled: (
    enabled: [breakpointId: string, enabled: boolean][] | undefined,
    keyframeName?: string
  ) => boolean | undefined;
  selectedBreakpointId: string;
  baseBreakpointId?: string;
  isReducedMotionBreakpoint?: boolean;
  reducedMotionBreakpointIds?: ReadonlySet<string>;
}) => {
  const { prop } = animationActionProp;

  const value: AnimationAction =
    prop?.type === "animationAction" ? prop.value : defaultActionValue;

  const handleChange = (
    next: unknown,
    isEphemeral: boolean,
    rename?: AnimationRename
  ) => {
    if (next === undefined && isEphemeral) {
      onChange(undefined, isEphemeral);
      return;
    }

    const parsedValue = animationActionInput.safeParse(next);
    if (parsedValue.success) {
      const duplicate = findDuplicateAnimationName(
        parsedValue.data.animations,
        value.animations
      );
      if (duplicate) {
        toast.error(duplicate.message);
        return;
      }
      if (rename) {
        onChange(parsedValue.data, isEphemeral, rename);
        return;
      }
      onChange(parsedValue.data, isEphemeral);
      return;
    }

    toast.error("Invalid animation schema.");
  };

  const resetIsPinned = () => {
    const { isPinned: _removed, ...rest } = value;
    handleChange(rest, false);
  };

  const resetDebug = () => {
    const { debug: _removed, ...rest } = value;
    handleChange(rest, false);
  };

  return (
    <Grid css={{ paddingBottom: theme.panel.paddingBlock }}>
      <Grid gap={2} css={{ padding: theme.panel.paddingInline }}>
        <Grid gap={2} align="center" css={{ gridTemplateColumns: "1fr auto" }}>
          <FieldLabel
            description="Even if its off, you can preview the animation by selecting the item in the navigator."
            resettable={value.isPinned !== undefined}
            onReset={resetIsPinned}
          >
            Run on canvas
          </FieldLabel>
          <Tooltip content={value.isPinned ? "Off" : "On"}>
            <Switch
              checked={value.isPinned ?? false}
              onCheckedChange={(isPinned) => {
                if (isPinned) {
                  handleChange({ ...value, isPinned }, false);
                } else {
                  resetIsPinned();
                }
              }}
            />
          </Tooltip>
        </Grid>

        <Grid gap={2} align="center" css={{ gridTemplateColumns: "1fr auto" }}>
          <FieldLabel
            description="Debug mode shows animation progress on canvas in design mode only."
            resettable={value.debug !== undefined}
            onReset={resetDebug}
          >
            Debug
          </FieldLabel>
          <Switch
            css={{ justifySelf: "end" }}
            checked={value.debug ?? false}
            onCheckedChange={(debug) => {
              if (debug) {
                handleChange({ ...value, debug }, false);
              } else {
                resetDebug();
              }
            }}
          />
        </Grid>
      </Grid>

      <Separator />

      <Grid gap={2}>
        <AnimationsSelect
          action={
            <FloatingPanel
              title="Advanced animation"
              placement="bottom-within"
              content={
                <AnimationConfig value={value} onChange={handleChange} />
              }
            >
              <AnimationConfigButton value={value} onChange={handleChange} />
            </FloatingPanel>
          }
          value={value}
          onChange={handleChange}
          isAnimationEnabled={isAnimationEnabled}
          selectedBreakpointId={selectedBreakpointId}
          baseBreakpointId={baseBreakpointId}
          isReducedMotionBreakpoint={isReducedMotionBreakpoint}
          reducedMotionBreakpointIds={reducedMotionBreakpointIds}
        />
      </Grid>
    </Grid>
  );
};
