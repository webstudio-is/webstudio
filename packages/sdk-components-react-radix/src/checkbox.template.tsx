/** @jsxImportSource @webstudio-is/template */
import { CheckMarkIcon } from "@webstudio-is/icons/svg";
import {
  type TemplateMeta,
  css,
  PlaceholderValue,
  setInstanceMeta,
} from "@webstudio-is/template";
import { HtmlEmbed, Text } from "@webstudio-is/sdk-components-react/components";
import { Checkbox, CheckboxIndicator, Label } from "./components";
import {
  borderRadius,
  borderWidth,
  boxShadow,
  colors,
  height,
  opacity,
  spacing,
  width,
} from "./shared/theme";
import { iconEmbedStyle } from "./shared/styles";
import { createLocalKeyframes } from "./shared/keyframes";

const checkboxIndicatorIn = createLocalKeyframes(
  "chki0001",
  "checkbox-indicator-in",
  [
    {
      offset: 0,
      styles: css`
        opacity: 0;
        transform: scale(0.75);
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

const checkboxIndicatorOut = createLocalKeyframes(
  "chko0001",
  "checkbox-indicator-out",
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
        transform: scale(0.75);
      `,
    },
  ]
);

export const meta: TemplateMeta = {
  category: "radix",
  description:
    "Use within a form to allow your users to toggle between checked and not checked. Group checkboxes by matching their “Name” properties. Unlike radios, any number of checkboxes in a group can be checked.",
  order: 101,
  template: setInstanceMeta(
    { label: "Checkbox Field" },
    <Label
      ws:style={css`
        display: flex;
        gap: ${spacing[2]};
        align-items: center;
      `}
    >
      <Checkbox
        // peer h-4 w-4 shrink-0 rounded-sm border border-primary ring-offset-background
        // focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2
        // disabled:cursor-not-allowed disabled:opacity-50
        // data-[state=checked]:bg-primary
        // data-[state=checked]:text-primary-foreground",
        ws:style={css`
          height: ${height[4]};
          width: ${width[4]};
          flex-shrink: 0;
          border-radius: ${borderRadius.sm};
          border: ${borderWidth.DEFAULT} solid ${colors.primary};
          &:focus-visible {
            outline: none;
            box-shadow: ${boxShadow.ring};
          }
          &:disabled {
            cursor: not-allowed;
            opacity: ${opacity[50]};
          }
          &[data-state="checked"] {
            background-color: ${colors.primary};
            color: ${colors.primaryForeground};
          }
        `}
      >
        <CheckboxIndicator
          // flex items-center justify-center text-current
          ws:style={[
            ...css`
              display: flex;
              align-items: center;
              justify-content: center;
              color: currentColor;
              animation-duration: var(--checkbox-indicator-duration, 150ms);
              animation-timing-function: var(
                --checkbox-indicator-easing,
                ease-out
              );
              &[data-state="checked"] {
                animation-name: ${checkboxIndicatorIn.name};
              }
              &[data-state="indeterminate"] {
                animation-name: ${checkboxIndicatorIn.name};
              }
              &[data-state="unchecked"] {
                color: ${colors.primaryForeground};
                animation-name: ${checkboxIndicatorOut.name};
                animation-fill-mode: forwards;
              }
            `,
            checkboxIndicatorIn.declaration,
            checkboxIndicatorOut.declaration,
          ]}
        >
          {setInstanceMeta(
            { label: "Indicator Icon" },
            <HtmlEmbed ws:style={iconEmbedStyle} code={CheckMarkIcon} />
          )}
        </CheckboxIndicator>
      </Checkbox>
      {setInstanceMeta(
        { label: "Checkbox Label" },
        <Text tag="span">{new PlaceholderValue("Checkbox")}</Text>
      )}
    </Label>
  ),
};
