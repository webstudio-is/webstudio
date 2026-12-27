import { DotLottie } from "@lottiefiles/dotlottie-web";

// Keep the WASM in this lazy chunk so Vite can drop it on sites without Lottie.
DotLottie.setWasmUrl(
  new URL(
    "@lottiefiles/dotlottie-web/dotlottie-player.wasm?inline",
    import.meta.url
  ).href
);

export const createPlayer = (canvas: HTMLCanvasElement) =>
  new DotLottie({ canvas, autoplay: false, volume: 0 });
