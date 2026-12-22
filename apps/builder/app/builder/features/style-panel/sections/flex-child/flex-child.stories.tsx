import { Box, StorySection, theme } from "@webstudio-is/design-system";
import { FlexChildSection } from "./flex-child";

export const FlexChild = () => (
  <StorySection title="Flex child">
    <Box css={{ width: theme.sizes.sidebarWidth }}>
      <FlexChildSection />
    </Box>
  </StorySection>
);

export default {
  title: "Style panel/Flex Child",
  component: FlexChildSection,
};
