/// <reference types="vite/client" />
import {
  forwardRef,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import type { DotLottie, Fit } from "@lottiefiles/dotlottie-web";
import { selectorIdAttribute } from "@webstudio-is/react-sdk";
import { ReactSdkContext } from "@webstudio-is/react-sdk/runtime";
import { getLottieOptions } from "./lottie-options";

type Playback = {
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
  Partial<Playback> & {
    alt?: string;
    [selectorIdAttribute]?: string;
    $webstudio$canvasOnly$assetId?: string;
  };

const Player = ({
  src,
  autoplay,
  loop,
  speed,
  direction,
  fit,
  animationId,
  startFrame,
  endFrame,
  selector,
}: Playback & { selector?: string }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [player, setPlayer] = useState<DotLottie | "error">();
  const { renderer, setPropOptions } = useContext(ReactSdkContext);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    let disposed = false;
    let instance: DotLottie | undefined;
    const onError = () => {
      if (!disposed) {
        setPlayer("error");
      }
    };
    Promise.all([
      import("@lottiefiles/dotlottie-web"),
      import("@lottiefiles/dotlottie-web/dotlottie-player.wasm?url"),
    ])
      .then(([{ DotLottie }, { default: wasmUrl }]) => {
        if (disposed) {
          return;
        }
        DotLottie.setWasmUrl(wasmUrl);
        instance = new DotLottie({
          canvas,
          src,
          animationId,
          autoplay: false,
          volume: 0,
        });
        instance.addEventListener("loadError", onError);
        instance.addEventListener("load", () => {
          if (!disposed) {
            setPlayer(instance);
          }
        });
      })
      .catch(onError);
    return () => {
      disposed = true;
      instance?.destroy();
    };
  }, [src, animationId]);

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
    player.setFrame(direction === "reverse" ? end : start);
    if (autoplay && start < end) {
      player.play();
    }
  }, [player, direction, startFrame, endFrame, autoplay]);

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
            key={JSON.stringify([src, animationId])}
            src={src}
            autoplay={autoplay}
            loop={loop}
            speed={speed}
            direction={direction}
            fit={fit}
            animationId={animationId}
            startFrame={startFrame}
            endFrame={endFrame}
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
