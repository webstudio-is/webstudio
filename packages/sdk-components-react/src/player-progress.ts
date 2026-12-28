import { getPropRowField, getObjectPropPath } from "@webstudio-is/sdk/runtime";
import { createContext } from "react";
import type { ReadableAtom } from "nanostores";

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
  const unobserve = $visible.subscribe((value) => {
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
    unobserve();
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
  row: NonNullable<Parameters<typeof getPropRowField>[1]>,
  nameFromPath: (path: string[]) => string | undefined
) => {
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
