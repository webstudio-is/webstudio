---
description: Maintain an existing Video Animation wrapper or switch to Video.
---

# 🎥 Video Animation (deprecated)

Use [Video](video.md#control-playback-on-scroll) for new scroll animations. Existing Video Animation wrappers still work.

## Structure

In the Navigator, look for **Animation Group** → **Video Animation** → **Video**. Keep each one directly inside the previous one.

## Settings

- Select **Animation Group** to adjust the timing and range.
- Select **Video** to change the source or playback settings. Leave **Progress** and **Paused** unset on Video so the wrapper controls playback.

### Timeline

The wrapper follows the first animation the group sends it. Select **Video Animation** to turn **Timeline** on for frame-by-frame control or off for regular playback triggered by the group.

## Usage notes

For playback across the whole visible range, use a view animation with **Range start** at `cover 0%` and **Range end** at `cover 100%`. Short videos with frequent video keyframes seek more smoothly.

## Switch to Video

1. Note the wrapper’s **Timeline** setting and the animation you want to use.
2. Move Video out of the wrapper and into the same Animation Group.
3. When replacing the wrapper, bind **Progress** if **Timeline** was on, or **Paused** if it was off.
4. Preview the video as you scroll into and out of the range. The wrapper can start playing on its first update; the [**Paused** example](video.md#control-playback-on-scroll) waits until progress is between 0 and 1.
5. Remove the empty wrapper after checking the layout and playback.

## Related

- [Video](video.md)
- [Animation Group](animation-group.md)
- [Animations](../foundations/animations.md)
