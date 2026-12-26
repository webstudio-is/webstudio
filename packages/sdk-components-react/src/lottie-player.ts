import { DotLottie, type Config } from "@lottiefiles/dotlottie-web";

// Keep the WASM in this lazy chunk so Vite can drop it on sites without Lottie.
DotLottie.setWasmUrl(
  new URL(
    "@lottiefiles/dotlottie-web/dotlottie-player.wasm?inline",
    import.meta.url
  ).href
);

export const createPlayer = (
  config: Pick<Config, "canvas" | "src" | "animationId">
) => new DotLottie({ ...config, autoplay: false, volume: 0 });
