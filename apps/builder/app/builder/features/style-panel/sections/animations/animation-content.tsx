import { Fragment } from "react";
import {
  Flex,
  Grid,
  PanelContent,
  ScrollAreaNative,
  theme,
} from "@webstudio-is/design-system";
import {
  camelCaseProperty,
  keywordValues,
  propertiesData,
  propertyDescriptions,
} from "@webstudio-is/css-data";
import {
  ANIMATION_LONGHAND_PROPERTIES,
  type AnimationLonghandProperty,
} from "@webstudio-is/css-engine";
import { PropertyLabel } from "../../property-label";
import { CssValueInputContainer } from "../../shared/css-value-input";
import {
  $availableUnitVariables,
  $availableVariables,
  useComputedStyles,
} from "../../shared/model";
import { useReadonly } from "../../shared/readonly";
import {
  deleteProperty,
  resetEphemeralStyles,
} from "../../shared/use-style-data";
import {
  clearAnimationEntryName,
  getAlignedPropertyLayers,
  getAnimationEntryCount,
  getAnimationItemName,
  getAnimationNameLayers,
  isAnimationEntryHidden,
  resetAnimationEntryName,
  selectAnimationEntryName,
  setAnimationLayerItem,
  withoutHiddenFlag,
} from "./animation-layers";
import { AnimationNameControl } from "../../shared/keyframes/animation-name";
import { easingPresets } from "../../shared/keyframes/easing-input";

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
  const styles = useComputedStyles(ANIMATION_LONGHAND_PROPERTIES);
  const styleByProperty = new Map(
    styles.map((styleDecl) => [styleDecl.property, styleDecl])
  );
  const animationName = styleByProperty.get("animation-name") ?? styles[0];
  const nameLayers = getAnimationNameLayers(animationName);
  const entryCount = getAnimationEntryCount(styles);
  const hiddenEntries = Array.from({ length: entryCount }, (_, entryIndex) =>
    isAnimationEntryHidden(styles, entryIndex)
  );
  const nameLayer = nameLayers[index];
  const keyframeName = getAnimationItemName(nameLayer);

  const resetLayerItem = (
    styleDecl: (typeof styles)[number],
    options?: { isEphemeral?: boolean }
  ) => {
    if (options?.isEphemeral === true) {
      resetEphemeralStyles();
      return;
    }
    const property = styleDecl.property;
    if (entryCount <= 1) {
      deleteProperty(property);
      return;
    }
    setAnimationLayerItem(
      styleDecl,
      index,
      propertiesData[property].initial,
      undefined,
      nameLayers,
      entryCount,
      hiddenEntries
    );
  };

  return (
    <ScrollAreaNative css={{ minHeight: 0 }}>
      <Flex direction="column">
        <PanelContent
          as={Grid}
          gap="2"
          css={{
            gridTemplateColumns: `1fr ${theme.spacing[23]}`,
          }}
        >
          {playbackPropertyRows.map(({ label, property, unitVariables }) => {
            const styleDecl = styleByProperty.get(property);
            if (styleDecl === undefined) {
              return null;
            }
            const layerValue = getAlignedPropertyLayers(
              property,
              styleDecl.cascadedValue,
              entryCount
            )[index];
            const editableValue =
              layerValue === undefined
                ? propertiesData[property].initial
                : withoutHiddenFlag(layerValue);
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
                    ...(property === "animation-timing-function"
                      ? easingPresets
                      : []),
                    ...(unitVariables
                      ? $availableUnitVariables.get()
                      : $availableVariables.get()),
                  ]}
                  value={editableValue}
                  onDelete={(options) => resetLayerItem(styleDecl, options)}
                  onUpdate={(value, options) => {
                    setAnimationLayerItem(
                      styleDecl,
                      index,
                      value,
                      options,
                      nameLayers,
                      entryCount,
                      hiddenEntries
                    );
                  }}
                />
              </Fragment>
            );
          })}
          <PropertyLabel
            label="Keyframes"
            description={propertyDescriptions.animationName}
            properties={["animation-name"]}
            onReset={() => resetAnimationEntryName(animationName, index)}
          />
          <AnimationNameControl
            keyframeName={keyframeName}
            disabled={readonly}
            onSelectName={(nextName) =>
              selectAnimationEntryName(styles, index, nextName)
            }
            onClearName={() => clearAnimationEntryName(styles, index)}
          />
        </PanelContent>
      </Flex>
    </ScrollAreaNative>
  );
};
