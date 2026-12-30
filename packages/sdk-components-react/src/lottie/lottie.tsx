/// <reference types="vite/client" />
import {
  forwardRef,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import type { Data, DotLottie, Fit } from "@lottiefiles/dotlottie-web";
import { selectorIdAttribute } from "@webstudio-is/react-sdk";
import { ReactSdkContext } from "@webstudio-is/react-sdk/runtime";
import {
  decodeLottieData,
  describeLottieCompatibility,
  getLottieOptions,
  inspectLottieData,
  LottieArchiveInspectionError,
  lottieAutoDescriptions,
  lottiePropertyNamespaces,
  loadLottieData,
  readLottieAnimation,
  resolveLottieMachine,
} from "./lottie-options";
import type { FullPlayer } from "./lottie-player";
import type { LightweightPlayer } from "./lottie-light-player";
import type { LottieAnimation } from "./lottie-player-types";

import {
  type PlayerSettings,
  type PlayerProperty,
  takePlayerProperties,
  type PlayerProgressProps,
  AnimationGroupContext,
  resolveGroup,
  subscribeToPlayback,
  subscribeToTimeline,
} from "../player-progress";

type Playback = PlayerSettings & {
  player: "Auto" | "Lightweight" | "Full";
  src: string;
  autoplay: boolean;
  loop: boolean;
  speed: number;
  direction: "forward" | "reverse";
  fit: Fit;
  animationId?: string;
  stateMachine?: string;
  inputs?: Record<string, unknown>;
  slots?: Record<string, unknown>;
  startFrame?: number;
  endFrame?: number;
  progress?: number;
  playState?: "running" | "paused";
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
  stateMachine,
  inputs,
  slots,
  setClickPlayer,
  properties,
  startFrame,
  endFrame,
  group,
  animation,
  timeline,
  progress,
  hasProgress,
  playState,
  hasPlayState,
  selector,
}: Playback & {
  selector?: string;
  hasProgress: boolean;
  hasPlayState: boolean;
  setClickPlayer: (player?: DotLottie) => void;
  properties: { namespace: "inputs" | "slots"; rows: PlayerProperty[] }[];
}) => {
  const ancestor = useContext(AnimationGroupContext);
  const controller = resolveGroup(ancestor, group);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [player, setPlayer] = useState<
    FullPlayer | LightweightPlayer | "error"
  >();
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
  const autoMachine = playerType === "Auto" ? stateMachine : undefined;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || import.meta.env?.WEBSTUDIO_CLI) {
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    let instance: FullPlayer | LightweightPlayer | undefined;
    const fetchSource = async () => {
      const response = await fetch(src, { signal });
      if (!response.ok) {
        throw new Error();
      }
      return response.arrayBuffer();
    };
    const loadFull = async (data: Data | Promise<ArrayBuffer>) => {
      const { FullPlayer } = await import("./lottie-player");
      signal.throwIfAborted();
      const player = new FullPlayer(canvas);
      instance = player;
      await loadLottieData(player, data, animationId);
      return player;
    };
    const load = async () => {
      const source = fetchSource();
      if (playerType !== "Lightweight" && playerType !== "Auto") {
        // Observe an early request failure while the player module is loading.
        const [player] = await Promise.all([loadFull(source), source]);
        return player;
      }
      const data = source.then(decodeLottieData);
      const input = { data, signal, animationId, stateMachine: autoMachine };
      let animation: LottieAnimation;
      let lightweight: typeof import("./lottie-light-player") | undefined;
      if (playerType === "Auto") {
        let inspection: Awaited<ReturnType<typeof inspectLottieData>>;
        try {
          inspection = await inspectLottieData(input);
        } catch (error) {
          signal.throwIfAborted();
          if (!(error instanceof LottieArchiveInspectionError)) {
            throw error;
          }
          // Full has its own decoder and can read archives the inspector cannot.
          if (isBuilder.current) {
            setAutoDecision({ kind: "unavailable" });
          }
          return loadFull(await data);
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
          return loadFull(await data);
        }
      } else {
        [animation, lightweight] = await Promise.all([
          readLottieAnimation({ ...input, inlineAssets: true }),
          import("./lottie-light-player"),
        ]);
      }
      const { LightweightPlayer } =
        lightweight ?? (await import("./lottie-light-player"));
      signal.throwIfAborted();
      const player = new LightweightPlayer(canvas);
      instance = player;
      await player.load(animation, signal);
      if (playerType === "Auto" && isBuilder.current) {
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
          controller.abort();
          setPlayer("error");
          instance?.destroy();
          instance = undefined;
        }
      });
    return () => {
      controller.abort();
      instance?.destroy();
    };
  }, [src, animationId, playerType, autoMachine]);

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
    const options = player ? getLottieOptions(player, stateMachine) : {};
    if (playerType === "Lightweight") {
      delete options.stateMachine;
    }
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
  }, [
    player,
    selector,
    setPropOptions,
    playerType,
    autoDescription,
    stateMachine,
  ]);

  // A selected machine owns playback only outside design mode and when
  // no Animation Group or explicit frame range controls the player.
  const machine =
    player &&
    player !== "error" &&
    stateMachine &&
    renderer !== "canvas" &&
    !controller &&
    !hasProgress &&
    (autoplay || hasPlayState) &&
    startFrame === undefined &&
    endFrame === undefined &&
    direction === "forward"
      ? resolveLottieMachine(player.manifest, stateMachine)
      : undefined;

  useEffect(() => {
    if (!player || player === "error") {
      return;
    }
    if (!("isStateMachineRunning" in player && player.isStateMachineRunning)) {
      player.setLoop(loop);
      player.setSpeed(speed > 0 && Number.isFinite(speed) ? speed : 1);
    }
    if (player.layout?.fit !== fit) {
      player.setLayout({ fit });
      // setLayout alone does not redraw a paused canvas.
      player.resize();
    }
  }, [player, loop, speed, fit, machine]);

  const segment = useMemo(() => {
    const last =
      player && player !== "error" ? Math.max(player.totalFrames - 1, 0) : 0;
    const start = Math.min(Math.max(startFrame ?? 0, 0), last);
    const end = Math.min(Math.max(endFrame ?? last, start), last);
    return {
      start,
      end,
      first: direction === "reverse" ? end : start,
      final: direction === "reverse" ? start : end,
      direction,
      reset: startFrame === undefined && endFrame === undefined,
    };
  }, [player, startFrame, endFrame, direction]);
  // Changes to unused playback settings must not reset a bound frame.
  const playback = useMemo(
    () =>
      hasProgress
        ? "progress"
        : hasPlayState
          ? "playState"
          : { controller, animation, timeline, autoplay },
    [hasProgress, hasPlayState, controller, animation, timeline, autoplay]
  );

  useEffect(() => {
    if (!player || player === "error") {
      return;
    }
    if (machine && "startMachine" in player && player.startMachine(machine)) {
      if (player.stateMachineGetListeners().includes("Click")) {
        setClickPlayer(player);
      }
      return () => {
        setClickPlayer(undefined);
        player.stateMachineStop();
      };
    }
    const { first, final, start, end } = segment;
    player.pause();
    player.setMode(segment.direction);
    if (segment.reset) {
      player.resetSegment();
    } else {
      player.setSegment(start, end);
    }
    player.setFrame(first);
    if (typeof playback === "string") {
      return;
    }
    const { controller, animation, timeline, autoplay } = playback;
    const element = canvasRef.current?.parentElement;
    const source = element && controller?.connect(element, animation);
    if (source && timeline) {
      return subscribeToTimeline({
        $progress: source.$progress,
        start: first,
        end: final,
        update: (value) => player.setFrame(value),
      });
    }
    if (first === final) {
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
  }, [player, machine, setClickPlayer, segment, playback]);

  useEffect(() => {
    if (
      !player ||
      player === "error" ||
      playback !== "progress" ||
      typeof progress !== "number" ||
      !Number.isFinite(progress)
    ) {
      return;
    }
    const { first, final } = segment;
    player.setFrame(
      first + (final - first) * Math.min(1, Math.max(0, progress))
    );
  }, [player, playback, progress, segment]);

  useEffect(() => {
    if (!player || player === "error" || playback !== "playState") {
      return;
    }
    if (machine && "stateMachineStart" in player) {
      if (playState === "running") {
        player.stateMachineStart();
      } else {
        player.stateMachineStop();
      }
      return;
    }
    if (playState === "running") {
      player.play();
    } else {
      player.pause();
    }
  }, [player, playback, playState, machine, segment]);

  useEffect(() => {
    const element = canvasRef.current?.parentElement;
    if (
      !element ||
      !player ||
      player === "error" ||
      !("updateInputs" in player)
    ) {
      return;
    }
    const animated = { inputs: new Set<string>(), slots: new Set<string>() };
    const disconnect: Array<() => void> = [];
    for (const { namespace, rows } of properties) {
      for (const row of rows) {
        const selected = resolveGroup(ancestor, row.group);
        if (!selected) {
          continue;
        }
        const update = player.propertyRange(namespace, row);
        if (update && row.name) {
          animated[namespace].add(row.name);
          const source = selected.connect(element, row.animation);
          disconnect.push(
            source.$progress.subscribe((progress) => {
              if (progress !== undefined && Number.isFinite(progress)) {
                update(Math.min(1, Math.max(0, progress)));
              }
            })
          );
        }
      }
    }
    // A group can suspend sampling offscreen. Keep its last value until
    // the range is disconnected or incomplete, even across rerenders.
    player.updateInputs(inputs ?? {}, animated.inputs);
    player.updateSlots(slots ?? {}, animated.slots);
    return () => disconnect.forEach((unsubscribe) => unsubscribe());
  }, [player, inputs, slots, properties, ancestor, machine, playState]);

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
      stateMachine,
      inputs,
      slots,
      startFrame,
      endFrame,
      $webstudio$canvasOnly$assetId: _,
      $progress: _progress,
      $visible: _visible,
      $timeline: _timeline,
      group,
      animation,
      timeline,
      ...remainingProps
    },
    ref
  ) => {
    const { progress, playState, ...props } = remainingProps;
    const { renderer } = useContext(ReactSdkContext);
    const [clickPlayer, setClickPlayer] = useState<DotLottie>();
    const properties = lottiePropertyNamespaces.map((namespace) => ({
      namespace,
      rows: takePlayerProperties(props, namespace),
    }));
    return (
      <div
        role={clickPlayer ? "button" : alt ? "img" : undefined}
        tabIndex={clickPlayer ? 0 : undefined}
        aria-label={alt || clickPlayer?.stateMachineGetActiveId() || undefined}
        {...props}
        onKeyDown={(event) => {
          props.onKeyDown?.(event);
          if (
            clickPlayer &&
            !event.defaultPrevented &&
            (event.key === "Enter" || event.key === " ")
          ) {
            event.preventDefault();
            if (!event.repeat) {
              event.currentTarget.click();
            }
          }
        }}
        onClick={(event) => {
          props.onClick?.(event);
          // The runtime handles pointer clicks on the canvas itself.
          const canvas = clickPlayer?.canvas;
          if (
            clickPlayer &&
            canvas &&
            !event.defaultPrevented &&
            event.target === event.currentTarget
          ) {
            clickPlayer.stateMachinePostClickEvent(
              canvas.width / 2,
              canvas.height / 2
            );
          }
        }}
        ref={ref}
      >
        {src ? (
          <Player
            key={JSON.stringify([
              src,
              animationId,
              player,
              player === "Auto" ? stateMachine : undefined,
            ])}
            src={src}
            player={player}
            autoplay={autoplay}
            loop={loop}
            speed={speed}
            direction={direction}
            fit={fit}
            animationId={animationId}
            stateMachine={stateMachine}
            inputs={inputs}
            slots={slots}
            setClickPlayer={setClickPlayer}
            properties={properties}
            startFrame={startFrame}
            endFrame={endFrame}
            group={group}
            animation={animation}
            timeline={timeline}
            progress={progress}
            hasProgress={Object.hasOwn(remainingProps, "progress")}
            playState={playState}
            hasPlayState={Object.hasOwn(remainingProps, "playState")}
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
