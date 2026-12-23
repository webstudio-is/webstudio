import { useState } from "react";
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { userEvent } from "@vitest/browser/context";
import { TooltipProvider } from "@webstudio-is/design-system";
import type { AnimationKeyframe, ViewAnimation } from "@webstudio-is/sdk";
import { getStyleDeclKey, ROOT_INSTANCE_ID } from "@webstudio-is/sdk";
import {
  $breakpoints,
  $styleSourceSelections,
  $styleSources,
  $styles,
} from "~/shared/sync/data-stores";
import { Keyframes } from "~/builder/features/style-panel/shared/keyframes/animation-keyframes";
import { AnimationPanelContent } from "./animation-panel-content";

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

  test("selects a Global Root keyframeName via AnimationNameControl and clears back to inline stops", async () => {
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
          {
            offset: 1,
            styles: {
              opacity: {
                type: "unit" as const,
                unit: "number" as const,
                value: 1,
              },
            },
          },
        ],
      },
    };
    $styles.set(new Map([[getStyleDeclKey(fadeDecl), fadeDecl]]));

    const committed: ViewAnimation[] = [];
    const Harness = () => {
      const [animation, setAnimation] = useState<ViewAnimation>({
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
              if (next !== undefined && !isEphemeral) {
                setAnimation(next as ViewAnimation);
                committed.push(next as ViewAnimation);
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
    expect(nameInput?.value).toBe("none");
    expect(findListItemByLabel("0%")).toBeDefined();

    await act(async () => {
      await userEvent.click(nameInput!);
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

    expect(committed.at(-1)?.keyframeName).toBe("fade-up");
    expect(findListItemByLabel("0%")).toBeUndefined();

    act(() => {
      nameInput!.focus();
      setInputValue(nameInput!, "none");
    });
    act(() => {
      nameInput!.blur();
    });
    await flushAnimationFrame();

    expect(committed.at(-1)?.keyframeName).toBeUndefined();
    expect(findListItemByLabel("0%")).toBeDefined();
  });
});
