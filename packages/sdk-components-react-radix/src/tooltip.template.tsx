/** @jsxImportSource @webstudio-is/template */
import {
  css,
  PlaceholderValue,
  type TemplateMeta,
} from "@webstudio-is/template";
import { Button, Text } from "@webstudio-is/sdk-components-react/components";
import { Tooltip, TooltipContent, TooltipTrigger } from "./components";
import { getButtonStyle } from "./shared/styles";
import { createLocalKeyframes } from "./shared/keyframes";
import {
  borderRadius,
  boxShadow,
  colors,
  fontSize,
  fontSizeLineHeight,
  spacing,
  zIndex,
} from "./shared/theme";

const tooltipIn = createLocalKeyframes("ttpi0001", "tooltip-in", [
  {
    offset: 0,
    styles: css`
      opacity: 0;
      transform: scale(0.95);
    `,
  },
  {
    offset: 1,
    styles: css`
      opacity: 1;
      transform: scale(1);
    `,
  },
]);

const tooltipOut = createLocalKeyframes("ttpo0001", "tooltip-out", [
  {
    offset: 0,
    styles: css`
      opacity: 1;
      transform: scale(1);
    `,
  },
  {
    offset: 1,
    styles: css`
      opacity: 0;
      transform: scale(0.95);
    `,
  },
]);

/**
 * Styles source without animations:
 * https://github.com/shadcn-ui/ui/blob/main/apps/www/registry/default/ui/tooltip.tsx
 *
 * Attributions
 * MIT License
 * Copyright (c) 2023 shadcn
 **/
export const meta: TemplateMeta = {
  category: "radix",
  description:
    "Displays content that is related to the trigger, when the trigger is hovered with the mouse or focused with the keyboard. You are reading an example of a tooltip right now.",
  order: 7,
  template: (
    <Tooltip>
      <TooltipTrigger>
        <Button ws:style={getButtonStyle("outline")}>
          {new PlaceholderValue("Button")}
        </Button>
      </TooltipTrigger>
      <TooltipContent
        /**
         *  z-50 overflow-hidden rounded-md border bg-popover px-3 py-1.5 text-sm text-popover-foreground shadow-md
         **/
        ws:style={[
          ...css`
            z-index: ${zIndex[50]};
            overflow: hidden;
            border-radius: ${borderRadius.md};
            background-color: ${colors.popover};
            padding: ${spacing[1.5]} ${spacing[3]};
            font-size: ${fontSize.sm};
            line-height: ${fontSizeLineHeight.sm};
            color: ${colors.popoverForeground};
            box-shadow: ${boxShadow.md};
            transform-origin: var(--radix-tooltip-content-transform-origin);
            animation-duration: var(--tooltip-content-duration, 150ms);
            animation-timing-function: var(
              --tooltip-content-easing,
              cubic-bezier(0.16, 1, 0.3, 1)
            );
            &[data-state="delayed-open"] {
              animation-name: ${tooltipIn.name};
            }
            &[data-state="instant-open"] {
              animation-name: ${tooltipIn.name};
            }
            &[data-state="closed"] {
              animation-name: ${tooltipOut.name};
              animation-fill-mode: forwards;
            }
          `,
          tooltipIn.declaration,
          tooltipOut.declaration,
        ]}
      >
        <Text>{new PlaceholderValue("The text you can edit")}</Text>
      </TooltipContent>
    </Tooltip>
  ),
};
