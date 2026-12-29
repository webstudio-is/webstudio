import { useState, type ComponentProps } from "react";
import { NumberField } from "./number-field";
import { StoryGrid, StorySection } from "./storybook";
import { Text } from "./text";

export default { title: "Number Field", component: NumberField };

const Example = ({
  value: initial,
  ...props
}: ComponentProps<typeof NumberField>) => {
  const [value, setValue] = useState(initial);
  return <NumberField {...props} value={value} onValueChange={setValue} />;
};

export const Numbers = () => (
  <>
    <StorySection title="Drag or use the arrow keys">
      <StoryGrid horizontal>
        <Example
          aria-label="Width"
          value={768}
          min={0}
          suffix={<Text variant="unit">PX</Text>}
        />
        <Example
          aria-label="Opacity"
          value={0.45}
          min={0}
          max={1}
          step={0.01}
        />
        <Example
          aria-label="Offset"
          value={-0.125}
          min={-0.375}
          max={0.625}
          step={0.25}
        />
      </StoryGrid>
    </StorySection>
    <StorySection title="Field states">
      <StoryGrid horizontal>
        <Example aria-label="Optional" value="" placeholder="Optional" />
        <Example aria-label="Read only" value={12} readOnly />
        <Example aria-label="Disabled" value={24} disabled />
        <Example
          aria-label="Outside range"
          value={-1}
          min={0}
          color="error"
          aria-invalid
        />
      </StoryGrid>
    </StorySection>
  </>
);
