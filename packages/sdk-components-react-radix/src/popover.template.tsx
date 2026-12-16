/** @jsxImportSource @webstudio-is/template */
import { LargeXIcon } from "@webstudio-is/icons/svg";
import {
  css,
  PlaceholderValue,
  setInstanceMeta,
  type TemplateMeta,
} from "@webstudio-is/template";
import {
  Button,
  HtmlEmbed,
  Text,
} from "@webstudio-is/sdk-components-react/components";
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
} from "./components";
import { getButtonStyle, iconEmbedStyle } from "./shared/styles";
import { createLocalKeyframes } from "./shared/keyframes";
import {
  borderRadius,
  borderWidth,
  boxShadow,
  colors,
  spacing,
  width,
  zIndex,
  height,
  opacity,
} from "./shared/theme";

const popoverIn = createLocalKeyframes("popi0001", "popover-in", [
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

const popoverOut = createLocalKeyframes("popo0001", "popover-out", [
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
 * https://github.com/shadcn-ui/ui/blob/main/apps/www/registry/default/ui/popover.tsx
 *
 * Attributions
 * MIT License
 * Copyright (c) 2023 shadcn
 **/
export const meta: TemplateMeta = {
  category: "radix",
  description: "Displays rich content in a portal, triggered by a button.",
  order: 6,
  template: (
    <Popover>
      <PopoverTrigger>
        <Button ws:style={getButtonStyle("outline")}>
          {new PlaceholderValue("Button")}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        /**
         *  z-50 w-72 rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-none
         **/
        ws:style={[
          ...css`
            z-index: ${zIndex[50]};
            width: ${width[72]};
            border-radius: ${borderRadius.md};
            border: ${borderWidth.DEFAULT} solid ${colors.border};
            background-color: ${colors.popover};
            padding: ${spacing[4]};
            color: ${colors.popoverForeground};
            box-shadow: ${boxShadow.md};
            outline: none;
            transform-origin: var(--radix-popover-content-transform-origin);
            animation-duration: var(--popover-content-duration, 150ms);
            animation-timing-function: var(
              --popover-content-easing,
              cubic-bezier(0.16, 1, 0.3, 1)
            );
            &[data-state="open"] {
              animation-name: ${popoverIn.name};
            }
            &[data-state="closed"] {
              animation-name: ${popoverOut.name};
              animation-fill-mode: forwards;
            }
          `,
          popoverIn.declaration,
          popoverOut.declaration,
        ]}
      >
        <Text>{new PlaceholderValue("The text you can edit")}</Text>
        {setInstanceMeta(
          { label: "Close Button" },
          <PopoverClose
            /**
             * absolute right-4 top-4
             * rounded-sm opacity-70
             * ring-offset-background
             * hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2
             * flex items-center justify-center h-4 w-4
             **/
            ws:style={css`
              position: absolute;
              right: ${spacing[4]};
              top: ${spacing[4]};
              border-radius: ${borderRadius.sm};
              display: flex;
              align-items: center;
              justify-content: center;
              height: ${height[4]};
              width: ${height[4]};
              border: 0;
              background-color: transparent;
              outline: none;
              &:hover {
                opacity: ${opacity[100]};
              }
              &:focus-visible {
                box-shadow: ${boxShadow.ring};
              }
            `}
          >
            {setInstanceMeta(
              { label: "Close Icon" },
              <HtmlEmbed ws:style={iconEmbedStyle} code={LargeXIcon} />
            )}
          </PopoverClose>
        )}
      </PopoverContent>
    </Popover>
  ),
};
