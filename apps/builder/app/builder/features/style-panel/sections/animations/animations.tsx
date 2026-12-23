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
import { toValue, type LayerValueItem } from "@webstudio-is/css-engine";
import {
  CollapsibleSectionRoot,
  useOpenState,
} from "~/builder/shared/collapsible-section";
import { $selectedInstance } from "~/shared/nano-states";
import { PropertySectionLabel } from "../../property-label";
import { useComputedStyles } from "../../shared/model";
import { useReadonly } from "../../shared/readonly";
import { getDots } from "../../shared/style-section";
import {
  animationLongHandProperties,
  editAnimationEntries,
  getAnimationEntryNameLayers,
  getAnimationItemName,
  getAnimationPropertyLayers,
  isAnimationEntryHidden,
  resetAnimationsSection,
} from "./animation-layers";
import { AnimationContent } from "./animation-content";

export { animationLongHandProperties as properties };

const label = "Animations";

const formatAnimationItemSummary = (
  nameLayer: LayerValueItem | undefined,
  durationLayer: LayerValueItem | undefined,
  timingFunctionLayer: LayerValueItem | undefined,
  delayLayer: LayerValueItem | undefined
) => {
  const displayName = getAnimationItemName(nameLayer);
  const duration = durationLayer
    ? toValue({ ...durationLayer, hidden: false })
    : "";
  const timingFunction = timingFunctionLayer
    ? toValue({ ...timingFunctionLayer, hidden: false })
    : "";
  const delay = delayLayer ? toValue({ ...delayLayer, hidden: false }) : "";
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

  const entryNameLayers = getAnimationEntryNameLayers(styles);
  const durationLayers =
    entryNameLayers.length > 0
      ? getAnimationPropertyLayers(
          styles,
          "animation-duration",
          entryNameLayers.length
        )
      : [];
  const timingFunctionLayers =
    entryNameLayers.length > 0
      ? getAnimationPropertyLayers(
          styles,
          "animation-timing-function",
          entryNameLayers.length
        )
      : [];
  const delayLayers =
    entryNameLayers.length > 0
      ? getAnimationPropertyLayers(
          styles,
          "animation-delay",
          entryNameLayers.length
        )
      : [];
  const dots = getDots(styles);

  useEffect(() => {
    if (openIndex !== undefined && openIndex >= entryNameLayers.length) {
      setOpenIndex(undefined);
    }
  }, [entryNameLayers.length, openIndex]);

  const sortableItems = useMemo(
    () =>
      Array.from(Array(entryNameLayers.length), (_, index) => ({
        id: String(index),
        index,
      })),
    [entryNameLayers.length]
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
      editAnimationEntries(styles, { type: "move", oldIndex, newIndex });
    },
  });

  const handleAdd = () => {
    setIsOpen(true);
    editAnimationEntries(styles, { type: "add" });
  };

  const handleDelete = (index: number) => {
    if (openIndex === index) {
      setOpenIndex(undefined);
    } else if (openIndex !== undefined && openIndex > index) {
      setOpenIndex(openIndex - 1);
    }
    editAnimationEntries(styles, { type: "delete", index });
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
              aria-label="Add animation"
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
      {entryNameLayers.length > 0 && (
        <InteractiveListArrowFocus dragItemId={dragItemId}>
          <Flex direction="column" ref={sortableRefCallback}>
            {entryNameLayers.map((nameItem, index) => {
              const id = String(index);
              const isHidden = isAnimationEntryHidden(styles, index);
              const itemSummary = formatAnimationItemSummary(
                nameItem,
                durationLayers[index],
                timingFunctionLayers[index],
                delayLayers[index]
              );
              return (
                <FloatingPanel
                  key={index}
                  title={label}
                  open={openIndex === index}
                  onOpenChange={(open) => {
                    setOpenIndex((current) =>
                      open ? index : current === index ? undefined : current
                    );
                  }}
                  onInteractOutside={(event) => {
                    const target = event.detail.originalEvent.target;
                    if (
                      target instanceof Element &&
                      target.closest('[role="listbox"]') !== null
                    ) {
                      event.preventDefault();
                    }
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
                          aria-label={
                            isHidden ? "Show animation" : "Hide animation"
                          }
                          variant="normal"
                          pressed={isHidden}
                          disabled={readonly}
                          tabIndex={-1}
                          icon={isHidden ? <EyeClosedIcon /> : <EyeOpenIcon />}
                          onPressedChange={() =>
                            editAnimationEntries(styles, {
                              type: "toggle",
                              index,
                            })
                          }
                        />
                        <SmallIconButton
                          aria-label="Delete animation"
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
