/// <reference types="vite/client" />
import {
  forwardRef,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import type { Data, Fit } from "@lottiefiles/dotlottie-web";
import { selectorIdAttribute } from "@webstudio-is/react-sdk";
import { ReactSdkContext } from "@webstudio-is/react-sdk/runtime";
import {
  decodeLottieData,
  describeLottieCompatibility,
  getLottieOptions,
  inspectLottieData,
  LottieArchiveInspectionError,
  lottieAutoDescriptions,
  loadLottieData,
} from "./lottie-options";
import type { LottieAnimation, LottiePlayer } from "./lottie-player-types";

import {
  type PlayerSettings,
  type PlayerProgressProps,
  AnimationGroupContext,
  resolveGroup,
  subscribeToPlayback,
} from "./player-progress";

type Playback = PlayerSettings & {
  player: "Auto" | "Lightweight" | "Full";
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
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [player, setPlayer] = useState<LottiePlayer | "error">();
  const [autoDecision, setAutoDecision] = useState<
    | { kind: "lightweight" | "unavailable" }
    | {
        kind: "full";
        data: unknown;
        errors: Awaited<ReturnType<typeof inspectLottieData>>["errors"];
      }
  >();
  const [autoDescription, setAutoDescription] = useState<string>();
  const { renderer, setPropOptions } = useContext(ReactSdkContext);
  const isBuilder = useRef(renderer !== undefined);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || import.meta.env?.WEBSTUDIO_CLI) {
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    let instance: LottiePlayer | undefined;
    const fetchSource = async () => {
      const response = await fetch(src, { signal });
      if (!response.ok) {
        throw new Error();
      }
      return response.arrayBuffer();
    };
    const loadFull = async (data?: Data) => {
      const { createPlayer } = await import("./lottie-player");
      signal.throwIfAborted();
      const player = createPlayer(canvas);
      instance = player;
      // Explicit Full fetches the source while the player initializes WASM.
      await loadLottieData(
        player,
        data === undefined ? fetchSource() : data,
        animationId
      );
      return player;
    };
    const load = async () => {
      if (playerType !== "Lightweight" && playerType !== "Auto") {
        return loadFull();
      }
      const [data, lightweight, validator] = await Promise.all([
        fetchSource().then(decodeLottieData),
        playerType === "Lightweight"
          ? import("./lottie-light-player")
          : undefined,
        playerType === "Auto"
          ? import("./__generated__/lottie-validator.js")
          : undefined,
      ]);
      signal.throwIfAborted();
      let animation: LottieAnimation = { data };
      if (validator) {
        let inspection: Awaited<ReturnType<typeof inspectLottieData>>;
        try {
          inspection = await inspectLottieData({
            data,
            signal,
            animationId,
            validator: validator.default,
          });
        } catch (error) {
          signal.throwIfAborted();
          if (!(error instanceof LottieArchiveInspectionError)) {
            throw error;
          }
          // Full has its own decoder and can read archives the inspector cannot.
          if (isBuilder.current) {
            setAutoDecision({ kind: "unavailable" });
          }
          return loadFull(data);
        }
        animation = inspection.animation;
        if (!inspection.supported) {
          if (isBuilder.current) {
            setAutoDecision({
              kind: "full",
              data: animation.data,
              errors: inspection.errors,
            });
          }
          return loadFull(data);
        }
      } else if (data instanceof ArrayBuffer) {
        const { readLottieArchive } = await import("./lottie-archive");
        animation = await readLottieArchive({
          source: data,
          signal,
          animationId,
          inlineAssets: true,
        });
      }
      const { LightweightPlayer } =
        lightweight ?? (await import("./lottie-light-player"));
      signal.throwIfAborted();
      const player = new LightweightPlayer(canvas);
      instance = player;
      await player.load(animation, signal);
      if (validator && isBuilder.current) {
        setAutoDecision({ kind: "lightweight" });
      }
      return player;
    };
    load()
      .then((player) => {
        if (!signal.aborted) {
          setPlayer(player);
        }
      })
      .catch(() => {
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
  }, [src, animationId, playerType]);

  useEffect(() => {
    if (renderer !== "canvas" || !autoDecision) {
      return;
    }
    if (autoDecision.kind !== "full") {
      setAutoDescription(lottieAutoDescriptions[autoDecision.kind]);
      return;
    }
    let active = true;
    setAutoDescription(lottieAutoDescriptions.full);
    describeLottieCompatibility(autoDecision.data, autoDecision.errors)
      .then((explanation) => {
        if (active) {
          setAutoDescription(explanation);
        }
      })
      .catch(() => {
        // Keep the generic explanation if diagnostics cannot load.
      });
    return () => {
      active = false;
    };
  }, [autoDecision, renderer]);

  useEffect(() => {
    if (player === "error" || !selector || !setPropOptions) {
      return;
    }
    const options = player ? (getLottieOptions(player) ?? {}) : {};
    if (playerType === "Auto") {
      options.player = {
        options: [],
        description: autoDescription ?? lottieAutoDescriptions.checking,
      };
    }
    if (Object.keys(options).length > 0) {
      setPropOptions(selector, options);
      return () => setPropOptions(selector, undefined);
    }
  }, [player, selector, setPropOptions, playerType, autoDescription]);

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
