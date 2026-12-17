/** @jsxImportSource @webstudio-is/template */
import { LargeXIcon, MenuIcon } from "@webstudio-is/icons/svg";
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

/**
 * Styles source without animations:
 * https://github.com/shadcn-ui/ui/blob/main/apps/www/registry/default/ui/sheet.tsx
 *
 * Attributions
 * MIT License
 * Copyright (c) 2023 shadcn
 **/
export const meta: TemplateMeta = {
  category: "radix",
  icon: MenuIcon,
  description:
    "Displays content in a menu that slides out from the side of the screen, triggered by a button. Use this component for a typical mobile hamburger menu.",
  order: 1,
  template: setInstanceMeta(
    { label: "Sheet" },
    <Dialog>
      {setInstanceMeta(
        { label: "Sheet Trigger" },
        <DialogTrigger>
          <Button ws:style={getButtonStyle("ghost", "icon")}>
            {setInstanceMeta(
              { label: "Hamburger Menu Svg" },
              <HtmlEmbed ws:style={iconEmbedStyle} code={MenuIcon} />
            )}
          </Button>
        </DialogTrigger>
      )}
      {setInstanceMeta(
        { label: "Sheet Overlay" },
        <DialogOverlay
          /**
           * fixed inset-0 z-50 bg-background/80 backdrop-blur-sm
           * flex
           **/
          ws:style={css`
            position: fixed;
            inset: 0;
            z-index: ${zIndex[50]};
            background-color: rgb(255 255 255 / 0.8);
            backdrop-filter: ${blur.sm};
            /* To allow positioning Content */
            display: flex;
            flex-direction: column;
            overflow-x: hidden;
            overflow-y: auto;
            animation-duration: var(--sheet-overlay-duration, 200ms);
            animation-timing-function: var(
              --sheet-overlay-easing,
              cubic-bezier(0.16, 1, 0.3, 1)
            );
            &[data-state="open"] {
              animation-name: sheet-overlay-in;
            }
            &[data-state="closed"] {
              animation-name: sheet-overlay-out;
              animation-duration: max(
                var(--sheet-overlay-duration, 200ms),
                var(--sheet-content-close-duration, 200ms)
              );
              animation-fill-mode: forwards;
            }
            @keyframes sheet-overlay-in {
              0% {
                opacity: 0;
              }
              100% {
                opacity: 1;
              }
            }
            @keyframes sheet-overlay-out {
              0% {
                opacity: 1;
              }
              100% {
                opacity: 0;
              }
            }
          `}
        >
          {setInstanceMeta(
            { label: "Sheet Content" },
            <DialogContent
              /**
               * fixed w-full z-50
               * grid gap-4 max-w-lg
               * m-auto
               * border bg-background p-6 shadow-lg
               **/
              ws:style={css`
                width: ${width.full};
                z-index: ${zIndex[50]};
                display: flex;
                flex-direction: column;
                gap: ${spacing[4]};
                border: ${borderWidth.DEFAULT} solid ${colors.border};
                background-color: ${colors.background};
                padding: ${spacing[6]};
                box-shadow: ${boxShadow.lg};
                position: relative;
                /* side=left */
                margin-right: auto;
                max-width: ${maxWidth.sm};
                flex-grow: 1;
                animation-timing-function: var(
                  --sheet-content-easing,
                  cubic-bezier(0.16, 1, 0.3, 1)
                );
                &[data-state="open"] {
                  animation-name: sheet-content-in;
                  animation-duration: var(--sheet-content-open-duration, 300ms);
                }
                &[data-state="closed"] {
                  animation-name: sheet-content-out;
                  animation-duration: var(
                    --sheet-content-close-duration,
                    200ms
                  );
                  animation-fill-mode: forwards;
                }
                @keyframes sheet-content-in {
                  0% {
                    transform: translateX(-100%);
                  }
                  100% {
                    transform: translateX(0);
                  }
                }
                @keyframes sheet-content-out {
                  0% {
                    transform: translateX(0);
                  }
                  100% {
                    transform: translateX(-100%);
                  }
                }
              `}
            >
              {setInstanceMeta(
                { label: "Navigation" },
                <Box tag="nav">
                  {setInstanceMeta(
                    { label: "Sheet Header" },
                    <Box
                      ws:style={css`
                        display: flex;
                        flex-direction: column;
                        gap: ${spacing[2]};
                      `}
                    >
                      {setInstanceMeta(
                        { label: "Sheet Title" },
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
                          {new PlaceholderValue("Sheet Title")}
                        </DialogTitle>
                      )}
                      {setInstanceMeta(
                        { label: "Sheet Description" },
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
                          {
                            new PlaceholderValue(
                              "Sheet description text you can edit"
                            )
                          }
                        </DialogDescription>
                      )}
                    </Box>
                  )}
                  <Text>{new PlaceholderValue("The text you can edit")}</Text>
                </Box>
              )}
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
          )}
        </DialogOverlay>
      )}
    </Dialog>
  ),
};
