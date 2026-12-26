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
import {
  zoomInKeyframes,
  zoomOutKeyframes,
} from "./shared/animation-keyframes";

const createRadioGroupItem = ({
  value,
  label,
}: {
  value: string;
  label: string;
}) => {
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
            ...zoomInKeyframes,
            ...zoomOutKeyframes,
            ...css`
              display: flex;
              align-items: center;
              justify-content: center;
              animation-duration: var(--radix-radio-group-duration, 150ms);
              &[data-state="checked"] {
                animation-name: zoom-in;
              }
              &[data-state="unchecked"] {
                animation-name: zoom-out;
                animation-fill-mode: forwards;
              }
            `,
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
      {createRadioGroupItem({ value: "default", label: "Default" })}
      {createRadioGroupItem({ value: "comfortable", label: "Comfortable" })}
      {createRadioGroupItem({ value: "compact", label: "Compact" })}
    </RadioGroup>
  ),
};
