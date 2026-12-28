import { getPropRowField, getObjectPropPath } from "@webstudio-is/sdk/runtime";
import { createContext } from "react";
import type { ReadableAtom } from "nanostores";
import { playerPropertyFields } from "./player-meta";
import { numberRange } from "./player-range";

type PlaybackSource = {
  $progress: Pick<ReadableAtom<number | undefined>, "subscribe">;
  $visible: Pick<ReadableAtom<boolean>, "subscribe">;
};

type AnimationGroup = {
  parent?: AnimationGroup;
  instanceId?: string;
  empty?: boolean;
  connect: (element: Element, entryName?: string) => PlaybackSource;
};

export const AnimationGroupContext = createContext<AnimationGroup | undefined>(
  undefined
);

export type PlayerSettings = {
  group?: string;
  animation?: string;
  timeline?: boolean;
};

export const resolveGroup = (
  group: AnimationGroup | undefined,
  selection: string | undefined
) => {
  if (!selection || selection === "none") {
    return;
  }
  while (group && selection !== "nearest" && group.instanceId !== selection) {
    group = group.parent;
  }
  return group?.empty ? undefined : group;
};

export type PlayerProgressProps = Partial<PlaybackSource> & {
  $timeline?: boolean;
};

export const subscribeToTimeline = ({
  $progress,
  start,
  end,
  update,
}: Pick<PlaybackSource, "$progress"> & {
  start: unknown;
  end: unknown;
  update: (value: number) => void;
}) => {
  const apply = numberRange(start, end, update);
  if (!apply) {
    return;
  }
  return $progress.subscribe((progress) => {
    apply(Math.min(1, Math.max(0, progress ?? 0)));
  });
};

export const subscribeToPlayback = ({
  $progress,
  $visible,
  legacy = false,
  play,
  pause,
  reset,
}: PlaybackSource & {
  legacy?: boolean;
  play: () => void;
  pause: () => void;
  reset?: () => void;
}) => {
  let playing = false;
  let visible = false;
  const resetIfHidden = () => {
    if (!playing && !visible) {
      reset?.();
    }
  };
  const unobserve =
    reset &&
    $visible.subscribe((value) => {
      visible = value;
      resetIfHidden();
    });
  const unsubscribe = $progress.subscribe((progress) => {
    // Saved Video Animation wrappers start on their first notification,
    // including the initial undefined progress, and allow easing overshoot.
    const active = legacy
      ? !playing || (progress !== undefined && progress !== 0 && progress !== 1)
      : progress !== undefined && progress > 0 && progress < 1;
    if (active === playing) {
      return;
    }
    playing = active;
    if (playing) {
      play();
    } else {
      pause();
      resetIfHidden();
    }
  });
  return () => {
    unsubscribe();
    unobserve?.();
  };
};

export type PlayerProperty = {
  name?: string;
  group?: string;
  animation?: string;
  start?: unknown;
  end?: unknown;
  value?: unknown;
};

// Connection fields are passed next to the projected property object.
// Consume only declared fields so other attributes reach the wrapper.
export const takePlayerProperties = (
  props: object,
  source: string | NonNullable<Parameters<typeof getPropRowField>[1]>,
  nameFromPath: (path: string[]) => string | undefined = (path) =>
    path.length === 1 ? path[0] : undefined
) => {
  const row =
    typeof source === "string"
      ? {
          namespace: source,
          fields: ["path", "object", ...playerPropertyFields],
        }
      : source;
  const rows = new Map<string, PlayerProperty>();
  for (const [key, value] of Object.entries(props)) {
    const field = getPropRowField(key, row);
    if (!field) {
      continue;
    }
    Reflect.deleteProperty(props, key);
    const legacy = field.namespace !== row.namespace;
    if (
      field.field === "object" ||
      (legacy && field.field === "path") ||
      (!legacy && field.field === "name")
    ) {
      continue;
    }
    const property = rows.get(field.prefix) ?? {};
    if (field.field === "path") {
      const path = getObjectPropPath(field.field, value);
      if (path) {
        property.name = nameFromPath(path);
      }
    } else if (
      ["value", "start", "end"].includes(field.field) ||
      typeof value === "string"
    ) {
      Object.assign(property, { [field.field]: value });
    }
    rows.set(field.prefix, property);
  }
  return [...rows.values()];
};
