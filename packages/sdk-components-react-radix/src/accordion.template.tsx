/** @jsxImportSource @webstudio-is/template */
import {
  css,
  PlaceholderValue,
  setInstanceMeta,
  type TemplateMeta,
} from "@webstudio-is/template";
import {
  Box,
  HtmlEmbed,
  Text,
} from "@webstudio-is/sdk-components-react/components";
import {
  Accordion,
  AccordionContent,
  AccordionHeader,
  AccordionItem,
  AccordionTrigger,
} from "./components";
import {
  borderWidth,
  colors,
  fontSize,
  fontSizeLineHeight,
  height,
  spacing,
  transition,
  weights,
  width,
} from "./shared/theme";
import { ChevronDownIcon } from "@webstudio-is/icons/svg";
import { iconEmbedStyle } from "./shared/styles";
import { createLocalKeyframes } from "./shared/keyframes";

const createAccordionItem = (
  triggerText: string,
  contentText: string,
  index: number
) => {
  const accordionDown = createLocalKeyframes(
    `accd000${index + 1}`,
    "accordion-down",
    [
      {
        offset: 0,
        styles: css`
          height: 0;
        `,
      },
      {
        offset: 1,
        styles: css`
          height: var(--radix-accordion-content-height);
        `,
      },
    ]
  );
  const accordionUp = createLocalKeyframes(
    `accu000${index + 1}`,
    "accordion-up",
    [
      {
        offset: 0,
        styles: css`
          height: var(--radix-accordion-content-height, 0);
        `,
      },
      {
        offset: 1,
        styles: css`
          height: 0;
        `,
      },
    ]
  );
  return (
    <AccordionItem
      // border-b
      ws:style={css`
        border-bottom: ${borderWidth.DEFAULT} solid ${colors.border};
      `}
    >
      <AccordionHeader
        // flex
        ws:style={css`
          display: flex;
        `}
      >
        <AccordionTrigger
          // flex flex-1 items-center justify-between py-4 font-medium transition-all hover:underline [&[data-state=open]>svg]:rotate-180
          ws:style={css`
            display: flex;
            flex: 1 1 0;
            align-items: center;
            justify-content: space-between;
            padding: ${spacing[4]} 0;
            font-weight: ${weights.medium};
            --accordion-trigger-icon-transform: 0deg;
            &:hover {
              text-decoration-line: underline;
            }
            &[data-state="open"] {
              --accordion-trigger-icon-transform: 180deg;
            }
          `}
        >
          <Text>{new PlaceholderValue(triggerText)}</Text>
          {setInstanceMeta(
            { label: "Icon Container" },
            <Box
              // h-4 w-4 shrink-0 transition-transform duration-200
              ws:style={css`
                rotate: var(--accordion-trigger-icon-transform);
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
        </AccordionTrigger>
      </AccordionHeader>
      <AccordionContent
        forceMount={true}
        // overflow-hidden text-sm data-[state=closed]:animate-accordion-up data-[state=open]:animate-accordion-down
        // pb-4 pt-0
        ws:style={[
          ...css`
            overflow: hidden;
            font-size: ${fontSize.sm};
            line-height: ${fontSizeLineHeight.sm};
            animation-duration: var(--accordion-content-duration, 200ms);
            animation-timing-function: var(
              --accordion-content-easing,
              ease-out
            );
            &[data-state="closed"] {
              height: 0;
              animation-name: ${accordionUp.name};
            }
            &[data-state="open"] {
              animation-name: ${accordionDown.name};
            }
          `,
          accordionDown.declaration,
          accordionUp.declaration,
        ]}
      >
        {new PlaceholderValue(contentText)}
      </AccordionContent>
    </AccordionItem>
  );
};

/**
 * Styles source without animations:
 * https://github.com/shadcn-ui/ui/blob/main/apps/www/registry/default/ui/accordion.tsx
 *
 * Attributions
 * MIT License
 * Copyright (c) 2023 shadcn
 **/
export const meta: TemplateMeta = {
  category: "radix",
  description:
    "A vertically stacked set of interactive headings that each reveal an associated section of content. Clicking on the heading will open the item and close other items.",
  order: 3,
  template: (
    <Accordion collapsible={true} value="0">
      {createAccordionItem(
        "Is it accessible?",
        "Yes. It adheres to the WAI-ARIA design pattern.",
        0
      )}
      {createAccordionItem(
        "Is it styled?",
        "Yes. It comes with default styles that matches the other components' aesthetic.",
        1
      )}
      {createAccordionItem(
        "Is it animated?",
        "Yes. It's animated by default, but you can disable it if you prefer.",
        2
      )}
    </Accordion>
  ),
};
