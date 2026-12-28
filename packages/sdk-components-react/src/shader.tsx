import {
  forwardRef,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import { mergeRefs } from "@react-aria/utils";
import { ReactSdkContext } from "@webstudio-is/react-sdk/runtime";
import type { ShaderMount } from "./__generated__/paper";
import {
  AnimationGroupContext,
  resolveGroup,
  subscribeToPlayback,
  type PlayerSettings,
  type PlayerProgressProps,
} from "./player-progress";

type Props = Omit<ComponentProps<"div">, "children"> &
  PlayerSettings & {
    code?: string;
    uniforms?: string;
    uniform?: string;
    speed?: number;
    startValue?: number;
    endValue?: number;
  };

type Mount = ComponentProps<typeof ShaderMount>;
type Player = Parameters<Mount["onShaderReady"]>[0];

const isUniformName = (name: string) =>
  /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) &&
  !(name in Object.prototype) &&
  !["u_time", "u_resolution", "u_pixelRatio"].includes(name);

type Uniforms = Record<string, boolean | number | number[] | string>;

const parseUniforms = (text: string): Uniforms | undefined => {
  try {
    const data: unknown = JSON.parse(text || "{}");
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return;
    }
    const result: Uniforms = {};
    for (const [name, value] of Object.entries(data)) {
      if (!isUniformName(name)) {
        return;
      }
      if (
        typeof value === "boolean" ||
        Number.isFinite(value) ||
        (Array.isArray(value) &&
          [2, 3, 4, 9, 16].includes(value.length) &&
          value.every(Number.isFinite)) ||
        (typeof value === "string" &&
          (value.startsWith("/") ||
            ["https:", "http:"].includes(new URL(value).protocol)))
      ) {
        // Paper treats all leading slashes as same-origin; resolve network-path
        // URLs so external textures receive its cross-origin handling.
        result[name] =
          typeof value === "string" && value.startsWith("//")
            ? new URL(value, window.location.href).href
            : value;
      } else {
        return;
      }
    }
    return result;
  } catch {
    return;
  }
};

const connectShader = ({
  $progress,
  setUniforms,
  uniform,
  startValue,
  endValue,
}: Required<
  Pick<PlayerProgressProps, "$progress"> &
    Pick<Props, "uniform" | "startValue" | "endValue">
> & { setUniforms: (values: Record<string, number>) => void }) =>
  $progress.subscribe((progress) => {
    const fraction = Math.min(1, Math.max(0, progress ?? 0));
    setUniforms({ [uniform]: startValue + fraction * (endValue - startValue) });
  });

const Surface = ({
  code,
  uniforms,
  uniform,
  startValue,
  endValue,
  speed,
  controller,
  animation,
  timeline,
}: Required<
  Pick<
    Props,
    "code" | "uniforms" | "uniform" | "startValue" | "endValue" | "speed"
  >
> &
  PlayerSettings & {
    controller: ReturnType<typeof resolveGroup>;
  }) => {
  const { renderer } = useContext(ReactSdkContext);
  const [Paper, setPaper] = useState<typeof ShaderMount>();
  const [player, setPlayer] = useState<Player>();
  const [error, setError] = useState<string>();
  const scrubbing = timeline && controller !== undefined;
  const values = useMemo(() => {
    const parsed = parseUniforms(uniforms);
    if (!parsed) {
      return;
    }
    if (scrubbing) {
      if (
        !isUniformName(uniform) ||
        (uniform in parsed && typeof parsed[uniform] !== "number")
      ) {
        return;
      }
      // Paper resolves uniform locations once. The subscription supplies the current value.
      parsed[uniform] = 0;
    }
    return parsed;
  }, [uniforms, uniform, scrubbing]);

  useEffect(() => {
    let stale = false;
    import("./__generated__/paper")
      .then(({ ShaderMount }) => {
        if (!stale) {
          setPaper(() => ShaderMount);
        }
      })
      .catch(() => {
        if (!stale) {
          setError("Could not load the shader renderer.");
        }
      });
    return () => {
      stale = true;
    };
  }, []);

  useEffect(() => {
    if (!player) {
      return;
    }
    const canvas = player.canvasElement;
    const lost = () => setError("The shader lost its graphics context.");
    canvas.addEventListener("webglcontextlost", lost);
    return () => canvas.removeEventListener("webglcontextlost", lost);
  }, [player]);

  useEffect(() => {
    const element = player?.canvasElement.parentElement?.parentElement;
    if (!player || !element || error || !values) {
      return;
    }
    const source = controller?.connect(element, animation);
    player.setSpeed(0);
    if (source && timeline) {
      player.setFrame(0);
      return connectShader({
        ...source,
        setUniforms: player.setUniforms,
        uniform,
        startValue,
        endValue,
      });
    }
    if (source) {
      return subscribeToPlayback({
        ...source,
        play: () => player.setSpeed(speed),
        pause: () => player.setSpeed(0),
      });
    }
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => player.setSpeed(media.matches ? 0 : speed);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [
    player,
    controller,
    animation,
    timeline,
    uniform,
    startValue,
    endValue,
    speed,
    error,
    values,
  ]);

  if (error || !values) {
    return renderer === "canvas"
      ? (error ?? "Check the uniform names and JSON values.")
      : null;
  }
  if (!Paper) {
    return null;
  }
  return (
    <Paper
      fragmentShader={code}
      uniforms={values}
      width="100%"
      height="100%"
      aria-hidden="true"
      minPixelRatio={1}
      maxPixelCount={1920 * 1080}
      onShaderReady={setPlayer}
      onShaderError={(reason) =>
        setError(
          reason instanceof Error
            ? reason.message
            : "Could not render the shader."
        )
      }
    />
  );
};

export const Shader = forwardRef<HTMLDivElement, Props>(
  (
    {
      code,
      uniforms = "{}",
      uniform = "u_progress",
      startValue = 0,
      endValue = 1,
      speed = 1,
      group,
      animation,
      timeline = false,
      ...props
    },
    ref
  ) => {
    const { renderer, isSafeMode } = useContext(ReactSdkContext);
    const controller = resolveGroup(useContext(AnimationGroupContext), group);
    const root = useRef<HTMLDivElement>(null);
    const mergedRef = useMemo(() => mergeRefs(ref, root), [ref]);
    const [visible, setVisible] = useState(false);
    useEffect(() => {
      if (!root.current) {
        return;
      }
      const observer = new IntersectionObserver(([entry]) =>
        setVisible(entry.isIntersecting)
      );
      observer.observe(root.current);
      return () => observer.disconnect();
    }, []);
    return (
      <div {...props} ref={mergedRef}>
        {code
          ? !isSafeMode &&
            visible && (
              <Surface
                key={JSON.stringify([
                  code,
                  uniforms,
                  uniform,
                  timeline,
                  group,
                  Boolean(controller),
                ])}
                code={code}
                uniforms={uniforms}
                uniform={uniform}
                speed={speed}
                controller={controller}
                startValue={startValue}
                endValue={endValue}
                animation={animation}
                timeline={timeline}
              />
            )
          : renderer === "canvas" && "Paste a fragment shader in Settings."}
      </div>
    );
  }
);
Shader.displayName = "Shader";

export const __testing__ = { parseUniforms, connectShader };
