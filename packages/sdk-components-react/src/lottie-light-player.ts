/// <reference path="./lottie-web.d.ts" />
import lottie from "lottie-web/build/player/lottie_light_canvas";
import type { AnimationItem } from "lottie-web";
import type { Fit, Layout, Manifest } from "@lottiefiles/dotlottie-web";
import type { LottiePlayer } from "./lottie-player-types";

export class LightweightPlayer implements LottiePlayer {
  private canvas: HTMLCanvasElement;
  private animation: AnimationItem | undefined;
  private observer: ResizeObserver;
  private firstFrame = 0;
  private animationWidth = 0;
  private animationHeight = 0;
  private fit: Fit = "contain";
  totalFrames = 0;
  loop = false;
  manifest: Manifest | null = null;
  activeAnimationId: string | undefined;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);
  }

  get layout(): Layout {
    return { fit: this.fit };
  }

  async load(source: ArrayBuffer, signal: AbortSignal, animationId?: string) {
    let data: unknown;
    try {
      data = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(source)
      );
    } catch {
      // SSR bundlers otherwise resolve the Node entry and try to bundle native sharp.
      const { getManifest, getAnimations, getImage } =
        await import("@dotlottie/dotlottie-js/index.browser");
      const archive = new Uint8Array(source);
      const manifest = await getManifest(archive);
      if (!manifest || !Array.isArray(manifest.animations)) {
        throw new Error();
      }
      this.manifest = {
        animations: manifest.animations.map(({ id }) => ({ id })),
      };
      const ids = this.manifest.animations.map(({ id }) => id);
      const initial =
        "initial" in manifest ? manifest.initial?.animation : undefined;
      this.activeAnimationId = ids.includes(animationId ?? "")
        ? animationId
        : ids.includes(initial ?? "")
          ? initial
          : ids[0];
      if (!this.activeAnimationId) {
        throw new Error();
      }
      const animations = await getAnimations(
        archive,
        { inlineAssets: true },
        ({ name }) => name === this.activeAnimationId
      );
      const selected = animations[this.activeAnimationId];
      if (selected?.assets) {
        // The archive reader can leave filename-based images unresolved.
        for (const asset of selected.assets) {
          if (
            "p" in asset &&
            typeof asset.p === "string" &&
            "u" in asset &&
            asset.e !== 1
          ) {
            const image = await getImage(archive, asset.p);
            if (image) {
              asset.p = image;
              asset.u = "";
              asset.e = 1;
            }
          }
        }
      }
      data = selected;
    }
    if (
      !data ||
      typeof data !== "object" ||
      !("w" in data) ||
      !("h" in data) ||
      typeof data.w !== "number" ||
      typeof data.h !== "number"
    ) {
      throw new Error();
    }
    signal.throwIfAborted();
    this.animationWidth = data.w;
    this.animationHeight = data.h;
    const context = this.canvas.getContext("2d");
    if (!context) {
      throw new Error();
    }
    const animation = lottie.loadAnimation({
      renderer: "canvas",
      autoplay: false,
      loop: false,
      animationData: data,
      rendererSettings: { context, clearCanvas: false, dpr: 1 },
    });
    this.animation = animation;
    // A caller-supplied canvas must be cleared between lottie-web frames.
    animation.addEventListener("enterFrame", () => {
      context.save();
      context.resetTransform();
      context.clearRect(0, 0, this.canvas.width, this.canvas.height);
      context.restore();
    });
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => reject(signal.reason);
      signal.addEventListener("abort", onAbort, { once: true });
      animation.addEventListener("DOMLoaded", () => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      });
      const onError = () => {
        signal.removeEventListener("abort", onAbort);
        reject(new Error());
      };
      animation.addEventListener("data_failed", onError);
      animation.addEventListener("error", onError);
    });
    signal.throwIfAborted();
    this.firstFrame = animation.firstFrame;
    this.totalFrames = animation.totalFrames;
    this.resize();
  }

  setLoop(loop: boolean) {
    this.loop = loop;
    this.animation?.setLoop(loop);
  }

  setSpeed(speed: number) {
    this.animation?.setSpeed(speed);
  }

  setMode(mode: "forward" | "reverse") {
    this.animation?.setDirection(mode === "reverse" ? -1 : 1);
  }

  setSegment(start: number, end: number) {
    this.animation?.setSegment(
      this.firstFrame + start,
      this.firstFrame + end + 1
    );
  }

  resetSegment() {
    this.animation?.setSegment(
      this.firstFrame,
      this.firstFrame + this.totalFrames
    );
  }

  setFrame(frame: number) {
    const animation = this.animation;
    if (animation) {
      animation.goToAndStop(
        this.firstFrame + frame - animation.firstFrame,
        true
      );
    }
  }

  play() {
    this.animation?.play();
  }

  pause() {
    this.animation?.pause();
  }

  setLayout({ fit = "contain" }: Layout) {
    this.fit = fit;
  }

  resize() {
    const animation = this.animation;
    if (!animation || !this.animationWidth || !this.animationHeight) {
      return;
    }
    const width = this.canvas.clientWidth || this.canvas.width;
    const height = this.canvas.clientHeight || this.canvas.height;
    const canvasRatio = width / height;
    const animationRatio = this.animationWidth / this.animationHeight;
    const mode =
      this.fit === "none"
        ? "fill"
        : this.fit === "fit-width"
          ? canvasRatio < animationRatio
            ? "contain"
            : "cover"
          : this.fit === "fit-height"
            ? canvasRatio > animationRatio
              ? "contain"
              : "cover"
            : this.fit;
    const renderer: unknown = animation.renderer;
    if (
      renderer &&
      typeof renderer === "object" &&
      "renderConfig" in renderer
    ) {
      const config = renderer.renderConfig;
      if (config && typeof config === "object") {
        Object.assign(config, {
          preserveAspectRatio:
            mode === "fill"
              ? "none"
              : mode === "cover"
                ? "xMidYMid slice"
                : "xMidYMid meet",
        });
      }
    }
    const ratio = window.devicePixelRatio || 1;
    this.canvas.style.objectFit = this.fit === "none" ? "none" : "fill";
    animation.resize(
      Math.round(this.fit === "none" ? this.animationWidth : width * ratio),
      Math.round(this.fit === "none" ? this.animationHeight : height * ratio)
    );
  }

  destroy() {
    this.observer.disconnect();
    this.canvas.style.objectFit = "";
    this.animation?.destroy();
  }
}
