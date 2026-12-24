import { createProgressAnimation } from "./shared/create-progress-animation";

/**
@todo: TEMPORARY
# How to Make Videos Work in Animations

To enable fast seeking during animations, increase keyframe frequency—e.g., place one every 30 frames:

`ffmpeg -i viking.mp4 -c:v libx264 -g 30 -keyint_min 30 -sc_threshold 0 viking-seek.mp4`

Then upload the result manually to your assets bucket:

`https://dash.cloudflare.com/4453161ad26e32a617c6c6d4b837c9d9/r2/default/buckets/workers-preview-static-assets`

Use the asset's path as the URL (omit the `/public` prefix).

Don’t forget to allow CORS by setting the `Access-Control-Allow-Origin` header:

`https://dash.cloudflare.com/4453161ad26e32a617c6c6d4b837c9d9/wstd.work/rules/overview?type=http_response_headers_transform`


To create sprites

Use `ffmpeg -i viking.mp4 -vf "scale=240:-1,tile=30x5" sprite.jpg`

*/

export const VideoAnimation = createProgressAnimation<{
  timeline?: boolean;
}>();
const displayName = "VideoAnimation";
VideoAnimation.displayName = displayName;
