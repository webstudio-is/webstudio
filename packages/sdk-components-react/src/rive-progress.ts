import { colord } from "colord";
import type { Rive } from "@rive-app/canvas";
import { subscribeToPlayback } from "./player-progress";
import type { ReadableAtom } from "nanostores";

export type RiveProperty = {
  name?: string;
  group?: string;
  animation?: string;
  start?: unknown;
  end?: unknown;
  value?: unknown;
};

const color = (value: unknown) => {
  if (typeof value === "string") {
    const parsed = colord(value);
    if (parsed.isValid()) {
      return parsed.toRgb();
    }
  }
};

export type PropertyState = {
  reset?: () => void;
  applied?: unknown;
  artboards?: Map<string, NonNullable<ReturnType<Rive["getBindableArtboard"]>>>;
};

// Capture the authored value before the first write, including for bound fields.
const remember = <T>(state: PropertyState, target: { value: T }) => {
  if (!state.reset) {
    const original = target.value;
    state.reset = () => {
      target.value = original;
    };
  }
};

const numberRange = (
  target: { value: number } | undefined | null,
  start: unknown,
  end: unknown
) => {
  if (
    target &&
    typeof start === "number" &&
    Number.isFinite(start) &&
    typeof end === "number" &&
    Number.isFinite(end)
  ) {
    return (progress: number) => {
      target.value = start + progress * (end - start);
    };
  }
};

export const applyRiveProperty = ({
  player,
  name,
  type,
  property,
  state,
  animated,
}: {
  player: Rive;
  name: string;
  type: string;
  property: RiveProperty;
  state: PropertyState;
  animated: boolean;
}) => {
  const model = player.viewModelInstance;
  if (!model) {
    return;
  }
  const { value, start, end } = property;
  if (type === "number") {
    const target = model.number(name);
    if (!target) {
      return;
    }
    remember(state, target);
    if (animated) {
      return numberRange(target, start, end);
    }
    if (typeof value === "number" && Number.isFinite(value)) {
      target.value = value;
    } else {
      state.reset?.();
    }
    return;
  }
  if (type === "color") {
    const target = model.color(name);
    const from = color(animated ? start : value);
    const to = animated ? color(end) : from;
    if (!target || !from || !to) {
      state.reset?.();
      return;
    }
    remember(state, target);
    const update = (progress: number) => {
      const channel = (key: keyof typeof from) =>
        from[key] + (to[key] - from[key]) * progress;
      target.rgba(
        Math.round(channel("r")),
        Math.round(channel("g")),
        Math.round(channel("b")),
        Math.round(channel("a") * 255)
      );
    };
    if (animated) {
      return update;
    }
    update(0);
    return;
  }
  const atPoint = (apply: (active: boolean) => void) => {
    if (!animated) {
      apply(true);
      return;
    }
    const point = start ?? 0;
    if (typeof point !== "number" || !Number.isFinite(point)) {
      apply(false);
      return;
    }
    const threshold = Math.min(1, Math.max(0, point));
    return (progress: number) => apply(progress >= threshold);
  };
  // The Rive Web API can set an artboard but cannot read it. Use the
  // explicit initial selection when reversing or removing the connection.
  if (type === "artboard") {
    const target = model.artboard(name);
    if (!target) {
      return;
    }
    const select = (selection: unknown) => {
      if (typeof selection !== "string" || state.applied === selection) {
        return;
      }
      // Each allocation is retained by the runtime until the file closes.
      const boards = (state.artboards ??= new Map());
      const board =
        boards.get(selection) ?? player.getBindableArtboard(selection);
      if (board) {
        boards.set(selection, board);
        target.value = board;
        state.applied = selection;
      }
    };
    state.reset = () => select(value);
    if (!animated || typeof value !== "string" || typeof end !== "string") {
      select(value);
      return;
    }
    if (state.applied === undefined) {
      select(value);
    }
    return atPoint((active) => select(active ? end : value));
  }
  const desired = type === "trigger" && animated ? true : value;
  const apply = (active: boolean) => {
    const next = active ? desired : undefined;
    if (state.applied === next) {
      return;
    }
    state.applied = next;
    if (next === undefined) {
      state.reset?.();
      return;
    }
    if (type === "trigger" && next === true) {
      model.trigger(name)?.trigger();
    }
    if (type === "boolean" && typeof next === "boolean") {
      const target = model.boolean(name);
      if (target) {
        remember(state, target);
        target.value = next;
      }
    }
    if (typeof next === "string") {
      if (type === "string" || type === "enumType") {
        const target =
          type === "string" ? model.string(name) : model.enum(name);
        if (target && (!("values" in target) || target.values.includes(next))) {
          remember(state, target);
          target.value = next;
        }
      }
    }
  };
  return atPoint(apply);
};

type Timeline = {
  progress: Pick<ReadableAtom<number | undefined>, "subscribe">;
  update?: (progress: number) => void;
};

// The file defines the unit and range. Timeline progress is the only normalized value.
export const subscribeRiveTimeline = ({
  progress,
  update,
  number,
  start,
  end,
  playback,
}: Timeline & {
  number?: { value: number } | null;
  start?: number;
  end?: number;
  playback: (active: boolean) => void;
}) => {
  const apply = update ?? numberRange(number, start, end);
  return progress.subscribe((value) => {
    const active = value !== undefined && Number.isFinite(value);
    if (active) {
      apply?.(Math.min(1, Math.max(0, value)));
    }
    playback(active);
  });
};

export const connectRivePlayback = ({
  player,
  source,
  timelines = [],
  timeline,
  autoplay,
  manualPlay,
  number,
  start,
  end,
}: {
  player: Pick<Rive, "play" | "pause" | "isPlaying">;
  source?: Pick<
    Parameters<typeof subscribeToPlayback>[0],
    "$progress" | "$visible"
  >;
  timelines?: Timeline[];
  timeline?: boolean;
  autoplay: boolean;
  manualPlay?: boolean;
  number?: { value: number } | null;
  start?: number;
  end?: number;
}) => {
  const playback = (active: boolean) => {
    if (active && !player.isPlaying) {
      player.play();
    } else if (!active && player.isPlaying) {
      player.pause();
    }
  };
  if ((!source && !timelines.length) || manualPlay === false) {
    playback(manualPlay ?? autoplay);
    return;
  }
  // An inactive entry must not pause another property's active timeline.
  const active = new Set<number>();
  const setActive = (index: number, playing: boolean) => {
    if (playing) {
      active.add(index);
    } else {
      active.delete(index);
    }
    playback(active.size > 0 || (!source && (manualPlay ?? autoplay)));
  };
  const disconnect = timelines.map((entry, index) =>
    subscribeRiveTimeline({
      ...entry,
      playback: (playing) => setActive(index, playing),
    })
  );
  if (source) {
    const control = (playing: boolean) => setActive(-1, playing);
    if (timeline) {
      disconnect.push(
        subscribeRiveTimeline({
          progress: source.$progress,
          number,
          start,
          end,
          playback: control,
        })
      );
    } else {
      control(false);
      disconnect.push(
        subscribeToPlayback({
          ...source,
          play: () => control(true),
          pause: () => control(false),
        })
      );
    }
  }
  return () => disconnect.forEach((unsubscribe) => unsubscribe());
};
