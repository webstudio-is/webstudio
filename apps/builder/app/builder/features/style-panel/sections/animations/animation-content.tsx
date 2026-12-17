import { Fragment } from "react";
import { useStore } from "@nanostores/react";
import {
  Flex,
  Grid,
  PanelContent,
  ScrollArea,
  Separator,
  theme,
} from "@webstudio-is/design-system";
import {
  camelCaseProperty,
  keywordValues,
  propertiesData,
  propertyDescriptions,
} from "@webstudio-is/css-data";
import {
  toKeyframesProperty,
  type KeyframesValue,
} from "@webstudio-is/css-engine";
import { $selectedOrLastStyleSourceSelector } from "~/shared/nano-states";
import { Keyframes } from "~/builder/shared/keyframes/animation-keyframes";
import { PropertyLabel } from "../../property-label";
import {
  CssValueInput,
  CssValueInputContainer,
} from "../../shared/css-value-input";
import {
  $availableKeyframeNames,
  $availableUnitVariables,
  $availableVariables,
  $cssVarsMap,
  defaultKeyframesValue,
  useComputedStyleDecl,
  useComputedStyles,
} from "../../shared/model";
import { useReadonly } from "../../shared/readonly";
import {
  deleteProperty,
  resetEphemeralStyles,
  setProperty,
} from "../../shared/use-style-data";
import {
  animationLongHandProperties,
  getAlignedPropertyLayers,
  getAnimationItemName,
  getAnimationLocalLabel,
  getAnimationNameLayers,
  isLocalAnimationName,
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

const AnimationKeyframesEditor = ({
  keyframeName,
  localLabel,
  readonly,
  hasLocalKeyframes,
  onResetName,
  onSelectLocal,
  onSelectLocalLabel,
  onSelectName,
}: {
  keyframeName: string;
  localLabel: string;
  readonly: boolean;
  hasLocalKeyframes: boolean;
  onResetName: () => void;
  onSelectLocal: () => void;
  onSelectLocalLabel: (label: string) => boolean;
  onSelectName: (nextName: string) => void;
}) => {
  const property = toKeyframesProperty(keyframeName);
  const styleDecl = useComputedStyleDecl(property, { stateless: true });
  const styleSourceSelector = useStore($selectedOrLastStyleSourceSelector);

  const currentValue: KeyframesValue =
    hasLocalKeyframes && styleDecl.cascadedValue.type === "keyframes"
      ? styleDecl.cascadedValue
      : defaultKeyframesValue;

  const ownerStyleSourceId = styleDecl.source.styleSourceId;
  const isOwnedBySelectedSource =
    ownerStyleSourceId === undefined ||
    ownerStyleSourceId === styleSourceSelector?.styleSourceId;

  return (
    <Keyframes
      value={hasLocalKeyframes ? currentValue.value : []}
      disabled={
        readonly ||
        hasLocalKeyframes === false ||
        isOwnedBySelectedSource === false
      }
      header={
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
            onReset={onResetName}
          />
          <AnimationNameControl
            keyframeName={keyframeName}
            localLabel={localLabel}
            canRenameLocal={isOwnedBySelectedSource}
            disabled={readonly}
            onSelectLocal={onSelectLocal}
            onSelectLocalLabel={onSelectLocalLabel}
            onSelectName={onSelectName}
          />
        </PanelContent>
      }
      CssValueInput={CssValueInput}
      getCssVars={() => $cssVarsMap.get()}
      getAvailableVariables={() => $availableVariables.get()}
      getAvailableUnitVariables={() => $availableUnitVariables.get()}
      onChange={(nextKeyframes, isEphemeral) => {
        if (nextKeyframes === undefined && isEphemeral) {
          resetEphemeralStyles();
          return;
        }
        if (nextKeyframes !== undefined && hasLocalKeyframes) {
          setProperty(toKeyframesProperty(keyframeName))(
            { ...currentValue, value: nextKeyframes },
            { isEphemeral, stateless: true }
          );
        }
      }}
    />
  );
};

export const AnimationContent = ({ index }: { index: number }) => {
  const readonly = useReadonly();
  const styles = useComputedStyles(animationLongHandProperties);
  const styleByProperty = new Map(
    styles.map((styleDecl) => [styleDecl.property, styleDecl])
  );
  const animationName = styleByProperty.get("animation-name") ?? styles[0];
  const nameLayers = getAnimationNameLayers(animationName);
  const nameLayer = nameLayers[index];
  const keyframeName = getAnimationItemName(nameLayer);
  const globalKeyframeNames = useStore($availableKeyframeNames);
  const hasLocalKeyframes = isLocalAnimationName(
    keyframeName,
    globalKeyframeNames
  );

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

        <Separator />
        <Grid css={{ paddingBlock: theme.panel.paddingBlock }}>
          <AnimationKeyframesEditor
            keyframeName={keyframeName}
            localLabel={getAnimationLocalLabel(nameLayer, index)}
            readonly={readonly}
            hasLocalKeyframes={hasLocalKeyframes}
            onResetName={() => resetAnimationEntryName(animationName, index)}
            onSelectLocal={() =>
              selectAnimationEntryName(animationName, index, { type: "local" })
            }
            onSelectLocalLabel={(label) =>
              selectAnimationEntryName(animationName, index, {
                type: "label",
                label,
              })
            }
            onSelectName={(nextName) =>
              selectAnimationEntryName(animationName, index, {
                type: "name",
                name: nextName,
              })
            }
          />
        </Grid>
      </Flex>
    </ScrollArea>
  );
};
