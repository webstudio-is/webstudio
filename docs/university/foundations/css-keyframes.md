---
description: Define reusable named CSS @keyframes on Global Root and apply them to elements from the Style Panel Animations section.
---

# 🎞️ CSS keyframes

Define reusable CSS [`@keyframes`](https://developer.mozilla.org/en-US/docs/Web/CSS/@keyframes) on **Global Root** and apply them to any element with the Style Panel's **Animations** section. Keyframes use standard CSS names shared across the project, while each element keeps its own playback settings.

## When to use

- **CSS keyframes** — reusable keyframe animations triggered by load, state changes (`:hover`, `:focus`, `[data-state]`), or class/attribute toggles (such as Radix UI open and exit states).
- **CSS transitions** — simple two-state interpolations between property values. See [CSS Transitions](animations.md#css-transitions).
- **Animation Group** — scroll-driven and view-timeline animations. See [Animations](animations.md).

## Author keyframes on Global Root

Keyframe definitions live only on **Global Root** using its **Local** style source. Design Tokens, Tag styles, and non-root elements cannot own `@keyframes`.

1. Select **Global Root** in the Navigator.
2. Confirm the **Local** style source is active in the Style Panel.
3. Open the **Keyframes** section and click **+** to add a definition.
4. Enter a valid, unique CSS identifier for the keyframe name.
5. Edit keyframe stops in the stop editor, including stop offsets, per-stop easing (`animation-timing-function` on stops before `100%`), transforms, and CSS properties.

<figure><picture><source srcset="../../.gitbook/assets/shared-fade-keyframes-dark.png" media="(prefers-color-scheme: dark)"><img src="../../.gitbook/assets/shared-fade-keyframes-light.png" alt="The shared-fade editor lists 0% and 100% keyframes. The selected 0% keyframe has opacity set to 0.2." width="480"></picture></figure>

When a project has more than 20 global keyframes, the **Keyframes** list shows 20 definitions at a time. Select **Show more** at the bottom of the list to reveal up to 20 additional definitions per click.

### Rename, find usages, and delete

- **Rename** — edits the keyframe name across its breakpoint definitions and updates matching Webstudio style declarations.
- **Find usages** — select **Find usages** inside the keyframe editor to open the Command Panel search for matching usages while keeping the editor open.
- **Delete or reset** — deleting the last definition of a referenced keyframe (or resetting the **Keyframes** section when definitions are referenced) opens a confirmation dialog listing affected keyframe names and usage counts, with a **Find usages** action to inspect them.

{% hint style="info" %}
Renaming a keyframe updates matching Webstudio style declarations. Deleting a keyframe does not change `animation-name` declarations, so those references stop resolving. References inside HTML Embed `<style>` blocks, external stylesheets, or JavaScript are not rewritten when a keyframe is renamed.
{% endhint %}

### Breakpoint and reduced-motion definitions

You can define breakpoint-specific variants of the same keyframe name on **Global Root**, including on a `(prefers-reduced-motion: reduce)` condition breakpoint. Because `@keyframes` are stateless, edits in the **Keyframes** section are always saved statelessly for the selected breakpoint regardless of any active state.

## Apply animations to elements

Any element can reference Global Root keyframes in the Style Panel's **Animations** section (located after **Transitions**).

1. Select the element (or Token / Tag style) you want to animate.
2. Open the **Animations** section and click **+** to add an animation entry. New entries start collapsed.
3. Click an entry to edit its playback fields:
   - **Duration** (`animation-duration`)
   - **Delay** (`animation-delay`)
   - **Easing** (`animation-timing-function`)
   - **Iterations** (`animation-iteration-count`)
   - **Direction** (`animation-direction`)
   - **Fill mode** (`animation-fill-mode`)
   - **Composition** (`animation-composition`)
   - **Keyframes** (`animation-name`) — choose an existing Global Root keyframe or `none`.
4. Drag entries to reorder stacked CSS animation layers, toggle the eye button to hide or show an entry, or remove an entry.

<figure><picture><source srcset="../../.gitbook/assets/shared-fade-playback-dark.png" media="(prefers-color-scheme: dark)"><img src="../../.gitbook/assets/shared-fade-playback-light.png" alt="The shared-fade animation plays for 2 seconds with ease-in-out easing, infinite iterations and alternating direction." width="240"></picture></figure>

You can configure playback settings before choosing a keyframe name. In the **Keyframes** dropdown, select **Global Root** to jump directly to the Global Root **Keyframes** editor (or open the matching definition when one is selected).

{% hint style="info" %}
`animation-play-state` is omitted from the visual **Animations** controls and remains editable in **Advanced** styles.
{% endhint %}

## Edit keyframes in Advanced styles

- On **Global Root** (Local style source), `@keyframes` defined on the current breakpoint appear in a separate **Keyframes** block in the **Advanced** section. The block stays hidden while empty; create the first definition in the **Keyframes** section.
- Open the **Advanced** section menu and enable **Show global keyframes** to inspect Global Root `@keyframes` read-only in a **Global keyframes** block on other elements, on Tokens or Tag styles (including non-local style sources selected on **Global Root**), and for definitions inherited from other breakpoints on **Global Root**.

## Reduced motion

Webstudio suppresses CSS animations automatically under `prefers-reduced-motion: reduce` (`animation-name: none`) unless either:

- the element or style source defines an explicit animation override on an unconditional `(prefers-reduced-motion: reduce)` [breakpoint](breakpoints.md#example-reduced-motion), or
- **Global Root** defines an unconditional `(prefers-reduced-motion: reduce)` `@keyframes` variant for every keyframe referenced by the element's `animation-name`.

A reduced-motion `@keyframes` variant on **Global Root** replaces that keyframe name across all widths for both CSS `animation-name` and [Animation Group](../core-components/animation-group.md#reduced-motion) entries referencing it, unless an Animation Group entry is explicitly disabled on the reduced-motion breakpoint.

## Paste CSS and resolve conflicts

Pasting HTML containing `<style>` blocks with `@keyframes`—or copying animated elements, templates, or built-in Radix components—imports referenced `@keyframes` onto **Global Root**.

- Identical definitions reuse the existing Global Root keyframe automatically.
- When an incoming definition has the same name as an existing Global Root keyframe with different rules, choose one of the options in the conflict dialog:
  - **Keep existing** — preserve the project's existing Global Root keyframe.
  - **Use incoming** — replace the existing Global Root keyframe with the incoming definition.
  - **Keep both** — keep the existing keyframe, rename the incoming conflicting keyframe, and update references in incoming Webstudio styles and static `<style>` blocks.

## Related

- [Animations](animations.md) – Scroll-driven animations and CSS transitions
- [Style panel](style-panel.md) – Overview of Style Panel sections including Animations, Keyframes, and Advanced
- [Breakpoints](breakpoints.md) – Responsive and `prefers-reduced-motion` condition breakpoints
- [HTML with CSS](copy-paste/html-with-css.md) – Paste HTML containing `<style>` blocks into Webstudio
