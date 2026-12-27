import type { Rive } from "@rive-app/canvas";
import { subscribeToPlayback } from "./player-progress";
import type { ReadableAtom } from "nanostores";

// The file defines the unit and range. Timeline progress is the only normalized value.
export const subscribeRiveTimeline = ({
  progress,
  number,
  start,
  end,
  playback,
}: {
  progress: Pick<ReadableAtom<number | undefined>, "subscribe">;
  number?: { value: number } | null;
  start?: number;
  end?: number;
  playback: (active: boolean) => void;
}) =>
  progress.subscribe((value) => {
    const active = value !== undefined && Number.isFinite(value);
    if (
      active &&
      number &&
      typeof start === "number" &&
      Number.isFinite(start) &&
      typeof end === "number" &&
      Number.isFinite(end)
    ) {
      number.value = start + Math.min(1, Math.max(0, value)) * (end - start);
    }
    playback(active);
  });

export const connectRivePlayback = ({
  player,
  source,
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
  if (!source || manualPlay === false) {
    playback(manualPlay ?? autoplay);
    return;
  }
  if (timeline) {
    return subscribeRiveTimeline({
      progress: source.$progress,
      number,
      start,
      end,
      playback,
    });
  }
  playback(false);
  return subscribeToPlayback({
    ...source,
    play: () => playback(true),
    pause: () => playback(false),
  });
};
