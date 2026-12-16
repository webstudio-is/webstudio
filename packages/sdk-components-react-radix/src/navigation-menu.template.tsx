/** @jsxImportSource @webstudio-is/template */
import type { ReactNode } from "react";
import { ChevronDownIcon } from "@webstudio-is/icons/svg";
import {
  css,
  PlaceholderValue,
  setInstanceMeta,
  type TemplateMeta,
} from "@webstudio-is/template";
import {
  Box,
  Button,
  HtmlEmbed,
  Link,
  Paragraph,
  Text,
} from "@webstudio-is/sdk-components-react/components";
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
  NavigationMenuViewport,
} from "./components";
import { getButtonStyle, iconEmbedStyle } from "./shared/styles";
import { createLocalKeyframes } from "./shared/keyframes";
import {
  borderRadius,
  borderWidth,
  boxShadow,
  colors,
  fontSize,
  height,
  lineHeight,
  spacing,
  transition,
  weights,
  width,
} from "./shared/theme";

const components = [
  {
    title: "Sheet",
    href: "/docs/components/sheet",
    description:
      "Extends the Dialog component to display content that complements the main content of the screen.",
  },
  {
    title: "Navigation Menu",
    href: "/docs/components/navigation-menu",
    description: "A collection of links for navigating websites.",
  },
  {
    title: "Tabs",
    href: "/docs/components/tabs",
    description:
      "A set of layered sections of content—known as tab panels—that are displayed one at a time.",
  },
  {
    title: "Accordion",
    href: "/docs/components/accordion",
    description:
      "A vertically stacked set of interactive headings that each reveal a section of content.",
  },
  {
    title: "Dialog",
    href: "/docs/components/dialog",
    description:
      "A window overlaid on either the primary window or another dialog window, rendering the content underneath inert.",
  },
  {
    title: "Collapsible",
    href: "/docs/components/collapsible",
    description: "An interactive component which expands/collapses a panel.",
  },
  {
    title: "Popover",
    href: "/docs/components/popover",
    description: "Displays rich content in a portal, triggered by a button.",
  },
  {
    title: "Tooltip",
    href: "/docs/components/tooltip",
    description:
      "A popup that displays information related to an element when the element receives keyboard focus or the mouse hovers over it.",
  },
  {
    title: "Button",
    href: "/docs/components/button",
    description: "Displays a button or a component that looks like a button.",
  },
];

const createMenuContentItem = (props: (typeof components)[number]) => (
  <NavigationMenuLink key={props.title}>
    <Link
      href={`https://ui.shadcn.com${props.href}`}
      // block select-none space-y-1 rounded-md p-3 leading-none
      // no-underline outline-none transition-colors
      // hover:bg-accent hover:text-accent-foreground
      // focus:bg-accent focus:text-accent-foreground
      ws:style={css`
        color: inherit;
        display: flex;
        flex-direction: column;
        user-select: none;
        gap: ${spacing[1]};
        border-radius: ${borderRadius.md};
        padding: ${spacing[3]};
        line-height: ${lineHeight.none};
        text-decoration-line: none;
        outline: none;
        &:hover,
        &:focus {
          background-color: ${colors.accent};
          color: ${colors.accentForeground};
        }
      `}
    >
      <Text
        // text-sm font-medium leading-none
        ws:style={css`
          font-size: ${fontSize.sm};
          font-weight: ${weights.medium};
          line-height: ${lineHeight.none};
        `}
      >
        {new PlaceholderValue(props.title)}
      </Text>
      <Paragraph
        // line-clamp-2 text-sm leading-snug text-muted-foreground
        ws:style={css`
          margin: 0;
          overflow: hidden;
          display: -webkit-box;
          -webkit-box-orient: vertical;
          -webkit-line-clamp: 2;
          font-size: ${fontSize.sm};
          line-height: ${lineHeight.snug};
          color: ${colors.mutedForeground};
        `}
      >
        {new PlaceholderValue(props.description)}
      </Paragraph>
    </Link>
  </NavigationMenuLink>
);

const createMenuContentList = (props: { count: number; offset: number }) =>
  setInstanceMeta(
    { label: "Flex Column" },
    <Box
      ws:style={css`
        width: ${width[64]};
        display: flex;
        gap: ${spacing[4]};
        flex-direction: column;
      `}
    >
      {components
        .slice(props.offset, props.offset + props.count)
        .map(createMenuContentItem)}
    </Box>
  );

const aboutMenuContent = setInstanceMeta(
  { label: "Content" },
  <Box
    ws:style={css`
      display: flex;
      gap: ${spacing[4]};
      padding: ${spacing[2]};
    `}
  >
    <Box
      ws:style={css`
        background-color: ${colors.border};
        padding: ${spacing[4]};
        width: ${width[48]};
        border-radius: ${borderRadius.md};
      `}
    >
      {new PlaceholderValue("")}
    </Box>
    {createMenuContentList({ count: 3, offset: 0 })}
  </Box>
);

const componentsMenuContent = setInstanceMeta(
  { label: "Content" },
  <Box
    ws:style={css`
      display: flex;
      gap: ${spacing[4]};
    `}
  >
    {createMenuContentList({ count: 3, offset: 3 })}
    {createMenuContentList({ count: 3, offset: 6 })}
  </Box>
);

const navViewportIn = createLocalKeyframes(
  "nmvi0001",
  "navigation-menu-viewport-in",
  [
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
  ]
);

const navViewportOut = createLocalKeyframes(
  "nmvo0001",
  "navigation-menu-viewport-out",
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

const createMenuItem = (title: string, content: ReactNode, index: number) => {
  const enterFromStart = createLocalKeyframes(
    `nmfs000${index + 1}`,
    "navigation-menu-enter-from-start",
    [
      {
        offset: 0,
        styles: css`
          opacity: 0;
          transform: translateX(-200px);
        `,
      },
      {
        offset: 1,
        styles: css`
          opacity: 1;
          transform: translateX(0);
        `,
      },
    ]
  );
  const enterFromEnd = createLocalKeyframes(
    `nmfe000${index + 1}`,
    "navigation-menu-enter-from-end",
    [
      {
        offset: 0,
        styles: css`
          opacity: 0;
          transform: translateX(200px);
        `,
      },
      {
        offset: 1,
        styles: css`
          opacity: 1;
          transform: translateX(0);
        `,
      },
    ]
  );
  const exitToStart = createLocalKeyframes(
    `nmts000${index + 1}`,
    "navigation-menu-exit-to-start",
    [
      {
        offset: 0,
        styles: css`
          opacity: 1;
          transform: translateX(0);
        `,
      },
      {
        offset: 1,
        styles: css`
          opacity: 0;
          transform: translateX(-200px);
        `,
      },
    ]
  );
  const exitToEnd = createLocalKeyframes(
    `nmte000${index + 1}`,
    "navigation-menu-exit-to-end",
    [
      {
        offset: 0,
        styles: css`
          opacity: 1;
          transform: translateX(0);
        `,
      },
      {
        offset: 1,
        styles: css`
          opacity: 0;
          transform: translateX(200px);
        `,
      },
    ]
  );
  return (
    <NavigationMenuItem>
      <NavigationMenuTrigger>
        <Button
          ws:style={[
            ...getButtonStyle("ghost", "sm"),
            ...css`
              --navigation-menu-trigger-icon-transform: 0deg;
              &[data-state="open"] {
                --navigation-menu-trigger-icon-transform: 180deg;
              }
            `,
          ]}
        >
          <Text>{new PlaceholderValue(title)}</Text>
          {setInstanceMeta(
            { label: "Icon Container" },
            <Box
              // h-4 w-4 shrink-0 transition-transform duration-200
              ws:style={css`
                margin-left: ${spacing[1]};
                rotate: var(--navigation-menu-trigger-icon-transform);
                height: ${height[4]};
                width: ${width[4]};
                flex-shrink: 0;
                transition: ${transition.all};
                transition-duration: 200ms;
              `}
            >
              {setInstanceMeta(
                { label: "Chevron Icon" },
                <HtmlEmbed ws:style={iconEmbedStyle} code={ChevronDownIcon} />
              )}
            </Box>
          )}
        </Button>
      </NavigationMenuTrigger>
      <NavigationMenuContent
        // left-0 top-0 absolute w-max
        ws:style={[
          ...css`
            left: 0;
            top: 0;
            position: absolute;
            width: max-content;
            padding: ${spacing[4]};
            animation-duration: var(--navigation-menu-content-duration, 200ms);
            animation-timing-function: var(
              --navigation-menu-content-easing,
              ease-out
            );
            &[data-motion="from-start"] {
              animation-name: ${enterFromStart.name};
            }
            &[data-motion="from-end"] {
              animation-name: ${enterFromEnd.name};
            }
            &[data-motion="to-start"] {
              animation-name: ${exitToStart.name};
              animation-fill-mode: forwards;
            }
            &[data-motion="to-end"] {
              animation-name: ${exitToEnd.name};
              animation-fill-mode: forwards;
            }
          `,
          enterFromStart.declaration,
          enterFromEnd.declaration,
          exitToStart.declaration,
          exitToEnd.declaration,
        ]}
      >
        {content}
      </NavigationMenuContent>
    </NavigationMenuItem>
  );
};

const createMenuLink = (title: string) => {
  return (
    <NavigationMenuItem>
      <NavigationMenuLink>
        <Link
          ws:style={[
            ...getButtonStyle("ghost", "sm"),
            ...css`
              text-decoration-line: none;
              color: currentColor;
            `,
          ]}
        >
          {new PlaceholderValue(title)}
        </Link>
      </NavigationMenuLink>
    </NavigationMenuItem>
  );
};

export const meta: TemplateMeta = {
  category: "radix",
  description: "A collection of links for navigating websites.",
  order: 2,
  template: (
    <NavigationMenu
      // relative
      // Omiting this: z-10 flex max-w-max flex-1 items-center justify-center
      ws:style={css`
        position: relative;
        max-width: max-content;
      `}
    >
      <NavigationMenuList
        ws:style={css`
          /* ul defaults in tailwind */
          padding: 0;
          margin: 0;
          /* shadcdn styles */
          display: flex;
          flex: 1 1 0;
          list-style-type: none;
          align-items: center;
          justify-content: center;
          gap: ${spacing[1]};
        `}
      >
        {createMenuItem("About", aboutMenuContent, 0)}
        {createMenuItem("Components", componentsMenuContent, 1)}
        {createMenuLink("Standalone")}
      </NavigationMenuList>
      {setInstanceMeta(
        { label: "Viewport Container" },
        <Box
          // absolute left-0 top-full flex justify-center
          ws:style={css`
            position: absolute;
            left: 0;
            top: 100%;
            display: flex;
            justify-content: center;
          `}
        >
          <NavigationMenuViewport
            /*
            origin-top-center relative mt-1.5 w-full
            overflow-hidden rounded-md border bg-popover text-popover-foreground shadow-lg
            h-[var(--radix-navigation-menu-viewport-height)]
            w-[var(--radix-navigation-menu-viewport-width)]
            // anims
            [animation-duration:150ms!important] [transition-duration:150ms!important]
            data-[state=open]:animate-in data-[state=closed]:animate-out
            data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-90
          */
            ws:style={[
              ...css`
                position: relative;
                margin-top: ${spacing[1.5]};
                overflow: hidden;
                border-radius: ${borderRadius.md};
                border: ${borderWidth.DEFAULT} solid ${colors.border};
                background-color: ${colors.popover};
                color: ${colors.popoverForeground};
                box-shadow: ${boxShadow.lg};
                height: var(--radix-navigation-menu-viewport-height);
                width: var(--radix-navigation-menu-viewport-width);
                transform-origin: top center;
                transition-property: width, height;
                transition-duration: var(
                  --navigation-menu-viewport-duration,
                  200ms
                );
                transition-timing-function: var(
                  --navigation-menu-viewport-easing,
                  ease-out
                );
                animation-duration: var(
                  --navigation-menu-viewport-duration,
                  200ms
                );
                animation-timing-function: var(
                  --navigation-menu-viewport-easing,
                  ease-out
                );
                &[data-state="open"] {
                  animation-name: ${navViewportIn.name};
                }
                &[data-state="closed"] {
                  animation-name: ${navViewportOut.name};
                  animation-fill-mode: forwards;
                }
              `,
              navViewportIn.declaration,
              navViewportOut.declaration,
            ]}
          />
        </Box>
      )}
    </NavigationMenu>
  ),
};
