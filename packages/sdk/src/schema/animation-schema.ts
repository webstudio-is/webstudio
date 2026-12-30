import { camelCase } from "change-case";
import type { Instance } from "./instances";
import type { DataSource } from "./data-sources";
import {
  ANIMATION_DIRECTIONS,
  COMPOSITE_OPERATIONS,
  KEYFRAME_COMPOSITE_OPERATIONS,
  hyphenateProperty,
  isKeyframesProperty,
  isValidKeyframesName,
  styleValue,
  type StyleValue,
} from "@webstudio-is/css-engine";
import { z } from "zod";
import {
  findDuplicateAnimationName,
  RANGE_UNITS,
  resolveAnimationIterations,
} from "../runtime";

// Helper for creating union of string literals from array
const literalUnion = <T extends readonly string[]>(arr: T) =>
  z.union(
    arr.map((val) => z.literal(val)) as [
      z.ZodLiteral<T[0]>,
      z.ZodLiteral<T[1]>,
      ...z.ZodLiteral<T[number]>[],
    ]
  );

export const rangeUnit = literalUnion(RANGE_UNITS);

export const rangeUnitValue = z.union([
  z.object({
    type: z.literal("unit"),
    value: z.number(),
    unit: rangeUnit,
  }),
  z.object({
    type: z.literal("unparsed"),
    value: z.string(),
  }),
  z.object({
    type: z.literal("var"),
    value: z.string(),
  }),
]);

export const TIME_UNITS = ["ms", "s"] as const;
const timeUnit = literalUnion(TIME_UNITS);

const timeValue = (value: z.ZodNumber) =>
  z.union([
    z.object({
      type: z.literal("unit"),
      value,
      unit: timeUnit,
    }),
    z.object({
      type: z.literal("var"),
      value: z.string(),
    }),
  ]);

export const durationUnitValue = timeValue(z.number());

const iterationsUnitValue = z.union([z.number(), z.literal("infinite")]);

// view-timeline-inset
export const insetUnitValue = z.union([
  rangeUnitValue,
  z.object({
    type: z.literal("keyword"),
    value: z.literal("auto"),
  }),
]);

// @todo: Fix Keyframe Styles
// Can we use CssStyleMap for this? This type ends up not enforcing kebab case like.
export const keyframeStyles = z.record(z.string(), styleValue);

export const animationDirection = literalUnion(ANIMATION_DIRECTIONS);
export const compositeOperation = literalUnion(COMPOSITE_OPERATIONS);
export const keyframeCompositeOperation = literalUnion(
  KEYFRAME_COMPOSITE_OPERATIONS
);

// Animation Keyframe
export const animationKeyframe = z.object({
  offset: z.number().optional(),
  easing: z.string().optional(),
  composite: keyframeCompositeOperation.optional(),
  styles: keyframeStyles,
});

// Keyframe Effect Options
export const keyframeEffectOptions = z.object({
  easing: z.string().optional(),
  fill: z
    .union([
      z.literal("none"),
      z.literal("forwards"),
      z.literal("backwards"),
      z.literal("both"),
    ])
    .optional(), // FillMode
  direction: animationDirection.optional(),
  duration: durationUnitValue.optional(),
  smoothing: timeValue(z.number().nonnegative()).optional(),
  delay: durationUnitValue.optional(),
  endDelay: durationUnitValue.optional(),
  iterations: iterationsUnitValue.optional(),
  iterationStart: z.number().finite().min(0).optional(),
  composite: compositeOperation.optional(),
});

// Scroll Named Range
export const scrollNamedRange = z.union([z.literal("start"), z.literal("end")]);

// Scroll Range Value
export const scrollRangeValue = z.tuple([scrollNamedRange, rangeUnitValue]);

// Scroll Range Options
export const scrollRangeOptions = z.object({
  rangeStart: scrollRangeValue.optional(),
  rangeEnd: scrollRangeValue.optional(),
});

// Animation Axis
export const animationAxis = z.union([
  z.literal("block"),
  z.literal("inline"),
  z.literal("x"),
  z.literal("y"),
]);

// View Named Range
export const viewNamedRange = z.union([
  z.literal("contain"),
  z.literal("cover"),
  z.literal("entry"),
  z.literal("exit"),
  z.literal("entry-crossing"),
  z.literal("exit-crossing"),
]);

// View Range Value
export const viewRangeValue = z.tuple([viewNamedRange, rangeUnitValue]);

// View Range Options
export const viewRangeOptions = z.object({
  rangeStart: viewRangeValue.optional(),
  rangeEnd: viewRangeValue.optional(),
});

const baseAnimation = z.object({
  name: z.string().optional(),
  description: z.string().optional(),
  enabled: z
    .array(z.tuple([z.string().describe("breakpointId"), z.boolean()]))
    .optional(),
  keyframeName: z
    .string()
    .describe(
      "Optional Global Root @keyframes name. When set, Animation Group resolves its stops from Global Root keyframes across matching breakpoints instead of inline keyframes."
    )
    .optional(),
  keyframes: z.array(animationKeyframe),
});

export const scrollAnimation = baseAnimation.merge(
  z.object({
    timing: keyframeEffectOptions.merge(scrollRangeOptions),
  })
);

// Scroll Action
export const scrollAction = z.object({
  type: z.literal("scroll"),
  source: z
    .union([z.literal("closest"), z.literal("nearest"), z.literal("root")])
    .optional(),
  axis: animationAxis.optional(),
  animations: z.array(scrollAnimation),
  isPinned: z.boolean().optional(),
  debug: z.boolean().optional(),
});

export const viewAnimation = baseAnimation.merge(
  z.object({
    timing: keyframeEffectOptions.merge(viewRangeOptions),
  })
);

// View Action
export const viewAction = z.object({
  type: z.literal("view"),
  subject: z.string().optional(),
  axis: animationAxis.optional(),
  animations: z.array(viewAnimation),

  insetStart: insetUnitValue.optional(),

  insetEnd: insetUnitValue.optional(),

  isPinned: z.boolean().optional(),
  debug: z.boolean().optional(),
});

// Animation Action
export const animationAction = z.discriminatedUnion("type", [
  scrollAction,
  viewAction,
]);

const animationStyleInput = z.union([
  z
    .string()
    .describe(
      'CSS value such as "translateX(-75%)". The value is parsed into Webstudio style data before it is stored.'
    ),
  z
    .object({ type: z.string() })
    .passthrough()
    .superRefine((value, context) => {
      const result = styleValue.safeParse(value);
      if (result.success === false) {
        for (const issue of result.error.issues) {
          context.addIssue({
            code: "custom",
            path: issue.path,
            message: issue.message,
          });
        }
      } else if (result.data.type === "keyframes") {
        context.addIssue({
          code: "custom",
          message:
            "Keyframes style values cannot be used inside keyframe styles",
        });
      }
    }),
]);

const trimmedEasingInput = z
  .string()
  .transform((value) => value.trim())
  .optional();

const trimmedKeyframeNameInput = z
  .string()
  .transform((value) => value.trim())
  .optional();

export const createAnimationActionInput = ({
  parseCssValue,
  isValidEasingValue,
  deferIterationValidation = false,
  deferNameValidation = false,
}: {
  deferIterationValidation?: boolean;
  deferNameValidation?: boolean;
  parseCssValue: (property: string, value: string) => StyleValue;
  isValidEasingValue?: (value: string) => boolean;
}) => {
  const validatedKeyframeStylesInput = z
    .record(z.string(), animationStyleInput)
    .superRefine((styles, context) => {
      for (const property of Object.keys(styles)) {
        if (isKeyframesProperty(property)) {
          context.addIssue({
            code: "custom",
            path: [property],
            message: `"${property}" is not a CSS property and cannot be used inside keyframe styles`,
          });
        }
      }
    });
  const validatedKeyframeInput = animationKeyframe.extend({
    easing: trimmedEasingInput,
    styles: validatedKeyframeStylesInput,
  });
  const validatedScrollAnimationInput = scrollAnimation.extend({
    keyframeName: trimmedKeyframeNameInput,
    timing: scrollAnimation.shape.timing
      .extend({ easing: trimmedEasingInput })
      .optional()
      .default({}),
    keyframes: z.array(validatedKeyframeInput).optional().default([]),
  });
  const validatedViewAnimationInput = viewAnimation.extend({
    keyframeName: trimmedKeyframeNameInput,
    timing: viewAnimation.shape.timing
      .extend({ easing: trimmedEasingInput })
      .optional()
      .default({}),
    keyframes: z.array(validatedKeyframeInput).optional().default([]),
  });

  return z
    .discriminatedUnion("type", [
      scrollAction.extend({
        animations: z.array(validatedScrollAnimationInput),
      }),
      viewAction.extend({
        animations: z.array(validatedViewAnimationInput),
      }),
    ])
    .superRefine((action, context) => {
      if (!deferNameValidation) {
        const duplicate = findDuplicateAnimationName(action.animations);
        if (duplicate) {
          context.addIssue({
            code: "custom",
            path: ["animations", duplicate.index, "name"],
            message: duplicate.message,
          });
        }
      }
      action.animations.forEach((animation, animationIndex) => {
        if (
          animation.keyframeName !== undefined &&
          isValidKeyframesName(animation.keyframeName) === false
        ) {
          context.addIssue({
            code: "custom",
            path: ["animations", animationIndex, "keyframeName"],
            message: `Invalid CSS @keyframes name "${animation.keyframeName}"`,
          });
        }
        if (
          !deferIterationValidation &&
          animation.timing.iterations !== undefined &&
          resolveAnimationIterations(
            animation.timing.iterations,
            animation.timing.duration !== undefined
          ) === undefined
        ) {
          context.addIssue({
            code: "custom",
            path: ["animations", animationIndex, "timing", "iterations"],
          });
        }
        if (isValidEasingValue === undefined) {
          return;
        }
        if (
          animation.timing.easing !== undefined &&
          isValidEasingValue(animation.timing.easing) === false
        ) {
          context.addIssue({
            code: "custom",
            path: ["animations", animationIndex, "timing", "easing"],
            message: `Invalid CSS easing value "${animation.timing.easing}"`,
          });
        }
        const lastIndex = animation.keyframes.length - 1;
        animation.keyframes.forEach((keyframe, keyframeIndex) => {
          if (
            keyframeIndex < lastIndex &&
            keyframe.easing !== undefined &&
            isValidEasingValue(keyframe.easing) === false
          ) {
            context.addIssue({
              code: "custom",
              path: [
                "animations",
                animationIndex,
                "keyframes",
                keyframeIndex,
                "easing",
              ],
              message: `Invalid CSS easing value "${keyframe.easing}"`,
            });
          }
        });
      });
    })
    .transform(
      (action): AnimationAction =>
        ({
          ...action,
          animations: action.animations.map((animation) => {
            const lastIndex = animation.keyframes.length - 1;
            return {
              ...animation,
              keyframes: animation.keyframes.map((keyframe, index) => {
                const { easing, ...rest } = keyframe;
                const styles = Object.fromEntries(
                  Object.entries(keyframe.styles).map(([property, value]) => [
                    property,
                    typeof value === "string"
                      ? parseCssValue(hyphenateProperty(property), value)
                      : value,
                  ])
                );
                return {
                  ...rest,
                  ...(index < lastIndex && easing !== undefined
                    ? { easing }
                    : {}),
                  styles,
                };
              }),
            };
          }),
        }) as AnimationAction
    );
};

// Type exports
export type RangeUnitValue = z.infer<typeof rangeUnitValue>;
export type DurationUnitValue = z.infer<typeof durationUnitValue>;
export type IterationsUnitValue = z.infer<typeof iterationsUnitValue>;
export type AnimationDirection = z.infer<typeof animationDirection>;
export type CompositeOperation = z.infer<typeof compositeOperation>;
export type KeyframeCompositeOperation = z.infer<
  typeof keyframeCompositeOperation
>;
export type TimeUnit = z.infer<typeof timeUnit>;
export type KeyframeStyles = z.infer<typeof keyframeStyles>;
export type AnimationKeyframe = z.infer<typeof animationKeyframe>;
export type ScrollNamedRange = z.infer<typeof scrollNamedRange>;
export type ScrollRangeValue = z.infer<typeof scrollRangeValue>;
export type ViewNamedRange = z.infer<typeof viewNamedRange>;
export type ViewRangeValue = z.infer<typeof viewRangeValue>;
export type AnimationActionScroll = z.infer<typeof scrollAction>;
export type AnimationActionView = z.infer<typeof viewAction>;
export type AnimationAction = z.infer<typeof animationAction>;
export type ScrollAnimation = z.infer<typeof scrollAnimation>;
export type AnimationKeyframesByBreakpoint = ReadonlyArray<
  readonly [breakpointId: string, keyframes: AnimationKeyframe[]]
>;
export type GlobalKeyframesMap = Readonly<
  Record<string, AnimationKeyframesByBreakpoint>
>;

// Virtual parameters use an ID outside nanoid's alphabet. Only the reference
// is saved. The values belong to each rendered occurrence of the group.
export const animationVariableId = (id: string) => "$animation$" + id;

export const isAnimationVariableId = (id?: string) =>
  id?.startsWith(animationVariableId("")) === true;

export const getAnimationParameter = (instance?: Instance) => {
  if (
    instance?.component !==
    "@webstudio-is/sdk-components-animation:AnimateChildren"
  ) {
    return;
  }
  const name = camelCase(instance.label ?? "") || "animationGroup";
  return {
    id: animationVariableId(instance.id),
    scopeInstanceId: instance.id,
    type: "parameter",
    name,
  } satisfies DataSource;
};

export const collectKeyframeNamesInAnimationAction = (
  action: AnimationAction
): Set<string> => {
  const names = new Set<string>();
  for (const animation of action.animations) {
    if (
      animation.keyframeName !== undefined &&
      animation.keyframeName.length > 0
    ) {
      names.add(animation.keyframeName);
    }
  }
  return names;
};

export const countKeyframeReferencesInAnimationAction = (
  action: AnimationAction,
  name: string
): number => {
  let count = 0;
  for (const animation of action.animations) {
    if (animation.keyframeName === name) {
      count += 1;
    }
  }
  return count;
};

const renameAnimations = <Item extends { keyframeName?: string }>(
  animations: Item[],
  renameMap: ReadonlyMap<string, string>
): { changed: boolean; animations: Item[] } => {
  let changed = false;
  const next = animations.map((animation) => {
    if (animation.keyframeName === undefined) {
      return animation;
    }
    const nextName = renameMap.get(animation.keyframeName);
    if (nextName === undefined || nextName === animation.keyframeName) {
      return animation;
    }
    changed = true;
    return { ...animation, keyframeName: nextName };
  });
  return { changed, animations: next };
};

export const renameKeyframeNamesInAnimationAction = (
  action: AnimationAction,
  renameMap: ReadonlyMap<string, string>
): AnimationAction => {
  if (renameMap.size === 0) {
    return action;
  }
  if (action.type === "scroll") {
    const { changed, animations } = renameAnimations(
      action.animations,
      renameMap
    );
    return changed ? { ...action, animations } : action;
  }
  const { changed, animations } = renameAnimations(
    action.animations,
    renameMap
  );
  return changed ? { ...action, animations } : action;
};
export type ViewAnimation = z.infer<typeof viewAnimation>;
export type InsetUnitValue = z.infer<typeof insetUnitValue>;
