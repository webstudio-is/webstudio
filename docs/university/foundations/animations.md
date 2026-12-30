---
description: Choose how to animate text, elements and media in Webstudio.
icon: arrow-up-big-small
---

# Animations

Choose what starts the effect and what should change.

## Core features

- To animate a change between two styles, such as a button changing color on hover, use [CSS transitions](#css-transitions).
- To reuse a sequence of styles on several elements, use [CSS keyframes](css-keyframes.md).
- To follow scrolling or start an effect when an element comes into view, use an [Animation Group](../core-components/animation-group.md).

## Key components

Add an **Animation Group** around the elements you want to animate. Place [Text Animation](../core-components/text-animation.md) directly inside the group to reveal words or letters. Use [Stagger Animation](../core-components/stagger-animation.md) to reveal a series of cards or images.

Webstudio uses the [Web Animations API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Animations_API). Explore [scroll-driven examples](https://scroll-driven-animations.style/) to see how scrolling controls the timing.

## Animate media

Each of these components can play independently or follow an Animation Group.

- [Video](../core-components/video.md#control-playback-on-scroll) plays a video file or moves through it as you scroll.
- [Lottie](../core-components/lottie.md) plays a JSON or `.lottie` animation. You can control a range of frames or change text and colors in the file.
- [Rive](../core-components/rive.md) plays an interactive `.riv` file. Connect individual properties to different animations.
- [Shader](../core-components/shader.md) draws an effect such as a moving gradient. Choose a preset or supply your own code.

To show a percentage or change another property as the animation runs, [bind it to the group’s progress](../core-components/animation-group.md#bind-a-property-to-an-animation).

## Animation tutorials

| Tutorial                                                                     | Description                                  |
| ---------------------------------------------------------------------------- | -------------------------------------------- |
| [Scroll Animations 101](https://www.youtube.com/watch?v=vleipSDU_Xo)         | Introduction to scroll-driven animations     |
| [Parallax Animation 101](https://www.youtube.com/watch?v=Hzdnlz67nvQ)        | Create depth with parallax scrolling effects |
| [Fade in Animation 101](https://www.youtube.com/watch?v=ZDxwKJ_yh0A)         | Basic fade-in effects on scroll              |
| [Hero Page Load Animation](https://www.youtube.com/watch?v=RDQLbUqarUM)      | Animate hero sections on page load           |
| [Stagger Animations](https://www.youtube.com/watch?v=8y2n8qEkv94)            | Create cascading animation sequences         |
| [Animation Subject Options](https://www.youtube.com/watch?v=QQLNIeUQxPI)     | Understanding animation subjects and options |
| [Advanced Scroll Animation](https://www.youtube.com/watch?v=h8dhdb6bmWw)     | Complex scroll-driven animation techniques   |
| [Scroll-Driven Text Animations](https://www.youtube.com/watch?v=UM8WNeqWWqM) | Animate text as users scroll                 |
| [Perfecting Animation Ranges](https://www.youtube.com/watch?v=c_ObDvsYOnk)   | Fine-tune start/end points                   |

## CSS transitions

1. Select an element in its normal state. In the Style Panel, open **Transitions** and click **+**.
2. Set **Property** to `background-color` and **Duration** to `200ms`.
3. Switch to the `:hover` state and choose a different background color. Preview the page and move the pointer over the element and away again.

### Hover animations

To change a child when you hover over its parent, set a CSS variable on the parent and change it in the parent’s `:hover` state. Use that variable in the child’s styles. See [Parent-child interactions](css-variables.md#parent-child-interactions).

## CSS keyframes and animations

For reusable CSS `@keyframes` animations—such as entrance, exit, and interactive component states—author named definitions in the **Keyframes** section on **Global Root**, then apply them with per-element playback settings in the Style Panel's **Animations** section. See [CSS keyframes](css-keyframes.md).

<figure><picture><source srcset="../../.gitbook/assets/global-keyframes-list-dark.png" media="(prefers-color-scheme: dark)"><img src="../../.gitbook/assets/global-keyframes-list-light.png" alt="Global Root’s Keyframes section lists reusable animations, including fade-in, fade-out and shared-fade." width="240"></picture></figure>

## Related

- [Animation Group](../core-components/animation-group.md)
- [CSS keyframes](css-keyframes.md)
- [Transforms](transforms.md)
- [Reduced motion](../core-components/animation-group.md#reduced-motion)
