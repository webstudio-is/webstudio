import { Box, StorySection, theme } from "@webstudio-is/design-system";
import { GridChildSection } from "./grid-child";

export const GridChild = () => (
  <StorySection title="Grid child">
    <Box css={{ width: theme.sizes.sidebarWidth }}>
      <GridChildSection />
    </Box>
  </StorySection>
);

export default {
  title: "Style panel/Grid Child",
  component: GridChildSection,
};
