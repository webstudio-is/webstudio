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
import { toValue } from "@webstudio-is/css-engine";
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
  getAnimationItemName,
  getAnimationNameLayers,
  getAnimationPropertyLayers,
  resetAnimationsSection,
  swapAnimationEntries,
  toggleAnimationEntry,
} from "./animation-layers";
import { AnimationContent } from "./animation-content";

export { animationLongHandProperties as properties };

const label = "Animations";

const getAnimationItemSummary = (
  styles: ComputedStyleDecl[],
  nameLayer: ReturnType<typeof getAnimationNameLayers>[number] | undefined,
  primaryCount: number,
  index: number
) => {
  const displayName = getAnimationItemName(nameLayer);
  const durationLayer = getAnimationPropertyLayers(
    styles,
    "animation-duration",
    primaryCount
  )[index];
  const timingFunctionLayer = getAnimationPropertyLayers(
    styles,
    "animation-timing-function",
    primaryCount
  )[index];
  const delayLayer = getAnimationPropertyLayers(
    styles,
    "animation-delay",
    primaryCount
  )[index];
  const duration = toValue({ ...durationLayer, hidden: false });
  const timingFunction = toValue({ ...timingFunctionLayer, hidden: false });
  const delay = toValue({ ...delayLayer, hidden: false });
  return `${displayName}: ${duration} ${timingFunction} ${delay}`;
};

export const getReorderedOpenIndex = (
  openIndex: number | undefined,
  oldIndex: number,
  newIndex: number
): number | undefined => {
  if (openIndex === undefined || oldIndex === newIndex) {
    return openIndex;
  }
  if (openIndex === oldIndex) {
    return newIndex;
  }
  if (oldIndex < openIndex && newIndex >= openIndex) {
    return openIndex - 1;
  }
  if (oldIndex > openIndex && newIndex <= openIndex) {
    return openIndex + 1;
  }
  return openIndex;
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
  const dots = getDots(styles);

  useEffect(() => {
    if (openIndex !== undefined && openIndex >= nameLayers.length) {
      setOpenIndex(undefined);
    }
  }, [nameLayers.length, openIndex]);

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
      setOpenIndex((current) =>
        getReorderedOpenIndex(current, oldIndex, newIndex)
      );
      swapAnimationEntries(styles, oldIndex, newIndex);
    },
  });

  const handleAdd = () => {
    setIsOpen(true);
    addAnimationEntry(styles);
  };

  const handleDelete = (index: number) => {
    if (openIndex === index) {
      setOpenIndex(undefined);
    } else if (openIndex !== undefined && openIndex > index) {
      setOpenIndex(openIndex - 1);
    }
    deleteAnimationEntry(styles, index);
  };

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
            properties={animationLongHandProperties}
            onReset={() => {
              setOpenIndex(undefined);
              resetAnimationsSection(styles);
            }}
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
              const itemSummary = getAnimationItemSummary(
                styles,
                nameItem,
                nameLayers.length,
                index
              );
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
                          disabled={readonly}
                          tabIndex={-1}
                          icon={isHidden ? <EyeClosedIcon /> : <EyeOpenIcon />}
                          onPressedChange={() =>
                            toggleAnimationEntry(styles, index)
                          }
                        />
                        <SmallIconButton
                          variant="destructive"
                          disabled={readonly}
                          tabIndex={-1}
                          icon={<MinusIcon />}
                          onClick={() => handleDelete(index)}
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
