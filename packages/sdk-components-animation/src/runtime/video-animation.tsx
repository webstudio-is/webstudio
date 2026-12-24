import { createProgressAnimation } from "./shared/create-progress-animation";

/**
@todo: TEMPORARY
# How to Make Videos Work in Animations

To enable fast seeking during animations, increase keyframe frequency—e.g., place one every 30 frames:

`ffmpeg -i input.mp4 -c:v libx264 -g 30 -keyint_min 30 -sc_threshold 0 input-seek.mp4`

Upload the encoded video to your static asset host and allow CORS by setting the `Access-Control-Allow-Origin` response header.

To create sprites:

`ffmpeg -i input.mp4 -vf "scale=240:-1,tile=30x5" sprite.jpg`

*/

export const VideoAnimation = createProgressAnimation<{
  timeline?: boolean;
}>();
const displayName = "VideoAnimation";
VideoAnimation.displayName = displayName;
