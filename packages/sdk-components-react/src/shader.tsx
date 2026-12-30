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
  ByteLimitExceededError,
  decodeUtf8,
  readBoundedBytes,
  readableStreamToAsyncIterable,
} from "@webstudio-is/content-engine/byte-stream";
import {
  parseShader,
  getShaderOptions,
  getLinkedInputs,
  getShaderEffect,
  shaderColor,
  type ShaderParameters,
} from "./shader-options";
import { selectorIdAttribute } from "@webstudio-is/react-sdk";
import { ReactSdkContext } from "@webstudio-is/react-sdk/runtime";
import type { ShaderMount } from "./__generated__/paper";

type Props = Omit<ComponentProps<"div">, "children"> & {
  code?: string;
  src?: string;
  $webstudio$canvasOnly$assetId?: string;
  shader?: string;
  parameters?: string | Record<string, unknown>;
  parameterOverrides?: Record<string, unknown>;
  [selectorIdAttribute]?: string;
  speed?: number;
  frame?: number;
  minPixelRatio?: number;
  maxPixelCount?: number;
};

type Mount = ComponentProps<typeof ShaderMount>;
type Player = Parameters<Mount["onShaderReady"]>[0];

// Keep each subscription stable when another input is edited.
const Uniform = ({
  player,
  name,
  value,
  initial,
}: {
  player: Player;
  name: string;
  value: ShaderParameters[string];
  initial: ShaderParameters[string];
}) => {
  const current = useRef(initial);
  useEffect(() => {
    if (current.current !== value) {
      const uniformValue =
        typeof value === "string" ? shaderColor(value) : value;
      if (uniformValue !== undefined) {
        current.current = value;
        player.setUniforms({ [name]: uniformValue });
      }
    }
  }, [player, name, value]);
  return null;
};

const fileError = "Could not load shader file.";
const selectFile = "Select a .frag file.";

const loadFragment = async (src: string, signal: AbortSignal) => {
  const base = new URL(document.baseURI);
  base.username = "";
  base.password = "";
  const url = new URL(src, base);
  // The picker filters uploaded files. Signed URLs may have no extension.
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  ) {
    return;
  }
  const response = await fetch(url, {
    signal,
    referrerPolicy: "no-referrer",
  });
  if (!response.ok || !response.body) {
    response.body?.cancel().catch(() => {});
    throw new Error();
  }
  const bytes = await readBoundedBytes(
    readableStreamToAsyncIterable(response.body),
    1024 * 1024
  );
  const code = decodeUtf8(bytes);
  if (!code.trim()) {
    throw new Error();
  }
  return code;
};

// A texture or input change rebuilds the WebGL surface, but the file request
// belongs to the visible source and can still be in flight during that edit.
const ShaderSource = ({
  src,
  surfaceKey,
  ...props
}: ComponentProps<typeof Surface> & { src?: string; surfaceKey: string }) => {
  const { renderer } = useContext(ReactSdkContext);
  const [fragment, setFragment] = useState<string>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!src) {
      return;
    }
    const request = new AbortController();
    const { signal } = request;
    const timer = setTimeout(() => {
      request.abort();
      setError(fileError);
    }, 10_000);
    loadFragment(src, signal)
      .then((code) => {
        if (signal.aborted) {
          return;
        }
        if (!code) {
          setError(selectFile);
          return;
        }
        setFragment(code);
      })
      .catch((error) => {
        if (!signal.aborted) {
          setError(
            error instanceof ByteLimitExceededError
              ? "Shader file is too large."
              : fileError
          );
        }
      })
      .finally(() => clearTimeout(timer));
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [src]);
  if (src && props.values && !fragment) {
    return renderer === "canvas" ? error : null;
  }
  return <Surface key={surfaceKey} {...props} code={fragment ?? props.code} />;
};

const Surface = ({
  hostRef,
  onLink,
  code,
  values,
  mipmaps,
  imageMask,
  noiseTexture,
  choices,
  derived,
  parameterOverrides,
  speed,
  frame,
  minPixelRatio,
  maxPixelCount,
}: Required<
  Pick<Props, "code" | "speed" | "frame" | "minPixelRatio" | "maxPixelCount">
> &
  Pick<Props, "parameterOverrides"> & {
    hostRef: Mount["hostRef"];
    onLink?: (parameters?: ShaderParameters) => void;
    values: ShaderParameters | undefined;
    mipmaps?: string[];
    noiseTexture?: boolean;
    imageMask?: NonNullable<ReturnType<typeof parseShader>>["imageMask"];
    choices?: NonNullable<ReturnType<typeof parseShader>>["choices"];
    derived?: ReadonlySet<string>;
  }) => {
  const { renderer } = useContext(ReactSdkContext);
  const [Paper, setPaper] = useState<typeof ShaderMount>();
  const [player, setPlayer] = useState<Player>();
  const [error, setError] = useState<string>();
  // Paper loads images whenever its uniforms prop changes. Supply them once,
  // then apply the latest non-texture values even if loading was still pending.
  const [initialValues] = useState(values);
  const [source, setSource] =
    useState<Pick<Mount, "fragmentShader" | "uniforms">>();

  useEffect(() => {
    if (!initialValues) {
      return;
    }
    let stale = false;
    let maskUrl: string | undefined;
    const load = async () => {
      if (!code) {
        setError(selectFile);
        return;
      }
      const { ShaderMount } = await import("./__generated__/paper");
      if (stale) {
        return;
      }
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
      setSource({ fragmentShader: code, uniforms: data });
      setPaper(() => ShaderMount);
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
  }, [initialValues, imageMask, noiseTexture, code]);

  useEffect(() => {
    if (player && onLink) {
      onLink(getLinkedInputs(player.canvasElement));
      return () => onLink();
    }
  }, [player, onLink]);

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
    if (player && !error && player.getCurrentFrame() !== frame) {
      player.setFrame(frame);
    }
  }, [player, frame, error]);

  useEffect(() => {
    if (!player || error) {
      return;
    }
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => player.setSpeed(media.matches ? 0 : speed);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [player, speed, error]);

  if (error || !initialValues || !values) {
    return renderer === "canvas"
      ? (error ?? "Check the parameter names and JSON values.")
      : null;
  }
  if (!Paper || !source) {
    return null;
  }
  return (
    <>
      <Paper
        {...source}
        hostRef={hostRef}
        mipmaps={mipmaps}
        frame={frame}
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
          const override =
            !choices?.has(name) &&
            parameterOverrides &&
            Object.hasOwn(parameterOverrides, name)
              ? parameterOverrides[name]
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
      src,
      $webstudio$canvasOnly$assetId: _,
      shader: shaderName = "Inline",
      parameters = "{}",
      parameterOverrides,
      speed,
      frame,
      minPixelRatio,
      maxPixelCount,
      ...props
    },
    ref
  ) => {
    const { renderer, isSafeMode, setPropOptions } =
      useContext(ReactSdkContext);
    const selector = props[selectorIdAttribute];
    const root = useRef<HTMLDivElement>(null);
    const mergedRef = useMemo(() => mergeRefs(ref, root), [ref]);
    const [visible, setVisible] = useState(false);
    const [linked, setLinked] = useState<ShaderParameters>();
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
    const custom = shaderName === "Inline";
    const file = shaderName === "File";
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
    // Numeric and boolean samples go straight to Uniform. Only choices,
    // textures and preset palettes affect parsing.
    const configuration = JSON.stringify(
      Object.entries(parameterOverrides ?? {}).filter(
        ([name, value]) =>
          typeof value === "string" ||
          (name === "u_colors" &&
            Array.isArray(value) &&
            value.every((color) => typeof color === "string"))
      )
    );
    const shader = useMemo(() => {
      if (
        (custom || file || code) &&
        (setPropOptions || (visible && (code || file) && !isSafeMode))
      ) {
        return parseShader({
          builtIn: Boolean(effect),
          maxColorCount: effect?.maxColorCount,
          code,
          parameters: effect ? undefined : parameters,
          parameterOverrides: Object.fromEntries(JSON.parse(configuration)),
        });
      }
    }, [
      custom,
      file,
      effect,
      setPropOptions,
      visible,
      code,
      isSafeMode,
      parameters,
      configuration,
    ]);
    const values = shader?.values;
    const fileSrc = file ? src : undefined;
    const surfaceKey = useMemo(
      () =>
        JSON.stringify([
          custom ? shader?.code : shaderName,
          shader?.mipmaps,
          shader?.imageMask,
          shader?.noiseTexture,
          values &&
            Object.keys(values)
              .sort()
              .map((name) => [
                name,
                typeof values[name] === "string" && !shaderColor(values[name])
                  ? values[name]
                  : undefined,
              ]),
        ]),
      [custom, shader, shaderName, values]
    );
    const ratio = minPixelRatio ?? shader?.minPixelRatio ?? 1;
    const pixels = maxPixelCount ?? shader?.maxPixelCount ?? 2073600;
    useEffect(() => {
      if (!selector || !setPropOptions || !shader) {
        return;
      }
      setPropOptions(
        selector,
        getShaderOptions(shader, effect ? undefined : linked)
      );
      let stale = false;
      if (effect) {
        import("./__generated__/paper-descriptions")
          .then(({ paperDescriptions }) => {
            if (!stale) {
              setPropOptions(
                selector,
                getShaderOptions(
                  shader,
                  undefined,
                  paperDescriptions[shaderName]
                )
              );
            }
          })
          .catch((error) =>
            console.error("Could not load shader descriptions", error)
          );
      }
      return () => {
        stale = true;
        setPropOptions(selector, undefined);
      };
    }, [selector, setPropOptions, shader, shaderName, effect, linked]);

    return (
      <div {...props} ref={mergedRef}>
        {(file ? src : code)
          ? !isSafeMode &&
            visible && (
              <ShaderSource
                key={fileSrc}
                hostRef={root}
                onLink={
                  !effect && selector && setPropOptions ? setLinked : undefined
                }
                surfaceKey={surfaceKey}
                code={shader?.code ?? code ?? ""}
                src={fileSrc}
                mipmaps={shader?.mipmaps}
                imageMask={shader?.imageMask}
                noiseTexture={shader?.noiseTexture}
                choices={shader?.choices}
                derived={shader?.derived}
                values={values}
                parameterOverrides={parameterOverrides}
                speed={speed ?? shader?.speed ?? 1}
                frame={frame ?? shader?.frame ?? 0}
                minPixelRatio={Number.isFinite(ratio) && ratio > 0 ? ratio : 1}
                maxPixelCount={
                  Number.isFinite(pixels) && pixels > 0 ? pixels : 1920 * 1080
                }
              />
            )
          : renderer === "canvas" &&
            (custom
              ? "Paste a fragment shader in Settings."
              : file
                ? selectFile
                : (!effect || loaded?.name === shaderName) &&
                  "Could not load the shader renderer.")}
      </div>
    );
  }
);
Shader.displayName = "Shader";
