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
