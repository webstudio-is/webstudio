/** @jsxImportSource @webstudio-is/template */
import { LargeXIcon } from "@webstudio-is/icons/svg";
import {
  type TemplateMeta,
  css,
  PlaceholderValue,
  setInstanceMeta,
} from "@webstudio-is/template";
import {
  Box,
  Button,
  HtmlEmbed,
  Text,
} from "@webstudio-is/sdk-components-react/components";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogTitle,
  DialogTrigger,
} from "./components";
import {
  blur,
  borderRadius,
  borderWidth,
  boxShadow,
  colors,
  fontSize,
  fontSizeLineHeight,
  height,
  letterSpacing,
  lineHeight,
  maxWidth,
  opacity,
  spacing,
  width,
  zIndex,
} from "./shared/theme";
import { getButtonStyle, iconEmbedStyle } from "./shared/styles";
import { createLocalKeyframes } from "./shared/keyframes";

const dialogOverlayIn = createLocalKeyframes("dlgoi001", "dialog-overlay-in", [
  {
    offset: 0,
    styles: css`
      opacity: 0;
    `,
  },
  {
    offset: 1,
    styles: css`
      opacity: 1;
    `,
  },
]);

const dialogOverlayOut = createLocalKeyframes(
  "dlgoo001",
  "dialog-overlay-out",
  [
    {
      offset: 0,
      styles: css`
        opacity: 1;
      `,
    },
    {
      offset: 1,
      styles: css`
        opacity: 0;
      `,
    },
  ]
);

const dialogContentIn = createLocalKeyframes("dlgci001", "dialog-content-in", [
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

const dialogContentOut = createLocalKeyframes(
  "dlgco001",
  "dialog-content-out",
  [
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
  ]
);

/**
 * Styles source without animations:
 * https://github.com/shadcn-ui/ui/blob/main/apps/www/registry/default/ui/dialog.tsx
 *
 * Attributions
 * MIT License
 * Copyright (c) 2023 shadcn
 **/
export const meta: TemplateMeta = {
  category: "radix",
  description:
    "Displays content with an overlay that covers the window, triggered by a button. Clicking the overlay will close the dialog.",
  order: 4,
  template: (
    <Dialog>
      <DialogTrigger>
        <Button ws:style={getButtonStyle("outline")}>
          {new PlaceholderValue("Button")}
        </Button>
      </DialogTrigger>
      <DialogOverlay
        /**
         * fixed inset-0 z-50 bg-background/80 backdrop-blur-sm
         * flex
         **/
        ws:style={[
          ...css`
            position: fixed;
            inset: 0;
            z-index: ${zIndex[50]};
            background-color: rgb(255 255 255 / 0.8);
            backdrop-filter: ${blur.sm};
            /* To allow positioning Content */
            display: flex;
            overflow: auto;
            animation-duration: var(--dialog-overlay-duration, 200ms);
            animation-timing-function: var(
              --dialog-overlay-easing,
              cubic-bezier(0.16, 1, 0.3, 1)
            );
            &[data-state="open"] {
              animation-name: ${dialogOverlayIn.name};
            }
            &[data-state="closed"] {
              animation-name: ${dialogOverlayOut.name};
              animation-duration: max(
                var(--dialog-overlay-duration, 200ms),
                var(--dialog-content-duration, 200ms)
              );
              animation-fill-mode: forwards;
            }
          `,
          dialogOverlayIn.declaration,
          dialogOverlayOut.declaration,
        ]}
      >
        <DialogContent
          /**
           * fixed w-full z-50
           * grid gap-4 max-w-lg
           * m-auto
           * border bg-background p-6 shadow-lg
           **/
          ws:style={[
            ...css`
              width: ${width.full};
              z-index: ${zIndex[50]};
              display: flex;
              flex-direction: column;
              gap: ${spacing[4]};
              margin: auto;
              max-width: ${maxWidth.lg};
              border: ${borderWidth.DEFAULT} solid ${colors.border};
              background-color: ${colors.background};
              padding: ${spacing[6]};
              box-shadow: ${boxShadow.lg};
              position: relative;
              animation-duration: var(--dialog-content-duration, 200ms);
              animation-timing-function: var(
                --dialog-content-easing,
                cubic-bezier(0.16, 1, 0.3, 1)
              );
              &[data-state="open"] {
                animation-name: ${dialogContentIn.name};
              }
              &[data-state="closed"] {
                animation-name: ${dialogContentOut.name};
                animation-fill-mode: forwards;
              }
            `,
            dialogContentIn.declaration,
            dialogContentOut.declaration,
          ]}
        >
          {setInstanceMeta(
            { label: "Dialog Header" },
            <Box
              ws:style={css`
                display: flex;
                flex-direction: column;
                gap: ${spacing[2]};
              `}
            >
              <DialogTitle
                /**
                 * text-lg leading-none tracking-tight
                 **/
                ws:style={css`
                  font-size: ${fontSize.lg};
                  line-height: ${lineHeight.none};
                  letter-spacing: ${letterSpacing.tight};
                  margin: 0;
                `}
              >
                {new PlaceholderValue("Dialog Title you can edit")}
              </DialogTitle>
              <DialogDescription
                /**
                 * text-sm text-muted-foreground
                 **/
                ws:style={css`
                  font-size: ${fontSize.sm};
                  line-height: ${fontSizeLineHeight.sm};
                  color: ${colors.mutedForeground};
                  margin: 0;
                `}
              >
                {new PlaceholderValue("Dialog description text you can edit")}
              </DialogDescription>
            </Box>
          )}
          <Text>{new PlaceholderValue("The text you can edit")}</Text>
          {setInstanceMeta(
            { label: "Close Button" },
            <DialogClose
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
                opacity: ${opacity[70]};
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
            </DialogClose>
          )}
        </DialogContent>
      </DialogOverlay>
    </Dialog>
  ),
};
