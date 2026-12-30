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
import {
  type PlayerProgressProps,
  type PlayerSettings,
  AnimationGroupContext,
  resolveGroup,
  subscribeToPlayback,
} from "./player-progress";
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
    PlayerProgressProps &
    PlayerSettings & {
      progress?: number;
      playState?: "running" | "paused";
      // @todo: This builder-only prop should not be part of the runtime component.
      $webstudio$canvasOnly$assetId?: string | undefined;
    }
>(
  (
    {
      $progress: legacyProgress,
      $visible: legacyVisible,
      $timeline,
      group,
      animation,
      timeline,
      $webstudio$canvasOnly$assetId: _,
      children,
      src: srcProp,
      ...remainingProps
    },
    ref
  ) => {
    const { progress, playState, ...props } = remainingProps;
    const videoRef = useRef<HTMLVideoElement>(null);
    const mergedRef = useMemo(() => mergeRefs(ref, videoRef), [ref]);
    const ancestor = useContext(AnimationGroupContext);
    const controller = legacyProgress
      ? undefined
      : resolveGroup(ancestor, group);
    const hasProgress = Object.hasOwn(remainingProps, "progress");
    const hasPlayState = Object.hasOwn(remainingProps, "playState");
    const { videoLoader } = useContext(ReactSdkContext);

    // fallback to provided src
    const src =
      srcProp && videoLoader ? videoLoader({ src: srcProp }) : srcProp;

    useEffect(() => {
      if (hasProgress || hasPlayState) {
        return;
      }
      if (!controller && !(legacyProgress && legacyVisible)) {
        return;
      }

      const video = videoRef.current;
      if (!video) {
        return;
      }

      const source = controller?.connect(video, animation);
      const $progress = legacyProgress ?? source?.$progress;
      const $visible = legacyVisible ?? source?.$visible;
      if (!$progress || !$visible) {
        return;
      }

      primeVideo(video);

      if (legacyProgress ? $timeline : timeline) {
        return seekVideo(video, $progress, Boolean(controller));
      }

      const unsubscribe = subscribeToPlayback({
        $progress,
        $visible,
        legacy: Boolean(legacyProgress),
        play: () => {
          if (!video.ended) {
            video.play().catch(() => {});
          }
        },
        pause: () => video.pause(),
        reset: () => {
          if (!video.loop) {
            video.currentTime = 0;
          }
        },
      });
      return () => {
        unsubscribe();
        if (controller) {
          video.pause();
        }
      };
    }, [
      legacyProgress,
      $timeline,
      legacyVisible,
      controller,
      src,
      animation,
      timeline,
      hasProgress,
      hasPlayState,
    ]);

    useEffect(() => {
      const video = videoRef.current;
      if (!video || !hasPlayState || hasProgress) {
        return;
      }
      if (playState === "running") {
        video.play().catch(() => {});
      } else {
        video.pause();
      }
    }, [hasPlayState, hasProgress, playState, src]);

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
        autoPlay={
          controller || hasProgress || hasPlayState ? false : props.autoPlay
        }
        ref={mergedRef}
      >
        {children}
      </video>
    );
  }
);

Video.displayName = "Video";
