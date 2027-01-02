---
description: >-
  Manage design tokens, groups, CSS variables, themes, and DTCG 2025.10 import
  and export from one panel in the Webstudio Builder.
---

# 🎛️ Style manager

Use **Style manager** to organize reusable [design tokens](design-tokens.md), inspect and edit [CSS variables](css-variables.md), configure `data-theme` themes, and import or export Design Tokens Community Group (DTCG 2025.10) files.

## Open Style manager

In Design mode, open **Menu > Style manager**. The panel opens in the left sidebar and preserves your active view while you work on the canvas.

## Search across styles

Type in the **Search...** field at the top of the sidebar to filter across tokens, groups, themes, and CSS variables at once:

- **Tokens** match by token name, CSS property name, and CSS declaration value.
- **CSS variables** match by variable name, defined value, and assigned DTCG type.
- **Groups** and **Themes** match by name.

## Manage tokens and groups

Select **All tokens** to inspect every token in the project, or **Ungrouped** to find tokens not assigned to any group.

- Select **New token** to create a token without attaching it to a canvas instance first.
- Expand a token card to edit its base-breakpoint declarations, toggle **Groups** and **Themes** memberships, or review usage and declaration counts.
- Open a token's menu (`...`) to **Rename**, **Lock** / **Unlock**, **Clear styles**, or **Delete** (with confirmation).

### Organize tokens with groups

Groups are organizational collections for tokens. A token can belong to multiple overlapping groups, and groups do not change generated CSS.

1. Select the `+` button next to **Groups** to create a group.
2. Select a group in the sidebar to view its tokens, or open its menu (`...`) to **Rename** or **Delete** the group (deleting a group keeps its tokens).
3. Use the **Assign tokens** checklist at the bottom of a group view, or the **Groups** checkboxes inside any expanded token card, to add or remove tokens.

## Manage CSS variables and types

Select **CSS variables** to view all custom properties defined across `:root`, tokens, and theme tokens.

- Select **New CSS variable** to define a custom property on `:root` or on a specific token.
- Open a variable's menu (`...`) to **Rename** (updates references across styles) or **Delete** (with confirmation).
- Choose an optional DTCG **Type** for any variable definition (`Color`, `Dimension`, `Duration`, `Number`, `Font family`, `Font weight`, `Cubic bezier`, `Stroke style`, `Shadow`, `Border`, `Transition`, `Gradient`, or `Typography`), or select **Suggested** when Webstudio detects a matching value format.
- Primitive types show tailored editors (such as color swatches and unit controls); composite types and untyped values use a text input.

## Manage themes

Themes apply token CSS overrides scoped to the `data-theme` HTML attribute.

1. Select the `+` button next to **Themes** and enter a theme name (letters, digits, hyphens, or underscores).
2. Select a theme in the sidebar, then use **Assign tokens** to attach existing tokens or select **New token** to create a token directly in that theme.
3. Reorder themes or delete a theme from its menu (`...`). When deleting a theme, choose whether to **Keep tokens** or **Delete tokens**. If a token is shared with other themes, the dialog lists those themes and usage counts before deletion.

### Switch the active theme in the Builder

Use the **Theme** picker at the bottom of the **Style manager** sidebar:

- **No canvas element selected** — sets the site theme (`data-theme` on `<html>`), marked with the **Site theme** badge in the sidebar.
- **Canvas element selected** — sets or clears `data-theme` on that element so a section can override the site theme. Elements without an explicit `data-theme` inherit the nearest ancestor or site theme.

### Switch themes at runtime

Published sites expose a DOM-only `window.WebstudioTheme` API for custom scripts and embeds:

- `window.WebstudioTheme.attributeName` — `"data-theme"`
- `window.WebstudioTheme.getTheme(target?)` — reads `data-theme` on `<html>` or `target`
- `window.WebstudioTheme.setTheme(themeName, target?)` — sets or clears `data-theme` on `<html>` or `target`
- `window.WebstudioTheme.clearTheme(target?)` — removes `data-theme` from `<html>` or `target`
- `window.WebstudioTheme.createThemeAction(themeName, target?)` — returns a click/event handler that applies `themeName` to `<html>` or `target`

`window.WebstudioTheme` only updates the DOM attribute; it does not persist user preferences to `localStorage` or cookies automatically.

## Import and export DTCG 2025.10

Open the panel header menu (`...`) to **Import DTCG** or **Export DTCG**.

- **Import DTCG** accepts DTCG 2025.10 Format (`.tokens.json`) and Resolver (`.resolver.json`) documents, including multi-file Resolver uploads with relative `$ref` paths. Token aliases to imported CSS variables are preserved as `var(--...)` references, and Resolver modifier contexts map to themes. When incoming names conflict with existing tokens or CSS variables, Webstudio opens the shared **Token conflict detected** dialog (**Theirs**, **Ours**, or **Merge**).
- **Export DTCG** exports CSS variables for the entire **Project**, selected **Groups**, or selected **Themes** as a DTCG 2025.10 Format JSON document or a single-file inline DTCG 2025.10 Resolver JSON document.

## Current limitations

- Themes use a single `data-theme` attribute axis; multi-axis combinations (such as independent color scheme and density attributes on the same element) are not modeled as separate attributes.
- Inline declaration editing inside **Style manager** edits base-breakpoint styles; use the [Style panel](style-panel.md) to edit responsive [breakpoints](breakpoints.md) and interactive [states](states-and-selectors.md).
- DTCG metadata fields (`$description`, `$deprecated`, `$extensions`) are not persisted on CSS variable declarations.
- DTCG export serializes CSS variable declarations; non-variable token CSS properties are omitted from DTCG output.

## Related

- [Design tokens](design-tokens.md)
- [CSS variables](css-variables.md)
- [Craft](../craft.md)
- [Breakpoints](breakpoints.md)
