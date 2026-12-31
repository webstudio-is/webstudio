---
description: Play a video file on its own or control playback with an Animation Group.
---

# 🎥 Video

Use **Video** for a file you upload or host yourself. For a video hosted on [YouTube](youtube.md) or [Vimeo](vimeo.md), use the matching component.

## Overview

Video uses the browser’s native [video player](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/video). It can play on demand, loop behind a section or follow a visitor’s scroll position.

## Basic usage

1. Open **Components** and add **Video** from **Media**.
2. In **Settings**, choose a file under **Source** or paste a direct video URL.
3. Leave **Controls** on so visitors can play, pause and seek. New videos play inline and use `metadata` for **Preload**.

## Properties

| Setting or attribute | What it controls |
| --- | --- |
| **Source** | The uploaded file or direct URL. |
| **Controls** | Shows the browser’s playback controls. |
| **Auto Play** | Requests playback as soon as the video is ready. |
| **Muted** | Starts with the audio off. |
| **Loop** | Restarts the video when it ends. |
| `playsinline` | Requests inline playback on mobile devices. |
| **Preload** | Suggests how much data to load in advance. |
| **Width** and **Height** | Set the video’s dimensions. Use the Style Panel to size it relative to its container. |
| `poster` | Shows a still image before playback. |
| **Progress** | **Progress** sets the playback position from `0` (start) to `1` (end). |
| **Paused** | Turn **Paused** on to pause or off to play; leave it unset to use **Auto Play**. |

## Video formats

The file picker accepts `.mp4`, `.webm`, `.mpg`, `.mpeg` and `.mov`. Start with MP4 encoded with H.264 for broad compatibility. Check playback on the devices your visitors use. A browser can recognize a file extension without supporting the way the video was encoded.

## Autoplay requirements

### Autoplay with sound

Browsers often block playback with sound until the visitor interacts with the page. Leave **Controls** on so visitors can start the video themselves.

### Autoplay muted ✓

Turn on **Muted** and **Auto Play** for silent playback. Keep inline playback enabled on mobile. Browsers can still block autoplay, so choose a poster that works on its own.

## Control playback on scroll

1. Add an [Animation Group](animation-group.md) and place Video inside it. You can nest Video inside a Box. If Video is inside a Slot, put the group inside the same Slot.
2. In the group’s **Animations** section, click **+** and choose **New animation**. Name the group **Animation Group Outer** and its animation **Fade**. Leave **Duration** on `auto` so scrolling controls progress.
3. Select Video.

- Bind **Progress** to `animationGroupOuter.Fade.progress` to scrub.
- To play while a scroll or view animation is in range, set its **Fill mode** to **None**, leave the player’s **Progress** unset, and bind **Paused** to `animationGroupOuter.Fade.currentIteration == null`. For a duration animation, bind **Paused** to `animationGroupOuter.Fade.playState !== "running"`. Turn on **Muted** to help browsers allow playback without a click.

**Progress** takes priority over **Paused**.

## Background video

1. Give a Box a height, set `position: relative` and hide overflow.
2. Add Video inside it. Set `position: absolute`, `inset: 0`, `width: 100%`, `height: 100%` and `object-fit: cover`. The video fills the Box and crops at the edges.
3. Turn on **Muted**, **Auto Play** and **Loop**.
4. Put any foreground content in a second Box with `position: relative` and `z-index: 1`. Keep a way to pause the video within reach.

## Preload options

**Preload** tells the browser how much to download before playback. Choose `none` to request no advance download, `metadata` for details such as dimensions and duration, or `auto` to let the browser decide. Autoplay can override this preference.

## Responsive video

### Maintain aspect ratio

Set `width: 100%` and `height: auto` to preserve the video’s own proportions. For a fixed 16:9 frame, put Video inside a Box with `aspect-ratio: 16 / 9`. Set the video’s width and height to `100%`. Choose `object-fit: contain` to show the full frame or `cover` to crop it.

### Different sources for breakpoints

Video has one **Source**. To offer alternative formats or different files for different screen sizes, use [HTML Embed](html-embed.md) with a `<video>` element and multiple [source elements](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/source).

## Poster image

In **Properties & attributes**, click **+**, add `poster` and enter an image URL. Choose a small image with the same aspect ratio as the video to avoid a visible jump when playback starts.

## Performance tips

- Trim unused footage and compress the file with a tool such as HandBrake or FFmpeg.
- For videos far down the page, try **Preload** set to `none` and use a poster. Playback may take longer to start.
- For a hosted video, use a direct file URL from a host that supports seeking. Check that dragging the playhead works without downloading the entire file first.

## Accessibility

Give visitors controls to pause motion and adjust sound. Avoid unexpected audio and offer a still alternative to continuous background motion.

Connected playback follows the group’s [reduced motion settings](animation-group.md#reduced-motion). A standalone video can still autoplay when visitors prefer reduced motion. Leave **Auto Play** off if you want visitors to choose when to start it.

For spoken content, provide captions and a transcript. To attach a WebVTT caption file, use [HTML Embed](html-embed.md) and put a [caption track](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/track) inside the video element.

## When to use

Choose Video when you manage the file and want native playback or scroll control. Choose [YouTube](youtube.md) or [Vimeo](vimeo.md) when you want the hosting platform’s player. For a looping Vimeo backdrop, use [Vimeo Background Video](vimeo-background-video.md).

## Related components

- [Animations](../foundations/animations.md)
- [Animation Group](animation-group.md)
- [Vimeo Background Video](vimeo-background-video.md)
- [HTML Embed](html-embed.md) for custom video markup with multiple sources or caption tracks
