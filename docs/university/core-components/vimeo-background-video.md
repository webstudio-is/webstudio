---
description: Learn how to use the Vimeo Component as a background video on your site.
---

# ▶ Vimeo Background Video

{% embed url="https://vimeo.com/844215259" %}

## Here is how you can use the Vimeo Component as a background video on your site:

1. Start by adding a Box component (Main Container) to your site and set its position to “Relative.” ![Vimeo background image step 1](../../.gitbook/assets/vimeo-bg-video-step-1.avif)
2. Add a Vimeo component inside the Main Container.

   <figure><picture><source srcset="../../.gitbook/assets/vimeo-bg-video-step-2-dark.png" media="(prefers-color-scheme: dark)"><img src="../../.gitbook/assets/vimeo-bg-video-step-2-light.png" alt="Navigator showing Vimeo inside Main Container" width="240"></picture></figure>

3. After this, add another Box component (Content) inside the container and set its position to “Absolute.” This will stack the Content Box on top of the Vimeo instance. ![Vimeo background image step 3](../../.gitbook/assets/vimeo-bg-video-step-3.avif)
4. Now you can add any other content, like headings and paragraphs, to your Content Box, and it will be displayed over the background video.

   <figure><picture><source srcset="../../.gitbook/assets/vimeo-bg-video-step-4-dark.png" media="(prefers-color-scheme: dark)"><img src="../../.gitbook/assets/vimeo-bg-video-step-4-light.png" alt="Navigator showing Content with heading and paragraph beside Vimeo" width="240"></picture></figure>

5. Select Vimeo and enter the video URL in **Settings**. Turn on **Auto Play**, **Muted** and **Loop**. Turn off **Show Controls** to hide Vimeo’s playback controls. **Background Mode** alone does not start the player.
6. Test playback in Preview. Browsers can block autoplay even with sound off. The player covers the **Preview Image** as soon as it loads, even if playback never starts. Keep important content readable without the video.

## Here are some other changes you can make to optimize it further:

1. If the video stops at the end or starts with sound, check **Loop** and **Muted** on the Vimeo instance.

   <figure><picture><source srcset="../../.gitbook/assets/vimeo-bg-video-step-6-dark.png" media="(prefers-color-scheme: dark)"><img src="../../.gitbook/assets/vimeo-bg-video-step-6-light.png" alt="Vimeo Settings with Loop and Muted enabled" width="240"></picture></figure>

2. To hide the loading indicator, select **Spinner** in the Navigator and turn off **Show** in Settings. The initial **Play Button** disappears when the player starts loading. Keep it visible if you turn off **Auto Play** so visitors can start the video.

   <figure><picture><source srcset="../../.gitbook/assets/vimeo-bg-video-step-7-dark.png" media="(prefers-color-scheme: dark)"><img src="../../.gitbook/assets/vimeo-bg-video-step-7-light.png" alt="Spinner settings with the Show toggle ready to turn off" width="240"></picture></figure>

## Related

- [Vimeo](vimeo.md) – Standard Vimeo embeds
- [YouTube](youtube.md) – YouTube video embeds
- [Image](image.md) – Static background images
