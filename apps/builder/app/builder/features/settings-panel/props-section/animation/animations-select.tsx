import { useState, type ReactNode, useRef } from "react";
import {
  theme,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  rawTheme,
  InteractiveListItem,
  SmallToggleButton,
  SmallIconButton,
  Box,
  Label,
  Grid,
  useSortable,
  InteractiveListArrowFocus,
  FloatingPanel,
  DialogClose,
  DialogTitle,
  DialogTitleActions,
  Tooltip,
  SectionTitleButton,
  SectionTitle,
  SectionTitleLabel,
  Flex,
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  copyTextToClipboard,
  toast,
} from "@webstudio-is/design-system";
import {
  EyeClosedIcon,
  EyeOpenIcon,
  MinusIcon,
  PlusIcon,
} from "@webstudio-is/icons";
import {
  createId,
  scrollAnimation,
  viewAnimation,
  type AnimationAction,
  type ScrollAnimation,
  type ViewAnimation,
} from "@webstudio-is/sdk";
import {
  type AnimationRename,
  getAnimationName,
} from "@webstudio-is/project-build/runtime";
import { newScrollAnimations } from "./new-scroll-animations";
import { newViewAnimations } from "./new-view-animations";
import {
  AnimationPanelContent,
  AnimationSettingsPopover,
} from "./animation-panel-content";
import { CollapsibleSectionRoot } from "~/builder/shared/collapsible-section";
import { moveItem } from "~/shared/array-utils";
import { z } from "zod";
import { readClipboardText } from "~/shared/clipboard";

const newAnimationsPerType: {
  scroll: ScrollAnimation[];
  view: ViewAnimation[];
} = {
  scroll: newScrollAnimations,
  view: newViewAnimations,
};

type AnimationsSelectProps = {
  action?: ReactNode;
  value: AnimationAction;
  onChange: ((
    value: unknown,
    isEphemeral: boolean,
    rename?: AnimationRename
  ) => void) &
    ((value: undefined, isEphemeral: true) => void);
  isAnimationEnabled: (
    enabled: [breakpointId: string, enabled: boolean][] | undefined,
    keyframeName?: string
  ) => boolean | undefined;
  selectedBreakpointId: string;
  baseBreakpointId?: string;
  isReducedMotionBreakpoint?: boolean;
  reducedMotionBreakpointIds?: ReadonlySet<string>;
};

const floatingPanelOffset = { alignmentAxis: -100 };

const copyAttribute = "data-animation-index";

const clipboardNamespace = "@webstudio/animation/v0.1";

const serialize = (animations: (ScrollAnimation | ViewAnimation)[]) => {
  return JSON.stringify({ [clipboardNamespace]: animations });
};

const parseViewAnimations = (text: string): ViewAnimation[] => {
  const data = JSON.parse(text);
  const parsed = z
    .object({ [clipboardNamespace]: z.array(viewAnimation) })
    .parse(data);
  return parsed[clipboardNamespace];
};

const parseScrollAnimations = (text: string): ScrollAnimation[] => {
  const data = JSON.parse(text);
  const parsed = z
    .object({ [clipboardNamespace]: z.array(scrollAnimation) })
    .parse(data);
  return parsed[clipboardNamespace];
};

const AnimationContextMenu = ({
  action,
  spliceAnimations,
  onOpenChange,
  children,
}: {
  action: AnimationAction;
  spliceAnimations: (
    index: number,
    deleteCount: number,
    ...animations: (ScrollAnimation | ViewAnimation)[]
  ) => void;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) => {
  const lastClickedAnimationIndex = useRef(-1);

  const copyAnimation = () => {
    const index = lastClickedAnimationIndex.current;
    const animations =
      index === -1 ? action.animations : [action.animations[index]];
    void copyTextToClipboard(serialize(animations)).catch(() => {});
  };

  const copyAllAnimations = () => {
    void copyTextToClipboard(serialize(action.animations)).catch(() => {});
  };

  const pasteAnimations = () => {
    const index = lastClickedAnimationIndex.current;
    readClipboardText()
      .then((text) => {
        if (text === undefined) {
          return;
        }
        const animations =
          action.type === "scroll"
            ? parseScrollAnimations(text)
            : parseViewAnimations(text);
        spliceAnimations(index + 1, 0, ...animations);
      })
      .catch((error) => {
        toast.error("Pasted data is not valid animation");
        console.error(error);
      });
  };

  const deleteAnimation = () => {
    const index = lastClickedAnimationIndex.current;
    if (index === -1) {
      return;
    }
    spliceAnimations(index, 1);
  };

  return (
    <ContextMenu onOpenChange={onOpenChange}>
      <ContextMenuTrigger
        onPointerDown={(event) => {
          if (event.target instanceof HTMLElement) {
            const animationIndex = event.target
              .closest(`[${copyAttribute}]`)
              ?.getAttribute(copyAttribute);
            lastClickedAnimationIndex.current = Number(animationIndex ?? -1);
          }
        }}
      >
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent css={{ width: theme.spacing[25] }}>
        <ContextMenuItem onSelect={copyAnimation}>
          Copy animation
        </ContextMenuItem>
        <ContextMenuItem onSelect={copyAllAnimations}>
          Copy all animations
        </ContextMenuItem>
        <ContextMenuItem onSelect={pasteAnimations}>
          Paste animations
        </ContextMenuItem>
        <ContextMenuItem destructive onSelect={deleteAnimation}>
          Delete animation
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
};

export const AnimationsSelect = ({
  action,
  value,
  onChange,
  isAnimationEnabled,
  selectedBreakpointId,
  baseBreakpointId,
  isReducedMotionBreakpoint = false,
  reducedMotionBreakpointIds,
}: AnimationsSelectProps) => {
  const [newAnimationHint, setNewAnimationHint] = useState<string | undefined>(
    undefined
  );
  const [contextMenuOpen, setContextMenuOpen] = useState(false);

  const newAnimations = newAnimationsPerType[value.type];

  // The stored animations have no IDs. Keep each panel's draft with its row.
  const createRowIds = () => value.animations.map(() => createId("nano"));
  const [rowIds, setRowIds] = useState(createRowIds);
  if (rowIds.length !== value.animations.length) {
    // An external list change has no row mapping, so close the stale editors.
    setRowIds(createRowIds());
  }
  const rows = value.animations.map((animation, index) => ({
    id: rowIds[index],
    animation,
  }));

  const commitRows = (next: typeof rows) => {
    setRowIds(next.map(({ id }) => id));
    onChange(
      { ...value, animations: next.map(({ animation }) => animation) },
      false
    );
  };
  const spliceAnimations = (
    index: number,
    deleteCount: number,
    ...animations: (ScrollAnimation | ViewAnimation)[]
  ) => {
    const next = [...rows];
    const names = new Set(
      rows.map(({ animation }) => animation.name?.trim() ?? "")
    );
    next.splice(
      index,
      deleteCount,
      ...animations.map((animation) => {
        let name = animation.name?.trim();
        if (name) {
          name = getAnimationName(name, names);
          names.add(name);
        }
        return { id: createId("nano"), animation: { ...animation, name } };
      })
    );
    commitRows(next);
  };
  const { dragItemId, placementIndicator, sortableRefCallback } = useSortable({
    items: rows,
    onSort: (newIndex, oldIndex) => {
      commitRows(moveItem(rows, oldIndex, newIndex));
    },
  });

  return (
    <AnimationContextMenu
      action={value}
      onOpenChange={setContextMenuOpen}
      spliceAnimations={spliceAnimations}
    >
      <CollapsibleSectionRoot
        isOpen
        fullWidth
        trigger={
          <SectionTitle
            collapsible={false}
            suffix={
              <Flex gap="1" align="center">
                {action}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <SectionTitleButton
                      aria-label="Add animation"
                      prefix={<PlusIcon />}
                      tabIndex={0}
                    />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    sideOffset={Number.parseFloat(rawTheme.spacing[5])}
                    css={{ width: theme.spacing[25] }}
                  >
                    {newAnimations.map((animation, index) => (
                      <DropdownMenuItem
                        key={index}
                        onSelect={() => {
                          const nextAnimation: typeof animation =
                            isReducedMotionBreakpoint &&
                            baseBreakpointId !== undefined &&
                            baseBreakpointId !== selectedBreakpointId
                              ? {
                                  ...animation,
                                  enabled: [
                                    [baseBreakpointId, false],
                                    [selectedBreakpointId, true],
                                  ],
                                }
                              : animation;
                          spliceAnimations(rows.length, 0, nextAnimation);
                        }}
                        onFocus={() =>
                          setNewAnimationHint(animation.description)
                        }
                        onBlur={() => setNewAnimationHint(undefined)}
                      >
                        {animation.name}
                      </DropdownMenuItem>
                    ))}

                    <DropdownMenuSeparator />

                    <DropdownMenuItem css={{ display: "grid" }} hint>
                      {newAnimations.map(({ description }, index) => (
                        <Box
                          css={{
                            gridColumn: "1",
                            gridRow: "1",
                            visibility: "hidden",
                          }}
                          key={index}
                        >
                          {description}
                        </Box>
                      ))}
                      <Box
                        css={{
                          gridColumn: "1",
                          gridRow: "1",
                        }}
                      >
                        {newAnimationHint ??
                          "Add new or select existing animation"}
                      </Box>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </Flex>
            }
          >
            <SectionTitleLabel>Animations</SectionTitleLabel>
          </SectionTitle>
        }
      >
        <InteractiveListArrowFocus dragItemId={dragItemId}>
          <Grid ref={sortableRefCallback}>
            {rows.map(({ id, animation }, index) => {
              const isEnabled =
                isAnimationEnabled(animation.enabled, animation.keyframeName) ??
                true;
              const toggleEnabledLabel = isEnabled
                ? "Disable animation at breakpoint"
                : "Enable animation at breakpoint";

              const handleAnimationChange = (
                nextAnimation: ScrollAnimation | ViewAnimation | undefined,
                isEphemeral: boolean
              ) => {
                if (nextAnimation === undefined) {
                  // Reset ephemeral state
                  onChange(undefined, true);
                  return;
                }

                const newAnimations = [...value.animations];
                newAnimations[index] = nextAnimation;
                const newValue = {
                  ...value,
                  animations: newAnimations,
                };
                const oldName = animation.name?.trim();
                const newName = nextAnimation.name?.trim();
                const rename =
                  oldName &&
                  newName &&
                  oldName !== newName &&
                  !newAnimations.some((entry) => entry.name?.trim() === oldName)
                    ? { oldName, newName }
                    : undefined;
                onChange(newValue, isEphemeral, rename);
              };

              return (
                <FloatingPanel
                  key={id}
                  title={
                    <DialogTitle
                      css={{ paddingLeft: theme.spacing[6] }}
                      suffix={
                        <DialogTitleActions>
                          <AnimationSettingsPopover
                            type={value.type}
                            value={animation}
                            onChange={handleAnimationChange}
                          />
                          <DialogClose />
                        </DialogTitleActions>
                      }
                    >
                      {animation.name}
                    </DialogTitle>
                  }
                  content={
                    <AnimationPanelContent
                      type={value.type}
                      value={animation}
                      onChange={handleAnimationChange}
                    />
                  }
                  offset={floatingPanelOffset}
                  onInteractOutside={(event) => {
                    const originalEvent = event.detail.originalEvent;
                    if (
                      contextMenuOpen ||
                      (originalEvent instanceof PointerEvent &&
                        originalEvent.button === 2) ||
                      (originalEvent.target instanceof Element &&
                        (originalEvent.target.closest('[role="menu"]') !==
                          null ||
                          originalEvent.target.closest(
                            "[data-floating-panel]"
                          ) !== null))
                    ) {
                      event.preventDefault();
                    }
                  }}
                >
                  <InteractiveListItem
                    {...{ [copyAttribute]: index }}
                    label={
                      <Label disabled={false} truncate>
                        {animation.name ?? "Unnamed"}
                      </Label>
                    }
                    hidden={!isEnabled}
                    draggable
                    active={dragItemId === id}
                    state={undefined}
                    index={index}
                    id={id}
                    buttons={
                      <>
                        <Tooltip content={toggleEnabledLabel}>
                          <SmallToggleButton
                            aria-label={toggleEnabledLabel}
                            pressed={!isEnabled}
                            onPressedChange={() => {
                              const enabledMap = new Map(animation.enabled);
                              const nextEnabled = !isEnabled;
                              if (nextEnabled) {
                                const withoutCurrentMap = new Map(enabledMap);
                                withoutCurrentMap.delete(selectedBreakpointId);
                                const withoutCurrent = [...withoutCurrentMap];
                                const implicitEnabled =
                                  isAnimationEnabled(
                                    withoutCurrent.length === 0
                                      ? undefined
                                      : withoutCurrent,
                                    animation.keyframeName
                                  ) ?? true;
                                if (implicitEnabled === true) {
                                  enabledMap.delete(selectedBreakpointId);
                                } else {
                                  enabledMap.set(selectedBreakpointId, true);
                                }
                              } else {
                                enabledMap.set(selectedBreakpointId, false);
                              }

                              const enabled = [...enabledMap];
                              const shouldPruneEnabled = enabled.every(
                                ([breakpointId, isBpEnabled]) =>
                                  isBpEnabled &&
                                  reducedMotionBreakpointIds?.has(
                                    breakpointId
                                  ) !== true
                              );

                              handleAnimationChange(
                                {
                                  ...animation,
                                  enabled: shouldPruneEnabled
                                    ? undefined
                                    : enabled,
                                },
                                false
                              );
                            }}
                            variant="normal"
                            tabIndex={-1}
                            icon={
                              isEnabled ? <EyeOpenIcon /> : <EyeClosedIcon />
                            }
                          />
                        </Tooltip>

                        <SmallIconButton
                          aria-label="Delete animation"
                          variant="destructive"
                          tabIndex={-1}
                          icon={<MinusIcon />}
                          onClick={() => spliceAnimations(index, 1)}
                        />
                      </>
                    }
                  />
                </FloatingPanel>
              );
            })}
            {placementIndicator}
          </Grid>
        </InteractiveListArrowFocus>
      </CollapsibleSectionRoot>
    </AnimationContextMenu>
  );
};
