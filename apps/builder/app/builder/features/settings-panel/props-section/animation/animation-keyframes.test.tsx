import { useState } from "react";
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { userEvent } from "@vitest/browser/context";
import {
  TooltipProvider,
  nestedSelectButtonUnitless,
} from "@webstudio-is/design-system";
import type {
  AnimationAction,
  AnimationKeyframe,
  ScrollAnimation,
  ViewAnimation,
} from "@webstudio-is/sdk";
import { getStyleDeclKey, ROOT_INSTANCE_ID } from "@webstudio-is/sdk";
import { $selectedBreakpointId } from "~/shared/nano-states";
import {
  $breakpoints,
  $styleSourceSelections,
  $styleSources,
  $styles,
} from "~/shared/sync/data-stores";
import { Keyframes } from "~/builder/features/style-panel/shared/keyframes/animation-keyframes";
import {
  AnimationPanelContent,
  AnimationSettingsPopover,
} from "./animation-panel-content";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

const isSet = (el: HTMLElement) =>
  Array.from(el.classList).some((name) => name.includes("color-local"));
const resetLabel = (el: HTMLElement) => {
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, altKey: true }));
  });
};

const getOpenKeyframeDialog = () => {
  const dialogs = Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"]')
  );
  return dialogs.find((dialog) => dialog.textContent?.includes("Keyframe"));
};

const findListItemByLabel = (label: string) => {
  const buttons = Array.from(
    document.querySelectorAll<HTMLElement>('[role="button"], button')
  );
  return buttons.find((el) => el.textContent?.trim() === label);
};

const setInputValue = (input: HTMLInputElement, value: string) => {
  const valueSetter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  )?.set;
  valueSetter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
};

const flushAnimationFrame = async () => {
  await act(async () => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
  });
};

const clickStop = async (label: string) => {
  const stop = findListItemByLabel(label);
  expect(stop).toBeDefined();
  act(() => {
    stop!.click();
  });
  await flushAnimationFrame();
};

const chooseAnimationAction = async (label: string, action: string) => {
  const row = findListItemByLabel(label)!;
  act(() => {
    row.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        button: 2,
        pointerType: "mouse",
      })
    );
    row.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        button: 2,
        clientX: 20,
        clientY: 20,
      })
    );
  });
  await flushAnimationFrame();
  const item = Array.from(
    document.querySelectorAll<HTMLElement>('[role="menuitem"]')
  ).find((el) => el.textContent?.trim() === action)!;
  await act(async () => item.click());
};

const commitInput = (input: HTMLInputElement, value: string) => {
  act(() => {
    input.focus();
    setInputValue(input, value);
  });
  act(() => {
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
    );
  });
};

describe("Animation Group keyframe easing UI", () => {
  test("inset units use the curated range menu and keep the saved unit", async () => {
    const { AnimationSection } = await import("./animation-section");
    const onChange = vi.fn();
    act(() => {
      root.render(
        <TooltipProvider>
          <AnimationSection
            animationAction={{
              propName: "action",
              meta: {
                control: "animationAction",
                type: "animationAction",
                required: false,
              },
              prop: {
                id: "action",
                name: "action",
                instanceId: "group",
                type: "animationAction",
                value: {
                  type: "view",
                  animations: [],
                  insetStart: { type: "unit", value: 0, unit: "cm" },
                },
              },
            }}
            selectedBreakpointId="base"
            isAnimationEnabled={() => true}
            onChange={onChange}
          />
        </TooltipProvider>
      );
    });
    act(() =>
      container
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Advanced transform options"]'
        )!
        .click()
    );
    await flushAnimationFrame();
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    const [, end] = dialog.querySelectorAll<HTMLInputElement>(
      'input[name="margin-left"]'
    );
    commitInput(end, "15");
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        insetEnd: { type: "unit", value: 15, unit: "%" },
      }),
      false
    );
    const trigger = Array.from(dialog.querySelectorAll("button")).find(
      (button) => button.textContent === "cm"
    )!;
    act(() => {
      trigger.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });
    await flushAnimationFrame();
    const units = Array.from(
      document.querySelectorAll('[role="option"]'),
      (option) => option.textContent
    );
    expect(units).toContain("cm");
    expect(units).toContain("%");
    expect(units).toContain("rem");
    expect(units).not.toContain("mm");
    expect(units).not.toContain(nestedSelectButtonUnitless);
  });

  test("shows WAAPI's linear default for effect-level easing when omitted", () => {
    act(() => {
      root.render(
        <TooltipProvider>
          <AnimationPanelContent
            type="view"
            value={{ timing: {}, keyframes: [] }}
            onChange={() => {}}
          />
        </TooltipProvider>
      );
    });

    const effectEasingInput = container.querySelector<HTMLInputElement>(
      'input[name="animation-timing-function"]'
    );
    expect(effectEasingInput?.value).toBe("linear");
  });

  test("edits per-keyframe easing on outgoing stops, preserves omission, keeps timing.easing distinct, and suppresses easing on final stop", async () => {
    const initialAnimation: ViewAnimation = {
      name: "Fade",
      timing: {
        easing: "ease-out",
        fill: "both",
      },
      keyframes: [
        { offset: 0, styles: {} },
        { offset: 0.5, styles: {} },
        { offset: 1, styles: {} },
      ],
    };

    const committedUpdates: ViewAnimation[] = [];

    const Harness = () => {
      const [animation, setAnimation] =
        useState<ViewAnimation>(initialAnimation);
      return (
        <TooltipProvider>
          <AnimationPanelContent
            type="view"
            value={animation}
            onChange={(next, isEphemeral) => {
              if (next === undefined || isEphemeral) {
                return;
              }
              const nextView = next as ViewAnimation;
              committedUpdates.push(nextView);
              setAnimation(nextView);
            }}
          />
        </TooltipProvider>
      );
    };

    act(() => {
      root.render(<Harness />);
    });

    const effectEasingInput = container.querySelector<HTMLInputElement>(
      'input[name="animation-timing-function"]'
    );
    expect(effectEasingInput?.value).toBe("ease-out");

    // Open stop 0 (offset 0)
    await clickStop("0%");

    const firstDialog = getOpenKeyframeDialog();
    expect(firstDialog).toBeDefined();

    const firstEasingLabel = Array.from(
      firstDialog!.querySelectorAll("label")
    ).find((label) => label.textContent === "Easing");
    expect(firstEasingLabel).toBeDefined();

    const firstEasingInput = firstDialog!.querySelector<HTMLInputElement>(
      'input[aria-label="Easing"]'
    );
    expect(firstEasingInput).not.toBeNull();
    expect(firstEasingInput!.value).toBe("linear");

    // Set a custom outgoing segment easing on stop 0
    commitInput(firstEasingInput!, "cubic-bezier(0.2, 0.8, 0.2, 1)");

    const afterSet = committedUpdates.at(-1);
    expect(afterSet?.timing.easing).toBe("ease-out");
    expect(afterSet?.keyframes[0].easing).toBe(
      "cubic-bezier(0.2, 0.8, 0.2, 1)"
    );
    expect("easing" in (afterSet?.keyframes[1] ?? {})).toBe(false);
    expect("easing" in (afterSet?.keyframes[2] ?? {})).toBe(false);
    expect(effectEasingInput?.value).toBe("ease-out");

    // Clearing the keyframe easing restores omission
    commitInput(firstEasingInput!, "");

    const afterReset = committedUpdates.at(-1);
    expect("easing" in (afterReset?.keyframes[0] ?? {})).toBe(false);
    expect(afterReset?.timing.easing).toBe("ease-out");

    // Close stop 0 dialog and open middle stop (50%)
    await clickStop("0%");
    await clickStop("50%");

    const middleDialog = getOpenKeyframeDialog();
    expect(middleDialog).toBeDefined();
    expect(
      middleDialog!.querySelector<HTMLInputElement>(
        'input[aria-label="Easing"]'
      )
    ).not.toBeNull();

    // Close middle stop and open final stop (100%)
    await clickStop("50%");
    await clickStop("100%");

    const finalDialog = getOpenKeyframeDialog();
    expect(finalDialog).toBeDefined();
    const finalEasingLabel = Array.from(
      finalDialog!.querySelectorAll("label")
    ).find((label) => label.textContent === "Easing");
    expect(finalEasingLabel).toBeUndefined();
    expect(
      finalDialog!.querySelector<HTMLInputElement>('input[aria-label="Easing"]')
    ).toBeNull();
  });

  test("suppresses keyframe easing on an implicit final auto stop while enabling it on the outgoing stop", async () => {
    const committed: AnimationKeyframe[][] = [];

    const Harness = () => {
      const [keyframes, setKeyframes] = useState<AnimationKeyframe[]>([
        { offset: undefined, styles: {} },
        { offset: undefined, styles: {} },
      ]);
      return (
        <TooltipProvider>
          <Keyframes
            value={keyframes}
            showEasing
            getCssVars={() => new Map()}
            getAvailableVariables={() => []}
            getAvailableUnitVariables={() => []}
            onChange={(next, isEphemeral) => {
              if (next === undefined || isEphemeral) {
                return;
              }
              committed.push(next);
              setKeyframes(next);
            }}
          />
        </TooltipProvider>
      );
    };

    act(() => {
      root.render(<Harness />);
    });

    await clickStop("auto (0%)");

    const startDialog = getOpenKeyframeDialog();
    expect(startDialog).toBeDefined();
    const startEasingInput = startDialog!.querySelector<HTMLInputElement>(
      'input[aria-label="Easing"]'
    );
    expect(startEasingInput).not.toBeNull();

    commitInput(startEasingInput!, "ease-in");
    expect(committed.at(-1)?.[0].easing).toBe("ease-in");
    expect("easing" in (committed.at(-1)?.[1] ?? {})).toBe(false);

    await clickStop("auto (0%)");
    await clickStop("auto (100%)");

    const endDialog = getOpenKeyframeDialog();
    expect(endDialog).toBeDefined();
    expect(
      endDialog!.querySelector<HTMLInputElement>('input[aria-label="Easing"]')
    ).toBeNull();
  });

  test("suppresses keyframe easing on the last stop even when its offset is below 100%", async () => {
    const Harness = () => (
      <TooltipProvider>
        <Keyframes
          value={[
            { offset: 0.2, styles: {} },
            { offset: 0.8, styles: {} },
          ]}
          showEasing
          getCssVars={() => new Map()}
          getAvailableVariables={() => []}
          getAvailableUnitVariables={() => []}
          onChange={() => {}}
        />
      </TooltipProvider>
    );

    act(() => {
      root.render(<Harness />);
    });

    await clickStop("80%");

    const finalDialog = getOpenKeyframeDialog();
    expect(finalDialog).toBeDefined();
    expect(
      finalDialog!.querySelector<HTMLInputElement>('input[aria-label="Easing"]')
    ).toBeNull();
  });

  test("clearing effect-level easing omits the easing property instead of storing undefined", async () => {
    const { AnimationPanelContent } = await import("./animation-panel-content");
    const committed: unknown[] = [];
    const baseAnimation = {
      name: "Fade in",
      description: "Test",
      timing: {
        rangeStart: ["entry", { type: "unit", value: 0, unit: "%" }],
        rangeEnd: ["entry", { type: "unit", value: 100, unit: "%" }],
        fill: "backwards",
        easing: "ease-in",
      },
      keyframes: [{ offset: 0, styles: {} }],
    };

    act(() => {
      root.render(
        <TooltipProvider>
          <AnimationPanelContent
            value={baseAnimation as never}
            type="view"
            onChange={(next, isEphemeral) => {
              if (next !== undefined && !isEphemeral) {
                committed.push(next);
              }
            }}
          />
        </TooltipProvider>
      );
    });

    const easingInput = Array.from(
      container.querySelectorAll<HTMLInputElement>("input")
    ).find((input) => input.value === "ease-in");
    expect(easingInput).toBeDefined();

    commitInput(easingInput!, "");
    expect(committed.length).toBeGreaterThan(0);
    const updated = committed.at(-1) as { timing: Record<string, unknown> };
    expect(Object.prototype.hasOwnProperty.call(updated.timing, "easing")).toBe(
      false
    );
  });

  test("AnimationSection persists unrelated edits through instances.updateProps on legacy saved actions with invalid untouched or final-stop easing", async () => {
    const { AnimationSection } = await import("./animation-section");
    const { applyBuilderPatchTransactions } =
      await import("@webstudio-is/project-build/state");
    const { executeBuilderRuntimeOperation } =
      await import("@webstudio-is/project-build/runtime");
    const legacyAction = {
      type: "view" as const,
      isPinned: false,
      animations: [
        {
          name: "Legacy",
          timing: { easing: "legacy-invalid-timing" },
          keyframes: [
            { offset: 0, easing: "legacy-invalid-stop", styles: {} },
            { offset: 1, easing: "legacy-invalid-final", styles: {} },
          ],
        },
      ],
    };
    const initialProp = {
      id: "prop-1",
      instanceId: "anim-1",
      name: "action",
      type: "animationAction" as const,
      value: legacyAction,
    };
    let runtimeState = {
      instances: new Map([
        [
          "anim-1",
          {
            type: "instance" as const,
            id: "anim-1",
            component: "@webstudio-is/sdk-components-animation:AnimateChildren",
            children: [],
          },
        ],
      ]),
      props: new Map([[initialProp.id, initialProp]]),
      assets: new Map(),
    };

    act(() => {
      root.render(
        <TooltipProvider>
          <AnimationSection
            animationAction={{
              propName: "action",
              prop: initialProp,
              meta: {
                control: "animationAction",
                type: "animationAction",
                required: false,
              },
            }}
            isAnimationEnabled={() => true}
            selectedBreakpointId="base"
            onChange={(next, isEphemeral) => {
              if (next !== undefined && !isEphemeral) {
                const mutation = executeBuilderRuntimeOperation({
                  id: "instances.updateProps",
                  state: runtimeState,
                  input: {
                    updates: [
                      {
                        instanceId: "anim-1",
                        name: "action",
                        type: "animationAction",
                        value: next,
                      },
                    ],
                  },
                  context: { createId: () => "prop-1", projectId: "project-1" },
                }) as {
                  payload: Parameters<
                    typeof applyBuilderPatchTransactions
                  >[1][number]["payload"];
                };
                runtimeState = applyBuilderPatchTransactions(runtimeState, [
                  { id: "tx-1", payload: mutation.payload },
                ]).state as typeof runtimeState;
              }
            }}
          />
        </TooltipProvider>
      );
    });

    const switchButton = container.querySelector<HTMLButtonElement>(
      'button[role="switch"]'
    );
    expect(switchButton).not.toBeNull();
    act(() => {
      switchButton!.click();
    });

    const persisted = runtimeState.props.get("prop-1");
    expect(persisted?.type).toBe("animationAction");
    if (persisted?.type !== "animationAction") {
      throw new Error("Expected persisted animationAction prop");
    }
    expect(persisted.value.isPinned).toBe(true);
    expect(persisted.value.animations[0].timing.easing).toBe(
      "legacy-invalid-timing"
    );
    expect(persisted.value.animations[0].keyframes[0].easing).toBe(
      "legacy-invalid-stop"
    );
    // Final-stop legacy invalid/empty easing is stripped cleanly on persist
    expect(persisted.value.animations[0].keyframes[1]).not.toHaveProperty(
      "easing"
    );
  });

  test("exposes accessible names on AnimationSection icon-only controls and updates toggle label with breakpoint state", async () => {
    const { AnimationSection } = await import("./animation-section");
    const initialAction = {
      type: "view" as const,
      isPinned: false,
      animations: [
        {
          name: "Fade",
          timing: {},
          keyframes: [{ offset: 0, styles: {} }],
        },
      ],
    };

    const Harness = () => {
      const [action, setAction] = useState(initialAction);
      return (
        <TooltipProvider>
          <AnimationSection
            animationAction={{
              propName: "action",
              prop: {
                id: "prop-a11y",
                instanceId: "anim-1",
                name: "action",
                type: "animationAction",
                value: action,
              },
              meta: {
                control: "animationAction",
                type: "animationAction",
                required: false,
              },
            }}
            isAnimationEnabled={(enabled) =>
              new Map(enabled).get("base") ?? true
            }
            selectedBreakpointId="base"
            onChange={(next, isEphemeral) => {
              if (next !== undefined && !isEphemeral) {
                setAction(next as typeof initialAction);
              }
            }}
          />
        </TooltipProvider>
      );
    };

    act(() => {
      root.render(<Harness />);
    });

    expect(
      container.querySelector('button[aria-label="Advanced transform options"]')
    ).not.toBeNull();
    expect(
      container.querySelector('button[aria-label="Add animation"]')
    ).not.toBeNull();

    const disableButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Disable animation at breakpoint"]'
    );
    expect(disableButton).not.toBeNull();

    act(() => {
      disableButton!.click();
    });

    expect(
      container.querySelector(
        'button[aria-label="Disable animation at breakpoint"]'
      )
    ).toBeNull();
    const enableButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Enable animation at breakpoint"]'
    );
    expect(enableButton).not.toBeNull();

    const deleteButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Delete animation"]'
    );
    expect(deleteButton).not.toBeNull();

    act(() => {
      deleteButton!.click();
    });

    expect(
      container.querySelector('button[aria-label="Delete animation"]')
    ).toBeNull();
  });

  test.each([
    "none",
    "add",
    "reopen",
    "delete",
    "shift",
    "reset",
    "external removal",
  ])(
    "switches from local stops to a Global Root reference and back via %s",
    async (mode) => {
      const { AnimationSection } = await import("./animation-section");
      $breakpoints.set(new Map([["base", { id: "base", label: "Base" }]]));
      $styleSources.set(
        new Map([["root-local", { id: "root-local", type: "local" }]])
      );
      $styleSourceSelections.set(
        new Map([
          [
            ROOT_INSTANCE_ID,
            { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
          ],
        ])
      );
      const fadeDecl = {
        styleSourceId: "root-local",
        breakpointId: "base",
        property: "@keyframes fade-up" as const,
        value: {
          type: "keyframes" as const,
          value: [
            { offset: 0, styles: {} },
            { offset: 1, styles: {} },
          ],
        },
      };
      $styles.set(new Map([[getStyleDeclKey(fadeDecl), fadeDecl]]));

      const localStops: AnimationKeyframe[] = [
        {
          offset: 0,
          easing: "ease-in",
          composite: "add",
          styles: { opacity: { type: "unit", unit: "number", value: 0.25 } },
        },
        { offset: 1, styles: {} },
      ];
      const committed: AnimationAction[] = [];
      let replaceAction: (action: AnimationAction) => void;
      const Harness = () => {
        const [action, setAction] = useState<AnimationAction>({
          type: "view",
          animations: [
            ...(mode === "shift"
              ? [{ name: "Before", timing: {}, keyframes: [] }]
              : []),
            { name: "Fade", timing: { fill: "both" }, keyframes: localStops },
            {
              name: "Next",
              timing: {},
              keyframeName: "fade-up",
              keyframes: [],
            },
          ],
        });
        replaceAction = setAction;
        return (
          <TooltipProvider>
            <AnimationSection
              animationAction={{
                propName: "action",
                prop: {
                  id: "animation-prop",
                  instanceId: "group",
                  name: "action",
                  type: "animationAction",
                  value: action,
                },
                meta: {
                  control: "animationAction",
                  type: "animationAction",
                  required: false,
                },
              }}
              isAnimationEnabled={() => true}
              selectedBreakpointId="base"
              onChange={(next, isEphemeral) => {
                if (next !== undefined && !isEphemeral) {
                  setAction(next);
                  committed.push(next);
                }
              }}
            />
          </TooltipProvider>
        );
      };

      act(() => {
        root.render(<Harness />);
      });
      await clickStop("Fade");
      const nameInput = () =>
        document.querySelector<HTMLInputElement>(
          'input[name="animation-name"]'
        )!;
      const animation = () =>
        committed.at(-1)?.animations.find((item) => item.name === "Fade") ??
        committed.at(-1)?.animations[0];
      const addStop = () => {
        act(() => {
          document
            .querySelector<HTMLButtonElement>(
              'button[aria-label="Add keyframe stop"]'
            )!
            .click();
        });
      };
      const heading = () => {
        const labels = Array.from(
          document.querySelectorAll<HTMLElement>("button, label")
        ).filter((el) => el.textContent?.trim() === "Keyframes");
        expect(labels).toHaveLength(1);
        return labels[0];
      };
      expect(isSet(heading())).toBe(true);
      expect(nameInput().value).toBe("none");
      expect(nameInput().disabled).toBe(false);
      expect(findListItemByLabel("0%")).toBeDefined();
      // Keep edits made after opening the panel, not just its initial stops.
      if (mode === "add") {
        addStop();
        expect(animation()?.keyframes).toHaveLength(3);
      }
      await act(async () => {
        await userEvent.click(nameInput());
        await userEvent.keyboard("{ArrowDown}");
      });
      const option = Array.from(
        document.querySelectorAll<HTMLElement>('[role="option"]')
      ).find((el) => el.textContent?.trim() === "fade-up");
      expect(option).toBeDefined();
      await act(async () => {
        await userEvent.click(option!);
      });
      await flushAnimationFrame();
      expect(animation()).toMatchObject({
        keyframeName: "fade-up",
        keyframes: [],
      });
      expect(nameInput().value).toBe("fade-up");
      expect(findListItemByLabel("0%")).toBeUndefined();
      expect(findListItemByLabel("100%")).toBeUndefined();

      expect(isSet(heading())).toBe(true);
      if (mode === "external removal") {
        const current = committed.at(-1)!;
        act(() => {
          if (current.type === "view") {
            replaceAction({
              ...current,
              animations: current.animations.slice(1),
            });
          }
        });
        await flushAnimationFrame();
        expect(nameInput()).toBeNull();
        return;
      }
      if (mode === "delete" || mode === "shift") {
        await chooseAnimationAction(
          mode === "delete" ? "Fade" : "Before",
          "Delete animation"
        );
        await flushAnimationFrame();
        if (mode === "shift") {
          expect(nameInput().value).toBe("fade-up");
          commitInput(nameInput(), "none");
          expect(animation()?.keyframes).toEqual(localStops);
          return;
        }
        expect(animation()?.name).toBe("Next");
        expect(nameInput()).toBeNull();
        await clickStop("Next");
        commitInput(nameInput(), "none");
        expect(animation()?.keyframeName).toBeUndefined();
        expect(animation()?.keyframes).toEqual([]);
        return;
      }
      if (mode === "reopen") {
        act(() => {
          document
            .querySelector<HTMLButtonElement>(
              '[data-floating-panel] button[aria-label="Close"]'
            )!
            .click();
        });
        await flushAnimationFrame();
        expect(nameInput()).toBeNull();
        await clickStop("Fade");
        expect(nameInput().value).toBe("fade-up");
      }
      if (mode === "add") {
        addStop();
      } else if (mode === "reset") {
        resetLabel(heading());
      } else {
        commitInput(nameInput(), "none");
      }
      await flushAnimationFrame();
      expect(nameInput().value).toBe("none");
      expect(nameInput().disabled).toBe(false);
      expect(animation()?.keyframeName).toBeUndefined();
      expect(isSet(heading())).toBe(mode !== "reopen");
      if (mode === "reopen") {
        expect(animation()?.keyframes).toEqual([]);
        expect(findListItemByLabel("0%")).toBeUndefined();
      } else {
        expect(animation()?.keyframes).toEqual(
          mode === "add"
            ? [...localStops, { styles: {} }, { styles: {} }]
            : localStops
        );
        expect(findListItemByLabel("0%")).toBeDefined();
        expect(findListItemByLabel("100%")).toBeDefined();
      }
    }
  );

  test("adding a local stop clears invalid or uncommitted name drafts without disabling the selector", () => {
    const Harness = () => {
      const [animation, setAnimation] = useState<ViewAnimation>({
        timing: {},
        keyframes: [],
      });
      return (
        <TooltipProvider>
          <AnimationPanelContent
            type="view"
            value={animation}
            onChange={(next, isEphemeral) => {
              if (next && !isEphemeral) {
                setAnimation(next as ViewAnimation);
              }
            }}
          />
        </TooltipProvider>
      );
    };
    act(() => {
      root.render(<Harness />);
    });
    const nameInput = container.querySelector<HTMLInputElement>(
      'input[name="animation-name"]'
    );
    const addStopButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Add keyframe stop"]'
    );
    const heading = Array.from(
      container.querySelectorAll<HTMLElement>("button,label")
    ).find((el) => el.textContent?.trim() === "Keyframes")!;
    expect(isSet(heading)).toBe(false);
    for (const blur of [true, false]) {
      act(() => {
        nameInput!.focus();
        setInputValue(nameInput!, "missing");
      });
      if (blur) {
        act(() => {
          nameInput!.blur();
        });
        expect(nameInput?.getAttribute("data-color")).toBe("error");
      }
      act(() => {
        addStopButton!.click();
      });
      expect(findListItemByLabel("auto (100%)")).toBeDefined();
      expect(isSet(heading)).toBe(true);
      expect(nameInput?.disabled).toBe(false);
      expect(nameInput?.value).toBe("none");
      expect(nameInput?.getAttribute("data-color")).toBeNull();
      act(() => {
        container
          .querySelector<HTMLButtonElement>(
            'button[aria-label="Remove keyframe"]'
          )!
          .click();
      });
      expect(findListItemByLabel("auto (100%)")).toBeUndefined();
      expect(isSet(heading)).toBe(false);
      expect(nameInput?.disabled).toBe(false);
      expect(nameInput?.value).toBe("none");
      expect(nameInput?.getAttribute("data-color")).toBeNull();
    }
  });

  test("renders per-keyframe Composite directly after Easing, keeps it on final stop, omits auto default, and hides it when showComposite is false", async () => {
    const committed: ViewAnimation[] = [];
    const Harness = () => {
      const [animation, setAnimation] = useState<ViewAnimation>({
        name: "Compose",
        timing: { fill: "both" },
        keyframes: [
          { offset: 0, styles: {} },
          { offset: 1, styles: {} },
        ],
      });
      return (
        <TooltipProvider>
          <AnimationPanelContent
            type="view"
            value={animation}
            onChange={(next, isEphemeral) => {
              if (next === undefined || isEphemeral) {
                return;
              }
              const nextView = next as ViewAnimation;
              committed.push(nextView);
              setAnimation(nextView);
            }}
          />
        </TooltipProvider>
      );
    };

    act(() => {
      root.render(<Harness />);
    });

    // Non-final stop (0%): Offset -> Easing -> Composite
    await clickStop("0%");
    const firstDialog = getOpenKeyframeDialog();
    expect(firstDialog).toBeDefined();
    const firstLabels = Array.from(firstDialog!.querySelectorAll("label")).map(
      (label) => label.textContent?.trim()
    );
    const easingIdx = firstLabels.indexOf("Easing");
    const compositeIdx = firstLabels.indexOf("Composite");
    expect(easingIdx).toBeGreaterThan(-1);
    expect(compositeIdx).toBe(easingIdx + 1);

    const firstCompositeTrigger = firstDialog!.querySelector<HTMLButtonElement>(
      'button[aria-label="Composite"]'
    );
    expect(firstCompositeTrigger).not.toBeNull();
    expect(firstCompositeTrigger!.textContent?.trim()).toBe("auto");

    await act(async () => {
      await userEvent.click(firstCompositeTrigger!);
    });
    const addOption = Array.from(
      document.querySelectorAll<HTMLElement>('[role="option"]')
    ).find((el) => el.textContent?.trim() === "add");
    expect(addOption).toBeDefined();
    await act(async () => {
      await userEvent.click(addOption!);
    });
    expect(committed.at(-1)?.keyframes[0].composite).toBe("add");

    // Selecting auto omits composite
    await act(async () => {
      await userEvent.click(firstCompositeTrigger!);
    });
    const autoOption = Array.from(
      document.querySelectorAll<HTMLElement>('[role="option"]')
    ).find((el) => el.textContent?.trim() === "auto");
    expect(autoOption).toBeDefined();
    await act(async () => {
      await userEvent.click(autoOption!);
    });
    expect("composite" in (committed.at(-1)?.keyframes[0] ?? {})).toBe(false);

    // Final stop (100%): Easing is hidden, Composite is still available
    await clickStop("0%");
    await clickStop("100%");
    const finalDialog = getOpenKeyframeDialog();
    expect(finalDialog).toBeDefined();
    expect(
      finalDialog!.querySelector<HTMLInputElement>('input[aria-label="Easing"]')
    ).toBeNull();
    const finalCompositeTrigger = finalDialog!.querySelector<HTMLButtonElement>(
      'button[aria-label="Composite"]'
    );
    expect(finalCompositeTrigger).not.toBeNull();
    await act(async () => {
      await userEvent.click(finalCompositeTrigger!);
    });
    const accumulateOption = Array.from(
      document.querySelectorAll<HTMLElement>('[role="option"]')
    ).find((el) => el.textContent?.trim() === "accumulate");
    expect(accumulateOption).toBeDefined();
    await act(async () => {
      await userEvent.click(accumulateOption!);
    });
    expect(committed.at(-1)?.keyframes[1].composite).toBe("accumulate");

    // Global Root Keyframes editor (showComposite omitted/false) must not show Composite
    act(() => {
      root.render(
        <TooltipProvider>
          <Keyframes
            value={[
              { offset: 0, styles: {} },
              { offset: 1, styles: {} },
            ]}
            getCssVars={() => new Map()}
            getAvailableVariables={() => []}
            getAvailableUnitVariables={() => []}
            onChange={() => {}}
          />
        </TooltipProvider>
      );
    });
    await clickStop("0%");
    const globalDialog = getOpenKeyframeDialog();
    expect(globalDialog).toBeDefined();
    expect(
      globalDialog!.querySelector('button[aria-label="Composite"]')
    ).toBeNull();
  });

  test("opens per-animation Animation settings header popover with Direction, End delay, Iteration start, and Composite", async () => {
    const { AnimationSection } = await import("./animation-section");
    const committed: unknown[] = [];

    const Harness = () => {
      const [action, setAction] = useState({
        type: "view" as const,
        isPinned: false,
        animations: [
          {
            name: "Fade",
            timing: {},
            keyframes: [
              { offset: 0, styles: {} },
              { offset: 1, styles: {} },
            ],
          },
        ],
      });
      return (
        <TooltipProvider>
          <AnimationSection
            animationAction={{
              propName: "action",
              prop: {
                id: "prop-settings",
                instanceId: "anim-1",
                name: "action",
                type: "animationAction",
                value: action,
              },
              meta: {
                control: "animationAction",
                type: "animationAction",
                required: false,
              },
            }}
            isAnimationEnabled={() => true}
            selectedBreakpointId="base"
            onChange={(next, isEphemeral) => {
              if (next !== undefined && !isEphemeral) {
                committed.push(next);
                setAction(next as typeof action);
              }
            }}
          />
        </TooltipProvider>
      );
    };

    act(() => {
      root.render(<Harness />);
    });

    // Open the per-animation panel
    await clickStop("Fade");

    const settingsButton = document.querySelector<HTMLButtonElement>(
      'button[aria-label="Animation settings"]'
    );
    expect(settingsButton).not.toBeNull();

    await act(async () => {
      await userEvent.click(settingsButton!);
    });
    await flushAnimationFrame();

    const settingsDialog = Array.from(
      document.querySelectorAll<HTMLElement>('[role="dialog"]')
    ).find((dialog) => dialog.textContent?.includes("Animation settings"));
    expect(settingsDialog).toBeDefined();

    // Verify approved labels, 0ms End delay placeholder, disabled state when Duration is unset,
    // and "Requires a duration." in the End delay label tooltip (not standalone text below the field)
    expect(settingsDialog!.textContent).toContain("Direction");
    expect(settingsDialog!.textContent).toContain("End delay");
    expect(settingsDialog!.textContent).toContain("Iteration start");
    expect(settingsDialog!.textContent).toContain("Composite");
    expect(settingsDialog!.textContent).not.toContain("Requires a duration.");

    const endDelayLabel = Array.from(
      settingsDialog!.querySelectorAll<HTMLLabelElement>("label")
    ).find((label) => label.textContent?.trim() === "End delay");
    expect(endDelayLabel).toBeDefined();
    await act(async () => {
      await userEvent.click(endDelayLabel!);
    });
    const endDelayTooltip =
      document.querySelector<HTMLElement>('[role="tooltip"]');
    expect(endDelayTooltip?.textContent?.trim()).toBe("Requires a duration.");

    const endDelayInput = settingsDialog!.querySelector<HTMLInputElement>(
      'input[aria-label="End delay"]'
    );
    expect(endDelayInput).not.toBeNull();
    expect(endDelayInput!.placeholder).toBe("0ms");
    expect(endDelayInput!.disabled).toBe(true);

    // Change Direction to alternate-reverse without closing parent animation panel
    const directionTrigger = settingsDialog!.querySelector<HTMLButtonElement>(
      'button[aria-label="Direction"]'
    );
    expect(directionTrigger).not.toBeNull();
    expect(directionTrigger!.textContent?.trim()).toBe("normal");
    await act(async () => {
      await userEvent.click(directionTrigger!);
    });
    expect(
      Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).map(
        (el) => el.textContent?.trim()
      )
    ).toEqual(["normal", "reverse", "alternate", "alternate-reverse"]);
    const altRevOption = Array.from(
      document.querySelectorAll<HTMLElement>('[role="option"]')
    ).find((el) => el.textContent?.trim() === "alternate-reverse");
    expect(altRevOption).toBeDefined();
    await act(async () => {
      await userEvent.click(altRevOption!);
    });
    expect(
      (committed.at(-1) as { animations: [{ timing: { direction?: string } }] })
        ?.animations[0].timing.direction
    ).toBe("alternate-reverse");

    // Set Iteration start to 0.5
    const iterationStartInput = settingsDialog!.querySelector<HTMLInputElement>(
      'input[aria-label="Iteration start"]'
    );
    expect(iterationStartInput).not.toBeNull();
    commitInput(iterationStartInput!, "0.5");
    expect(
      (
        committed.at(-1) as {
          animations: [{ timing: { iterationStart?: number } }];
        }
      )?.animations[0].timing.iterationStart
    ).toBe(0.5);

    // Set Composite to add
    const compositeTrigger = settingsDialog!.querySelector<HTMLButtonElement>(
      'button[aria-label="Composite"]'
    );
    expect(compositeTrigger).not.toBeNull();
    expect(compositeTrigger!.textContent?.trim()).toBe("replace");
    await act(async () => {
      await userEvent.click(compositeTrigger!);
    });
    expect(
      Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).map(
        (el) => el.textContent?.trim()
      )
    ).toEqual(["replace", "add", "accumulate"]);
    const addOption = Array.from(
      document.querySelectorAll<HTMLElement>('[role="option"]')
    ).find((el) => el.textContent?.trim() === "add");
    expect(addOption).toBeDefined();
    await act(async () => {
      await userEvent.click(addOption!);
    });
    expect(
      (committed.at(-1) as { animations: [{ timing: { composite?: string } }] })
        ?.animations[0].timing.composite
    ).toBe("add");

    const smoothing = settingsDialog!.querySelector<HTMLInputElement>(
      'input[aria-label="Scroll smoothing"]'
    )!;
    expect(smoothing?.disabled).toBe(false);
    expect(
      compositeTrigger!.compareDocumentPosition(smoothing) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    commitInput(smoothing, "300ms");
    expect(
      (committed.at(-1) as AnimationAction).animations[0].timing.smoothing
    ).toEqual({ type: "unit", value: 300, unit: "ms" });

    // Parent animation panel is still open; set Duration so End delay becomes enabled
    const animationDialog = Array.from(
      document.querySelectorAll<HTMLElement>('[role="dialog"]')
    ).find((dialog) =>
      dialog.querySelector('input[name="animation-duration"]')
    );
    expect(animationDialog).toBeDefined();
    const durationInput = animationDialog!.querySelector<HTMLInputElement>(
      'input[name="animation-duration"]'
    );
    expect(durationInput).not.toBeNull();
    commitInput(durationInput!, "500ms");
    await flushAnimationFrame();

    // Re-open Animation settings popover now that Duration is set
    const reopenedSettingsButton = document.querySelector<HTMLButtonElement>(
      'button[aria-label="Animation settings"]'
    );
    expect(reopenedSettingsButton).not.toBeNull();
    if (
      Array.from(
        document.querySelectorAll<HTMLElement>('[role="dialog"]')
      ).some((dialog) => dialog.textContent?.includes("Animation settings")) ===
      false
    ) {
      await act(async () => {
        await userEvent.click(reopenedSettingsButton!);
      });
      await flushAnimationFrame();
    }

    const reopenedSettingsDialog = Array.from(
      document.querySelectorAll<HTMLElement>('[role="dialog"]')
    ).find((dialog) => dialog.textContent?.includes("Animation settings"));
    expect(reopenedSettingsDialog).toBeDefined();
    const disabledSmoothing =
      reopenedSettingsDialog!.querySelector<HTMLInputElement>(
        'input[aria-label="Scroll smoothing"]'
      )!;
    expect(disabledSmoothing.disabled).toBe(true);
    expect(disabledSmoothing.value).toBe("300");
    expect(reopenedSettingsDialog!.textContent).not.toContain(
      "Requires a duration."
    );

    const enabledEndDelayInput =
      reopenedSettingsDialog!.querySelector<HTMLInputElement>(
        'input[aria-label="End delay"]'
      );
    expect(enabledEndDelayInput).not.toBeNull();
    expect(enabledEndDelayInput!.placeholder).toBe("0ms");
    expect(enabledEndDelayInput!.disabled).toBe(false);
    commitInput(enabledEndDelayInput!, "250ms");
    expect(
      (
        committed.at(-1) as {
          animations: [{ timing: { endDelay?: unknown } }];
        }
      )?.animations[0].timing.endDelay
    ).toEqual({ type: "unit", value: 250, unit: "ms" });

    // Clearing defaults omits direction, iterationStart, composite, endDelay
    commitInput(enabledEndDelayInput!, "");
    const reopenedIterationStartInput =
      reopenedSettingsDialog!.querySelector<HTMLInputElement>(
        'input[aria-label="Iteration start"]'
      );
    commitInput(reopenedIterationStartInput!, "0");
    const reopenedDirectionTrigger =
      reopenedSettingsDialog!.querySelector<HTMLButtonElement>(
        'button[aria-label="Direction"]'
      );
    await act(async () => {
      await userEvent.click(reopenedDirectionTrigger!);
    });
    const normalOption = Array.from(
      document.querySelectorAll<HTMLElement>('[role="option"]')
    ).find((el) => el.textContent?.trim() === "normal");
    await act(async () => {
      await userEvent.click(normalOption!);
    });
    const reopenedCompositeTrigger =
      reopenedSettingsDialog!.querySelector<HTMLButtonElement>(
        'button[aria-label="Composite"]'
      );
    await act(async () => {
      await userEvent.click(reopenedCompositeTrigger!);
    });
    const replaceOption = Array.from(
      document.querySelectorAll<HTMLElement>('[role="option"]')
    ).find((el) => el.textContent?.trim() === "replace");
    await act(async () => {
      await userEvent.click(replaceOption!);
    });

    const finalTiming = (
      committed.at(-1) as { animations: [{ timing: Record<string, unknown> }] }
    )?.animations[0].timing;
    expect("direction" in finalTiming).toBe(false);
    expect("endDelay" in finalTiming).toBe(false);
    expect("iterationStart" in finalTiming).toBe(false);
    expect("composite" in finalTiming).toBe(false);
  });

  test("validates scroll animation settings with scrollAnimation schema and resets only popover fields on Alt+click", async () => {
    const committed: ScrollAnimation[] = [];
    const scrollValue: ScrollAnimation = {
      name: "Parallax",
      timing: {
        rangeStart: ["start", { type: "unit", value: 10, unit: "%" }],
        duration: { type: "unit", value: 400, unit: "ms" },
        direction: "reverse",
        endDelay: { type: "unit", value: 100, unit: "ms" },
        iterationStart: 0.25,
        composite: "accumulate",
        smoothing: { type: "var", value: "lag" },
      },
      keyframes: [
        { offset: 0, styles: {} },
        { offset: 1, styles: {} },
      ],
    };

    const Harness = () => {
      const [animation, setAnimation] = useState<ScrollAnimation>(scrollValue);
      return (
        <TooltipProvider>
          <AnimationSettingsPopover
            type="scroll"
            value={animation}
            onChange={(next, isEphemeral) => {
              if (next === undefined || isEphemeral) {
                return;
              }
              const nextScroll = next as ScrollAnimation;
              committed.push(nextScroll);
              setAnimation(nextScroll);
            }}
          />
        </TooltipProvider>
      );
    };

    act(() => {
      root.render(<Harness />);
    });

    const settingsButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Animation settings"]'
    );
    expect(settingsButton).not.toBeNull();

    // Open popover and update Direction on a scroll animation with scroll-only rangeStart ("start")
    await act(async () => {
      await userEvent.click(settingsButton!);
    });
    await flushAnimationFrame();

    const directionTrigger = document.querySelector<HTMLButtonElement>(
      'button[aria-label="Direction"]'
    );
    expect(directionTrigger).not.toBeNull();
    await act(async () => {
      await userEvent.click(directionTrigger!);
    });
    const alternateOption = Array.from(
      document.querySelectorAll<HTMLElement>('[role="option"]')
    ).find((el) => el.textContent?.trim() === "alternate");
    expect(alternateOption).toBeDefined();
    await act(async () => {
      await userEvent.click(alternateOption!);
    });

    expect(committed.at(-1)?.timing).toEqual({
      rangeStart: ["start", { type: "unit", value: 10, unit: "%" }],
      duration: { type: "unit", value: 400, unit: "ms" },
      direction: "alternate",
      endDelay: { type: "unit", value: 100, unit: "ms" },
      iterationStart: 0.25,
      composite: "accumulate",
      smoothing: { type: "var", value: "lag" },
    });

    // Alt+click resets only Animation settings fields while preserving scroll rangeStart and duration
    act(() => {
      settingsButton!.dispatchEvent(
        new MouseEvent("click", { bubbles: true, altKey: true })
      );
    });

    expect(committed.at(-1)?.timing).toEqual({
      rangeStart: ["start", { type: "unit", value: 10, unit: "%" }],
      duration: { type: "unit", value: 400, unit: "ms" },
    });
  });

  test("displays sentence-case labels and literal CSS and WAAPI values across Fill mode, Range, Type, and Scroll source", async () => {
    const { AnimationSection } = await import("./animation-section");
    container.style.width = "240px";

    act(() => {
      root.render(
        <TooltipProvider>
          <AnimationPanelContent
            type="view"
            value={{
              name: "Fade",
              timing: {
                fill: "backwards",
                rangeStart: [
                  "entry-crossing",
                  { type: "unit", value: 0, unit: "%" },
                ],
                rangeEnd: [
                  "exit-crossing",
                  { type: "unit", value: 100, unit: "%" },
                ],
              },
              keyframes: [
                { offset: 0, styles: {} },
                { offset: 1, styles: {} },
              ],
            }}
            onChange={() => {}}
          />
        </TooltipProvider>
      );
    });

    expect(container.textContent).toContain("Fill mode");
    expect(container.textContent).toContain("Range end");
    expect(container.textContent).toContain("Range start");
    expect(container.textContent).not.toContain("Fill Mode");
    expect(container.textContent).not.toContain("Range End");
    expect(container.textContent).not.toContain("Range Start");

    const selectTriggers = Array.from(
      container.querySelectorAll<HTMLButtonElement>('button[role="combobox"]')
    );
    const selectTexts = selectTriggers.map((button) =>
      button.textContent?.trim()
    );
    expect(selectTexts).toContain("backwards");
    expect(selectTexts).toContain("exit-crossing");
    expect(selectTexts).toContain("entry-crossing");

    const fillTrigger = selectTriggers.find(
      (button) => button.textContent?.trim() === "backwards"
    );
    expect(fillTrigger).toBeDefined();
    await act(async () => {
      await userEvent.click(fillTrigger!);
    });
    expect(
      Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).map(
        (el) => el.textContent?.trim()
      )
    ).toEqual(["both", "backwards", "forwards", "none"]);
    const fillListbox = document.querySelector<HTMLElement>('[role="listbox"]');
    expect(fillListbox).not.toBeNull();
    expect(fillListbox!.getBoundingClientRect().width).toBeGreaterThanOrEqual(
      160
    );
    expect(fillTrigger!.getBoundingClientRect().width).toBeLessThan(120);

    await act(async () => {
      await userEvent.keyboard("{Escape}");
    });

    const rangeEndTrigger = selectTriggers.find(
      (button) => button.textContent?.trim() === "exit-crossing"
    );
    expect(rangeEndTrigger).toBeDefined();
    await act(async () => {
      await userEvent.click(rangeEndTrigger!);
    });
    expect(
      Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).map(
        (el) => el.textContent?.trim()
      )
    ).toEqual([
      "entry",
      "exit",
      "contain",
      "cover",
      "entry-crossing",
      "exit-crossing",
    ]);

    await act(async () => {
      await userEvent.keyboard("{Escape}");
    });

    act(() => {
      root.render(
        <TooltipProvider>
          <AnimationSection
            animationAction={{
              propName: "action",
              prop: {
                id: "prop-scroll-config",
                instanceId: "anim-1",
                name: "action",
                type: "animationAction",
                value: {
                  type: "scroll",
                  source: "nearest",
                  animations: [],
                },
              },
              meta: {
                control: "animationAction",
                type: "animationAction",
                required: false,
              },
            }}
            isAnimationEnabled={() => true}
            selectedBreakpointId="base"
            onChange={() => {}}
          />
        </TooltipProvider>
      );
    });

    const configButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Advanced transform options"]'
    );
    expect(configButton).not.toBeNull();
    act(() => {
      configButton!.click();
    });
    await flushAnimationFrame();

    const configDialog = Array.from(
      document.querySelectorAll<HTMLElement>('[role="dialog"]')
    ).find((dialog) => dialog.textContent?.includes("Advanced animation"));
    expect(configDialog).toBeDefined();
    expect(configDialog!.textContent).toContain("Scroll source");
    expect(configDialog!.textContent).not.toContain("Scroll Source");
    const configTriggers = Array.from(
      configDialog!.querySelectorAll<HTMLButtonElement>(
        'button[role="combobox"]'
      )
    ).map((button) => button.textContent?.trim());
    expect(configTriggers).toEqual(["scroll", "nearest"]);
  });

  test("createAnimationBreakpointState isolates reduced-motion entries from width breakpoints, inherits nested reduce conditions, and respects explicit opt-out and Global Root variants", async () => {
    const { createAnimationBreakpointState } =
      await import("./animation-section");

    const breakpoints = new Map([
      ["base", { id: "base", label: "Base" }],
      ["mobile", { id: "mobile", label: "Mobile", maxWidth: 767 }],
      [
        "reduced",
        {
          id: "reduced",
          label: "Reduced",
          condition: "prefers-reduced-motion:reduce",
        },
      ],
      [
        "mobile-reduced",
        {
          id: "mobile-reduced",
          label: "Mobile Reduced",
          condition: "(max-width: 767px) and (prefers-reduced-motion: reduce)",
        },
      ],
    ]);
    const reducedMotionKeyframeNames = new Set(["heroReveal"]);

    const reduceOnlyEnabled: [string, boolean][] = [
      ["base", false],
      ["reduced", true],
    ];

    // On mobile (non-reduced): reduce-only animation stays disabled
    const mobileState = createAnimationBreakpointState({
      breakpoints,
      selectedBreakpointId: "mobile",
      reducedMotionKeyframeNames,
    });
    expect(mobileState.isReducedMotionBreakpoint).toBe(false);
    expect(mobileState.isAnimationEnabled(reduceOnlyEnabled)).toBe(false);
    expect(mobileState.isAnimationEnabled(undefined)).toBeUndefined();

    // On reduced breakpoint: default off for inline and baseOnly, enabled for heroReveal and explicit opt-in, explicit false wins
    const reducedState = createAnimationBreakpointState({
      breakpoints,
      selectedBreakpointId: "reduced",
      reducedMotionKeyframeNames,
    });
    expect(reducedState.baseBreakpointId).toBe("base");
    expect(reducedState.isReducedMotionBreakpoint).toBe(true);
    expect(reducedState.isAnimationEnabled(undefined)).toBe(false);
    expect(reducedState.isAnimationEnabled(undefined, "baseOnly")).toBe(false);
    expect(reducedState.isAnimationEnabled(undefined, "heroReveal")).toBe(true);
    expect(
      reducedState.isAnimationEnabled([["reduced", false]], "heroReveal")
    ).toBe(false);
    expect(
      reducedState.isAnimationEnabled([["base", false]], "heroReveal")
    ).toBe(false);
    expect(reducedState.isAnimationEnabled(reduceOnlyEnabled)).toBe(true);

    // On nested/compound mobile-reduced: inherits reduced-unconditional enabled & keyframes, allows local false override
    const mobileReducedState = createAnimationBreakpointState({
      breakpoints,
      selectedBreakpointId: "mobile-reduced",
      reducedMotionKeyframeNames,
    });
    expect(mobileReducedState.isReducedMotionBreakpoint).toBe(true);
    expect(
      mobileReducedState.isAnimationEnabled([["mobile", false]], "heroReveal")
    ).toBe(false);
    expect(
      mobileReducedState.isAnimationEnabled(
        [
          ["mobile", false],
          ["reduced", true],
        ],
        "heroReveal"
      )
    ).toBe(true);
    expect(
      reducedState.isAnimationEnabled([["mobile", false]], "heroReveal")
    ).toBe(true);
    expect(mobileReducedState.isAnimationEnabled(reduceOnlyEnabled)).toBe(true);
    expect(
      mobileReducedState.isAnimationEnabled([
        ...reduceOnlyEnabled,
        ["mobile-reduced", false],
      ])
    ).toBe(false);
    expect(mobileReducedState.isAnimationEnabled(undefined, "heroReveal")).toBe(
      true
    );
  });

  test.each([
    ["(width <= 767px)", false],
    ["(767px >= width)", false],
    ["(400px <= width <= 767px)", false],
    ["(767px >= width >= 400px)", false],
    ["(width: 500px)", false],
    ["(width = 767px)", false],
    ["(width < 768px)", true],
    ["(width <= 768px)", true],
    ["((width <= 767px) or (width > 900px))", true],
    ["(height <= 767px)", true],
  ] as const)(
    "inherits a disabled mobile override only when %s fits completely",
    async (query, expected) => {
      const { createAnimationBreakpointState } =
        await import("./animation-section");
      const { isAnimationEnabled } = createAnimationBreakpointState({
        breakpoints: new Map([
          ["base", { id: "base", label: "Base" }],
          ["mobile", { id: "mobile", label: "Mobile", maxWidth: 767 }],
          [
            "reduce",
            {
              id: "reduce",
              label: "Reduced",
              condition: query + " and (prefers-reduced-motion: reduce)",
            },
          ],
        ]),
        selectedBreakpointId: "reduce",
        reducedMotionKeyframeNames: new Set(["fade"]),
      });
      expect(isAnimationEnabled([["mobile", false]], "fade")).toBe(expected);
      expect(
        isAnimationEnabled(
          [
            ["mobile", false],
            ["reduce", true],
          ],
          "fade"
        )
      ).toBe(true);
    }
  );

  test("AnimationSection adds reduce-only entries when reduced-motion breakpoint is selected and preserves explicit reduced-motion eye toggles", async () => {
    const { AnimationSection, createAnimationBreakpointState } =
      await import("./animation-section");

    const breakpoints = new Map([
      ["base", { id: "base", label: "Base" }],
      [
        "reduced",
        {
          id: "reduced",
          label: "Reduced",
          condition: "prefers-reduced-motion:reduce",
        },
      ],
    ]);
    const breakpointState = createAnimationBreakpointState({
      breakpoints,
      selectedBreakpointId: "reduced",
      reducedMotionKeyframeNames: new Set(["heroReveal"]),
    });

    const onChange = vi.fn();
    const initialAction: AnimationAction = {
      type: "view",
      animations: [
        {
          name: "Slide in",
          timing: { fill: "backwards" },
          keyframes: [
            {
              offset: 0,
              styles: { translate: { type: "unparsed", value: "0 40px" } },
            },
          ],
        },
        {
          name: "Hero reveal",
          keyframeName: "heroReveal",
          timing: { fill: "backwards" },
          keyframes: [],
        },
      ],
    };

    const renderSection = (action: AnimationAction) =>
      act(() => {
        root?.render(
          <TooltipProvider>
            <AnimationSection
              animationAction={{
                propName: "action",
                prop: {
                  id: "prop-rm-ui",
                  instanceId: "anim-1",
                  name: "action",
                  type: "animationAction",
                  value: action,
                },
                meta: {
                  control: "animationAction",
                  type: "animationAction",
                  required: false,
                },
              }}
              isAnimationEnabled={breakpointState.isAnimationEnabled}
              selectedBreakpointId="reduced"
              baseBreakpointId={breakpointState.baseBreakpointId}
              isReducedMotionBreakpoint={
                breakpointState.isReducedMotionBreakpoint
              }
              reducedMotionBreakpointIds={
                breakpointState.reducedMotionBreakpointIds
              }
              onChange={onChange}
            />
          </TooltipProvider>
        );
      });

    renderSection(initialAction);

    // Unconfigured inline animation starts disabled on reduced; toggling enables it and keeps ["reduced", true]
    const enableButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Enable animation at breakpoint"]'
    );
    expect(enableButton).not.toBeNull();
    act(() => {
      enableButton!.click();
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].animations[0].enabled).toEqual([
      ["reduced", true],
    ]);

    // Global Root animation with reduced variant starts enabled; toggling disables it with ["reduced", false]
    const disableButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Disable animation at breakpoint"]'
    );
    expect(disableButton).not.toBeNull();
    act(() => {
      disableButton!.click();
    });
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange.mock.calls[1][0].animations[1].enabled).toEqual([
      ["reduced", false],
    ]);

    // Re-enabling Global Root animation removes ["reduced", false] back to undefined rather than persisting ["reduced", true]
    renderSection(onChange.mock.calls[1][0]);
    const reEnableButtons = container.querySelectorAll<HTMLButtonElement>(
      'button[aria-label="Enable animation at breakpoint"]'
    );
    expect(reEnableButtons).toHaveLength(2);
    act(() => {
      reEnableButtons[1].click();
    });
    expect(onChange).toHaveBeenCalledTimes(3);
    expect(onChange.mock.calls[2][0].animations[1].enabled).toBeUndefined();

    // Adding Fade in while reduced breakpoint is selected creates enabled: [["base", false], ["reduced", true]]
    const addFadeIn = async () => {
      const addButton = container.querySelector<HTMLButtonElement>(
        'button[aria-label="Add animation"]'
      );
      expect(addButton).not.toBeNull();
      act(() => {
        addButton!.dispatchEvent(
          new PointerEvent("pointerdown", { bubbles: true, button: 0 })
        );
        addButton!.click();
      });
      await flushAnimationFrame();

      const fadeInItem = Array.from(
        document.querySelectorAll<HTMLElement>('[role="menuitem"]')
      ).find((item) => item.textContent?.trim() === "Fade in");
      expect(fadeInItem).toBeDefined();
      act(() => {
        fadeInItem!.click();
      });
    };
    await addFadeIn();
    expect(onChange).toHaveBeenCalledTimes(4);
    const addedAnimation = onChange.mock.calls[3][0].animations.at(-1);
    expect(addedAnimation?.name).toBe("Fade in");
    expect(addedAnimation?.enabled).toEqual([
      ["base", false],
      ["reduced", true],
    ]);
    renderSection(onChange.mock.calls[3][0]);
    await addFadeIn();
    expect(onChange.mock.calls[4][0].animations.at(-1)?.name).toBe("Fade in 2");
  });

  test("rejects duplicate names on rename and numbers all pasted animations", async () => {
    const { AnimationSection } = await import("./animation-section");
    const onChange = vi.fn();
    const entry = { name: "Fade in", timing: {}, keyframes: [] };
    act(() =>
      root.render(
        <TooltipProvider>
          <AnimationSection
            animationAction={{
              propName: "action",
              prop: {
                id: "action",
                instanceId: "group",
                name: "action",
                type: "animationAction",
                value: {
                  type: "view",
                  animations: [entry, { ...entry, name: "Fade in 2" }],
                },
              },
              meta: {
                control: "animationAction",
                type: "animationAction",
                required: false,
              },
            }}
            isAnimationEnabled={() => true}
            selectedBreakpointId="base"
            onChange={onChange}
          />
        </TooltipProvider>
      )
    );
    await clickStop("Fade in 2");
    const input = document.querySelector<HTMLInputElement>(
      'input[placeholder="Enter animation name"]'
    )!;
    commitInput(input, " Fade in ");
    expect(onChange).not.toHaveBeenCalled();
    expect(input.value).toBe("Fade in 2");
    act(() => {
      input.focus();
      setInputValue(input, "Fade in");
      setInputValue(input, "Fade in fast");
      input.blur();
    });
    expect(onChange.mock.calls[0][0].animations.at(-1)?.name).toBe(
      "Fade in fast"
    );

    expect(onChange.mock.calls[0][2]).toEqual({
      oldName: "Fade in 2",
      newName: "Fade in fast",
    });
    const clipboard = vi
      .spyOn(navigator.clipboard, "readText")
      .mockResolvedValue(
        JSON.stringify({ "@webstudio/animation/v0.1": [entry, entry] })
      );
    try {
      await chooseAnimationAction("Fade in 2", "Paste animations");
      expect(
        onChange.mock.calls
          .at(-1)![0]
          .animations.map(({ name }: ViewAnimation) => name)
      ).toEqual(["Fade in", "Fade in 2", "Fade in 3", "Fade in 4"]);
    } finally {
      clipboard.mockRestore();
    }
  });

  test("PropsSection keeps AnimationSection mounted when switching between Base and reduced-motion breakpoints and updates live from Global Root keyframes", async () => {
    const { PropsSection } = await import("../props-section");
    $breakpoints.set(
      new Map([
        ["base", { id: "base", label: "Base" }],
        [
          "reduced",
          {
            id: "reduced",
            label: "Reduced",
            condition: "prefers-reduced-motion:reduce",
          },
        ],
      ])
    );
    $styleSources.set(
      new Map([["root-local", { id: "root-local", type: "local" }]])
    );
    $styleSourceSelections.set(
      new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
        ],
      ])
    );
    $styles.set(new Map());
    $selectedBreakpointId.set("base");

    const action: AnimationAction = {
      type: "view",
      animations: [
        {
          name: "Hero reveal",
          keyframeName: "heroReveal",
          timing: { fill: "backwards" },
          keyframes: [],
        },
      ],
    };

    const propsLogic = {
      addedProps: [],
      systemProps: [],
      initialProps: [
        {
          propName: "action",
          prop: {
            id: "prop-rm-mount",
            instanceId: "anim-1",
            name: "action",
            type: "animationAction" as const,
            value: action,
          },
          meta: {
            control: "animationAction" as const,
            type: "animationAction" as const,
            required: false,
          },
        },
      ],
      handleAdd: () => {},
      handleChange: () => {},
      handleChangeByPropName: () => {},
      handleDelete: () => {},
    };

    act(() => {
      root.render(
        <TooltipProvider>
          <PropsSection
            propsLogic={propsLogic as never}
            propValues={new Map()}
            propValuesByInstanceSelector={new Map()}
            component="@webstudio-is/sdk-components-animation:AnimateChildren"
            instanceId="anim-1"
            selectedInstanceKey="anim-1"
          />
        </TooltipProvider>
      );
    });

    // Open the per-animation FloatingPanel on Base
    await clickStop("Hero reveal");
    expect(
      Array.from(
        document.querySelectorAll<HTMLElement>('[role="dialog"]')
      ).some((dialog) => dialog.textContent?.includes("Hero reveal"))
    ).toBe(true);

    // Switch to reduced-motion breakpoint: open dialog must stay mounted
    act(() => {
      $selectedBreakpointId.set("reduced");
    });
    await flushAnimationFrame();
    expect(
      Array.from(
        document.querySelectorAll<HTMLElement>('[role="dialog"]')
      ).some((dialog) => dialog.textContent?.includes("Hero reveal"))
    ).toBe(true);
    // Without a reduced-motion @keyframes variant, eye toggle reports disabled
    expect(
      container.querySelector(
        'button[aria-label="Enable animation at breakpoint"]'
      )
    ).not.toBeNull();

    // Adding a Global Root reduced-motion @keyframes variant updates eye state live
    const reducedKeyframeDecl = {
      styleSourceId: "root-local",
      breakpointId: "reduced",
      property: "@keyframes heroReveal" as const,
      value: {
        type: "keyframes" as const,
        value: [
          {
            offset: 0,
            styles: {
              opacity: {
                type: "unit" as const,
                unit: "number" as const,
                value: 0,
              },
            },
          },
        ],
      },
    };
    act(() => {
      $styles.set(
        new Map([[getStyleDeclKey(reducedKeyframeDecl), reducedKeyframeDecl]])
      );
    });
    await flushAnimationFrame();
    expect(
      container.querySelector(
        'button[aria-label="Disable animation at breakpoint"]'
      )
    ).not.toBeNull();

    // Switch back to Base: dialog still remains mounted
    act(() => {
      $selectedBreakpointId.set("base");
    });
    await flushAnimationFrame();
    expect(
      Array.from(
        document.querySelectorAll<HTMLElement>('[role="dialog"]')
      ).some((dialog) => dialog.textContent?.includes("Hero reveal"))
    ).toBe(true);
  });

  test("marks explicitly set Animation Group optional fields and resets only the targeted field", async () => {
    const { AnimationSection } = await import("./animation-section");

    const findLabel = (rootEl: HTMLElement, text: string) => {
      const trigger = Array.from(
        rootEl.querySelectorAll<HTMLElement>("button, label")
      ).find((el) => el.textContent?.trim() === text);
      expect(trigger, `Expected label "${text}"`).toBeDefined();
      return trigger!;
    };
    const makeActionProp = (value: AnimationAction) => ({
      propName: "action",
      prop: {
        id: "prop-reset",
        instanceId: "anim-1",
        name: "action",
        type: "animationAction" as const,
        value,
      },
      meta: {
        control: "animationAction" as const,
        type: "animationAction" as const,
        required: false,
      },
    });

    // 1. Component-level settings (scroll + view, switches, legacy explicit false)
    const actionChanges: AnimationAction[] = [];
    const ControlledSection = ({ initial }: { initial: AnimationAction }) => {
      const [action, setAction] = useState<AnimationAction>(initial);
      return (
        <TooltipProvider>
          <AnimationSection
            animationAction={makeActionProp(action)}
            isAnimationEnabled={() => true}
            selectedBreakpointId="base"
            onChange={(next, isEphemeral) => {
              if (!isEphemeral && next !== undefined) {
                actionChanges.push(next);
                setAction(next);
              }
            }}
          />
        </TooltipProvider>
      );
    };

    const scrollAction: AnimationAction = {
      type: "scroll",
      axis: "x",
      source: "root",
      isPinned: true,
      debug: true,
      animations: [
        {
          name: "Scroll fade",
          timing: {
            fill: "both",
            rangeStart: ["start", { type: "unit", value: 20, unit: "%" }],
          },
          keyframes: [{ offset: 0, styles: {} }],
        },
      ],
    };
    act(() => {
      root.render(<ControlledSection key="scroll" initial={scrollAction} />);
    });
    expect(isSet(findLabel(container, "Run on canvas"))).toBe(true);
    expect(isSet(findLabel(container, "Debug"))).toBe(true);

    // Toggling Run on canvas / Debug off removes the field so the label returns to default
    const switches = Array.from(
      container.querySelectorAll<HTMLButtonElement>('button[role="switch"]')
    );
    act(() => {
      switches[0].click();
    });
    expect(Object.hasOwn(actionChanges.at(-1)!, "isPinned")).toBe(false);
    expect(isSet(findLabel(container, "Run on canvas"))).toBe(false);
    expect(isSet(findLabel(container, "Debug"))).toBe(true);

    act(() => {
      switches[1].click();
    });
    expect(Object.hasOwn(actionChanges.at(-1)!, "debug")).toBe(false);
    expect(isSet(findLabel(container, "Debug"))).toBe(false);

    // Open Advanced animation popover: the scroll type, Axis and Scroll source are set.
    act(() => {
      container
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Advanced transform options"]'
        )!
        .click();
    });
    await flushAnimationFrame();
    const getConfigDialog = () =>
      Array.from(
        document.querySelectorAll<HTMLElement>('[role="dialog"]')
      ).find((dialog) => dialog.textContent?.includes("Advanced animation"))!;

    expect(isSet(findLabel(getConfigDialog(), "Type"))).toBe(true);
    expect(isSet(findLabel(getConfigDialog(), "Axis"))).toBe(true);
    expect(isSet(findLabel(getConfigDialog(), "Scroll source"))).toBe(true);

    await userEvent.click(findLabel(getConfigDialog(), "Scroll source"));
    const resetSource = Array.from(
      document.querySelectorAll<HTMLButtonElement>("button")
    ).find((button) => button.textContent?.includes("Reset value"));
    expect(resetSource).toBeDefined();
    await userEvent.click(resetSource!);
    expect(actionChanges.at(-1)).toEqual({
      type: "scroll",
      axis: "x",
      animations: scrollAction.animations,
    });
    expect(Object.hasOwn(actionChanges.at(-1)!, "source")).toBe(false);

    // Resetting Type preserves animations and common settings, but clears scroll ranges.
    resetLabel(findLabel(getConfigDialog(), "Type"));
    expect(actionChanges.at(-1)).toEqual({
      type: "view",
      axis: "x",
      animations: [
        {
          ...scrollAction.animations[0],
          timing: { fill: "both" },
        },
      ],
    });
    expect(isSet(findLabel(getConfigDialog(), "Type"))).toBe(false);

    // View mode: insetStart set, Subject/insetEnd omitted; legacy explicit false remains resettable
    act(() => {
      root.render(
        <ControlledSection
          key="view"
          initial={{
            type: "view",
            axis: "x",
            insetStart: { type: "unit", value: 10, unit: "px" },
            isPinned: false,
            debug: false,
            animations: [
              {
                name: "View fade",
                timing: {
                  fill: "both",
                  rangeEnd: ["exit", { type: "unit", value: 80, unit: "%" }],
                },
                keyframes: [{ offset: 0, styles: {} }],
              },
            ],
          }}
        />
      );
    });
    await flushAnimationFrame();
    expect(isSet(findLabel(container, "Run on canvas"))).toBe(true);
    expect(isSet(findLabel(container, "Debug"))).toBe(true);
    resetLabel(findLabel(container, "Run on canvas"));
    expect(Object.hasOwn(actionChanges.at(-1)!, "isPinned")).toBe(false);
    expect(isSet(findLabel(container, "Run on canvas"))).toBe(false);
    expect(isSet(findLabel(container, "Debug"))).toBe(true);

    act(() => {
      container
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Advanced transform options"]'
        )!
        .click();
    });
    await flushAnimationFrame();
    expect(isSet(findLabel(getConfigDialog(), "Subject"))).toBe(false);
    expect(isSet(findLabel(getConfigDialog(), "Left inset"))).toBe(true);
    expect(isSet(findLabel(getConfigDialog(), "Right inset"))).toBe(false);
    resetLabel(findLabel(getConfigDialog(), "Left inset"));
    expect(Object.hasOwn(actionChanges.at(-1)!, "insetStart")).toBe(false);
    expect(actionChanges.at(-1)!.axis).toBe("x");

    const typeSelect = Array.from(
      getConfigDialog().querySelectorAll<HTMLButtonElement>(
        'button[role="combobox"]'
      )
    ).find((button) => button.textContent?.trim() === "view");
    expect(typeSelect).toBeDefined();
    await act(async () => userEvent.click(typeSelect!));
    const scrollOption = Array.from(
      document.querySelectorAll<HTMLElement>('[role="option"]')
    ).find((option) => option.textContent?.trim() === "scroll");
    expect(scrollOption).toBeDefined();
    await act(async () => userEvent.click(scrollOption!));
    expect(actionChanges.at(-1)).toMatchObject({
      type: "scroll",
      axis: "x",
      debug: false,
      animations: [
        {
          name: "View fade",
          timing: { fill: "both" },
          keyframes: [{ offset: 0, styles: {} }],
        },
      ],
    });
    expect(actionChanges.at(-1)!.animations[0].timing).not.toHaveProperty(
      "rangeEnd"
    );

    act(() => {
      root.render(
        <ControlledSection key="scroll-reset" initial={scrollAction} />
      );
    });
    resetLabel(
      container.querySelector<HTMLButtonElement>(
        'button[aria-label="Advanced transform options"]'
      )!
    );
    expect(actionChanges.at(-1)).toEqual({
      type: "view",
      animations: [
        {
          name: "Scroll fade",
          timing: { fill: "both" },
          keyframes: [{ offset: 0, styles: {} }],
        },
      ],
    });

    const viewAction: AnimationAction = {
      type: "view",
      subject: "h2",
      animations: [
        {
          name: "View fade",
          timing: {
            rangeEnd: ["exit", { type: "unit", value: 80, unit: "%" }],
          },
          keyframes: [],
        },
      ],
    };
    act(() => {
      root.render(<ControlledSection key="view-reset" initial={viewAction} />);
    });
    resetLabel(
      container.querySelector<HTMLButtonElement>(
        'button[aria-label="Advanced transform options"]'
      )!
    );
    expect(actionChanges.at(-1)).toEqual({
      type: "view",
      animations: viewAction.animations,
    });

    // 2. Per-animation AnimationPanelContent + AnimationSettingsPopover (Name required, range reset)
    const committed: (ScrollAnimation | ViewAnimation)[] = [];
    const ControlledPanel = ({
      initial,
      withPopover = false,
    }: {
      initial: ScrollAnimation | ViewAnimation;
      withPopover?: boolean;
    }) => {
      const [anim, setAnim] = useState<ScrollAnimation | ViewAnimation>(
        initial
      );
      const handleAnimChange = (
        next: ScrollAnimation | ViewAnimation | undefined,
        isEphemeral: boolean
      ) => {
        if (!isEphemeral && next !== undefined) {
          committed.push(next);
          setAnim(next);
        }
      };
      return (
        <TooltipProvider>
          {withPopover && (
            <AnimationSettingsPopover
              type="view"
              value={anim}
              onChange={handleAnimChange}
            />
          )}
          <AnimationPanelContent
            type="view"
            value={anim}
            onChange={handleAnimChange}
          />
        </TooltipProvider>
      );
    };

    const baseAnim: ViewAnimation = {
      name: "Fade",
      keyframeName: "fadeIn",
      timing: {
        fill: "forwards",
        easing: "ease-out",
        rangeStart: ["cover", { type: "unit", value: 0, unit: "%" }],
        rangeEnd: ["cover", { type: "unit", value: 100, unit: "%" }],
        duration: { type: "unit", value: 400, unit: "ms" },
        direction: "reverse",
        composite: "add",
      },
      keyframes: [
        { offset: 0, easing: "ease-in", composite: "add", styles: {} },
        { offset: 1, styles: {} },
      ],
    };
    act(() => {
      root.render(
        <ControlledPanel key="base" initial={baseAnim} withPopover />
      );
    });

    expect(isSet(findLabel(container, "Name"))).toBe(false);
    expect(isSet(findLabel(container, "Fill mode"))).toBe(true);
    expect(isSet(findLabel(container, "Easing"))).toBe(true);
    expect(isSet(findLabel(container, "Range end"))).toBe(true);
    expect(isSet(findLabel(container, "Range start"))).toBe(true);
    expect(isSet(findLabel(container, "Duration"))).toBe(true);
    expect(isSet(findLabel(container, "Delay"))).toBe(false);
    expect(isSet(findLabel(container, "Iterations"))).toBe(false);
    expect(isSet(findLabel(container, "Keyframes"))).toBe(true);

    // Alt+click on required Name does not mutate or delete name
    resetLabel(findLabel(container, "Name"));
    expect(committed).toHaveLength(0);

    // Resetting Fill mode removes only timing.fill
    resetLabel(findLabel(container, "Fill mode"));
    expect(Object.hasOwn(committed.at(-1)!.timing, "fill")).toBe(false);
    expect(committed.at(-1)!.timing.easing).toBe("ease-out");
    expect(committed.at(-1)!.timing.duration).toEqual({
      type: "unit",
      value: 400,
      unit: "ms",
    });

    // Resetting preset Range end / Range start returns ToggleGroup to default cover 100% / cover 0% without highlighting custom range
    const getToggleGroups = () =>
      Array.from(container.querySelectorAll<HTMLElement>('[role="group"]'));
    const getCheckedToggleIndex = (group: HTMLElement) =>
      Array.from(group.querySelectorAll<HTMLButtonElement>("button")).findIndex(
        (button) => button.getAttribute("aria-checked") === "true"
      );
    // baseAnim has rangeStart: cover 0% (index 0) and rangeEnd: cover 100% (index 3)
    expect(getCheckedToggleIndex(getToggleGroups()[0])).toBe(3);
    resetLabel(findLabel(container, "Range end"));
    expect(Object.hasOwn(committed.at(-1)!.timing, "rangeEnd")).toBe(false);
    expect(isSet(findLabel(container, "Range end"))).toBe(false);
    expect(getCheckedToggleIndex(getToggleGroups()[0])).toBe(3);
    expect(getCheckedToggleIndex(getToggleGroups()[1])).toBe(0);
    const comboboxTexts = Array.from(
      container.querySelectorAll<HTMLButtonElement>('button[role="combobox"]')
    ).map((button) => button.textContent?.trim());
    for (const rangeName of [
      "entry",
      "exit",
      "contain",
      "cover",
      "entry-crossing",
      "exit-crossing",
    ]) {
      expect(comboboxTexts).not.toContain(rangeName);
    }
    resetLabel(findLabel(container, "Range start"));
    expect(Object.hasOwn(committed.at(-1)!.timing, "rangeStart")).toBe(false);
    expect(isSet(findLabel(container, "Range start"))).toBe(false);
    expect(getCheckedToggleIndex(getToggleGroups()[1])).toBe(0);

    // Resetting Keyframes clears only keyframeName while keeping timing + inline stops
    resetLabel(findLabel(container, "Keyframes"));
    expect(Object.hasOwn(committed.at(-1)!, "keyframeName")).toBe(false);
    expect(committed.at(-1)!.timing.easing).toBe("ease-out");

    // Popover: Direction & Composite set, End delay & Iteration start omitted
    act(() => {
      container
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Animation settings"]'
        )!
        .click();
    });
    await flushAnimationFrame();
    const settingsDialog = Array.from(
      document.querySelectorAll<HTMLElement>('[role="dialog"]')
    ).find((dialog) => dialog.textContent?.includes("Animation settings"))!;
    expect(isSet(findLabel(settingsDialog, "Direction"))).toBe(true);
    expect(isSet(findLabel(settingsDialog, "End delay"))).toBe(false);
    expect(isSet(findLabel(settingsDialog, "Iteration start"))).toBe(false);
    expect(isSet(findLabel(settingsDialog, "Composite"))).toBe(true);
    resetLabel(findLabel(settingsDialog, "Direction"));
    expect(Object.hasOwn(committed.at(-1)!.timing, "direction")).toBe(false);
    expect(committed.at(-1)!.timing.composite).toBe("add");

    // 3. Per-stop Keyframe controls (Offset, Easing, Composite) + custom range preserved
    await clickStop("0%");
    const stopDialog = getOpenKeyframeDialog()!;
    expect(isSet(findLabel(stopDialog, "Offset"))).toBe(true);
    expect(isSet(findLabel(stopDialog, "Easing"))).toBe(true);
    expect(isSet(findLabel(stopDialog, "Composite"))).toBe(true);

    resetLabel(findLabel(stopDialog, "Easing"));
    expect(committed.at(-1)!.keyframes[0]).toEqual({
      offset: 0,
      composite: "add",
      styles: {},
    });
    expect(Object.hasOwn(committed.at(-1)!.keyframes[0], "easing")).toBe(false);

    resetLabel(findLabel(stopDialog, "Composite"));
    expect(committed.at(-1)!.keyframes[0]).toEqual({
      offset: 0,
      styles: {},
    });
    expect(Object.hasOwn(committed.at(-1)!.keyframes[0], "composite")).toBe(
      false
    );

    // Custom ranges open in custom mode, return to default cover 100% / cover 0% on reset, and restore custom mode when re-applied while mounted (e.g. Undo)
    const customRangeAnim: ViewAnimation = {
      name: "Custom range",
      timing: {
        rangeStart: ["entry-crossing", { type: "unit", value: 0, unit: "%" }],
        rangeEnd: ["exit-crossing", { type: "unit", value: 100, unit: "%" }],
      },
      keyframes: [{ offset: 0, styles: {} }],
    };
    const renderCustomRangePanel = (
      animValue: ScrollAnimation | ViewAnimation,
      panelType: "view" | "scroll" = "view"
    ) => {
      act(() => {
        root.render(
          <TooltipProvider>
            <AnimationPanelContent
              key={`custom-range-${panelType}`}
              type={panelType}
              value={animValue}
              onChange={(next, isEphemeral) => {
                if (!isEphemeral && next !== undefined) {
                  committed.push(next);
                  renderCustomRangePanel(next, panelType);
                }
              }}
            />
          </TooltipProvider>
        );
      });
    };
    const getComboboxTexts = () =>
      Array.from(
        container.querySelectorAll<HTMLButtonElement>('button[role="combobox"]')
      ).map((button) => button.textContent?.trim());

    renderCustomRangePanel(customRangeAnim);
    // Custom mode checks the last button (index 4, "Set custom range")
    expect(getCheckedToggleIndex(getToggleGroups()[0])).toBe(4);
    expect(getCheckedToggleIndex(getToggleGroups()[1])).toBe(4);
    expect(getComboboxTexts()).toEqual(
      expect.arrayContaining(["exit-crossing", "entry-crossing"])
    );

    resetLabel(findLabel(container, "Range end"));
    resetLabel(findLabel(container, "Range start"));
    expect(getCheckedToggleIndex(getToggleGroups()[0])).toBe(3);
    expect(getCheckedToggleIndex(getToggleGroups()[1])).toBe(0);
    expect(getComboboxTexts()).not.toContain("exit-crossing");
    expect(getComboboxTexts()).not.toContain("entry-crossing");

    // Moving the start past the end advances both in one update.
    const preset = (group: number, index: number) =>
      getToggleGroups()[group].querySelectorAll<HTMLButtonElement>("button")[
        index
      ];
    act(() => preset(0, 0).click());
    const beforeMove = committed.length;
    act(() => preset(1, 2).click());
    expect(committed).toHaveLength(beforeMove + 1);
    expect(committed.at(-1)?.timing).toEqual({
      rangeStart: ["contain", { type: "unit", value: 50, unit: "%" }],
      rangeEnd: ["contain", { type: "unit", value: 100, unit: "%" }],
    });
    expect(preset(0, 1).disabled).toBe(true);
    act(() => preset(1, 4).click());
    expect(preset(0, 1).disabled).toBe(false);
    expect(getCheckedToggleIndex(getToggleGroups()[0])).toBe(2);
    resetLabel(findLabel(container, "Range start"));

    // Re-apply custom range via controlled prop while AnimationPanelContent stays mounted
    renderCustomRangePanel(customRangeAnim);
    expect(getCheckedToggleIndex(getToggleGroups()[0])).toBe(4);
    expect(getCheckedToggleIndex(getToggleGroups()[1])).toBe(4);
    expect(getComboboxTexts()).toEqual(
      expect.arrayContaining(["exit-crossing", "entry-crossing"])
    );

    // Clicking "Set custom range" while unset displays default cover 100% / cover 0%
    resetLabel(findLabel(container, "Range end"));
    resetLabel(findLabel(container, "Range start"));
    const endButtons = Array.from(
      getToggleGroups()[0].querySelectorAll<HTMLButtonElement>("button")
    );
    const startButtons = Array.from(
      getToggleGroups()[1].querySelectorAll<HTMLButtonElement>("button")
    );
    act(() => {
      endButtons.at(-1)!.click();
      startButtons.at(-1)!.click();
    });
    expect(getCheckedToggleIndex(getToggleGroups()[0])).toBe(4);
    expect(getCheckedToggleIndex(getToggleGroups()[1])).toBe(4);
    const getRangeNameComboboxes = () =>
      getComboboxTexts().filter((text) =>
        [
          "entry",
          "exit",
          "contain",
          "cover",
          "entry-crossing",
          "exit-crossing",
          "start",
          "end",
        ].includes(text ?? "")
      );
    expect(getRangeNameComboboxes()).toEqual(["cover", "cover"]);
    const rangeInputValues = Array.from(
      container.querySelectorAll<HTMLInputElement>("input")
    )
      .map((input) => input.value)
      .filter((val) => val === "100" || val === "0");
    expect(rangeInputValues).toEqual(["100", "0"]);

    // Scroll mode: resetting Range end / Range start displays defaults end 0% and start 0%
    const scrollRangeAnim: ScrollAnimation = {
      name: "Scroll range",
      timing: {
        rangeStart: ["end", { type: "unit", value: 25, unit: "%" }],
        rangeEnd: ["start", { type: "unit", value: 50, unit: "%" }],
      },
      keyframes: [{ offset: 0, styles: {} }],
    };
    renderCustomRangePanel(scrollRangeAnim, "scroll");
    expect(getRangeNameComboboxes()).toEqual(["start", "end"]);
    resetLabel(findLabel(container, "Range end"));
    resetLabel(findLabel(container, "Range start"));
    expect(isSet(findLabel(container, "Range end"))).toBe(false);
    expect(isSet(findLabel(container, "Range start"))).toBe(false);
    expect(getRangeNameComboboxes()).toEqual(["end", "start"]);
    const scrollRangeValues = Array.from(
      container.querySelectorAll<HTMLInputElement>("input")
    )
      .map((input) => input.value)
      .filter((val) => val === "0" || val === "50" || val === "25");
    expect(scrollRangeValues).toEqual(["0", "0"]);
  });
});

test.each(["scroll", "view"] as const)(
  "allows finite iterations on a %s timeline and reserves infinite for fixed duration",
  (type) => {
    const updates: unknown[] = [];
    const render = (duration?: ViewAnimation["timing"]["duration"]) => {
      act(() =>
        root.render(
          <TooltipProvider>
            <AnimationPanelContent
              type={type}
              value={{ timing: { duration }, keyframes: [] }}
              onChange={(next, ephemeral) => {
                if (!ephemeral) {
                  updates.push(next?.timing.iterations);
                }
              }}
            />
          </TooltipProvider>
        )
      );
      return container.querySelector<HTMLInputElement>(
        'input[name="animation-iteration-count"]'
      )!;
    };
    const input = render();
    expect(input.disabled).toBe(false);
    commitInput(input, "2.5");
    commitInput(input, "0");
    commitInput(input, "infinite");
    expect(updates).toEqual([2.5, 0]);
    commitInput(render({ type: "unit", value: 400, unit: "ms" }), "infinite");
    expect(updates).toEqual([2.5, 0, "infinite"]);
  }
);
