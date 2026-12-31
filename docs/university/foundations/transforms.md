---
description: >-
  CSS Transforms enable you to rotate, scale, skew, and translate elements to create dynamic visual effects.
icon: arrows-rotate
---

# Transforms

CSS Transforms allow you to visually manipulate elements by rotating, scaling, skewing, or moving them. They're powerful for creating interactive effects like hover animations and dynamic layouts.

## Accessing Transforms

1. Select an instance in the canvas
2. Open the **Style Panel** on the right
3. Scroll to the **Transforms** section (or search for "transform")
4. Click the **+** button to add a transform

<figure><picture><source srcset="../../.gitbook/assets/transforms-section-dark.png" media="(prefers-color-scheme: dark)"><img src="../../.gitbook/assets/transforms-section-light.png" alt="Transforms section with Rotate controls open and Z set to 8 degrees" width="500"></picture><figcaption><p>The Transforms section in the Style Panel</p></figcaption></figure>

## Transform Properties

### Translate

Move an element horizontally (X) or vertically (Y) without affecting the document flow:

- **translateX**: Move left (negative) or right (positive)
- **translateY**: Move up (negative) or down (positive)
- **translateZ**: Move forward/backward (for 3D effects)

### Rotate

Choose **Rotate** and enter an angle like `45deg`. To rotate around a specific axis, enter `x 30deg`, `y 45deg`, or `z 90deg`. You can also use a CSS variable, such as `x var(--angle)`.

New rotations use the CSS `rotate` property. If you see three separate X, Y and Z fields, the rotation was saved as a list of `transform` functions. You can keep editing those fields without converting the rotation.

### Scale

Resize an element:

- **scaleX**: Stretch horizontally
- **scaleY**: Stretch vertically
- **scale**: Uniform scaling (1 = original, 2 = double, 0.5 = half)

### Skew

Tilt an element:

- **skewX**: Slant horizontally
- **skewY**: Slant vertically

### Transform Origin

Set the point around which transforms occur (default is center):

- **transform-origin**: e.g., `top left`, `center`, `50% 50%`

## Combining Multiple Transforms

CSS combines the individual properties in the order `translate`, `rotate`, `scale`, followed by the `transform` functions. The order you add them in the Style Panel doesn't change this. With unequal X and Y scales, a new rotation can look different from one saved in `transform`.

## Common Use Cases

### Card Hover Effect

Create an interactive card that lifts on hover:

1. Add a Box element and style it as a card
2. Add a subtle `box-shadow`
3. Select the **Hover** state from the States dropdown
4. Add transforms:
   - `translate: 0 -8px` (lift the card)
   - `rotate: 2deg` (slight tilt)
5. Switch back to the default state
6. Add `transition: translate 0.3s ease, rotate 0.3s ease`

### Button Scale Effect

Make buttons feel tactile:

1. Select your button
2. In the Hover state, add `scale: 1.05`
3. Add `transition: scale 0.2s ease` on the default state

### Rotating Icons

Create spinning icons for loading states:

1. Select an icon
2. Add `rotate: 360deg` in an animation or hover state

## Transforms with Transitions

Transforms are most effective when combined with [CSS Transitions](animations.md#css-transitions) for smooth animations:

1. Apply the transform on the target state (hover, focus, etc.)
2. Apply the **transition** on the default state
3. Choose the property you changed. Use `rotate` for a new rotation and `transform` for the separate X, Y and Z fields or skew.

{% hint style="info" %}
**Tip:** For hover effects, always add the transition on the default state, not the hover state. This ensures smooth animation both on hover and when the cursor leaves.
{% endhint %}

## Z-Index with Transforms

When lifting elements with translateY on hover, you may want them to appear above siblings:

1. Set `position: relative` on the element
2. On hover, increase `z-index` (e.g., `z-index: 10`)

## Performance Considerations

Transforms are GPU-accelerated, making them ideal for animations:

- Prefer `transform: translate()` over `top/left` for movement
- Prefer `transform: scale()` over `width/height` for resizing
- These properties don't trigger layout recalculation, resulting in smoother 60fps animations

## Related

- [Animations](animations.md) – Create scroll-driven and interactive animations
- [CSS variables](css-variables.md) – Define reusable style values
- [Animation Group](../core-components/animation-group.md) – Container for scroll-driven animations
- [Anatomy of the Webstudio builder](anatomy-of-the-webstudio-builder.md) – Learn about the Style Panel
