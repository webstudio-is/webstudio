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
import {
  parseShader,
  getShaderOptions,
  getShaderEffect,
  shaderColor,
  type Uniforms,
} from "./shader-options";
import { selectorIdAttribute } from "@webstudio-is/react-sdk";
import { ReactSdkContext } from "@webstudio-is/react-sdk/runtime";
import type { ShaderMount } from "./__generated__/paper";
import {
  AnimationGroupContext,
  resolveGroup,
  subscribeToPlayback,
  type PlayerSettings,
  type PlayerProperty,
  takePlayerProperties,
  subscribeToTimeline,
} from "./player-progress";
import { colorRange, parsePlayerColor } from "./player-range";

type Props = Omit<ComponentProps<"div">, "children"> &
  PlayerSettings & {
    code?: string;
    shader?: string;
    uniforms?: string;
    uniformOverrides?: Record<string, unknown>;
    [selectorIdAttribute]?: string;
    uniform?: string;
    speed?: number;
    frame?: number;
    minPixelRatio?: number;
    maxPixelCount?: number;
    startValue?: number;
    endValue?: number;
  };

type Mount = ComponentProps<typeof ShaderMount>;
type Player = Parameters<Mount["onShaderReady"]>[0];

// Keep each subscription stable when another input is edited.
const Uniform = ({
  player,
  name,
  value,
  initial,
  row: { group, animation, start, end } = {},
}: {
  player: Player;
  name: string;
  value: Uniforms[string];
  initial: Uniforms[string];
  row?: PlayerProperty;
}) => {
  const controller = resolveGroup(useContext(AnimationGroupContext), group);
  const isColor = typeof value === "string";
  // Group subscriptions restart with undefined progress. Editing an unused
  // fallback must not reset a live input to the start of its range.
  const fallback =
    controller &&
    (isColor
      ? parsePlayerColor(start) && parsePlayerColor(end)
      : Number.isFinite(start) && Number.isFinite(end))
      ? undefined
      : value;
  const current = useRef(initial);
  useEffect(() => {
    const update = (next: typeof value) => {
      if (current.current !== next) {
        const uniformValue =
          typeof next === "string" ? shaderColor(next) : next;
        if (uniformValue === undefined) {
          return;
        }
        current.current = next;
        player.setUniforms({ [name]: uniformValue });
      }
    };
    const element = player.parentElement.parentElement;
    if (fallback !== undefined) {
      update(fallback);
      return;
    }
    if (element && controller) {
      const applyColor = isColor
        ? colorRange(start, end, (r, g, b, a) =>
            update([r / 255, g / 255, b / 255, a])
          )
        : undefined;
      return subscribeToTimeline({
        $progress: controller.connect(element, animation).$progress,
        start: isColor ? 0 : start,
        end: isColor ? 1 : end,
        update: applyColor ?? update,
      });
    }
  }, [player, name, fallback, controller, animation, start, end, isColor]);
  return null;
};

const Surface = ({
  code,
  values,
  mipmaps,
  imageMask,
  noiseTexture,
  choices,
  derived,
  timelines,
  uniformOverrides,
  speed,
  frame,
  minPixelRatio,
  maxPixelCount,
  controller,
  animation,
  timeline,
  uniform,
  startValue,
  endValue,
}: Required<
  Pick<Props, "code" | "speed" | "frame" | "minPixelRatio" | "maxPixelCount">
> &
  Pick<
    Props,
    | "uniformOverrides"
    | "animation"
    | "timeline"
    | "uniform"
    | "startValue"
    | "endValue"
  > & {
    values: Uniforms | undefined;
    mipmaps?: string[];
    noiseTexture?: boolean;
    imageMask?: NonNullable<ReturnType<typeof parseShader>>["imageMask"];
    choices?: Map<string, string[]>;
    derived?: ReadonlySet<string>;
    timelines: Map<string, PlayerProperty>;
    controller: ReturnType<typeof resolveGroup>;
  }) => {
  const { renderer } = useContext(ReactSdkContext);
  const [Paper, setPaper] = useState<typeof ShaderMount>();
  const [player, setPlayer] = useState<Player>();
  const [error, setError] = useState<string>();
  const scrubTime =
    controller !== undefined && timeline && uniform === "u_time";
  // Paper loads images whenever its uniforms prop changes. Supply them once,
  // then apply the latest non-texture values even if loading was still pending.
  const [initialValues] = useState(values);
  const [paperValues, setPaperValues] = useState<Mount["uniforms"]>();

  useEffect(() => {
    if (!initialValues) {
      return;
    }
    let stale = false;
    let maskUrl: string | undefined;
    const load = async () => {
      const { ShaderMount } = await import("./__generated__/paper");
      const data: Mount["uniforms"] = Object.fromEntries(
        Object.entries(initialValues).map(([name, value]) => [
          name,
          shaderColor(value) ?? value,
        ])
      );
      if (noiseTexture) {
        const { getShaderNoiseTexture } =
          await import("./__generated__/paper-noise");
        if (stale) {
          return;
        }
        data.u_noiseTexture = getShaderNoiseTexture();
      }
      if (imageMask && typeof data.u_image === "string" && data.u_image) {
        const { prepareMask } = await import("./__generated__/paper-mask");
        if (stale) {
          return;
        }
        const blob = await prepareMask(imageMask, data.u_image);
        if (stale) {
          return;
        }
        maskUrl = URL.createObjectURL(blob);
        data.u_image = maskUrl;
      }
      if (!stale) {
        setPaperValues(data);
        setPaper(() => ShaderMount);
      }
    };
    load().catch(() => {
      if (!stale) {
        setError("Could not load the shader renderer.");
      }
    });
    return () => {
      stale = true;
      if (maskUrl) {
        URL.revokeObjectURL(maskUrl);
      }
    };
  }, [initialValues, imageMask, noiseTexture]);

  useEffect(() => {
    if (!player) {
      return;
    }
    const canvas = player.canvasElement;
    const lost = () => {
      setPlayer(undefined);
      setError("The shader lost its graphics context.");
    };
    canvas.addEventListener("webglcontextlost", lost);
    return () => canvas.removeEventListener("webglcontextlost", lost);
  }, [player]);

  useEffect(() => {
    const element = player?.parentElement.parentElement;
    if (!player || !element || error) {
      return;
    }
    player.setSpeed(0);
    if (controller && timeline) {
      if (!scrubTime) {
        player.setFrame(0);
      }
      return;
    }
    const source = controller?.connect(element, animation);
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
  }, [player, controller, animation, timeline, scrubTime, speed, error]);

  useEffect(() => {
    const element = player?.parentElement.parentElement;
    if (!player || !element || !controller || !scrubTime || error) {
      return;
    }
    return subscribeToTimeline({
      $progress: controller.connect(element, animation).$progress,
      start: startValue,
      end: endValue,
      update: (seconds) => player.setFrame(seconds * 1000),
    });
  }, [player, controller, animation, scrubTime, startValue, endValue, error]);

  if (error || !initialValues || !values) {
    return renderer === "canvas"
      ? (error ?? "Check the uniform names and JSON values.")
      : null;
  }
  if (!Paper || !paperValues) {
    return null;
  }
  return (
    <>
      <Paper
        fragmentShader={code}
        mipmaps={mipmaps}
        uniforms={paperValues}
        width="100%"
        height="100%"
        frame={controller && timeline ? 0 : frame}
        aria-hidden="true"
        minPixelRatio={minPixelRatio}
        maxPixelCount={maxPixelCount}
        onShaderReady={setPlayer}
        onShaderError={(reason) =>
          setError(
            reason instanceof Error
              ? reason.message
              : "Could not render the shader."
          )
        }
      />
      {player &&
        Object.entries(values).map(([name, value]) => {
          const color =
            typeof value === "string" && shaderColor(value) !== undefined;
          if (derived?.has(name) || (typeof value === "string" && !color)) {
            return null;
          }
          const row =
            (typeof value === "number" && !choices?.has(name)) || color
              ? timelines.get(name)
              : undefined;
          const override =
            !choices?.has(name) &&
            uniformOverrides &&
            Object.hasOwn(uniformOverrides, name)
              ? uniformOverrides[name]
              : undefined;
          return (
            <Uniform
              key={name}
              player={player}
              name={name}
              initial={initialValues[name]}
              value={
                color && typeof override === "string" && shaderColor(override)
                  ? override
                  : typeof value === "boolean" && typeof override === "boolean"
                    ? override
                    : typeof value === "number" &&
                        typeof override === "number" &&
                        Number.isFinite(override)
                      ? override
                      : value
              }
              row={row}
            />
          );
        })}
    </>
  );
};

export const Shader = forwardRef<HTMLDivElement, Props>(
  (
    {
      code: customCode,
      shader: shaderName = "Custom",
      uniforms = "{}",
      uniformOverrides,
      uniform = "u_progress",
      startValue = 0,
      endValue = 1,
      speed,
      frame,
      minPixelRatio,
      maxPixelCount,
      group,
      animation,
      timeline = false,
      ...props
    },
    ref
  ) => {
    const { renderer, isSafeMode, setPropOptions } =
      useContext(ReactSdkContext);
    const controller = resolveGroup(useContext(AnimationGroupContext), group);
    const selector = props[selectorIdAttribute];
    const rows = takePlayerProperties(props, "uniformOverrides");
    const timelines = new Map<string, PlayerProperty>();
    for (const row of rows) {
      if (row.name && !timelines.has(row.name)) {
        timelines.set(row.name, row);
      }
    }
    const root = useRef<HTMLDivElement>(null);
    const mergedRef = useMemo(() => mergeRefs(ref, root), [ref]);
    const [visible, setVisible] = useState(false);
    const effect = getShaderEffect(shaderName);
    const [loaded, setLoaded] = useState<{ name: string; code?: string }>();
    useEffect(() => {
      if (!effect || (!visible && !setPropOptions) || isSafeMode) {
        return;
      }
      let stale = false;
      effect
        .load()
        .then(({ code }) => {
          if (!stale) {
            setLoaded({ name: shaderName, code });
          }
        })
        .catch(() => {
          if (!stale) {
            setLoaded({ name: shaderName });
          }
        });
      return () => {
        stale = true;
      };
    }, [visible, setPropOptions, isSafeMode, shaderName, effect]);
    const custom = shaderName === "Custom";
    const code = custom
      ? customCode
      : loaded?.name === shaderName
        ? loaded.code
        : undefined;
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
    const scrubbing = timeline && controller !== undefined;
    // The original single-input binding owns its float when active.
    if (scrubbing && group && uniform !== "u_time") {
      timelines.set(uniform, {
        group,
        animation,
        start: startValue,
        end: endValue,
      });
    }
    const shader = useMemo(() => {
      if (
        (custom || code) &&
        (setPropOptions || (visible && code && !isSafeMode))
      ) {
        return parseShader({
          builtIn: !custom,
          code,
          uniforms: custom ? uniforms : undefined,
          uniformOverrides,
          timelineUniform: scrubbing ? uniform : undefined,
        });
      }
    }, [
      custom,
      setPropOptions,
      visible,
      code,
      isSafeMode,
      uniforms,
      uniform,
      uniformOverrides,
      scrubbing,
    ]);
    const values = shader?.values;
    const ratio = minPixelRatio ?? shader?.minPixelRatio ?? 1;
    const pixels = maxPixelCount ?? shader?.maxPixelCount ?? 2073600;
    useEffect(() => {
      if (!selector || !setPropOptions || !shader) {
        return;
      }
      setPropOptions(selector, getShaderOptions(shader));
      return () => setPropOptions(selector, undefined);
    }, [selector, setPropOptions, shader]);

    return (
      <div {...props} ref={mergedRef}>
        {code
          ? !isSafeMode &&
            visible && (
              <Surface
                key={JSON.stringify([
                  custom ? shader?.code : shaderName,
                  shader?.mipmaps,
                  shader?.imageMask,
                  shader?.noiseTexture,
                  values &&
                    Object.keys(values)
                      .sort()
                      .map((name) => [
                        name,
                        typeof values[name] === "string" &&
                        !shaderColor(values[name])
                          ? values[name]
                          : undefined,
                      ]),
                ])}
                code={shader?.code ?? code}
                mipmaps={shader?.mipmaps}
                imageMask={shader?.imageMask}
                noiseTexture={shader?.noiseTexture}
                choices={shader?.choices}
                derived={shader?.derived}
                values={values}
                timelines={timelines}
                uniformOverrides={uniformOverrides}
                speed={speed ?? shader?.speed ?? 1}
                frame={frame ?? shader?.frame ?? 0}
                minPixelRatio={Number.isFinite(ratio) && ratio > 0 ? ratio : 1}
                maxPixelCount={
                  Number.isFinite(pixels) && pixels > 0 ? pixels : 1920 * 1080
                }
                controller={controller}
                animation={animation}
                timeline={timeline}
                uniform={uniform}
                startValue={startValue}
                endValue={endValue}
              />
            )
          : renderer === "canvas" &&
            (custom
              ? "Paste a fragment shader in Settings."
              : (!effect || loaded?.name === shaderName) &&
                "Could not load the shader renderer.")}
      </div>
    );
  }
);
Shader.displayName = "Shader";
