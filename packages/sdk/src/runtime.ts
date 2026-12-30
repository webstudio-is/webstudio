import type { AnimationAction } from "./schema/animation-schema";
import type { PropMeta } from "./schema/prop-meta";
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
// A declared namespace can contain hyphens, as can the NanoID itself.
export const getPropRowField = (name: string, namespace: string) => {
  if (!namespace || !name.startsWith(namespace + "-")) {
    return;
  }
  const match = /^([a-zA-Z0-9_-]+-)([a-zA-Z]+)$/.exec(
    name.slice(namespace.length + 1)
  );
  if (!match) {
    return;
  }
  const [, id, field] = match;
  if (field === "path" || field === "object" || field === "value") {
    return { prefix: namespace + "-" + id, namespace, field };
  }
};

export type ObjectPropNode = {
  prefix?: string;
  children: Map<string, ObjectPropNode>;
};

export const getObjectPropRow = (
  name: string,
  metas: Iterable<[string, PropMeta]>
) => {
  let row: ReturnType<typeof getPropRowField>;
  for (const [namespace, meta] of metas) {
    if (name === namespace) {
      return;
    }
    if (meta.control !== "object") {
      continue;
    }
    const field = getPropRowField(name, namespace);
    if (field && (!row || field.namespace.length > row.namespace.length)) {
      row = field;
    }
  }
  return row;
};

export const getObjectPropOwner = (
  name: string,
  metas: Iterable<[string, PropMeta]>
) => getObjectPropRow(name, metas)?.namespace;

export const getObjectPropPath = (value: unknown): string[] | undefined => {
  if (Array.isArray(value) && value.every((key) => typeof key === "string")) {
    return value;
  }
};

export const getObjectPropTree = ({
  namespace,
  values,
}: {
  namespace: string;
  values: ReadonlyMap<string, unknown>;
}) => {
  const root: ObjectPropNode = { children: new Map() };
  for (const [name, value] of values) {
    const row = getPropRowField(name, namespace);
    if (row?.field !== "path") {
      continue;
    }
    const path = getObjectPropPath(value);
    if (!path) {
      continue;
    }
    let node = root;
    for (const key of path) {
      let child = node.children.get(key);
      if (!child) {
        child = { children: new Map() };
        node.children.set(key, child);
      }
      node = child;
    }
    node.prefix ??= row.prefix;
  }
  return root;
};

// Canvas values and generated JSX use the same tree. A binding on a parent owns
// its whole subtree. Never merge into a value supplied by an expression.
export const projectObjectProps = <T>({
  metas,
  values,
  paths = values,
  render,
}: {
  metas?: Record<string, PropMeta>;
  values: ReadonlyMap<string, T>;
  paths?: ReadonlyMap<string, unknown>;
  render: (entries: Map<string, T>) => T;
}) => {
  const objects = Object.entries(metas ?? {});
  if (!objects.some(([, meta]) => meta.control === "object")) {
    return values;
  }
  const result = new Map(values);
  const fields = new Map<string, Map<string, unknown>>();
  for (const [name, value] of paths) {
    const owner = getObjectPropOwner(name, objects);
    if (!owner) {
      continue;
    }
    const group = fields.get(owner) ?? new Map<string, unknown>();
    group.set(name, value);
    fields.set(owner, group);
    result.delete(name);
  }
  for (const [namespace, group] of fields) {
    const meta = metas?.[namespace];
    if (meta?.control !== "object") {
      continue;
    }
    const root = getObjectPropTree({ namespace, values: group });
    if ((!root.prefix && !root.children.size) || values.has(namespace)) {
      continue;
    }
    const visit = (node: ObjectPropNode): T => {
      const entries = new Map<string, T>();
      for (const [name, child] of node.children) {
        const { prefix } = child;
        if (prefix) {
          if (group.has(prefix + "value") && values.has(prefix + "value")) {
            entries.set(name, values.get(prefix + "value")!);
            continue;
          }
        }
        if (
          child.children.size ||
          (prefix && group.get(prefix + "object") === true)
        ) {
          entries.set(name, visit(child));
        }
      }
      return render(entries);
    };
    result.set(namespace, visit(root));
  }
  return result;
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

export const getInitialAnimationProgress = (
  direction:
    | "normal"
    | "reverse"
    | "alternate"
    | "alternate-reverse" = "normal",
  iterationStart = 0
): number => {
  const safeStart =
    Number.isFinite(iterationStart) && iterationStart >= 0 ? iterationStart : 0;
  const iteration = Math.floor(safeStart);
  const iterationProgress = safeStart - iteration;
  const isReversed =
    direction === "reverse" ||
    (direction === "alternate" && iteration % 2 === 1) ||
    (direction === "alternate-reverse" && iteration % 2 === 0);
  return isReversed ? 1 - iterationProgress : iterationProgress;
};

// Match the starting phase held by StylesBeforeAnimate. The browser owns
// overallProgress and the live timing once an effect is running.
export const getInitialAnimationValues = (action?: AnimationAction) => {
  const values = new Map<
    string,
    {
      progress: number | undefined;
      currentIteration: number | undefined;
      overallProgress: number | undefined;
      playState: AnimationPlayState | undefined;
    }
  >();
  for (const { name, timing } of action?.animations ?? []) {
    const key = name?.trim();
    if (!key || values.has(key)) {
      continue;
    }
    const filled = timing.fill === "backwards" || timing.fill === "both";
    const phase = getInitialAnimationProgress(
      timing.direction,
      timing.iterationStart
    );
    values.set(key, {
      progress:
        filled &&
        (phase === 0 ||
          phase === 1 ||
          !timing.easing ||
          timing.easing === "linear")
          ? phase
          : undefined,
      currentIteration: filled
        ? Math.floor(timing.iterationStart ?? 0)
        : undefined,
      overallProgress: undefined,
      playState: "idle",
    });
  }
  return Object.fromEntries(values);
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
