/// <reference types="vite/client" />
import {
  forwardRef,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import type { Fit } from "@lottiefiles/dotlottie-web";
import { selectorIdAttribute } from "@webstudio-is/react-sdk";
import { ReactSdkContext } from "@webstudio-is/react-sdk/runtime";
import { getLottieOptions, loadLottieData } from "./lottie-options";
import type { LottiePlayer } from "./lottie-player-types";

import {
  type PlayerSettings,
  type PlayerProgressProps,
  AnimationGroupContext,
  resolveGroup,
  subscribeToPlayback,
} from "./player-progress";

type Playback = PlayerSettings & {
  player: "Lightweight" | "Full";
  src: string;
  autoplay: boolean;
  loop: boolean;
  speed: number;
  direction: "forward" | "reverse";
  fit: Fit;
  animationId?: string;
  startFrame?: number;
  endFrame?: number;
};

type Props = Omit<ComponentProps<"div">, "children"> &
  Partial<Playback> &
  PlayerProgressProps & {
    alt?: string;
    [selectorIdAttribute]?: string;
    $webstudio$canvasOnly$assetId?: string;
  };

const Player = ({
  player: playerType,
  src,
  autoplay,
  loop,
  speed,
  direction,
  fit,
  animationId,
  startFrame,
  endFrame,
  group,
  animation,
  timeline,
  selector,
}: Playback & { selector?: string }) => {
  const controller = resolveGroup(useContext(AnimationGroupContext), group);
  const useLightweight = playerType === "Lightweight";
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [player, setPlayer] = useState<LottiePlayer | "error">();
  const { renderer, setPropOptions } = useContext(ReactSdkContext);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || import.meta.env?.WEBSTUDIO_CLI) {
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    let instance: LottiePlayer | undefined;
    const fetchSource = () =>
      fetch(src, { signal }).then((response) => {
        if (!response.ok) {
          throw new Error();
        }
        return response.arrayBuffer();
      });
    const load = async () => {
      if (useLightweight) {
        const [{ LightweightPlayer }, source] = await Promise.all([
          import("./lottie-light-player"),
          fetchSource(),
        ]);
        signal.throwIfAborted();
        const lightweight = new LightweightPlayer(canvas);
        instance = lightweight;
        await lightweight.load(source, signal, animationId);
      } else {
        const { createPlayer } = await import("./lottie-player");
        signal.throwIfAborted();
        const full = createPlayer(canvas);
        instance = full;
        await loadLottieData(full, fetchSource(), animationId);
      }
      if (!signal.aborted) {
        setPlayer(instance);
      }
    };
    load().catch(() => {
      if (!signal.aborted) {
        setPlayer("error");
        instance?.destroy();
        instance = undefined;
      }
    });
    return () => {
      controller.abort();
      instance?.destroy();
    };
  }, [src, animationId, useLightweight]);

  useEffect(() => {
    if (!player || player === "error" || !selector || !setPropOptions) {
      return;
    }
    const options = getLottieOptions(player);
    if (options) {
      setPropOptions(selector, options);
      return () => setPropOptions(selector, undefined);
    }
  }, [player, selector, setPropOptions]);

  useEffect(() => {
    if (!player || player === "error") {
      return;
    }
    player.setLoop(loop);
    player.setSpeed(speed > 0 && Number.isFinite(speed) ? speed : 1);
    if (player.layout?.fit !== fit) {
      player.setLayout({ fit });
      // setLayout alone does not redraw a paused canvas.
      player.resize();
    }
  }, [player, loop, speed, fit]);

  useEffect(() => {
    if (!player || player === "error") {
      return;
    }
    const last = Math.max(player.totalFrames - 1, 0);
    const start = Math.min(Math.max(startFrame ?? 0, 0), last);
    const end = Math.min(Math.max(endFrame ?? last, start), last);
    player.pause();
    player.setMode(direction);
    if (startFrame === undefined && endFrame === undefined) {
      player.resetSegment();
    } else {
      player.setSegment(start, end);
    }
    const first = direction === "reverse" ? end : start;
    const final = direction === "reverse" ? start : end;
    player.setFrame(first);
    const element = canvasRef.current?.parentElement;
    const source = element && controller?.connect(element, animation);
    if (source && timeline) {
      return source.$progress.subscribe((progress) => {
        const fraction = Math.min(1, Math.max(0, progress ?? 0));
        player.setFrame(first + fraction * (final - first));
      });
    }
    if (start === end) {
      return;
    }
    if (source) {
      return subscribeToPlayback({
        ...source,
        play: () => player.play(),
        pause: () => player.pause(),
        reset: () => {
          if (!player.loop) {
            player.setFrame(first);
          }
        },
      });
    }
    if (autoplay) {
      player.play();
    }
  }, [
    player,
    direction,
    startFrame,
    endFrame,
    autoplay,
    controller,
    animation,
    timeline,
  ]);

  if (player === "error") {
    return renderer === "canvas"
      ? "Could not load this Lottie animation."
      : null;
  }
  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{ display: "block", width: "100%", height: "100%" }}
    />
  );
};

export const Lottie = forwardRef<HTMLDivElement, Props>(
  (
    {
      src,
      player = "Full",
      alt,
      autoplay = true,
      loop = true,
      speed = 1,
      direction = "forward",
      fit = "contain",
      animationId,
      startFrame,
      endFrame,
      $webstudio$canvasOnly$assetId: _,
      $progress: _progress,
      $visible: _visible,
      $timeline: _timeline,
      group,
      animation,
      timeline,
      ...props
    },
    ref
  ) => {
    const { renderer } = useContext(ReactSdkContext);
    return (
      <div
        role={alt ? "img" : undefined}
        aria-label={alt || undefined}
        {...props}
        ref={ref}
      >
        {src ? (
          <Player
            key={JSON.stringify([src, animationId, player])}
            src={src}
            player={player}
            autoplay={autoplay}
            loop={loop}
            speed={speed}
            direction={direction}
            fit={fit}
            animationId={animationId}
            startFrame={startFrame}
            endFrame={endFrame}
            group={group}
            animation={animation}
            timeline={timeline}
            selector={props[selectorIdAttribute]}
          />
        ) : (
          renderer === "canvas" && "Choose a Lottie file in Settings."
        )}
      </div>
    );
  }
);
Lottie.displayName = "Lottie";
