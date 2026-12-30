---
description: Animate elements as they enter the viewport or as visitors scroll.
---

# 🎬 Animation Group

Use an **Animation Group** to animate its direct children as they enter or leave the visible area, or as a page or container scrolls.

## Fade in an element

1. Add **Animation Group** from **Components**. Place the element you want to reveal directly inside the group.
2. Select the group and open **Settings**. Click **+** next to **Animations** and choose **Fade in**.
3. Scroll the element into view. Leave **Duration** on `auto` to reverse the fade when you scroll back. Set it to `400ms` to finish the fade even if you stop scrolling.
4. To change what drives the animation, open the three-dot menu beside **Animations**. To change the effect or timing, click the animation’s name.

## Settings

### Run on canvas

By default, animations only run on the canvas when the Animation Group is selected in the navigator. Enable this setting to preview animations while designing other elements.

### Type

Choose between two animation trigger types:

- **View-based** – Triggers when an element enters or exits the viewport. Ideal for entrance and exit animations that respond to element visibility.
- **Scroll-based** – Progresses based on scroll position, perfect for scroll indicators.

Changing **Type** keeps your animations but resets **Range start** and **Range end**. Switching to `scroll` clears the subject and insets. Switching to `view` clears the scroll source. Switching back does not restore those settings.

### Axis

Defines which scroll direction controls the animation:

- **Y-axis** – Vertical scrolling (default).
- **X-axis** – Horizontal scrolling.

### Scroll source (for scroll-based animations)

Select which scrollable container drives the animation:

- **Nearest** – Uses the closest scrolling container affecting the element.
- **Root** – Uses the main document scroll.
- **Closest** – Uses the nearest ancestor element with scrolling enabled.

### Subject (for view-based animations)

Choose **Self** to follow each animated child. Choose an ancestor to give the children a shared reference, such as the section containing them.

### Inset

For a vertical animation, **Top inset** and **Bottom inset** move the edges of the visible area used to calculate progress. For a horizontal animation, use **Left inset** and **Right inset**.

Positive values shrink this area. For example, set **Bottom inset** to `100px` to start an entry effect 100 pixels above the bottom edge as you scroll down. Negative values extend the area beyond the visible edge.

Leave both values on `auto` to use the child’s `view-timeline-inset` or the scroll container’s `scroll-padding`.

### Animations (breakpoint control)

Each animation in the Animation Group can be enabled or disabled per breakpoint. This is useful for:

- Disabling complex animations on mobile for performance
- Creating different animation experiences across screen sizes
- Showing simpler animations on smaller screens while keeping rich effects on desktop

To control animation visibility at a breakpoint:

1. Select a breakpoint in the canvas
2. Hover over an animation in the list
3. Click the eye icon to toggle visibility

When disabled at a breakpoint, the animation won't run, but the element still displays in its final "in" state (as designed on the canvas).

<figure><picture><source srcset="../../.gitbook/assets/animation-group-disable-breakpoint-dark.png" media="(prefers-color-scheme: dark)"><img src="../../.gitbook/assets/animation-group-disable-breakpoint-light.png" alt="Fade in animation row with its breakpoint visibility toggle" width="240"></picture><figcaption><p>Hover over an animation to reveal the visibility toggle for the current breakpoint</p></figcaption></figure>

### Debug mode

Turn on **Debug** to see progress on the design canvas. The overlay stays hidden on the published site. Debug mode is experimental. Check complex animations in Preview too.

## Define your animation

### Animation presets

Choose **New animation** to start with an empty keyframe or use a preset as a starting point.

### View-based animation presets

- **Fade in** and **Fade out** change opacity as the element enters or leaves the visible area.
- **Fly in** and **Fly out** move the element into or out of position.
- **Wipe in** and **Wipe out** reveal or hide the element by changing its visible area.
- **Parallax in** and **Parallax out** move the element at a different speed from the surrounding content.

### Scroll-based animation presets

Choose **Fade in** or **Fade out** to change opacity over a scroll range.

## Animation properties

Open an animation to give it a unique **Name**. This makes it easier to select the right animation when you connect a player or bind a property.

### Timing

- **Range start** and **Range end** – Define when the animation starts and stops, typically based on element position or scroll progress. See [Scroll-driven Animations](https://scroll-driven-animations.style/tools/view-timeline/ranges) for an interactive tool that explains the various options.
  - `entry` – Animates during the subject element entry (starts entering → fully visible)
  - `exit` – Animates during the subject element exit (starts exiting → fully hidden)
  - `contain` – Runs while the subject is fully visible or, if it’s taller than the viewport, while it covers the viewport.
  - `cover` – Animates entire time the subject element is visible (starts entering → ends after exiting)
  - `entry-crossing` – Animates as the subject element enters (leading edge → trailing edge enters view)
  - `exit-crossing` – Animates as the subject element exits (leading edge → trailing edge leaves view)
- **Duration** – Set a fixed time to play once when the animation reaches its starting point. You can replay it on the design canvas. Clear **Duration** to edit **Range end** again.
- **Delay** – Set a fixed delay before playback. Clear **Delay** to edit **Range start** again.
- **Iterations** – Set how many times the animation plays. For view and scroll animations, leave **Duration** empty to spread the repeats across the range. For example, set **Iterations** to `2` to play twice. Set **Duration** to use `infinite` for a continuous loop.
- **Fill mode** – Controls how an element appears before and after the animation:
  - `none` – Only displays its animation styles _during_ the animation.
  - `forwards` – Keeps the final animation styles after playback.
  - `backwards` – Applies the starting styles before playback.
  - `both` – Applies the starting styles before playback and keeps the final styles afterward.
- **Easing** – Defines the speed curve of the animation:
  - `linear` – Moves at a constant speed.
  - `ease-in` – Starts slow, then accelerates.
  - `ease-out` – Starts fast, then decelerates.

### Keyframes

- Define specific points in the animation timeline.
- Each keyframe can modify multiple CSS properties.
- Offset values determine when changes occur in the keyframe timeline. Use `0%` for the start of the timeline and `100%` for the end.

Animation Group timing supports direction, end delay, iteration start, and composite. Each keyframe also can set composite and easing. Choose a Global Root keyframe in the Keyframes row to use it instead of the inline keyframes. While the editor stays open, switching the name to `none` or adding a keyframe restores your inline keyframes. Closing the animation editor while a Global Root keyframe is selected discards the inline keyframes.

<figure><picture><source srcset="../../.gitbook/assets/animation-group-shared-keyframes-dark.png" media="(prefers-color-scheme: dark)"><img src="../../.gitbook/assets/animation-group-shared-keyframes-light.png" alt="The Parallax In animation has shared-fade selected under Keyframes, with Duration set to auto." width="240"></picture></figure>

In **Animation settings**, set **Scroll smoothing** to `500ms` to let the animation catch up over 500 milliseconds after scrolling stops. Use `0ms` for direct tracking or a CSS variable to share a value across animations. Smoothing is inactive with a fixed **Duration** or reduced motion.

<figure><picture><source srcset="../../.gitbook/assets/animation-group-scroll-smoothing-dark.png" media="(prefers-color-scheme: dark)"><img src="../../.gitbook/assets/animation-group-scroll-smoothing-light.png" alt="Animation settings for Parallax In show Scroll smoothing set to 500 ms." width="240"></picture></figure>

You can stack multiple animations on the same element by adding additional animations to your Animation Group. This enables complex, multi-step effects.

## Bind a property to an animation

Name a group **Animation Group Outer** in the Navigator and name an animation **Fade**. Inside the group, bind a property or text to `animationGroupOuter.Fade.progress`. Use brackets for names with spaces, such as `animationGroupOuter["Fade in"].progress`.

Each animated child and its descendants read that child's animation. Give nested groups distinct names so you can select either one. A Slot starts a separate scope.

| Read-only value | What you get |
| --- | --- |
| `progress` | [Eased progress](https://developer.mozilla.org/en-US/docs/Web/API/AnimationEffect/getComputedTiming) through the current iteration. Easing can take it below 0 or above 1. |
| `currentIteration` | The current iteration, starting at 0. |
| `overallProgress` | The browser's [overall progress](https://developer.mozilla.org/en-US/docs/Web/API/Animation/overallProgress) across iterations, when supported. Some browsers and scroll timelines don't provide it. |
| `playState` | `idle`, `running`, `paused` or `finished`. |

In the Builder and on a stopped canvas, `playState` starts as `idle`. With `backwards` or `both` fill, Webstudio uses the starting iteration and direction. Fractional starts with non-linear easing need browser timing. On a running page, values stay `undefined` until the element is near the viewport and the browser has set up the animation. A duration animation waiting for its trigger uses its starting values. Once it exists, `playState` can be available even when `progress` and `currentIteration` are `undefined`.

Outside the active range, **Fill mode** matters. With `backwards` or `both`, `progress` and `currentIteration` can both be `0` before the range starts. With `forwards` or `both`, the final values can remain available after it ends. When the animated element moves far enough offscreen, Webstudio can clear all four values until it comes near the viewport again, even with fill enabled.

To show a percentage with a fallback, use `(animationGroupOuter.Fade.progress ?? 0) * 100`. This uses zero only when progress is unavailable. It preserves values below 0% or above 100% caused by easing.

To show or hide content based on progress, animate a Box and bind the visibility of an element inside it. Hiding the animated Box itself removes its animation and can make the visibility condition switch back and forth.

## Reduced motion

Animation Group entries are off by default when `prefers-reduced-motion: reduce` is active across duration, scroll, and view timelines. Webstudio does not automatically convert motion into a fade or strip movement properties.

To provide a reduced-motion alternative, add a `(prefers-reduced-motion: reduce)` [breakpoint](../foundations/breakpoints.md#example-reduced-motion) and use either approach:

- **Reusable alternative (Global Root `@keyframes`)** – Check existing Global Root `@keyframes` first, then define a reduced-motion `@keyframes` variant for the same animation name on **Global Root**. It replaces that keyframe definition across all widths for both CSS animations and Animation Group entries referencing it. See [CSS keyframes](../foundations/css-keyframes.md#reduced-motion).
- **One-off alternative** – Select the reduced-motion breakpoint and add or enable an Animation Group entry for that breakpoint only (disabled on **Base**, enabled on the reduced-motion breakpoint).

Explicitly disabling an Animation Group entry on the reduced-motion breakpoint always wins, even when a reduced-motion Global Root `@keyframes` variant exists.

## Structure

A group animates its direct children. Put several elements in one Box inside the group to animate them as a unit. Place them side by side inside the group to give each its own progress with **Subject** set to **Self**.

## Helper animation components

Place [Text Animation](text-animation.md) or [Stagger Animation](stagger-animation.md) directly inside the group. Put the text or repeated items inside the helper. Edit the effect on the group and the sequence on the helper.

## Connect a player

Place [Video](video.md#control-playback-on-scroll), [Lottie](lottie.md), [Rive](rive.md) or [Shader](shader.md) anywhere inside the group. Bind the setting you want to change to a named animation. A player inside a Slot can only use groups inside that Slot.

Choose **New animation** if you only need timing; you can leave the keyframes empty. For existing video wrappers, see [Video Animation](video-animation.md).

## CSS input fields

The input fields support various units (`px`, `%`, `vh`, `dvh`, `lvh`, etc.), CSS functions (`calc()`, `clamp()`, etc.), or `"auto"` for default values, and [CSS variables](../foundations/css-variables.md).

Additionally, two special CSS variables are automatically exposed:

- `--index`: Represents the current child's position in the Animation Group sequence (0, 1, 2, etc.).
- `--total`: Represents the total number of children in the Animation Group.

These variables are useful for advanced animation patterns, such as:

- Creating unique rotations for each child element using `calc(var(--index) * 45deg)`.
- Applying varying translations with `calc(var(--index) * 100px)`.
- Adjusting animations relative to the total number of elements, like `calc(100% / var(--total))` for evenly distributed effects.

You can use these variables anywhere in descendant elements or pass them as parameters to nested animations, enabling complex, coordinated motion effects.

## Mental model and design patterns

### Mental model

Design the readable state in the Style Panel. If a card should finish slightly rotated, for example, set `rotate: 3deg` on the card.

- To fade in, set `opacity: 0` at 0% and use **Fill mode** `backwards`. The card starts hidden and fades to its normal opacity.
- To fade out, set `opacity: 0` at 100% and use **Fill mode** `forwards`. The card fades from its normal opacity and stays hidden afterward.

A single keyframe works in both cases because the browser uses the element’s normal style for the missing endpoint.

| Effect | Style Panel | Keyframe at 0% |
| --- | --- | --- |
| Fade in | Default opacity | `opacity: 0` |
| Turn into place | `rotate: 3deg` | `rotate: 50deg` |
| Rise into place | Default position | `translate: 0 200px` |
| Grow a shadow | `box-shadow: 0 0 50px 100px black` | `box-shadow: 0 0 25px 50px black` |

## Design patterns

### Direct style animation pattern

Animate a property such as `opacity` directly when the whole child should change. Nest another group inside the child if a descendant needs its own timing.

### Custom property animation pattern

Animate a [CSS variable](../foundations/css-variables.md) on the direct child and use it in the styles of several descendants. This lets one group drive multiple effects. See [Use CSS variables](#use-css-variables) for an example.

## Examples

### Move a row sideways as you scroll down

1. On a vertically scrolling page, make a section `300dvh` tall. Add a Box at the top. Set `position: sticky`, `top: 0`, `height: 100dvh` and `overflow: clip` on the Box.
2. Inside the sticky Box, add an Animation Group. Put a row directly inside the group and set its width to `200%`.
3. Set **Type** to `view`, keep the Y axis and choose the tall section as **Subject**. Set **Top inset** and **Bottom inset** to `0px`.
4. Add **New animation** and leave **Duration** empty. Set **Range start** to `contain 0%` and **Range end** to `contain 100%`. The animation runs while the section covers the viewport.
5. Set `translate: 0 0` at 0%. Add a keyframe at 100% and set `translate: -50% 0`. The row moves left by half its own width while the Box stays pinned.

For a vertical pan, replace the row with a tall image and end with `translate: 0 calc(-100% + 100dvh)`. The percentage uses the image’s own height. If the image starts at the top of the Box, is taller than the Box and the visible area is exactly `100dvh` high, their bottom edges line up at the end.

### Match a fade to parallax

A translated image can still be below the viewport when its subject starts entering. If the fade starts too soon, use **Set custom range** to move its **Range start** from `entry 0%` to `entry 25%`. Or set opacity to `0` at both 0% and 25%, then to `1` at 100%. Change the group’s insets if you want to adjust the viewing area for all its animations.

### Reveal an image with a wipe

Animate `clip-path` from `inset(0 100% 0 0)` to `inset(0)`. Set both keyframes, or set `clip-path: inset(0)` in the Style Panel and define only the 0% keyframe. With the default `none`, the clipping shape changes abruptly.

### Combine effects

Stack a fade and a slide in one group to animate the same children over different ranges. To slide a card and fade only its caption, wrap the card in one group and the caption in another inside the card.

### Choose what starts the animation

- Leave **Duration** empty in a view animation to follow scrolling in both directions.
- Set **Duration** to `400ms` to start a timed reveal at **Range start**. The reveal continues even if you stop scrolling.
- For a hover or focus effect, apply a [CSS keyframe animation](../foundations/css-keyframes.md) to the element’s `:hover` or `:focus` state.

### Use CSS variables

Set `--distance: 80px` on a card and override it with `24px` at a smaller breakpoint. Animate from `translate: 0 var(--distance)` to `translate: 0 0` to reuse the same keyframes at both sizes.

To animate a descendant, set `--reveal: 1` on the card and `opacity: var(--reveal)` on its caption. Make the card a direct child of the Animation Group and animate `--reveal` from `0` to `1`. The caption inherits the changing value. For a smooth fade, use a browser that supports `CSS.registerProperty()`.

## Related

- [Stagger Animation](stagger-animation.md) – Stagger animations across multiple children
- [Text Animation](text-animation.md) – Split text for character/word animations
- [Video](video.md#control-playback-on-scroll) – Control video playback with scroll
- [Animations](../foundations/animations.md) – Animation concepts and workflows
- [CSS keyframes](../foundations/css-keyframes.md) – Reusable Global Root `@keyframes` and reduced-motion variants
