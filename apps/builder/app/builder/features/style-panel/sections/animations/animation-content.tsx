import { useEffect, useId, useState } from "react";
import { useStore } from "@nanostores/react";
import {
  Flex,
  Grid,
  InputField,
  Label,
  PanelContent,
  ScrollArea,
  Separator,
  theme,
} from "@webstudio-is/design-system";
import {
  keywordValues,
  propertiesData,
  propertyDescriptions,
} from "@webstudio-is/css-data";
import {
  isLocalKeyframesName,
  toKeyframesProperty,
  type KeyframesValue,
} from "@webstudio-is/css-engine";
import { $selectedOrLastStyleSourceSelector } from "~/shared/nano-states";
import { Keyframes } from "~/builder/shared/keyframes/animation-keyframes";
import { PropertyInlineLabel } from "../../property-label";
import {
  CssValueInput,
  CssValueInputContainer,
} from "../../shared/css-value-input";
import {
  $availableUnitVariables,
  $availableVariables,
  $cssVarsMap,
  $globalKeyframes,
  useComputedStyleDecl,
  useComputedStyles,
} from "../../shared/model";
import { useReadonly } from "../../shared/readonly";
import { resetEphemeralStyles } from "../../shared/use-style-data";
import {
  animationLongHandProperties,
  defaultKeyframesValue,
  getAnimationDefaultRowTitle,
  getAnimationItemLabel,
  getAnimationItemName,
  getAnimationPropertyLayers,
  selectAnimationEntryName,
  setAnimationEntryLabel,
  setAnimationLayerItem,
  setLocalKeyframesValue,
} from "./animation-layers";
import { AnimationNameControl } from "./animation-name";

const AnimationKeyframesEditor = ({
  keyframeName,
  readonly,
  hasLocalKeyframes,
  onSelectLocal,
  onSelectName,
}: {
  keyframeName: string;
  readonly: boolean;
  hasLocalKeyframes: boolean;
  onSelectLocal: () => void;
  onSelectName: (nextName: string) => void;
}) => {
  const property = toKeyframesProperty(keyframeName);
  const styleDecl = useComputedStyleDecl(property, { stateless: true });
  const styleSourceSelector = useStore($selectedOrLastStyleSourceSelector);
  const globalKeyframes = useStore($globalKeyframes);

  const globalDefinition = hasLocalKeyframes
    ? undefined
    : globalKeyframes.find((keyframes) => keyframes.name === keyframeName);

  const currentValue: KeyframesValue =
    hasLocalKeyframes && styleDecl.cascadedValue.type === "keyframes"
      ? styleDecl.cascadedValue
      : (globalDefinition?.value ?? defaultKeyframesValue);

  const ownerStyleSourceId = styleDecl.source.styleSourceId;
  const isOwnedBySelectedSource =
    ownerStyleSourceId === undefined ||
    ownerStyleSourceId === styleSourceSelector?.styleSourceId;

  return (
    <Keyframes
      value={currentValue.value}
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
          <PropertyInlineLabel
            label="Name"
            description={propertyDescriptions.animationName}
            properties={["animation-name"]}
          />
          <AnimationNameControl
            keyframeName={keyframeName}
            disabled={readonly}
            onSelectLocal={onSelectLocal}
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
          setLocalKeyframesValue(
            keyframeName,
            { ...currentValue, value: nextKeyframes },
            { isEphemeral }
          );
        }
      }}
    />
  );
};

export const AnimationContent = ({ index }: { index: number }) => {
  const readonly = useReadonly();
  const styles = useComputedStyles(animationLongHandProperties);
  const [
    animationName,
    animationDuration,
    animationTimingFunction,
    animationDelay,
    animationIterationCount,
    animationDirection,
    animationFillMode,
    animationPlayState,
    animationComposition,
  ] = styles;

  const nameLayer = getAnimationPropertyLayers(styles, "animation-name")[index];
  const durationLayer = getAnimationPropertyLayers(
    styles,
    "animation-duration"
  )[index];
  const timingFunctionLayer = getAnimationPropertyLayers(
    styles,
    "animation-timing-function"
  )[index];
  const delayLayer = getAnimationPropertyLayers(styles, "animation-delay")[
    index
  ];
  const iterationCountLayer = getAnimationPropertyLayers(
    styles,
    "animation-iteration-count"
  )[index];
  const directionLayer = getAnimationPropertyLayers(
    styles,
    "animation-direction"
  )[index];
  const fillModeLayer = getAnimationPropertyLayers(
    styles,
    "animation-fill-mode"
  )[index];
  const playStateLayer = getAnimationPropertyLayers(
    styles,
    "animation-play-state"
  )[index];
  const compositionLayer = getAnimationPropertyLayers(
    styles,
    "animation-composition"
  )[index];

  const keyframeName = getAnimationItemName(nameLayer);
  const currentRowLabel = getAnimationItemLabel(nameLayer) ?? "";
  const defaultRowTitle = getAnimationDefaultRowTitle(keyframeName, index);
  const hasLocalKeyframes = isLocalKeyframesName(keyframeName);
  const rowNameInputId = useId();
  const [rowLabelInput, setRowLabelInput] = useState(currentRowLabel);

  useEffect(() => {
    setRowLabelInput(currentRowLabel);
  }, [currentRowLabel]);

  const commitRowLabel = (rawLabel: string) => {
    const trimmed = rawLabel.trim();
    setRowLabelInput(trimmed);
    setAnimationEntryLabel(animationName, index, trimmed);
  };

  const resetLayerItem = (
    styleDecl: (typeof styles)[number],
    options?: { isEphemeral?: boolean }
  ) => {
    if (options?.isEphemeral === true) {
      resetEphemeralStyles();
      return;
    }
    const property =
      styleDecl.property as (typeof animationLongHandProperties)[number];
    setAnimationLayerItem(styleDecl, index, propertiesData[property].initial);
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
          <Label htmlFor={rowNameInputId}>Label</Label>
          <InputField
            id={rowNameInputId}
            disabled={readonly}
            value={rowLabelInput}
            placeholder={defaultRowTitle}
            onChange={(event) => {
              setRowLabelInput(event.target.value);
            }}
            onBlur={() => {
              commitRowLabel(rowLabelInput);
            }}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === "Enter") {
                commitRowLabel(rowLabelInput);
              }
              if (event.key === "Escape") {
                setRowLabelInput(currentRowLabel);
              }
            }}
          />

          <PropertyInlineLabel
            label="Duration"
            description={propertyDescriptions.animationDuration}
            properties={["animation-duration"]}
          />
          <CssValueInputContainer
            disabled={readonly}
            property="animation-duration"
            styleSource={animationDuration.source.name}
            getOptions={() => [
              ...(keywordValues["animation-duration"] ?? []).map((keyword) => ({
                type: "keyword" as const,
                value: keyword,
              })),
              ...$availableUnitVariables.get(),
            ]}
            value={
              durationLayer ?? propertiesData["animation-duration"].initial
            }
            onDelete={(options) => resetLayerItem(animationDuration, options)}
            onUpdate={(value, options) => {
              setAnimationLayerItem(animationDuration, index, value, options);
            }}
          />

          <PropertyInlineLabel
            label="Delay"
            description={propertyDescriptions.animationDelay}
            properties={["animation-delay"]}
          />
          <CssValueInputContainer
            disabled={readonly}
            property="animation-delay"
            styleSource={animationDelay.source.name}
            getOptions={() => [
              ...(keywordValues["animation-delay"] ?? []).map((keyword) => ({
                type: "keyword" as const,
                value: keyword,
              })),
              ...$availableUnitVariables.get(),
            ]}
            value={delayLayer ?? propertiesData["animation-delay"].initial}
            onDelete={(options) => resetLayerItem(animationDelay, options)}
            onUpdate={(value, options) => {
              setAnimationLayerItem(animationDelay, index, value, options);
            }}
          />

          <PropertyInlineLabel
            label="Easing"
            description={propertyDescriptions.animationTimingFunction}
            properties={["animation-timing-function"]}
          />
          <CssValueInputContainer
            disabled={readonly}
            property="animation-timing-function"
            styleSource={animationTimingFunction.source.name}
            getOptions={() => [
              ...(keywordValues["animation-timing-function"] ?? []).map(
                (keyword) => ({
                  type: "keyword" as const,
                  value: keyword,
                })
              ),
              ...$availableVariables.get(),
            ]}
            value={
              timingFunctionLayer ??
              propertiesData["animation-timing-function"].initial
            }
            onDelete={(options) =>
              resetLayerItem(animationTimingFunction, options)
            }
            onUpdate={(value, options) => {
              setAnimationLayerItem(
                animationTimingFunction,
                index,
                value,
                options
              );
            }}
          />

          <PropertyInlineLabel
            label="Iterations"
            description={propertyDescriptions.animationIterationCount}
            properties={["animation-iteration-count"]}
          />
          <CssValueInputContainer
            disabled={readonly}
            property="animation-iteration-count"
            styleSource={animationIterationCount.source.name}
            getOptions={() => [
              ...(keywordValues["animation-iteration-count"] ?? []).map(
                (keyword) => ({
                  type: "keyword" as const,
                  value: keyword,
                })
              ),
              ...$availableUnitVariables.get(),
            ]}
            value={
              iterationCountLayer ??
              propertiesData["animation-iteration-count"].initial
            }
            onDelete={(options) =>
              resetLayerItem(animationIterationCount, options)
            }
            onUpdate={(value, options) => {
              setAnimationLayerItem(
                animationIterationCount,
                index,
                value,
                options
              );
            }}
          />

          <PropertyInlineLabel
            label="Direction"
            description={propertyDescriptions.animationDirection}
            properties={["animation-direction"]}
          />
          <CssValueInputContainer
            disabled={readonly}
            property="animation-direction"
            styleSource={animationDirection.source.name}
            getOptions={() => [
              ...(keywordValues["animation-direction"] ?? []).map(
                (keyword) => ({
                  type: "keyword" as const,
                  value: keyword,
                })
              ),
              ...$availableVariables.get(),
            ]}
            value={
              directionLayer ?? propertiesData["animation-direction"].initial
            }
            onDelete={(options) => resetLayerItem(animationDirection, options)}
            onUpdate={(value, options) => {
              setAnimationLayerItem(animationDirection, index, value, options);
            }}
          />

          <PropertyInlineLabel
            label="Fill mode"
            description={propertyDescriptions.animationFillMode}
            properties={["animation-fill-mode"]}
          />
          <CssValueInputContainer
            disabled={readonly}
            property="animation-fill-mode"
            styleSource={animationFillMode.source.name}
            getOptions={() => [
              ...(keywordValues["animation-fill-mode"] ?? []).map(
                (keyword) => ({
                  type: "keyword" as const,
                  value: keyword,
                })
              ),
              ...$availableVariables.get(),
            ]}
            value={
              fillModeLayer ?? propertiesData["animation-fill-mode"].initial
            }
            onDelete={(options) => resetLayerItem(animationFillMode, options)}
            onUpdate={(value, options) => {
              setAnimationLayerItem(animationFillMode, index, value, options);
            }}
          />

          <PropertyInlineLabel
            label="Play state"
            description={propertyDescriptions.animationPlayState}
            properties={["animation-play-state"]}
          />
          <CssValueInputContainer
            disabled={readonly}
            property="animation-play-state"
            styleSource={animationPlayState.source.name}
            getOptions={() => [
              ...(keywordValues["animation-play-state"] ?? []).map(
                (keyword) => ({
                  type: "keyword" as const,
                  value: keyword,
                })
              ),
              ...$availableVariables.get(),
            ]}
            value={
              playStateLayer ?? propertiesData["animation-play-state"].initial
            }
            onDelete={(options) => resetLayerItem(animationPlayState, options)}
            onUpdate={(value, options) => {
              setAnimationLayerItem(animationPlayState, index, value, options);
            }}
          />

          <PropertyInlineLabel
            label="Composition"
            description={propertyDescriptions.animationComposition}
            properties={["animation-composition"]}
          />
          <CssValueInputContainer
            disabled={readonly}
            property="animation-composition"
            styleSource={animationComposition.source.name}
            getOptions={() => [
              ...(keywordValues["animation-composition"] ?? []).map(
                (keyword) => ({
                  type: "keyword" as const,
                  value: keyword,
                })
              ),
              ...$availableVariables.get(),
            ]}
            value={
              compositionLayer ??
              propertiesData["animation-composition"].initial
            }
            onDelete={(options) =>
              resetLayerItem(animationComposition, options)
            }
            onUpdate={(value, options) => {
              setAnimationLayerItem(
                animationComposition,
                index,
                value,
                options
              );
            }}
          />
        </PanelContent>

        <Separator />
        <Grid css={{ paddingBlock: theme.panel.paddingBlock }}>
          <AnimationKeyframesEditor
            keyframeName={keyframeName}
            readonly={readonly}
            hasLocalKeyframes={hasLocalKeyframes}
            onSelectLocal={() =>
              selectAnimationEntryName(animationName, index, { type: "local" })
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
