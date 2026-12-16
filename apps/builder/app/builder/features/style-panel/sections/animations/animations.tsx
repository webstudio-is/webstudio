import { useEffect, useMemo, useState } from "react";
import { useStore } from "@nanostores/react";
import {
  Flex,
  FloatingPanel,
  InteractiveListArrowFocus,
  InteractiveListItem,
  Label,
  SectionTitle,
  SectionTitleButton,
  SmallIconButton,
  SmallToggleButton,
  useSortable,
} from "@webstudio-is/design-system";
import {
  EyeClosedIcon,
  EyeOpenIcon,
  MinusIcon,
  PlusIcon,
} from "@webstudio-is/icons";
import { propertyDescriptions } from "@webstudio-is/css-data";
import {
  getLocalKeyframesCustomName,
  isLocalKeyframesName,
  toKeyframesProperty,
  toValue,
  type CssProperty,
} from "@webstudio-is/css-engine";
import {
  CollapsibleSectionRoot,
  useOpenState,
} from "~/builder/shared/collapsible-section";
import { $selectedInstance } from "~/shared/nano-states";
import type { ComputedStyleDecl } from "~/shared/style-object-model";
import { PropertySectionLabel } from "../../property-label";
import { useComputedStyles } from "../../shared/model";
import { useReadonly } from "../../shared/readonly";
import { getDots } from "../../shared/style-section";
import {
  addAnimationEntry,
  animationLongHandProperties,
  deleteAnimationEntry,
  getAnimationDefaultRowTitle,
  getAnimationItemName,
  getAnimationNameLayers,
  getAnimationPropertyLayers,
  swapAnimationEntries,
  toggleAnimationEntry,
} from "./animation-layers";
import { AnimationContent } from "./animation-content";

export { animationLongHandProperties as properties };

const label = "Animations";

const getAnimationItemSummary = (
  styles: ComputedStyleDecl[],
  index: number
) => {
  const nameLayer = getAnimationPropertyLayers(styles, "animation-name")[index];
  const displayName = getAnimationDefaultRowTitle(
    getAnimationItemName(nameLayer),
    index,
    getLocalKeyframesCustomName(getAnimationItemName(nameLayer)) ??
      (nameLayer?.type === "unparsed" ? nameLayer.label : undefined)
  );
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
  const duration = toValue({ ...durationLayer, hidden: false });
  const timingFunction = toValue({ ...timingFunctionLayer, hidden: false });
  const delay = toValue({ ...delayLayer, hidden: false });
  return `${displayName}: ${duration} ${timingFunction} ${delay}`;
};

export const Section = () => {
  const [isOpen, setIsOpen] = useOpenState(label);
  const [openIndex, setOpenIndex] = useState<number>();
  const readonly = useReadonly();
  const selectedInstance = useStore($selectedInstance);
  const styles = useComputedStyles(animationLongHandProperties);

  useEffect(() => {
    setOpenIndex(undefined);
  }, [selectedInstance?.id]);

  const nameLayers = getAnimationNameLayers(styles[0]);
  const localKeyframeProperties: CssProperty[] = [];
  const seenLocalNames = new Set<string>();
  for (const item of nameLayers) {
    const name = getAnimationItemName(item);
    if (isLocalKeyframesName(name) && seenLocalNames.has(name) === false) {
      seenLocalNames.add(name);
      localKeyframeProperties.push(toKeyframesProperty(name));
    }
  }

  const sectionProperties: [CssProperty, ...CssProperty[]] = [
    ...animationLongHandProperties,
    ...localKeyframeProperties,
  ];
  const dots = getDots(styles);

  const sortableItems = useMemo(
    () =>
      Array.from(Array(nameLayers.length), (_, index) => ({
        id: String(index),
        index,
      })),
    [nameLayers.length]
  );

  const { dragItemId, placementIndicator, sortableRefCallback } = useSortable({
    items: sortableItems,
    onSort: (newIndex, oldIndex) => {
      if (readonly) {
        return;
      }
      if (openIndex === oldIndex) {
        setOpenIndex(newIndex);
      }
      swapAnimationEntries(styles, oldIndex, newIndex);
    },
  });

  const handleAdd = () => {
    setIsOpen(true);
    addAnimationEntry(styles);
  };

  const canBeChangedForIndex = (index: number) =>
    styles[0].cascadedValue.type === "var" ? index === 0 : true;

  return (
    <CollapsibleSectionRoot
      fullWidth
      label={label}
      isOpen={isOpen}
      onOpenChange={setIsOpen}
      trigger={
        <SectionTitle
          inactive={dots.length === 0}
          collapsible={dots.length !== 0}
          dots={dots}
          suffix={
            <SectionTitleButton
              disabled={readonly}
              prefix={<PlusIcon />}
              onClick={handleAdd}
            />
          }
        >
          <PropertySectionLabel
            label={label}
            description={propertyDescriptions.animation}
            properties={sectionProperties}
          />
        </SectionTitle>
      }
    >
      {nameLayers.length > 0 && (
        <InteractiveListArrowFocus dragItemId={dragItemId}>
          <Flex direction="column" ref={sortableRefCallback}>
            {nameLayers.map((nameItem, index) => {
              const id = String(index);
              const isHidden = nameItem.hidden === true;
              const canBeChanged = canBeChangedForIndex(index);
              const itemSummary = getAnimationItemSummary(styles, index);
              return (
                <FloatingPanel
                  key={index}
                  title={label}
                  open={openIndex === index}
                  onOpenChange={(open) => {
                    setOpenIndex(open ? index : undefined);
                  }}
                  content={<AnimationContent index={index} />}
                >
                  <InteractiveListItem
                    id={id}
                    draggable={readonly === false}
                    active={dragItemId === id}
                    index={index}
                    label={<Label truncate>{itemSummary}</Label>}
                    hidden={isHidden}
                    buttons={
                      <>
                        <SmallToggleButton
                          variant="normal"
                          pressed={isHidden}
                          disabled={canBeChanged === false || readonly}
                          tabIndex={-1}
                          icon={isHidden ? <EyeClosedIcon /> : <EyeOpenIcon />}
                          onPressedChange={() =>
                            toggleAnimationEntry(styles, index)
                          }
                        />
                        <SmallIconButton
                          variant="destructive"
                          disabled={canBeChanged === false || readonly}
                          tabIndex={-1}
                          icon={<MinusIcon />}
                          onClick={() => {
                            if (openIndex === index) {
                              setOpenIndex(undefined);
                            } else if (
                              openIndex !== undefined &&
                              openIndex > index
                            ) {
                              setOpenIndex(openIndex - 1);
                            }
                            deleteAnimationEntry(styles, index);
                          }}
                        />
                      </>
                    }
                  />
                </FloatingPanel>
              );
            })}
            {placementIndicator}
          </Flex>
        </InteractiveListArrowFocus>
      )}
    </CollapsibleSectionRoot>
  );
};
