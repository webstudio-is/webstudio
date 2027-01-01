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
import { resolveAssetUrl } from "../shared/asset-url";
import { applyRiveProperty, type PropertyState } from "./rive-progress";
import {
  riveInputTypes,
  getRiveOptions,
  getRivePropertyTypes,
} from "./rive-options";
import type { loadRiveFile } from "./rive-player";

const loadErrorMessage = "Could not load this Rive animation.";
const selectionErrorMessage =
  "The selected artboard or state machine is unavailable in this file.";

type Playback = {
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
};
type Source = Awaited<ReturnType<typeof loadRiveFile>>;
type PlayerProps = Playback & { loaded: Source; selector?: string };

const Player = ({
  loaded,
  renderer: riveRenderer = "Canvas",
  artboard,
  stateMachine,
  fit = "contain",
  alignment = "center",
  autoplay = true,
  controls = true,
  modelProperties,
  stateMachineInputs,
  selector,
}: PlayerProps) => {
  const { renderer, setPropOptions } = useContext(ReactSdkContext);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [player, setPlayer] = useState<RuntimePlayer>();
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

  useEffect(() => {
    if (selector && setPropOptions) {
      setPropOptions(selector, options);
      return () => setPropOptions(selector, undefined);
    }
  }, [selector, setPropOptions, options]);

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
    const stop = () => {
      if (active) {
        setPlaying(false);
      }
    };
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
          setPlayer(instance);
        }
      },
      onPlay: () => {
        if (active) {
          setPlaying(true);
        }
      },
      onPause: stop,
      onStop: stop,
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

  const previous = useRef(new Map<string, PropertyState>());
  const propertyTypes = useMemo(() => getRivePropertyTypes(options), [options]);
  useEffect(() => {
    if (!player) {
      return;
    }
    const next = new Map<string, PropertyState>();
    const configured = new Map<string, unknown>();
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
          configured.set(name, value);
        }
      }
    }
    const entries: {
      name: string;
      value: unknown;
      input?: StateMachineInput;
    }[] = [...configured].map(([name, value]) => ({ name, value }));
    const inputs = stateMachineInputs ?? {};
    const activeInputs =
      Object.keys(inputs).length && selectedMachine
        ? player.stateMachineInputs(selectedMachine)
        : [];
    for (const input of activeInputs ?? []) {
      if (Object.hasOwn(inputs, input.name)) {
        entries.push({ name: input.name, value: inputs[input.name], input });
      }
    }
    for (const { name, value, input } of entries) {
      const type = input
        ? riveInputTypes.get(input.type)
        : propertyTypes.get(name);
      if (!type) {
        continue;
      }
      const key = JSON.stringify([Boolean(input), name]);
      const state = previous.current.get(key) ?? {};
      applyRiveProperty({
        player,
        input,
        name,
        type,
        value,
        state,
      });
      next.set(key, state);
    }
    for (const [path, state] of previous.current) {
      if (!next.has(path)) {
        state.reset?.();
      }
    }
    previous.current = next;
  }, [
    player,
    modelProperties,
    stateMachineInputs,
    selectedMachine,
    propertyTypes,
  ]);

  useEffect(() => {
    if (!player) {
      return;
    }
    if ((controls ? manualPlay : undefined) ?? autoplay) {
      if (!player.isPlaying) {
        player.play();
      }
    } else if (player.isPlaying) {
      player.pause();
    }
  }, [player, controls, manualPlay, autoplay]);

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
      {controls && canPlay && (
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
      const [loadRiveFile, response] = await Promise.all([
        riveRenderer === "WebGL2"
          ? import("./rive-full-player").then(
              (runtime) => runtime.loadFullRiveFile
            )
          : import("./rive-player").then((runtime) => runtime.loadRiveFile),
        fetch(resolveAssetUrl(src).href, { signal }),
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
    Playback & {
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
            key={JSON.stringify([src, riveRenderer])}
            src={src}
            renderer={riveRenderer}
            artboard={artboard}
            stateMachine={stateMachine}
            fit={fit}
            alignment={alignment}
            autoplay={autoplay}
            controls={controls}
            modelProperties={modelProperties}
            stateMachineInputs={stateMachineInputs}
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
