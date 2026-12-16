/** @jsxImportSource @webstudio-is/template */
import {
  css,
  PlaceholderValue,
  setInstanceMeta,
  type TemplateMeta,
} from "@webstudio-is/template";
import { DotIcon } from "@webstudio-is/icons/svg";
import { HtmlEmbed, Text } from "@webstudio-is/sdk-components-react/components";
import {
  Label,
  RadioGroup,
  RadioGroupIndicator,
  RadioGroupItem,
} from "./components";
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

const createRadioGroupItem = ({
  value,
  label,
  index,
}: {
  value: string;
  label: string;
  index: number;
}) => {
  const radioIndicatorIn = createLocalKeyframes(
    `radi000${index + 1}`,
    "radio-indicator-in",
    [
      {
        offset: 0,
        styles: css`
          opacity: 0;
          transform: scale(0.5);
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
  const radioIndicatorOut = createLocalKeyframes(
    `rado000${index + 1}`,
    "radio-indicator-out",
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
          transform: scale(0.5);
        `,
      },
    ]
  );
  return (
    <Label
      // flex items-center space-x-2
      ws:style={css`
        display: flex;
        align-items: center;
        gap: ${spacing[2]};
      `}
    >
      <RadioGroupItem
        value={value}
        // aspect-square h-4 w-4 rounded-full border border-primary text-primary ring-offset-background
        // focus:outline-none
        // focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2
        // disabled:cursor-not-allowed disabled:opacity-50
        ws:style={css`
          aspect-ratio: 1 / 1;
          height: ${height[4]};
          width: ${width[4]};
          border-radius: ${borderRadius.full};
          border: ${borderWidth.DEFAULT} solid ${colors.primary};
          color: ${colors.primary};
          &:focus-visible {
            outline: none;
            box-shadow: ${boxShadow.ring};
          }
          &:disabled {
            cursor: not-allowed;
            opacity: ${opacity[50]};
          }
        `}
      >
        <RadioGroupIndicator
          ws:style={[
            ...css`
              display: flex;
              align-items: center;
              justify-content: center;
              animation-duration: var(--radio-group-indicator-duration, 150ms);
              animation-timing-function: var(
                --radio-group-indicator-easing,
                ease-out
              );
              &[data-state="checked"] {
                animation-name: ${radioIndicatorIn.name};
              }
              &[data-state="unchecked"] {
                animation-name: ${radioIndicatorOut.name};
                animation-fill-mode: forwards;
              }
            `,
            radioIndicatorIn.declaration,
            radioIndicatorOut.declaration,
          ]}
        >
          {setInstanceMeta(
            { label: "Indicator Icon" },
            <HtmlEmbed ws:style={iconEmbedStyle} code={DotIcon} />
          )}
        </RadioGroupIndicator>
      </RadioGroupItem>
      <Text>{new PlaceholderValue(label)}</Text>
    </Label>
  );
};

export const meta: TemplateMeta = {
  category: "radix",
  order: 100,
  description:
    "A set of checkable buttons—known as radio buttons—where no more than one of the buttons can be checked at a time.",
  template: (
    <RadioGroup
      // grid gap-2
      ws:style={css`
        display: flex;
        flex-direction: column;
        gap: ${spacing[2]};
      `}
    >
      {createRadioGroupItem({ value: "default", label: "Default", index: 0 })}
      {createRadioGroupItem({
        value: "comfortable",
        label: "Comfortable",
        index: 1,
      })}
      {createRadioGroupItem({ value: "compact", label: "Compact", index: 2 })}
    </RadioGroup>
  ),
};
