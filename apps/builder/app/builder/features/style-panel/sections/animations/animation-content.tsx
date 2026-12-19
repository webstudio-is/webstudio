import { Fragment } from "react";
import { useStore } from "@nanostores/react";
import {
  Flex,
  Grid,
  Link,
  PanelContent,
  ScrollArea,
  Separator,
  Text,
  theme,
} from "@webstudio-is/design-system";
import {
  camelCaseProperty,
  keywordValues,
  propertiesData,
  propertyDescriptions,
} from "@webstudio-is/css-data";
import { PropertyLabel } from "../../property-label";
import { CssValueInputContainer } from "../../shared/css-value-input";
import {
  $availableKeyframeNames,
  $availableUnitVariables,
  $availableVariables,
  jumpToGlobalRootKeyframes,
  useComputedStyles,
} from "../../shared/model";
import { useReadonly } from "../../shared/readonly";
import {
  deleteProperty,
  resetEphemeralStyles,
} from "../../shared/use-style-data";
import {
  animationLongHandProperties,
  getAlignedPropertyLayers,
  getAnimationItemName,
  getAnimationNameLayers,
  resetAnimationEntryName,
  selectAnimationEntryName,
  setAnimationLayerItem,
  type AnimationLonghandProperty,
} from "./animation-layers";
import { AnimationNameControl } from "./animation-name";

const playbackPropertyRows: ReadonlyArray<{
  label: string;
  property: Exclude<
    AnimationLonghandProperty,
    "animation-name" | "animation-play-state"
  >;
  unitVariables?: boolean;
}> = [
  { label: "Duration", property: "animation-duration", unitVariables: true },
  { label: "Delay", property: "animation-delay", unitVariables: true },
  { label: "Easing", property: "animation-timing-function" },
  {
    label: "Iterations",
    property: "animation-iteration-count",
    unitVariables: true,
  },
  { label: "Direction", property: "animation-direction" },
  { label: "Fill mode", property: "animation-fill-mode" },
  { label: "Composition", property: "animation-composition" },
];

export const AnimationContent = ({ index }: { index: number }) => {
  const readonly = useReadonly();
  const availableKeyframeNames = useStore($availableKeyframeNames);
  const styles = useComputedStyles(animationLongHandProperties);
  const styleByProperty = new Map(
    styles.map((styleDecl) => [styleDecl.property, styleDecl])
  );
  const animationName = styleByProperty.get("animation-name") ?? styles[0];
  const nameLayers = getAnimationNameLayers(animationName);
  const nameLayer = nameLayers[index];
  const keyframeName = getAnimationItemName(nameLayer);
  const isAvailableGlobalKeyframe =
    keyframeName !== "none" && availableKeyframeNames.includes(keyframeName);

  const resetLayerItem = (
    styleDecl: (typeof styles)[number],
    options?: { isEphemeral?: boolean }
  ) => {
    if (options?.isEphemeral === true) {
      resetEphemeralStyles();
      return;
    }
    const property = styleDecl.property as AnimationLonghandProperty;
    if (nameLayers.length <= 1) {
      deleteProperty(property);
      return;
    }
    setAnimationLayerItem(
      styleDecl,
      index,
      propertiesData[property].initial,
      undefined,
      nameLayers
    );
  };

  return (
    <ScrollArea>
      <Flex direction="column">
        <PanelContent
          as={Grid}
          gap="2"
          css={{
            gridTemplateColumns: `1fr ${theme.spacing[23]}`,
          }}
        >
          <PropertyLabel
            label="Name"
            description={propertyDescriptions.animationName}
            properties={["animation-name"]}
            onReset={() => resetAnimationEntryName(animationName, index)}
          />
          <AnimationNameControl
            keyframeName={keyframeName}
            disabled={readonly}
            onSelectName={(nextName) =>
              selectAnimationEntryName(animationName, index, nextName)
            }
          />
          {isAvailableGlobalKeyframe && (
            <Text color="subtle" css={{ gridColumn: "1 / -1" }}>
              Defined on{" "}
              <Link
                href="#global-root-keyframes"
                variant="inherit"
                onClick={(event) => {
                  event.preventDefault();
                  jumpToGlobalRootKeyframes(keyframeName);
                }}
              >
                Global Root
              </Link>{" "}
              and available across the project.
            </Text>
          )}
        </PanelContent>

        <Separator />

        <PanelContent
          as={Grid}
          gap="2"
          css={{
            gridTemplateColumns: `1fr ${theme.spacing[23]}`,
          }}
        >
          {playbackPropertyRows.map(({ label, property, unitVariables }) => {
            const styleDecl = styleByProperty.get(property)!;
            const layerValue = getAlignedPropertyLayers(
              property,
              styleDecl.cascadedValue,
              nameLayers.length
            )[index];
            return (
              <Fragment key={property}>
                <PropertyLabel
                  label={label}
                  description={
                    propertyDescriptions[camelCaseProperty(property)]
                  }
                  properties={[property]}
                  onReset={() => resetLayerItem(styleDecl)}
                />
                <CssValueInputContainer
                  disabled={readonly}
                  property={property}
                  styleSource={styleDecl.source.name}
                  getOptions={() => [
                    ...(keywordValues[property] ?? []).map((keyword) => ({
                      type: "keyword" as const,
                      value: keyword,
                    })),
                    ...(unitVariables
                      ? $availableUnitVariables.get()
                      : $availableVariables.get()),
                  ]}
                  value={layerValue ?? propertiesData[property].initial}
                  onDelete={(options) => resetLayerItem(styleDecl, options)}
                  onUpdate={(value, options) => {
                    setAnimationLayerItem(
                      styleDecl,
                      index,
                      value,
                      options,
                      nameLayers
                    );
                  }}
                />
              </Fragment>
            );
          })}
        </PanelContent>
      </Flex>
    </ScrollArea>
  );
};
