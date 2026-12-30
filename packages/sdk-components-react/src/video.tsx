import {
  forwardRef,
  type ElementRef,
  type ComponentProps,
  useEffect,
  useContext,
  useMemo,
  useRef,
} from "react";
import { mergeRefs } from "@react-aria/utils";
import type { PlayerProgressProps } from "./player-progress";
import { ReactSdkContext } from "@webstudio-is/react-sdk/runtime";

export const defaultTag = "video";

const seekVideo = (
  video: HTMLVideoElement,
  source: number | NonNullable<PlayerProgressProps["$progress"]>,
  catchUp = true
) => {
  let progress = 0;
  const seek = () => {
    if (video.readyState < HTMLMediaElement.HAVE_METADATA) {
      return;
    }
    if (!video.paused) {
      video.pause();
    }
    if (video.seeking) {
      if (catchUp) {
        video.addEventListener("seeked", seek, { once: true });
      }
      return;
    }
    if (!Number.isNaN(video.duration)) {
      // Use 60 seconds for streams without a finite duration.
      const duration = Number.isFinite(video.duration) ? video.duration : 60;
      video.currentTime = progress * duration;
    }
  };
  if (catchUp) {
    video.addEventListener("loadedmetadata", seek);
  }
  let unsubscribe: (() => void) | undefined;
  if (typeof source === "number") {
    progress = Math.min(1, Math.max(0, source));
    seek();
  } else {
    // Saved timelines pass easing overshoot through to native seeking.
    unsubscribe = source.subscribe((value) => {
      progress = value ?? 0;
      seek();
    });
  }
  return () => {
    unsubscribe?.();
    video.removeEventListener("loadedmetadata", seek);
    video.removeEventListener("seeked", seek);
  };
};

const primeVideo = (video: HTMLVideoElement) => {
  // Safari on iOS may not seek until playback has been started once.
  video.play().catch(() => {});
  video.pause();
};

export const Video = forwardRef<
  ElementRef<typeof defaultTag>,
  ComponentProps<typeof defaultTag> &
    PlayerProgressProps & {
      progress?: number;
      paused?: boolean;
      // @todo: This builder-only prop should not be part of the runtime component.
      $webstudio$canvasOnly$assetId?: string | undefined;
    }
>(
  (
    {
      $progress: legacyProgress,
      $visible: legacyVisible,
      $timeline,
      $webstudio$canvasOnly$assetId: _,
      children,
      src: srcProp,
      ...remainingProps
    },
    ref
  ) => {
    const { progress, paused, ...props } = remainingProps;
    const videoRef = useRef<HTMLVideoElement>(null);
    const mergedRef = useMemo(() => mergeRefs(ref, videoRef), [ref]);
    const hasProgress = Object.hasOwn(remainingProps, "progress");
    const hasPaused = Object.hasOwn(remainingProps, "paused");
    const { videoLoader } = useContext(ReactSdkContext);

    // fallback to provided src
    const src =
      srcProp && videoLoader ? videoLoader({ src: srcProp }) : srcProp;

    useEffect(() => {
      if (hasProgress || hasPaused) {
        return;
      }
      if (!legacyProgress || !legacyVisible) {
        return;
      }

      const video = videoRef.current;
      if (!video) {
        return;
      }

      primeVideo(video);

      if ($timeline) {
        return seekVideo(video, legacyProgress, false);
      }

      let playing = false;
      let visible = false;
      const resetIfHidden = () => {
        if (!playing && !visible && !video.loop) {
          video.currentTime = 0;
        }
      };
      const unobserve = legacyVisible.subscribe((value) => {
        visible = value;
        resetIfHidden();
      });
      const unsubscribe = legacyProgress.subscribe((progress) => {
        const active = !playing || (progress !== undefined && progress !== 0 && progress !== 1);
        if (active === playing) {
          return;
        }
        playing = active;
        if (playing) {
          if (!video.ended) {
            video.play().catch(() => {});
          }
        } else {
          video.pause();
          resetIfHidden();
        }
      });
      return () => {
        unsubscribe();
        unobserve();
      };
    }, [
      legacyProgress,
      $timeline,
      legacyVisible,
      src,
      hasProgress,
      hasPaused,
    ]);

    useEffect(() => {
      const video = videoRef.current;
      if (!video || !hasPaused || hasProgress) {
        return;
      }
      if (paused === false) {
        video.play().catch(() => {});
      } else {
        video.pause();
      }
    }, [hasPaused, hasProgress, paused, src]);

    useEffect(() => {
      if (hasProgress && videoRef.current) {
        primeVideo(videoRef.current);
      }
    }, [hasProgress, src]);

    useEffect(() => {
      const video = videoRef.current;
      if (!video || !hasProgress) {
        return;
      }
      if (!video.paused) {
        video.pause();
      }
      if (typeof progress !== "number" || !Number.isFinite(progress)) {
        return;
      }
      return seekVideo(video, progress);
    }, [hasProgress, progress, src]);

    return (
      <video
        src={src}
        {...props}
        autoPlay={hasProgress || hasPaused ? false : props.autoPlay}
        ref={mergedRef}
      >
        {children}
      </video>
    );
  }
);

Video.displayName = "Video";
