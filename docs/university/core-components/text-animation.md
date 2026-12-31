---
description: Reveal a heading or paragraph one character, word or phrase at a time.
icon: t
---

# Text Animation

Use **Text Animation** to animate parts of a sentence without creating a separate element for each word.

## Fade in a heading word by word

1. Add an [Animation Group](animation-group.md). Place **Text Animation** directly inside it, then put a [Heading](heading.md) inside Text Animation.
2. Select Text Animation and open **Settings**. Set **Split By** to `space` and **Sliding Window** to `1`.
3. Select the group. Under **Animations**, click **+** and choose **Fade in**.
4. Scroll through the heading in Preview. Increase **Sliding Window** to `3` to let the next word start fading in before the previous one finishes.

## Settings

### Split by

Text Animation splits text inside nested elements too. Choose how to divide it.

- `char` animates individual characters. This is the default.
- `space` animates words and keeps the spaces between them.
- `symbol "#"` or `symbol "~"` separates phrases and removes the separator during the animation. For example, use `Design #with confidence` to animate two phrases. The space before `#` keeps the words apart.

### Sliding window

The default is `5`. Set it to `0` for an instant typewriter effect. Values above `0` and up to `1` animate one part at a time. Larger values overlap parts.

### Easing

**Easing** controls how each part changes within its turn. Start with `linear` for an even pace or try `easeOut` for a softer finish. Scrolling backward reverses the timing.

## Structure

In the Navigator, check for **Animation Group** → **Text Animation** → **Heading**. You can also use a Paragraph, Text or another element with text inside it.

## Under the hood

Webstudio wraps each part in a temporary `<span>`. With `space` selected, “Hello World” has two animated spans and a space between them. The space stays visible and takes no turn in the sequence.

## Usage notes

Set the final readable styles in the Style Panel. Choose the effect, such as a fade or slide, on the parent Animation Group.

## Related

- [Animation Group](animation-group.md)
- [Stagger Animation](stagger-animation.md)
- [Paragraph](paragraph.md)
