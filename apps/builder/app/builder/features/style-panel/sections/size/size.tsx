import {
  camelCaseProperty,
  propertyDescriptions,
} from "@webstudio-is/css-data";
import type { CssProperty } from "@webstudio-is/css-engine";
import {
  PanelContent,
  Flex,
  Grid,
  IconButton,
  Separator,
  styled,
  FloatingPanel,
  theme,
} from "@webstudio-is/design-system";
import { PositionControl, SelectControl, TextControl } from "../../controls";
import {
  EyeOpenIcon,
  AutoScrollIcon,
  EllipsesIcon,
  CropIcon,
  EyeClosedIcon,
} from "@webstudio-is/icons";
import { StyleSection } from "../../shared/style-section";
import { ToggleGroupControl } from "../../controls/toggle-group/toggle-group-control";
import { humanizeString } from "~/shared/string-utils";
import { PropertyLabel } from "../../property-label";
import { useComputedStyleDecl } from "../../shared/model";
import { deleteProperty } from "../../shared/use-style-data";
import { useReadonly } from "../../shared/readonly";

const SizeProperty = ({ property }: { property: CssProperty }) => {
  return (
    <Grid gap={1}>
      <PropertyLabel
        label={humanizeString(property)}
        description={propertyDescriptions[camelCaseProperty(property)]}
        properties={[property]}
      />
      <TextControl property={property} />
    </Grid>
  );
};

const ObjectPosition = () => {
  const readonly = useReadonly();
  const styleDecl = useComputedStyleDecl("object-position");
  return (
    <Flex justify="end">
      <FloatingPanel
        title="Object position"
        placement="bottom-within"
        content={
          <PanelContent as={Flex}>
            <PositionControl property="object-position" styleDecl={styleDecl} />
          </PanelContent>
        }
      >
        <IconButton
          disabled={readonly}
          variant={styleDecl.source.name}
          onClick={(event) => {
            if (event.altKey) {
              event.preventDefault();
              deleteProperty("object-position");
            }
          }}
        >
          <EllipsesIcon />
        </IconButton>
      </FloatingPanel>
    </Flex>
  );
};

export const label = "Size";

export const properties = [
  "width",
  "height",
  "min-width",
  "min-height",
  "max-width",
  "max-height",
  "overflow-x",
  "overflow-y",
  "object-fit",
  "object-position",
  "aspect-ratio",
] satisfies Array<CssProperty>;

const SectionLayout = styled(Grid, {
  columnGap: theme.spacing[5],
  rowGap: theme.spacing[5],
  paddingInline: theme.panel.paddingInline,
});

export const Section = () => {
  return (
    <StyleSection label={label} properties={properties}>
      <Flex direction="column" gap="2" css={{ paddingInline: 0 }}>
        <SectionLayout columns={2}>
          <SizeProperty property="width" />
          <SizeProperty property="height" />
          <SizeProperty property="min-width" />
          <SizeProperty property="min-height" />
          <SizeProperty property="max-width" />
          <SizeProperty property="max-height" />
          <PropertyLabel
            label="Aspect ratio"
            description={propertyDescriptions.aspectRatio}
            properties={["aspect-ratio"]}
          />
          <TextControl property="aspect-ratio" />
        </SectionLayout>
        <Separator />
        <SectionLayout columns={2}>
          <PropertyLabel
            label="Overflow"
            description={propertyDescriptions.overflow}
            properties={["overflow-x", "overflow-y"]}
          />
          <ToggleGroupControl
            label="Overflow"
            properties={["overflow-x", "overflow-y"]}
            items={[
              {
                child: <EyeOpenIcon />,
                description: propertyDescriptions["overflowX:visible"],
                value: "visible",
              },
              {
                child: <CropIcon />,
                description: propertyDescriptions["overflowX:clip"],
                value: "clip",
              },
              {
                child: <EyeClosedIcon />,
                description: propertyDescriptions["overflowX:hidden"],
                value: "hidden",
              },
              {
                child: <AutoScrollIcon />,
                description: propertyDescriptions["overflowX:auto"],
                value: "auto",
              },
            ]}
          />
          <PropertyLabel
            label="Object fit"
            description={propertyDescriptions.objectFit}
            properties={["object-fit"]}
          />
          <SelectControl property="object-fit" />
          <PropertyLabel
            label="Object position"
            description={propertyDescriptions.objectPosition}
            properties={["object-position"]}
          />
          <ObjectPosition />
        </SectionLayout>
      </Flex>
    </StyleSection>
  );
};
