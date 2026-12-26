---
description: Use the Style Panel to apply CSS styles to any instance on your page.
---

# 🎨 Style panel

The Style Panel is on the right side of the builder. It exposes every CSS property visually and applies styles to the currently selected instance. All style changes are scoped by the active [breakpoint](breakpoints.md) and style source.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../.gitbook/assets/style-panel-dark.png">
  <img src="../../.gitbook/assets/style-panel-light.png" alt="Style panel showing style sources, layout, grid child, and spacing controls" width="240">
</picture>

## Style sources

At the top of the Style Panel is the **style source bar**, which determines where styles are saved and how reusable they are. There are three types of style sources:

- **Local** — styles apply only to this instance. See [Design tokens](design-tokens.md) for the full explanation of Local vs. Tokens.

- **Tokens** — reusable style groups shared across multiple instances. See [Design tokens](design-tokens.md).
- **Tag styles** — site-wide styles for an HTML tag, such as `h1` or `button`. See [Tag styles](tag-styles.md).

To reuse Local styles on another instance, open the Local source menu and choose **Copy**, then select the destination instance and paste. Webstudio merges the copied styles into that instance's Local source. Pasted values replace matching properties, states, and breakpoints; other Local styles remain.

[CSS variables](css-variables.md) are not a style source — they are named values (e.g. `--color-brand`) defined on any instance in the Advanced section and referenced inside style inputs across the site.

Style label colors indicate where each value comes from. See [Label colors](anatomy-of-the-webstudio-builder.md#label-colors) for the full reference.

Click a badge under Value comes from in a property tooltip to jump to that style source, breakpoint, or instance.

## Sections

The Style Panel is organized into collapsible sections. A dot on the section title indicates at least one property in that section has a value set.

### Layout

Controls how the selected instance arranges its children.

- **Display** — sets the layout mode: `block`, `flex`, `grid`, `inline`, `inline-block`, `inline-flex`, `inline-grid`, `none`, etc.
- **Direction** (`flex-direction`) — row or column, and their reversed variants
- **Wrap** (`flex-wrap`) — whether flex children wrap to the next line
- **Align items** — cross-axis alignment of children
- **Justify items** — inline-axis alignment of children (grid)
- **Justify content** — distribution of children along the main axis
- **Align content** — distribution of wrapped lines
- **Gap** (`row-gap`, `column-gap`) — space between children
- **Grid auto flow** — automatic placement direction for grid items
- **Grid auto columns / rows** — size of implicitly created grid tracks
- **Grid template columns / rows** — explicit grid track definitions

### Flex child

Visible when the selected instance is inside a flex container. A link in the section header lets you quickly jump to the parent flex container.

- **Align self** — overrides the parent's `align-items` for this instance only
- **Flex grow** — proportion of available space this instance should take up
- **Flex shrink** — how much this instance shrinks relative to others when space is tight
- **Flex basis** — the default size before growing or shrinking
- **Order** — visual order within the flex container (does not affect DOM order)

### Grid child

Visible when the selected instance is inside a grid container.

- **Column start / end** (`grid-column-start`, `grid-column-end`) — which grid column lines to span
- **Row start / end** (`grid-row-start`, `grid-row-end`) — which grid row lines to span
- **Align self** — vertical alignment within its grid cell
- **Justify self** — horizontal alignment within its grid cell
- **Order** — visual order within the grid

### Size

Controls the dimensions and overflow of the instance.

- **Width / Height** — explicit size (supports px, %, rem, vh, vw, auto, etc.)
- **Min width / Min height** — minimum size the instance can shrink to
- **Max width / Max height** — maximum size the instance can grow to
- **Overflow X / Y** — `visible`, `hidden`, `scroll`, `auto` — controls what happens when content is larger than the box
- **Object fit** — how an image or video fills its box (`cover`, `contain`, `fill`, `none`)
- **Object position** — alignment of the media within its box
- **Aspect ratio** — maintains a fixed width-to-height ratio

### Space

Controls padding (inside the border) and margin (outside the border). Each property supports setting all four sides at once or individually.

- **Padding** — space between the content and the border
- **Margin** — space outside the border, pushing other instances away

### Position

Controls how the instance is positioned in the document flow.

- **Position** — `static` (default), `relative`, `absolute`, `fixed`, `sticky`
- **Top / Right / Bottom / Left** — offset from the reference point (only applies to non-static positions)
- **Z-index** — stacking order (also available for flex and grid children)

### Typography

Controls text appearance.

- **Font family** — the typeface; uploaded fonts from Assets are available here
- **Font weight** — thin, regular, medium, bold, etc.
- **Font size** — supports all CSS units
- **Line height** — spacing between lines
- **Color** — text color with color picker and CSS variable support
- **Text align** — left, center, right, justify, start, end
- **Font style** — normal or italic
- **Text decoration** — underline, overline, line-through, or none
- **Letter spacing** — space between individual characters
- **Text transform** — uppercase, lowercase, capitalize, none
- **White space collapse** — controls how whitespace and line breaks are handled
- **Text wrap mode** — `wrap` or `nowrap`
- **Text wrap style** — `auto`, `balance`, `pretty`, or `stable` (controls how text wraps across lines)
- **Hyphens** — `none`, `manual`, or `auto` (whether words are hyphenated at line breaks)
- **Direction** — left-to-right or right-to-left (for RTL languages)
- **Text overflow** — `clip` or `ellipsis` (requires `white-space: nowrap` and `overflow: hidden`)

### Backgrounds

Supports multiple background layers. Each layer can be a color, image, or gradient.

- **Background color** — solid color applied behind all background layers
- **Background image** — image from Assets or an external URL
- **Gradient** — linear or radial, with full stop editor
- **Background size** — `auto`, `cover`, `contain`, or exact dimensions
- **Background position** — X and Y offset
- **Background repeat** — `repeat`, `no-repeat`, `repeat-x`, `repeat-y`, `space`, `round`
- **Background attachment** — `scroll`, `fixed`, `local`
- **Background clip** — `border-box`, `padding-box`, `content-box`, `text`
- **Background origin** — reference box for `background-position`
- **Background blend mode** — how this layer blends with layers below it

### Borders

- **Border style** — `solid`, `dashed`, `dotted`, `double`, `none`, etc. (per side or all at once)
- **Border color** — per side or all at once
- **Border width** — per side or all at once
- **Border radius** — rounds corners; set all four corners individually or together

### Outline

The outline is drawn outside the border and does not affect layout (no space is reserved for it).

- **Outline style** — `solid`, `dashed`, `dotted`, `none`, etc.
- **Outline color**
- **Outline width**
- **Outline offset** — distance between the border and the outline

### Box shadows

Add one or more `box-shadow` layers. Each layer has:

- **X / Y offset** — horizontal and vertical position
- **Blur** — softness of the shadow edge
- **Spread** — expansion or contraction of the shadow shape
- **Color**
- **Inset** — switches from an outer to an inner shadow

### Text shadows

Add one or more `text-shadow` layers. Each layer has:

- **X / Y offset**
- **Blur**
- **Color**

### Filter

CSS `filter` effects applied to the element and its content:

- Blur, Brightness, Contrast, Grayscale, Hue-rotate, Invert, Opacity, Saturate, Sepia, Drop shadow

Multiple filters can be stacked. Order matters — they are applied left to right.

### Backdrop filter

Same filter functions as Filter, but applied to the content **behind** the element (requires a non-opaque background). Commonly used for frosted-glass effects.

### Transitions

Animate style property changes smoothly. Multiple transition layers can be defined, one per animated property.

- **Property** (`transition-property`) — which CSS property to animate (e.g. `opacity`, `transform`, `all`)
- **Duration** (`transition-duration`) — how long the animation takes
- **Timing function** (`transition-timing-function`) — easing curve: `ease`, `linear`, `ease-in`, `ease-out`, `ease-in-out`, or a custom cubic-bezier
- **Delay** (`transition-delay`) — how long to wait before starting
- **Behavior** (`transition-behavior`) — controls whether discrete properties (like `display`) can be transitioned

### Animations

Apply reusable CSS [`@keyframes`](css-keyframes.md) animations defined on **Global Root**. Add multiple entries to stack CSS animation layers, reorder or hide entries, and configure playback fields per entry:

- **Duration** (`animation-duration`)
- **Delay** (`animation-delay`)
- **Easing** (`animation-timing-function`)
- **Iterations** (`animation-iteration-count`)
- **Direction** (`animation-direction`)
- **Fill mode** (`animation-fill-mode`)
- **Composition** (`animation-composition`)
- **Keyframes** (`animation-name`) — select an existing Global Root keyframe or jump to **Global Root** to define one

### Keyframes

Visible when **Global Root** is selected. Create, edit, rename, search usages for, and delete project-wide CSS `@keyframes` definitions on Global Root's Local style source. See [CSS keyframes](css-keyframes.md).

### Transforms

Move, rotate, scale, or skew the instance without affecting layout.

- **Translate** — move along X, Y, or Z axis
- **Scale** — resize along X, Y, or Z axis
- **Transform** — raw `transform` value for rotate, skew, matrix, and combined transforms
- **Transform origin** — the point around which rotation and scaling happen
- **Backface visibility** — whether the back face is visible when rotated past 90°
- **Perspective** — depth of the 3D perspective projection
- **Perspective origin** — the vanishing point for the perspective

### Advanced

Advanced styles uses the code editor. Enter property: value declarations in the Local group; autocomplete suggests properties and values. Cascaded or inherited, Preset, and Global variables are read-only. Search highlights matches; press Enter or Shift+Enter in the search field to move between them. Click the maximize button in the editor, or press Option+Shift+X, to open the centered editor. Click a Local color swatch to edit it with the Style panel’s color picker; other swatches are previews.

While you type in Advanced styles, valid Local declarations preview on the canvas. Your editor text stays as typed; changes save when you finish editing.

In the code editor, Enter adds a missing semicolon before starting the next declaration. If an unknown property looks like a typo, the editor suggests a CSS property and does not save the typo. Otherwise, Webstudio saves the name as a CSS variable with a `--` prefix.

Autocomplete includes standard, experimental, nonstandard, and obsolete CSS
properties. A yellow warning marks any property that is not standard. Open the
warning to review its status and browser-support risk, then select **Learn more
on MDN** for compatibility details. Test these properties in the browsers your
site supports before relying on them.

**Common uses:**

- Properties not exposed elsewhere: `cursor`, `pointer-events`, `will-change`, `content`, `list-style`, `appearance`, `resize`, `clip-path`, etc.
- Defining [CSS variables](css-variables.md): add a property like `--my-color` with a value, and it becomes available to all child instances
- Editing Global Root `@keyframes` in the dedicated **Keyframes** block (or enabling **Show global keyframes** in the section menu to inspect them read-only elsewhere)
- Setting properties you know by name without searching the panel

## Related

- [Design tokens](design-tokens.md) – Local styles, tokens, and how they work together
- [Tag styles](tag-styles.md) – Set site-wide styles for HTML tags
- [CSS variables](css-variables.md) – Named values used inside style inputs
- [Label colors](anatomy-of-the-webstudio-builder.md#label-colors) – What the blue, orange, and gray labels mean
- [States and selectors](states-and-selectors.md) – Style hover, focus, and other states
- [Breakpoints](breakpoints.md) – Style at different screen sizes
- [Transforms](transforms.md) – Translate, rotate, and scale instances
