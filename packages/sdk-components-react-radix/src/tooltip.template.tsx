/** @jsxImportSource @webstudio-is/template */
import {
  css,
  PlaceholderValue,
  type TemplateMeta,
} from "@webstudio-is/template";
import { Button, Text } from "@webstudio-is/sdk-components-react/components";
import { Tooltip, TooltipContent, TooltipTrigger } from "./components";
import { getButtonStyle } from "./shared/styles";
import {
  borderRadius,
  boxShadow,
  colors,
  fontSize,
  fontSizeLineHeight,
  spacing,
  zIndex,
} from "./shared/theme";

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
        ws:style={css`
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
            animation-name: tooltip-in;
          }
          &[data-state="instant-open"] {
            animation-name: tooltip-in;
          }
          &[data-state="closed"] {
            animation-name: tooltip-out;
            animation-fill-mode: forwards;
          }
          @keyframes tooltip-in {
            0% {
              opacity: 0;
              transform: scale(0.95);
            }
            100% {
              opacity: 1;
              transform: scale(1);
            }
          }
          @keyframes tooltip-out {
            0% {
              opacity: 1;
              transform: scale(1);
            }
            100% {
              opacity: 0;
              transform: scale(0.95);
            }
          }
        `}
      >
        <Text>{new PlaceholderValue("The text you can edit")}</Text>
      </TooltipContent>
    </Tooltip>
  ),
};
