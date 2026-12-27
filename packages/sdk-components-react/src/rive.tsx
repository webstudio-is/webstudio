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
import type { Fit, Rive as RuntimePlayer } from "@rive-app/canvas";
import { selectorIdAttribute } from "@webstudio-is/react-sdk";
import { ReactSdkContext } from "@webstudio-is/react-sdk/runtime";
import {
  AnimationGroupContext,
  resolveGroup,
  type PlayerProgressProps,
  type PlayerSettings,
} from "./player-progress";
import { connectRivePlayback } from "./rive-progress";
import { getRiveOptions } from "./rive-options";
import type { loadRiveFile } from "./rive-player";

const loadErrorMessage = "Could not load this Rive animation.";
const selectionErrorMessage =
  "The selected artboard, state machine, or number is unavailable in this file.";

type Playback = PlayerSettings & {
  artboard?: string;
  stateMachine?: string;
  fit?:
    | "contain"
    | "cover"
    | "fill"
    | "none"
    | "fitWidth"
    | "fitHeight"
    | "scaleDown";
  autoplay?: boolean;
  controls?: boolean;
  number?: string;
  value?: number;
  startValue?: number;
  endValue?: number;
};
type Source = Awaited<ReturnType<typeof loadRiveFile>>;
type PlayerProps = Playback & { loaded: Source; selector?: string };

const Player = ({
  loaded,
  artboard,
  stateMachine,
  fit = "contain",
  autoplay = true,
  controls = true,
  number,
  value,
  startValue,
  endValue,
  group,
  animation,
  timeline,
  selector,
}: PlayerProps) => {
  const { renderer, setPropOptions } = useContext(ReactSdkContext);
  const controller = resolveGroup(useContext(AnimationGroupContext), group);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [player, setPlayer] = useState<RuntimePlayer>();
  const [failed, setFailed] = useState(false);
  const [manualPlay, setManualPlay] = useState<boolean>();
  const [playing, setPlaying] = useState(false);
  const options = useMemo(
    () => getRiveOptions(loaded.file, artboard),
    [loaded, artboard]
  );
  const selectedMachine = stateMachine || options.stateMachine.value;
  const invalidSelection = Boolean(
    (artboard && !options.artboard.options.includes(artboard)) ||
    (stateMachine && !options.stateMachine.options.includes(stateMachine))
  );
  const invalidNumber = Boolean(
    number && !options.number.options.includes(number)
  );

  useEffect(() => {
    if (selector && setPropOptions) {
      setPropOptions(selector, {
        ...options,
        stateMachine: { ...options.stateMachine, value: selectedMachine },
        number: { ...options.number, value: number },
      });
      return () => setPropOptions(selector, undefined);
    }
  }, [selector, setPropOptions, options, selectedMachine, number]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || invalidSelection || failed) {
      return;
    }
    if (!canvas.getContext("2d")) {
      setFailed(true);
      return;
    }
    let active = true;
    const instance = new loaded.Rive({
      canvas,
      riveFile: loaded.source,
      artboard,
      stateMachine: selectedMachine,
      autoplay: false,
      autoBind: true,
      enableRiveAssetCDN: false,
      onLoad: () => {
        if (active) {
          if (!instance.viewModelInstance) {
            const fallback = instance.defaultViewModel()?.instance();
            if (fallback) {
              instance.bindViewModelInstance(fallback);
            }
          }
          setPlayer(instance);
        }
      },
      onPlay: () => {
        if (active) {
          setPlaying(true);
        }
      },
      onPause: () => {
        if (active) {
          setPlaying(false);
        }
      },
      onStop: () => {
        if (active) {
          setPlaying(false);
        }
      },
      onLoadError: () => {
        if (active) {
          setPlayer(undefined);
          setFailed(true);
        }
      },
    });
    return () => {
      active = false;
      instance.cleanup();
    };
  }, [loaded, artboard, selectedMachine, invalidSelection, failed]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !player) {
      return;
    }
    player.layout = new loaded.Layout({ fit: fit as Fit });
    const resize = () => player.resizeDrawingSurfaceToCanvas();
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [loaded, player, fit]);

  const target = useMemo(
    () =>
      number && !invalidNumber
        ? player?.viewModelInstance?.number(number)
        : undefined,
    [player, number, invalidNumber]
  );

  useEffect(() => {
    const root = canvasRef.current?.parentElement;
    if (!player || !root) {
      return;
    }
    return connectRivePlayback({
      player,
      source: controller?.connect(root, animation),
      timeline,
      autoplay,
      manualPlay: controls ? manualPlay : undefined,
      number: target,
      start: startValue,
      end: endValue,
    });
  }, [
    player,
    controller,
    animation,
    timeline,
    autoplay,
    target,
    startValue,
    endValue,
    controls,
    manualPlay,
  ]);

  useEffect(() => {
    if (
      target &&
      !(timeline && controller) &&
      typeof value === "number" &&
      Number.isFinite(value)
    ) {
      target.value = value;
    }
  }, [target, timeline, controller, value]);

  if (failed || invalidSelection) {
    return renderer === "canvas"
      ? failed
        ? loadErrorMessage
        : selectionErrorMessage
      : null;
  }
  const canPlay =
    player &&
    (player.stateMachineNames.length > 0 || player.animationNames.length > 0);
  return (
    <>
      <canvas
        aria-hidden="true"
        ref={canvasRef}
        style={{ display: "block", width: "100%", height: "100%" }}
      />
      {renderer === "canvas" && invalidNumber && selectionErrorMessage}
      {controls &&
        canPlay &&
        (!controller || playing || manualPlay === false) && (
          <button type="button" onClick={() => setManualPlay(!playing)}>
            {playing ? "Pause" : "Play"}
          </button>
        )}
    </>
  );
};

const SourcePlayer = ({
  src,
  ...props
}: Playback & { src: string; selector?: string }) => {
  const { renderer } = useContext(ReactSdkContext);
  const [loaded, setLoaded] = useState<Source | "error">();
  useEffect(() => {
    if (import.meta.env?.WEBSTUDIO_CLI) {
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    let resource: Source | undefined;
    const load = async () => {
      const [runtime, response] = await Promise.all([
        import("./rive-player"),
        fetch(src, { signal }),
      ]);
      if (!response.ok) {
        throw new Error();
      }
      const bytes = await response.arrayBuffer();
      signal.throwIfAborted();
      resource = await runtime.loadRiveFile(bytes);
      if (signal.aborted) {
        resource.source.cleanup();
      } else {
        setLoaded(resource);
      }
    };
    load().catch(() => {
      if (!signal.aborted) {
        controller.abort();
        setLoaded("error");
      }
    });
    return () => {
      controller.abort();
      resource?.source.cleanup();
    };
  }, [src]);
  if (loaded === "error") {
    return renderer === "canvas" ? loadErrorMessage : null;
  }
  return loaded ? (
    <Player
      key={JSON.stringify([props.artboard, props.stateMachine])}
      {...props}
      loaded={loaded}
    />
  ) : null;
};

export const Rive = forwardRef<
  HTMLDivElement,
  Omit<ComponentProps<"div">, "children"> &
    Playback &
    PlayerProgressProps & {
      src?: string;
      alt?: string;
      [selectorIdAttribute]?: string;
      $webstudio$canvasOnly$assetId?: string;
    }
>(
  (
    {
      src,
      alt,
      artboard,
      stateMachine,
      fit,
      autoplay,
      controls,
      number,
      value,
      startValue,
      endValue,
      group,
      animation,
      timeline,
      $progress: _progress,
      $visible: _visible,
      $timeline: _timeline,
      $webstudio$canvasOnly$assetId: _,
      ...props
    },
    ref
  ) => {
    const { renderer } = useContext(ReactSdkContext);
    return (
      <div
        {...props}
        ref={ref}
        role={alt ? "group" : undefined}
        aria-label={alt || undefined}
      >
        {src ? (
          <SourcePlayer
            key={src}
            src={src}
            artboard={artboard}
            stateMachine={stateMachine}
            fit={fit}
            autoplay={autoplay}
            controls={controls}
            number={number}
            value={value}
            startValue={startValue}
            endValue={endValue}
            group={group}
            animation={animation}
            timeline={timeline}
            selector={props[selectorIdAttribute]}
          />
        ) : (
          renderer === "canvas" && "Choose a Rive file in Settings."
        )}
      </div>
    );
  }
);
Rive.displayName = "Rive";
