/**
 * Implementation of the "Icon Button" component from:
 * https://www.figma.com/file/sfCE7iLS0k25qCxiifQNLE/%F0%9F%93%9A-Webstudio-Library?node-id=4-3139
 *
 * Also used as "Toggle Button" (see toggle-button.tsx)
 */
import { styled } from "../stitches.config";
import { theme } from "../stitches.config";
import { cssVar } from "../css-var";
import { styleSourceColor } from "./style-source-color";
import {
  selectedControlBackground,
  selectedControlHoverBackground,
  selectedControlPressedBackground,
  withInteractionOverlay,
} from "./component-state-color";

const openOrHoverStateStyle = {
  backgroundColor: cssVar("--overlay-interaction-hover"),
};

const pressedStateStyle = {
  backgroundColor: cssVar("--overlay-interaction-pressed"),
};

const selectedStateSelector =
  "&[data-state=on], &[aria-pressed=true], &[aria-selected=true], &[aria-checked=true]";

const createDisabledVariantStyles = (selectedBackground: string) => ({
  "&:disabled, &[aria-disabled=true]": {
    color: cssVar("--foreground-disabled"),
    "&:hover, &[data-hovered=true], &:active": {
      background: "transparent",
    },
    [selectedStateSelector]: {
      background: selectedBackground,
      "&:hover, &[data-hovered=true], &:active": {
        background: selectedBackground,
      },
    },
  },
});

export const IconButton = styled("button", {
  // reset styles
  boxSizing: "border-box",
  padding: 0,
  appearance: "none",
  backgroundColor: "transparent",
  border: "1px solid transparent",
  // center icon
  display: "flex",
  justifyContent: "center",
  alignItems: "center",
  // prevent shrinking inside flex box
  flexShrink: 0,
  minWidth: theme.sizes.controlHeight,
  width: "max-content",
  height: theme.sizes.controlHeight,
  borderRadius: theme.borderRadius[3],
  outline: "none",

  "&[data-focused=true], &:focus-visible": {
    borderColor: cssVar("--border-focus"),
  },

  "&:disabled, &[aria-disabled=true]": {
    borderColor: "transparent",
    background: "transparent",
  },

  // https://www.radix-ui.com/docs/primitives/components/popover#trigger
  "&[data-state=open]": openOrHoverStateStyle,

  variants: {
    size: {
      regular: {},
      large: {
        minWidth: theme.spacing[13],
        width: theme.spacing[13],
        height: theme.spacing[13],
      },
    },
    variant: {
      default: {
        color: cssVar("--foreground-primary"),
        "&[data-state=off]": {
          color: cssVar("--foreground-secondary"),
        },
        "&:hover, &[data-hovered=true]": openOrHoverStateStyle,
        "&:active": pressedStateStyle,
        // According to the design https://www.figma.com/file/sfCE7iLS0k25qCxiifQNLE/%F0%9F%93%9A-Webstudio-Library?node-id=4-3199&t=lpT9jFuaiUnz1Foa-0
        // only the default variant has different toggle state
        // https://www.radix-ui.com/docs/primitives/components/toggle#root
        [selectedStateSelector]: {
          backgroundColor: cssVar("--overlay-interaction-hover"),
          borderColor: "transparent",

          "&:hover, &[data-hovered=true]": {
            background: cssVar("--overlay-interaction-pressed"),
          },
          "&:active": {
            background: cssVar("--overlay-interaction-pressed"),
          },
        },
        "&[data-focused=true], &:focus-visible": {
          borderColor: cssVar("--border-focus"),
        },
        ...createDisabledVariantStyles(cssVar("--overlay-interaction-hover")),
      },

      preset: {
        backgroundColor: selectedControlBackground,
        borderColor: cssVar("--border-default"),
        color: cssVar("--foreground-primary"),
        "&:hover, &[data-hovered=true]": {
          background: selectedControlHoverBackground,
        },
        "&:active": {
          background: selectedControlPressedBackground,
        },
        ...createDisabledVariantStyles(selectedControlBackground),
      },

      local: {
        backgroundColor: styleSourceColor.local.background,
        borderColor: styleSourceColor.local.border,
        color: styleSourceColor.local.foreground,
        "&:hover, &[data-hovered=true]": {
          background: withInteractionOverlay(styleSourceColor.local.background),
        },
        "&:active": {
          background: withInteractionOverlay(
            styleSourceColor.local.background,
            cssVar("--overlay-interaction-pressed")
          ),
        },
        ...createDisabledVariantStyles(styleSourceColor.local.background),
      },

      overwritten: {
        backgroundColor: styleSourceColor.overwritten.background,
        borderColor: styleSourceColor.overwritten.border,
        color: styleSourceColor.overwritten.foreground,
        "&:hover, &[data-hovered=true]": {
          background: withInteractionOverlay(
            styleSourceColor.overwritten.background
          ),
        },
        "&:active": {
          background: withInteractionOverlay(
            styleSourceColor.overwritten.background,
            cssVar("--overlay-interaction-pressed")
          ),
        },
        ...createDisabledVariantStyles(styleSourceColor.overwritten.background),
      },

      remote: {
        backgroundColor: styleSourceColor.remote.background,
        borderColor: styleSourceColor.remote.border,
        color: styleSourceColor.remote.foreground,
        "&:hover, &[data-hovered=true]": {
          background: withInteractionOverlay(
            styleSourceColor.remote.background
          ),
        },
        "&:active": {
          background: withInteractionOverlay(
            styleSourceColor.remote.background,
            cssVar("--overlay-interaction-pressed")
          ),
        },
        ...createDisabledVariantStyles(styleSourceColor.remote.background),
      },
    },
    state: {
      open: openOrHoverStateStyle,
    },
  },

  defaultVariants: {
    size: "regular",
    variant: "default",
  },
});

IconButton.displayName = "IconButton";
