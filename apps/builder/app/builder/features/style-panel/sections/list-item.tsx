import { useStore } from "@nanostores/react";
import { propertyDescriptions } from "@webstudio-is/css-data";
import type { CssProperty } from "@webstudio-is/css-engine";
import { Grid, theme } from "@webstudio-is/design-system";
import { SelectControl } from "../controls";
import { $selectedInstanceTag } from "../shared/model";
import { StyleSection } from "../shared/style-section";
import { PropertyLabel } from "../property-label";

export const label = "List item";

export const properties = ["list-style-type"] satisfies CssProperty[];

const ListItemSection = () => {
  return (
    <StyleSection label={label} properties={properties}>
      <Grid
        gap={2}
        css={{
          paddingInline: theme.panel.paddingInline,
          gridTemplateColumns: `1fr ${theme.spacing[21]}`,
        }}
      >
        <PropertyLabel
          label="List style type"
          description={propertyDescriptions.listStyleType}
          properties={["list-style-type"]}
        />
        <SelectControl property="list-style-type" />
      </Grid>
    </StyleSection>
  );
};

export const Section = () => {
  const tag = useStore($selectedInstanceTag);
  // allow customizing list item type only for list and list item
  if (tag !== "ul" && tag !== "ol" && tag !== "li") {
    return null;
  }
  return <ListItemSection />;
};
