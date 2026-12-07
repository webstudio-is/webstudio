import { useState } from "react";
import { Button } from "./button";
import { Flex } from "./flex";
import { GlobalProgress as GlobalProgressComponent } from "./global-progress";
import { StorySection, StoryGrid } from "./storybook";

export default {
  title: "GlobalProgress",
  component: GlobalProgressComponent,
};

export const GlobalProgress = () => {
  const [value, setValue] = useState(40);
  return (
    <>
      <GlobalProgressComponent value={value} />
      <StorySection title="Global progress strip">
        <StoryGrid>
          <Flex gap="2">
            {[0, 25, 50, 75, 100].map((preset) => (
              <Button
                key={preset}
                color="primary"
                onClick={() => setValue(preset)}
              >
                {preset}%
              </Button>
            ))}
          </Flex>
        </StoryGrid>
      </StorySection>
    </>
  );
};
