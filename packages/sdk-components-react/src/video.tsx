import {
  forwardRef,
  type ElementRef,
  type ComponentProps,
  useEffect,
  useId,
  useContext,
} from "react";
import {
  type PlayerProgressProps,
  type PlayerSettings,
  AnimationGroupContext,
  resolveGroup,
  subscribeToPlayback,
} from "./player-progress";
import { ReactSdkContext } from "@webstudio-is/react-sdk/runtime";

export const defaultTag = "video";

// To avoid composing refs
const videoIdAttribute = "data-ws-video-id";

const READY_STATE = {
  HAVE_NOTHING: 0,
  HAVE_METADATA: 1,
  HAVE_CURRENT_DATA: 2,
  HAVE_FUTURE_DATA: 3,
  HAVE_ENOUGH_DATA: 4,
};

export const Video = forwardRef<
  ElementRef<typeof defaultTag>,
  ComponentProps<typeof defaultTag> &
    PlayerProgressProps &
    PlayerSettings & {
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
      ...props
    },
    ref
  ) => {
    const id = useId();
    const ancestor = useContext(AnimationGroupContext);
    const controller = legacyProgress
      ? undefined
      : resolveGroup(ancestor, group);
    const videoIdProps = {
      [videoIdAttribute]: id,
    };
    const { videoLoader } = useContext(ReactSdkContext);

    // fallback to provided src
    const src =
      srcProp && videoLoader ? videoLoader({ src: srcProp }) : srcProp;

    useEffect(() => {
      if (!controller && !(legacyProgress && legacyVisible)) {
        return;
      }

      const video = document.querySelector(`[${videoIdAttribute}="${id}"]`);

      if (video === null) {
        return;
      }

      if (false === video instanceof HTMLVideoElement) {
        return;
      }

      const source = controller?.connect(video, animation);
      const $progress = legacyProgress ?? source?.$progress;
      const $visible = legacyVisible ?? source?.$visible;
      if (!$progress || !$visible) {
        return;
      }

      // Safari IOS does not seek video without play called at least once
      // this is in case autoPlay is not set
      video.play().catch(() => {
        /**/
      });
      video.pause();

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
      id,
      controller,
      src,
      animation,
      timeline,
    ]);

    return (
      <video
        src={src}
        {...props}
        autoPlay={controller ? false : props.autoPlay}
        {...videoIdProps}
        ref={ref}
      >
        {children}
      </video>
    );
  }
);

Video.displayName = "Video";
