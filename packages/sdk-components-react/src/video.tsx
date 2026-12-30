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

const READY_STATE = {
  HAVE_NOTHING: 0,
  HAVE_METADATA: 1,
  HAVE_CURRENT_DATA: 2,
  HAVE_FUTURE_DATA: 3,
  HAVE_ENOUGH_DATA: 4,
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
        let progress = 0;
        const seek = () => {
          if (video.readyState < READY_STATE.HAVE_METADATA) {
            return;
          }

          if (!video.paused) {
            video.pause();
          }

          if (video.seeking) {
            if (controller) {
              video.addEventListener("seeked", seek, { once: true });
            }
            return;
          }

          let duration = video.duration;

          if (Number.isNaN(duration)) {
            return;
          }

          if (!Number.isFinite(duration)) {
            // Set to 60s on streaming videos
            duration = 60;
          }

          video.currentTime = progress * duration;
        };
        if (controller) {
          video.addEventListener("loadedmetadata", seek);
        }
        const unsubscribe = $progress.subscribe((value) => {
          progress = value ?? 0;
          seek();
        });
        return () => {
          unsubscribe();
          video.removeEventListener("loadedmetadata", seek);
          video.removeEventListener("seeked", seek);
        };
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
      const seek = () => {
        if (video.readyState < READY_STATE.HAVE_METADATA) {
          return;
        }
        if (video.seeking) {
          video.addEventListener("seeked", seek, { once: true });
          return;
        }
        if (!video.paused) {
          video.pause();
        }
        if (Number.isNaN(video.duration)) {
          return;
        }
        const duration = Number.isFinite(video.duration) ? video.duration : 60;
        video.currentTime = Math.min(1, Math.max(0, progress)) * duration;
      };
      video.addEventListener("loadedmetadata", seek);
      seek();
      return () => {
        video.removeEventListener("loadedmetadata", seek);
        video.removeEventListener("seeked", seek);
      };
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
