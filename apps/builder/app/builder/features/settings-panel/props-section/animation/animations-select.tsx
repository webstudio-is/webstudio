import { useState, type ReactNode, useRef } from "react";
import {
  theme,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuSeparator,
  rawTheme,
  InteractiveListItem,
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
import { EllipsesIcon, PlusIcon } from "@webstudio-is/icons";
import {
  createId,
  scrollAnimation,
  viewAnimation,
  type AnimationAction,
  type ScrollAnimation,
  type ViewAnimation,
} from "@webstudio-is/sdk";
import { newScrollAnimations } from "./new-scroll-animations";
import { newViewAnimations } from "./new-view-animations";
import {
  AnimationPanelContent,
  AnimationSettingsPopover,
} from "./animation-panel-content";
import { CollapsibleSectionRoot } from "~/builder/shared/collapsible-section";
import { z } from "zod";
import { readClipboardText } from "~/shared/clipboard";

const newAnimationsPerType: {
  scroll: ScrollAnimation[];
  view: ViewAnimation[];
} = {
  scroll: newScrollAnimations,
  view: newViewAnimations,
};

export type AnimationBreakpointProps = {
  breakpointOptions: readonly { id: string; label: string }[];
  isAnimationEnabled: (
    enabled: [breakpointId: string, enabled: boolean][] | undefined,
    keyframeName?: string,
    breakpointId?: string
  ) => boolean | undefined;
  selectedBreakpointId: string;
  baseBreakpointId?: string;
  isReducedMotionBreakpoint?: boolean;
};

type AnimationsSelectProps = AnimationBreakpointProps & {
  action?: ReactNode;
  value: AnimationAction;
  onChange: ((value: unknown, isEphemeral: boolean) => void) &
    ((value: undefined, isEphemeral: true) => void);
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
  breakpointOptions,
}: AnimationsSelectProps) => {
  const [newAnimationHint, setNewAnimationHint] = useState<string | undefined>(
    undefined
  );
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const deletedRowId = useRef<string | undefined>(undefined);
  const [menuRowId, setMenuRowId] = useState<string>();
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
    next.splice(
      index,
      deleteCount,
      ...animations.map((animation) => ({ id: createId("nano"), animation }))
    );
    commitRows(next);
  };
  const { dragItemId, placementIndicator, sortableRefCallback } = useSortable({
    items: rows,
    onSort: (newIndex, oldIndex) => {
      const next = [...rows];
      const [moved] = next.splice(oldIndex, 1);
      next.splice(newIndex, 0, moved);
      commitRows(next);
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
                      ref={addButtonRef}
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
                onChange(newValue, isEphemeral);
              };

              const setBreakpointEnabled = (
                breakpointId: string,
                checked: boolean
              ) => {
                const enabled = new Map(animation.enabled);
                enabled.delete(breakpointId);
                // Keep explicit opt-outs. Only store opt-ins when inheritance is off.
                if (
                  !checked ||
                  isAnimationEnabled(
                    [...enabled],
                    animation.keyframeName,
                    breakpointId
                  ) === false
                ) {
                  enabled.set(breakpointId, checked);
                }
                handleAnimationChange(
                  {
                    ...animation,
                    enabled: enabled.size ? [...enabled] : undefined,
                  },
                  false
                );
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
                    // Disabled rows still need keyboard access to the menu.
                    aria-disabled={!isEnabled}
                    css={isEnabled ? undefined : { opacity: 0.2 }}
                    onClick={(event) => {
                      if (!isEnabled) {
                        event.preventDefault();
                      }
                    }}
                    draggable
                    active={dragItemId === id || menuRowId === id}
                    state={undefined}
                    index={index}
                    id={id}
                    buttons={
                      <>
                        <DropdownMenu
                          onOpenChange={(open) => {
                            if (open) {
                              setMenuRowId(id);
                            }
                          }}
                        >
                          <DropdownMenuTrigger asChild>
                            <SmallIconButton
                              aria-label="Animation actions"
                              icon={<EllipsesIcon />}
                              tabIndex={-1}
                            />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent
                            align="end"
                            // Keep the trigger visible until the menu restores focus.
                            onCloseAutoFocus={(event) => {
                              setMenuRowId(undefined);
                              if (deletedRowId.current === id) {
                                event.preventDefault();
                                deletedRowId.current = undefined;
                                addButtonRef.current?.focus();
                              }
                            }}
                          >
                            <DropdownMenuItem
                              destructive
                              onSelect={() => {
                                deletedRowId.current = id;
                                spliceAnimations(index, 1);
                              }}
                            >
                              Delete animation
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            {breakpointOptions.map(
                              ({ id: breakpointId, label }) => (
                                <DropdownMenuCheckboxItem
                                  key={breakpointId}
                                  checked={
                                    isAnimationEnabled(
                                      animation.enabled,
                                      animation.keyframeName,
                                      breakpointId
                                    ) ?? true
                                  }
                                  onCheckedChange={(checked) =>
                                    setBreakpointEnabled(breakpointId, checked)
                                  }
                                >
                                  {label}
                                </DropdownMenuCheckboxItem>
                              )
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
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
