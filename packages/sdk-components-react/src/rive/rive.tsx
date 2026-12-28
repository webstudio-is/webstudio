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
import type {
  Alignment,
  Fit,
  Rive as RuntimePlayer,
  StateMachineInput,
} from "@rive-app/canvas";
import { selectorIdAttribute } from "@webstudio-is/react-sdk";
import { ReactSdkContext } from "@webstudio-is/react-sdk/runtime";
import {
  AnimationGroupContext,
  resolveGroup,
  type PlayerProgressProps,
  type PlayerSettings,
  type PlayerProperty,
  takePlayerProperties,
} from "../player-progress";
import {
  connectRivePlayback,
  applyRiveProperty,
  type PropertyState,
} from "./rive-progress";
import {
  riveInputTypes,
  getRiveOptions,
  getModelProperties,
  getRivePropertyTypes,
} from "./rive-options";
import type { loadRiveFile } from "./rive-player";

const loadErrorMessage = "Could not load this Rive animation.";
const selectionErrorMessage =
  "The selected artboard, state machine, or number is unavailable in this file.";

type Playback = PlayerSettings & {
  renderer?: "Canvas" | "WebGL2";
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
  alignment?:
    | "center"
    | "top left"
    | "top"
    | "top right"
    | "left"
    | "right"
    | "bottom left"
    | "bottom"
    | "bottom right";
  autoplay?: boolean;
  controls?: boolean;
  modelProperties?: Record<string, unknown>;
  stateMachineInputs?: Record<string, unknown>;
  number?: string;
  value?: number;
  startValue?: number;
  endValue?: number;
};
type ConfiguredPlayback = Playback & {
  riveProperties: PlayerProperty[];
  inputProperties: PlayerProperty[];
};
type Source = Awaited<ReturnType<typeof loadRiveFile>>;
type PlayerProps = ConfiguredPlayback & { loaded: Source; selector?: string };

const Player = ({
  loaded,
  renderer: riveRenderer = "Canvas",
  artboard,
  stateMachine,
  fit = "contain",
  alignment = "center",
  autoplay = true,
  controls = true,
  number,
  value,
  startValue,
  endValue,
  riveProperties,
  modelProperties,
  stateMachineInputs,
  inputProperties,
  group,
  animation,
  timeline,
  selector,
}: PlayerProps) => {
  const { renderer, setPropOptions } = useContext(ReactSdkContext);
  const ancestor = useContext(AnimationGroupContext);
  const controller = resolveGroup(ancestor, group);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [player, setPlayer] = useState<RuntimePlayer>();
  const originals = useRef(new Map<string, number>());
  const [failed, setFailed] = useState(false);
  const [manualPlay, setManualPlay] = useState<boolean>();
  const [playing, setPlaying] = useState(false);
  const includeEditorOptions = Boolean(selector && setPropOptions);
  const options = useMemo(
    () =>
      getRiveOptions(loaded.file, artboard, {
        StateMachineInstance: loaded.StateMachineInstance,
        stateMachine,
        includeEditorOptions,
      }),
    [loaded, artboard, stateMachine, includeEditorOptions]
  );
  const selectedMachine = options.stateMachine.value;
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
        number: { ...options.number, value: number },
        modelProperties: number
          ? { options: [], properties: getModelProperties(options, number) }
          : options.modelProperties,
      });
      return () => setPropOptions(selector, undefined);
    }
  }, [selector, setPropOptions, options, number]);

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
      useOffscreenRenderer: riveRenderer === "WebGL2",
      artboard,
      stateMachine: selectedMachine,
      autoplay: false,
      autoBind: true,
      onLoad: () => {
        if (active) {
          if (!instance.viewModelInstance) {
            const fallback = instance.defaultViewModel()?.instance();
            if (fallback) {
              instance.bindViewModelInstance(fallback);
            }
          }
          originals.current.clear();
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
  }, [
    loaded,
    artboard,
    selectedMachine,
    invalidSelection,
    failed,
    riveRenderer,
  ]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !player) {
      return;
    }
    const alignments: Record<NonNullable<Playback["alignment"]>, string> = {
      center: "center",
      "top left": "topLeft",
      top: "topCenter",
      "top right": "topRight",
      left: "centerLeft",
      right: "centerRight",
      "bottom left": "bottomLeft",
      bottom: "bottomCenter",
      "bottom right": "bottomRight",
    };
    player.layout = new loaded.Layout({
      fit: fit as Fit,
      alignment: alignments[alignment] as Alignment,
    });
    const resize = () => player.resizeDrawingSurfaceToCanvas();
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [loaded, player, fit, alignment]);

  const target = useMemo(
    () =>
      number && !invalidNumber
        ? player?.viewModelInstance?.number(number)
        : undefined,
    [player, number, invalidNumber]
  );

  const previous = useRef(new Map<string, PropertyState>());
  const propertyTypes = useMemo(() => getRivePropertyTypes(options), [options]);
  useEffect(() => {
    const root = canvasRef.current?.parentElement;
    if (!player || !root) {
      return;
    }
    if (number && target && !originals.current.has(number)) {
      originals.current.set(number, target.value);
    }
    const next = new Map<string, PropertyState>();
    const timelines = [];
    const configured = new Map<string, PlayerProperty>();
    for (const property of riveProperties) {
      if (property.name && !configured.has(property.name)) {
        configured.set(property.name, property);
      }
    }
    if (modelProperties) {
      for (const name of propertyTypes.keys()) {
        let value: unknown = modelProperties;
        for (const key of name.split("/")) {
          if (
            !value ||
            typeof value !== "object" ||
            !Object.hasOwn(value, key)
          ) {
            value = undefined;
            break;
          }
          value = Reflect.get(value, key);
        }
        if (value !== undefined) {
          configured.set(name, { ...configured.get(name), name, value });
        }
      }
    }
    const entries: { property: PlayerProperty; input?: StateMachineInput }[] = [
      ...configured.values(),
    ].map((property) => ({ property }));
    const inputs = new Map(
      inputProperties.map((property) => [property.name, property])
    );
    for (const [name, value] of Object.entries(stateMachineInputs ?? {})) {
      inputs.set(name, { ...inputs.get(name), name, value });
    }
    const activeInputs =
      inputs.size && selectedMachine
        ? player.stateMachineInputs(selectedMachine)
        : [];
    for (const input of activeInputs ?? []) {
      const property = inputs.get(input.name);
      if (property) {
        entries.push({ property, input });
      }
    }
    for (const { property, input } of entries) {
      const { name, group, animation } = property;
      if (!name || (!input && name === number)) {
        continue;
      }
      const type = input
        ? riveInputTypes.get(input.type)
        : propertyTypes.get(name);
      if (!type) {
        continue;
      }
      const selected = resolveGroup(ancestor, group);
      const key = JSON.stringify([Boolean(input), name]);
      const state = previous.current.get(key) ?? {};
      const update = applyRiveProperty({
        player,
        input,
        name,
        type,
        property,
        state,
        animated: Boolean(selected),
      });
      next.set(key, state);
      if (selected && update) {
        timelines.push({
          progress: selected.connect(root, animation).$progress,
          update,
        });
      }
    }
    for (const [path, state] of previous.current) {
      if (!next.has(path)) {
        state.reset?.();
      }
    }
    previous.current = next;
    return connectRivePlayback({
      timelines,
      player,
      source: controller?.connect(root, animation),
      timeline,
      autoplay,
      manualPlay: controls ? manualPlay : undefined,
      number: target,
      original: number ? originals.current.get(number) : undefined,
      start: startValue,
      end: endValue,
    });
  }, [
    player,
    ancestor,
    riveProperties,
    modelProperties,
    stateMachineInputs,
    inputProperties,
    selectedMachine,
    propertyTypes,
    number,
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
  renderer: riveRenderer = "Canvas",
  ...props
}: ConfiguredPlayback & { src: string; selector?: string }) => {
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
      const [loadRiveFile, response] = await Promise.all([
        riveRenderer === "WebGL2"
          ? import("./rive-full-player").then(
              (runtime) => runtime.loadFullRiveFile
            )
          : import("./rive-player").then((runtime) => runtime.loadRiveFile),
        fetch(src, { signal }),
      ]);
      if (!response.ok) {
        throw new Error();
      }
      const bytes = await response.arrayBuffer();
      signal.throwIfAborted();
      resource = await loadRiveFile(bytes, signal);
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
  }, [src, riveRenderer]);
  if (loaded === "error") {
    return renderer === "canvas" ? loadErrorMessage : null;
  }
  return loaded ? (
    <Player
      key={JSON.stringify([props.artboard, props.stateMachine])}
      {...props}
      loaded={loaded}
      renderer={riveRenderer}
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
      renderer: riveRenderer = "Canvas",
      artboard,
      stateMachine,
      fit,
      alignment,
      autoplay,
      controls,
      modelProperties,
      stateMachineInputs,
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
    const rows = takePlayerProperties(props, "modelProperties", {
      includeValue: true,
      nameFromPath: (path) =>
        path.some((key) => key.includes("/")) ? undefined : path.join("/"),
    });
    const inputs = takePlayerProperties(props, "stateMachineInputs", {
      includeValue: true,
    });
    return (
      <div
        {...props}
        ref={ref}
        role={alt ? "group" : undefined}
        aria-label={alt || undefined}
      >
        {src ? (
          <SourcePlayer
            key={JSON.stringify([src, riveRenderer])}
            src={src}
            renderer={riveRenderer}
            artboard={artboard}
            stateMachine={stateMachine}
            fit={fit}
            alignment={alignment}
            autoplay={autoplay}
            controls={controls}
            number={number}
            value={value}
            startValue={startValue}
            endValue={endValue}
            modelProperties={modelProperties}
            stateMachineInputs={stateMachineInputs}
            inputProperties={inputs}
            riveProperties={rows}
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
