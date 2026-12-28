export * from "./resource-loader";
export {
  loadResourceWithEmail,
  loadResourcesWithEmail,
} from "./email-resource-delivery";
export type {
  EmailResourceLoadOptions,
  EmailResourceGraphLoadOptions,
} from "./email-resource-delivery";
export * from "./system-search";
export * from "./email-addresses";
export * from "./email-resource";
export * from "./to-string";
export * from "./form-fields";
export * from "./managed-form-submission";
export * from "./managed-form-handler";
export * from "./managed-form-email";
export * from "./form-submission";
export * from "./json-ld";

// Repeated fields are normal props named <namespace>-<row ID>-<field>.
// NanoIDs allow hyphens, so only the first and last separators delimit the ID.
export const getPropRowField = (
  name: string,
  row?: { namespace: string; fields: readonly string[] }
) => {
  const match = /^(([a-zA-Z]+)-[a-zA-Z0-9_-]+-)([a-zA-Z]+)$/.exec(name);
  if (
    match &&
    (!row || (match[2] === row.namespace && row.fields.includes(match[3])))
  ) {
    return { prefix: match[1], namespace: match[2], field: match[3] };
  }
};

export const tagProperty = "data-ws-tag";

export const getTagFromProps = (
  props: Record<string, unknown>
): string | undefined => {
  const tag = props[tagProperty];
  return typeof tag === "string" && tag.length > 0 ? tag : undefined;
};

export const indexProperty = "data-ws-index";

export const getIndexWithinAncestorFromProps = (
  props: Record<string, unknown>
) => {
  return props[indexProperty] as string | undefined;
};

export const animationCanPlayOnCanvasProperty =
  "data-ws-animation-can-play-on-canvas";

// Resolve against the authored order, before breakpoint filtering.
export const getAnimationEntryIndex = (
  entries: readonly { name?: string }[],
  selection: unknown
) => {
  if (typeof selection !== "string" || !selection.trim()) {
    return 0;
  }
  const name = selection.trim();
  return Math.max(
    0,
    entries.findIndex((entry) => entry.name?.trim() === name)
  );
};

export const resolveAnimationIterations = (
  iterations: number | "infinite" | undefined,
  hasDuration: boolean
) => {
  if (iterations === "infinite") {
    return hasDuration ? Infinity : undefined;
  }
  if (
    iterations !== undefined &&
    Number.isFinite(iterations) &&
    iterations >= 0
  ) {
    return iterations;
  }
};

export type RuntimeBreakpointReducedMotion = "unconditional" | "conditional";

export type RuntimeBreakpoint = {
  id: string;
  minWidth?: number;
  maxWidth?: number;
  condition?: string;
  reducedMotion?: RuntimeBreakpointReducedMotion;
};

export const RANGE_UNITS = [
  "%",
  "px",
  "cm",
  "mm",
  "q",
  "in",
  "pt",
  "pc",
  "em",
  "rem",
  "ex",
  "rex",
  "cap",
  "rcap",
  "ch",
  "rch",
  "lh",
  "rlh",
  "vw",
  "svw",
  "lvw",
  "dvw",
  "vh",
  "svh",
  "lvh",
  "dvh",
  "vi",
  "svi",
  "lvi",
  "dvi",
  "vb",
  "svb",
  "lvb",
  "dvb",
  "vmin",
  "svmin",
  "lvmin",
  "dvmin",
  "vmax",
  "svmax",
  "lvmax",
  "dvmax",
] as const;

export type RangeUnit = (typeof RANGE_UNITS)[number];

export const isRangeUnit = (value: unknown): value is RangeUnit =>
  typeof value === "string" &&
  (RANGE_UNITS as readonly string[]).includes(value);

/**
 * Given an array of [breakpointId, value] tuples and an ordered list of breakpoint IDs,
 * returns the value associated with the last matching breakpoint found.
 * If none of the breakpoint IDs are present, returns undefined.
 */
export const matchMediaBreakpoints =
  (matchingBreakpointIds: readonly string[]) =>
  <Value>(
    values:
      | ReadonlyArray<readonly [breakpointId: string, value: Value]>
      | undefined
  ): Value | undefined => {
    if (values === undefined) {
      return undefined;
    }

    const valuesMap = new Map<string, Value>(values);
    let lastValue: Value | undefined = undefined;

    for (const matchingBreakpointId of matchingBreakpointIds) {
      if (valuesMap.has(matchingBreakpointId)) {
        lastValue = valuesMap.get(matchingBreakpointId);
      }
    }

    return lastValue;
  };

export const createAnimationBreakpointMatcher = ({
  matchingBreakpointIds,
  reducedMotionBreakpointIds,
  prefersReducedMotion,
}: {
  matchingBreakpointIds: readonly string[];
  reducedMotionBreakpointIds: ReadonlySet<string>;
  prefersReducedMotion: boolean;
}) => {
  const selectByBreakpoint = matchMediaBreakpoints(matchingBreakpointIds);
  const selectByReducedMotion = matchMediaBreakpoints(
    matchingBreakpointIds.filter((breakpointId) =>
      reducedMotionBreakpointIds.has(breakpointId)
    )
  );

  const isEnabled = (
    enabled:
      | ReadonlyArray<readonly [breakpointId: string, enabled: boolean]>
      | undefined,
    hasReducedMotionKeyframes = false
  ): boolean | undefined => {
    const resolved = selectByBreakpoint(enabled);
    if (resolved === false) {
      return false;
    }
    if (prefersReducedMotion) {
      return (
        selectByReducedMotion(enabled) === true || hasReducedMotionKeyframes
      );
    }
    return resolved;
  };

  const resolveKeyframes = <Keyframe>(
    animation: {
      enabled?: ReadonlyArray<
        readonly [breakpointId: string, enabled: boolean]
      >;
      keyframeName?: string;
      keyframes: Keyframe[];
    },
    globalKeyframes?: Readonly<
      Record<
        string,
        ReadonlyArray<readonly [breakpointId: string, keyframes: Keyframe[]]>
      >
    >
  ): Keyframe[] | undefined => {
    const variants =
      animation.keyframeName !== undefined &&
      globalKeyframes !== undefined &&
      Object.hasOwn(globalKeyframes, animation.keyframeName)
        ? globalKeyframes[animation.keyframeName]
        : undefined;
    const reducedMotionKeyframes = prefersReducedMotion
      ? selectByReducedMotion(variants)
      : undefined;
    if (
      isEnabled(animation.enabled, reducedMotionKeyframes !== undefined) ===
      false
    ) {
      return undefined;
    }
    if (reducedMotionKeyframes !== undefined) {
      return reducedMotionKeyframes;
    }
    return animation.keyframeName !== undefined
      ? selectByBreakpoint(variants)
      : animation.keyframes;
  };

  return { isEnabled, resolveKeyframes };
};

// Keep older Groups editable without allowing more copies of a duplicate name.
export const findDuplicateAnimationName = (
  entries: readonly { name?: string }[],
  previous: readonly { name?: string }[] = []
) => {
  const allowance = new Map<string, number>();
  for (const entry of previous) {
    const name = entry.name?.trim();
    if (name) {
      allowance.set(name, (allowance.get(name) ?? 0) + 1);
    }
  }
  for (const [index, entry] of entries.entries()) {
    const name = entry.name?.trim();
    if (!name) {
      continue;
    }
    const remaining = allowance.get(name) ?? 1;
    if (remaining === 0) {
      return {
        index,
        message: "An animation with this name already exists in this group.",
      };
    }
    allowance.set(name, remaining - 1);
  }
};
