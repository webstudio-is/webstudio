---
description: Animate a sequence of cards, images or other elements.
---

# 👨‍👨‍👦‍👦 Stagger Animation

Use **Stagger Animation** to apply the same effect to several elements in sequence.

## Reveal a row of cards

1. Add an [Animation Group](animation-group.md) and place **Stagger Animation** directly inside it.
2. Place each card directly inside Stagger Animation. If you put all the cards inside one Box, they animate together as a single item.
3. Select the group. Under **Animations**, click **+** and choose **Fly in**.
4. Preview the page and scroll through the cards. Select Stagger Animation and change **Sliding Window** to `2` to overlap the movement of neighboring cards.

## Sliding window

- `0` switches each item instantly when its turn arrives.
- `1` animates one item at a time. This is the default.
- Larger values overlap items. With `3`, up to three cards move at once.

## Easing

**Easing** controls the pace of each item. Leave it at `linear` for an even pace or try `easeOut` to slow each card near the end. Scrolling backward reverses the timing.

## Structure

In the Navigator, check for **Animation Group** → **Stagger Animation** → one instance per item. Each item can contain its own images, text and buttons.

## Usage notes

Use the Style Panel to set each card’s final appearance. Edit the keyframes on the parent Animation Group to change the effect for every card.

## Related

- [Animation Group](animation-group.md)
- [Text Animation](text-animation.md)
- [Collection](collection.md)
