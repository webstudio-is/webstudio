import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, test, vi } from "vitest";
import { userEvent } from "@vitest/browser/context";
import { EditorState } from "@codemirror/state";
import { CompletionContext } from "@codemirror/autocomplete";
import { TooltipProvider } from "@webstudio-is/design-system";
import "@webstudio-is/design-system/global.css";
import type { KeyframesValue } from "@webstudio-is/css-engine";
import { renderData, ws } from "@webstudio-is/template";
import { createDefaultPages } from "@webstudio-is/project-build";
import type { Project } from "@webstudio-is/project";
import {
  coreMetas,
  getStyleDeclKey,
  ROOT_INSTANCE_ID,
  type StyleDecl,
} from "@webstudio-is/sdk";
import * as defaultMetas from "@webstudio-is/sdk-components-react/metas";
import { CollapsibleProvider } from "~/builder/shared/collapsible-section";
import {
  blockCompletionSource,
  cssBlockLanguage,
} from "~/builder/shared/css-editor/style-block-parse";
import { Keyframes } from "../../shared/keyframes/animation-keyframes";
import { registerContainers } from "~/shared/sync/sync-stores";
import {
  $breakpoints,
  $instances,
  $pages,
  $project,
  $styles,
  $styleSources,
  $styleSourceSelections,
} from "~/shared/sync/data-stores";
import {
  $authPermit,
  $canOpenPageTemplates,
  $registeredComponentMetas,
  $selectedBreakpointId,
  $selectedInstance,
  $selectedPageId,
  $selectedStyleSource,
  $selectedStyleSources,
  $selectedStyleState,
  selectInstance,
} from "~/shared/nano-states";
import {
  $availableKeyframeNames,
  $keyframesFocusRequest,
  jumpToGlobalRootKeyframes,
} from "../../shared/model";
import { ReadonlyProvider } from "../../shared/readonly";
import { CommandPanel } from "../../../command-panel/command-panel";
import {
  $commandSearch,
  closeCommandPanel,
} from "../../../command-panel/command-state";
import { $visibleAdvancedStyleDeclarations } from "../advanced/stores";
import { getOwnedEditableKeyframes } from "../advanced/keyframes-css";
import { formatStyleSources } from "../advanced/style-block-sources";
import { Section as KeyframesSection } from "../keyframes/keyframes";
import { renameGlobalKeyframeAcrossProject } from "../keyframes/global-keyframe-operations";
import { sections } from "../sections";
import {
  getReorderedOpenIndex,
  Section as AnimationsSection,
} from "./animations";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

registerContainers();
$registeredComponentMetas.set(
  new Map(Object.entries({ ...defaultMetas, ...coreMetas }))
);

let root: Root | undefined;

afterEach(() => {
  act(() => closeCommandPanel());
  act(() => root?.unmount());
  root = undefined;
  $selectedStyleSources.set(new Map());
  $selectedStyleState.set(undefined);
  $selectedBreakpointId.set("base");
  $keyframesFocusRequest.set(undefined);
  document.body.innerHTML = "";
});

const kfValue: Extract<StyleDecl["value"], { type: "keyframes" }> = {
  type: "keyframes",
  value: [
    {
      offset: 0,
      styles: { opacity: { type: "unit", unit: "number", value: 0 } },
    },
    {
      offset: 1,
      styles: { opacity: { type: "unit", unit: "number", value: 1 } },
    },
  ],
};

const setupProject = () => {
  const data = renderData(
    <ws.element ws:tag="body" ws:id="bodyId">
      <ws.element ws:tag="div" ws:id="parentId">
        <ws.element ws:tag="div" ws:id="childId" />
      </ws.element>
    </ws.element>
  );
  $project.set({ id: "projectId" } as Project);
  $instances.set(data.instances);
  $breakpoints.set(
    new Map([
      ["base", { id: "base", label: "Base" }],
      ["mobile", { id: "mobile", label: "Mobile", maxWidth: 767 }],
      ["desktop", { id: "desktop", label: "Desktop", minWidth: 1280 }],
    ])
  );
  $selectedBreakpointId.set("base");
  $styleSources.set(
    new Map([
      ["root-token", { type: "token", id: "root-token", name: "RootToken" }],
      ["root-local", { type: "local", id: "root-local" }],
      ["body-local", { type: "local", id: "body-local" }],
      ["parent-local", { type: "local", id: "parent-local" }],
      ["child-local", { type: "local", id: "child-local" }],
    ])
  );
  $styleSourceSelections.set(
    new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["root-token", "root-local"] },
      ],
      ["bodyId", { instanceId: "bodyId", values: ["body-local"] }],
      ["parentId", { instanceId: "parentId", values: ["parent-local"] }],
      ["childId", { instanceId: "childId", values: ["child-local"] }],
    ])
  );
  $selectedStyleSources.set(new Map([[ROOT_INSTANCE_ID, "root-local"]]));
  const rootFadeIn: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "base",
    property: "@keyframes fadeIn",
    value: kfValue,
  };
  const rootSlideUp: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "base",
    property: "@keyframes slideUp",
    value: kfValue,
  };
  const rootMobileFadeIn: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "mobile",
    property: "@keyframes fadeIn",
    value: {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0.2 } },
        },
        {
          offset: 1,
          styles: { opacity: { type: "unit", unit: "number", value: 1 } },
        },
      ],
    },
  };
  const rootHidden: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "base",
    property: "@keyframes hiddenGlobal",
    value: { ...kfValue, hidden: true },
  };
  $styles.set(
    new Map([
      [getStyleDeclKey(rootFadeIn), rootFadeIn],
      [getStyleDeclKey(rootSlideUp), rootSlideUp],
      [getStyleDeclKey(rootMobileFadeIn), rootMobileFadeIn],
      [getStyleDeclKey(rootHidden), rootHidden],
    ])
  );
  $pages.set(
    createDefaultPages({ rootInstanceId: "bodyId", homePageId: "pageId" })
  );
  $selectedPageId.set("pageId");
};

const renderSection = (element: JSX.Element) => {
  if (root !== undefined) {
    act(() => {
      root?.unmount();
    });
    root = undefined;
  }
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <TooltipProvider>
        <CollapsibleProvider initialOpen="*">{element}</CollapsibleProvider>
      </TooltipProvider>
    );
  });
  return container;
};

const getSectionAddButton = (container: HTMLElement): HTMLButtonElement => {
  const buttons = Array.from(
    container.querySelectorAll<HTMLButtonElement>("button")
  ).filter(
    (button) =>
      button.getAttribute("aria-haspopup") !== "dialog" &&
      button.getAttribute("aria-expanded") === null &&
      button.closest("[data-state]") !== null &&
      button.querySelector("svg") !== null
  );
  const button = buttons[0];
  expect(button).toBeDefined();
  return button!;
};

const getListItemButton = (
  container: HTMLElement,
  id: string
): HTMLButtonElement | null =>
  container.querySelector<HTMLButtonElement>(`button[data-id="${id}"]`);

const getListItemActionButtons = (
  itemButton: HTMLButtonElement
): HTMLButtonElement[] =>
  Array.from(
    itemButton.parentElement?.querySelectorAll<HTMLButtonElement>("button") ??
      []
  ).filter((button) => button !== itemButton);

const setInputValue = (input: HTMLInputElement, value: string) => {
  const nativeValueSetter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  )?.set;
  nativeValueSetter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
};

const openAnimationNameDropdown = (panel: HTMLElement) => {
  const nameInput = panel.querySelector<HTMLInputElement>(
    'input[name="animation-name"]'
  );
  expect(nameInput).not.toBeNull();
  const toggleButton = nameInput!.parentElement?.querySelector("button");
  expect(toggleButton).not.toBeNull();
  act(() => {
    toggleButton!.click();
  });
  return nameInput!;
};

const getDropdownDescription = () =>
  document.querySelector<HTMLElement>('[data-combobox-description="content"]');

describe("Animations and Global Keyframes style panel sections", () => {
  test("registers Animations after Transitions and Keyframes as a separate section", () => {
    const keys = Array.from(sections.keys());
    const transitionsIndex = keys.indexOf("transitions");
    const animationsIndex = keys.indexOf("animations");
    const keyframesIndex = keys.indexOf("keyframes");
    expect(transitionsIndex).toBeGreaterThan(-1);
    expect(animationsIndex).toBe(transitionsIndex + 1);
    expect(keyframesIndex).toBeGreaterThan(-1);
  });

  test("exposes only Global Root local keyframes and excludes token, hidden, stateful, and non-root entries", () => {
    setupProject();
    const nextStyles = new Map($styles.get());
    const statefulRoot: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      state: ":hover",
      property: "@keyframes hoverGlobal",
      value: kfValue,
    };
    const tokenRoot: StyleDecl = {
      styleSourceId: "root-token",
      breakpointId: "base",
      property: "@keyframes tokenOnly",
      value: kfValue,
    };
    const nonRootNamed: StyleDecl = {
      styleSourceId: "parent-local",
      breakpointId: "base",
      property: "@keyframes leakedLocal",
      value: kfValue,
    };
    const desktopNamed: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "desktop",
      property: "@keyframes desktopOnly",
      value: kfValue,
    };
    nextStyles.set(getStyleDeclKey(statefulRoot), statefulRoot);
    nextStyles.set(getStyleDeclKey(tokenRoot), tokenRoot);
    nextStyles.set(getStyleDeclKey(nonRootNamed), nonRootNamed);
    nextStyles.set(getStyleDeclKey(desktopNamed), desktopNamed);
    $styles.set(nextStyles);

    selectInstance(["childId", "parentId", "bodyId"]);
    expect($availableKeyframeNames.get()).toEqual([
      "desktopOnly",
      "fadeIn",
      "slideUp",
    ]);

    selectInstance([ROOT_INSTANCE_ID]);
    const ownedKeyframes = new Map(
      getOwnedEditableKeyframes($styles.get(), {
        styleSourceId: "root-local",
        breakpointId: "base",
        allowGlobalNames: true,
      }).map(({ property, value }) => [property, value])
    );
    const advancedStyles = formatStyleSources(
      new Map(),
      $visibleAdvancedStyleDeclarations.get(),
      new Map(),
      { localKeyframes: ownedKeyframes }
    );
    expect(advancedStyles).toContain("@keyframes fadeIn {");
    expect(advancedStyles).toContain("@keyframes slideUp {");
    expect(advancedStyles).not.toContain("@keyframes tokenOnly");
    expect(advancedStyles).not.toContain("@keyframes hiddenGlobal");
    expect(advancedStyles).not.toContain("@keyframes hoverGlobal");
    expect(advancedStyles).not.toContain("@keyframes leakedLocal");
  });

  test("selects a spring easing suggestion for a CSS animation layer", async () => {
    setupProject();
    selectInstance(["childId", "parentId", "bodyId"]);
    const container = renderSection(<AnimationsSection />);
    act(() => getSectionAddButton(container).click());
    const row = getListItemButton(container, "0")!;
    act(() => row.click());
    const input = await vi.waitFor(() => {
      const field = document.querySelector<HTMLInputElement>(
        'input[name="animation-timing-function"]'
      );
      expect(field).not.toBeNull();
      return field!;
    });
    act(() => {
      input.focus();
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })
      );
    });
    const option = Array.from(
      document.querySelectorAll<HTMLElement>('[role="option"]')
    ).find((item) => item.textContent?.startsWith("linear("));
    expect(option).toBeDefined();
    act(() => option!.click());
    expect(input.value).toBe(option!.textContent);
  });

  test("Animations UI makes animation-name optional and last, keeps playback settings editable, puts Global Root guidance in dropdown description, and creates no keyframes", async () => {
    setupProject();
    selectInstance(["childId", "parentId", "bodyId"]);

    const initialKeyframeKeys = Array.from($styles.get().keys()).filter((key) =>
      key.includes("@keyframes ")
    );
    const container = renderSection(<AnimationsSection />);
    const addButton = getSectionAddButton(container);

    act(() => {
      addButton.click();
    });

    // Adding an animation leaves animation-name unselected (none) and creates NO @keyframes anywhere.
    expect(
      Array.from($styles.get().keys()).filter((key) =>
        key.includes("@keyframes ")
      )
    ).toEqual(initialKeyframeKeys);

    const row = getListItemButton(container, "0");
    expect(row).not.toBeNull();
    expect(row!.textContent).toBe("none: 0s ease 0s");

    // Open animation popover
    act(() => {
      row!.click();
    });

    const panel = await vi.waitFor(() => {
      const floating = document.querySelector<HTMLElement>(
        "[data-floating-panel]"
      );
      expect(floating).not.toBeNull();
      return floating!;
    });

    // No local keyframe editor or Local name input
    expect(panel.querySelector('input[name="local-keyframe-name"]')).toBeNull();
    expect(panel.textContent).not.toContain("Local name");
    expect(panel.textContent).not.toContain("0%");

    // Global Root guidance must NOT appear as separate text below the property
    expect(panel.textContent).not.toContain(
      "Defined on Global Root and available across the project."
    );
    expect(panel.querySelector("a")).toBeNull();

    // Playback controls come first and animation-name ("Keyframes") is the last item in the section
    const propertyInputs = Array.from(
      panel.querySelectorAll<HTMLInputElement>("input[name]")
    ).map((input) => input.name);
    expect(propertyInputs).toEqual([
      "animation-duration",
      "animation-delay",
      "animation-timing-function",
      "animation-iteration-count",
      "animation-direction",
      "animation-fill-mode",
      "animation-composition",
      "animation-name",
    ]);

    // Playback settings remain editable without selecting a keyframe
    const durationInput = panel.querySelector<HTMLInputElement>(
      'input[name="animation-duration"]'
    )!;
    act(() => {
      durationInput.focus();
      setInputValue(durationInput, "350ms");
      durationInput.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });
    expect(row!.textContent).toBe("none: 350ms ease 0s");

    // Dropdown only offers existing root keyframes and puts Global Root guidance in description slot
    const nameInput = openAnimationNameDropdown(panel);
    expect(nameInput.value).toBe("none");

    const optionTexts = await vi.waitFor(() => {
      const options = Array.from(
        document.querySelectorAll<HTMLElement>('[role="option"]')
      );
      expect(options.length).toBeGreaterThan(0);
      return options.map((option) => option.textContent);
    });
    expect(optionTexts).toEqual(["fadeIn", "slideUp"]);

    const description = getDropdownDescription();
    expect(description).not.toBeNull();
    expect(description!.textContent).toBe(
      "Defined on Global Root and available across the project."
    );
    const globalRootLink = Array.from(description!.querySelectorAll("a")).find(
      (link) => link.textContent === "Global Root"
    );
    expect(globalRootLink).toBeDefined();

    // Select slideUp while preserving playback settings
    const slideUpOption = Array.from(
      document.querySelectorAll<HTMLElement>('[role="option"]')
    ).find((option) => option.textContent === "slideUp");
    expect(slideUpOption).toBeDefined();
    act(() => {
      slideUpOption!.click();
    });
    expect(row!.textContent).toBe("slideUp: 350ms ease 0s");

    // Typing an undefined name reverts to current selection instead of referencing it
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "doesNotExist");
      nameInput.blur();
    });
    expect(nameInput.value).toBe("slideUp");
    expect(row!.textContent).toBe("slideUp: 350ms ease 0s");

    // Typing an invalid CSS identifier shows an error tooltip and keeps valid style
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "initial");
      nameInput.blur();
    });
    expect(nameInput.value).toBe("slideUp");

    // Clearing animation-name back to empty or "none" is allowed and keeps playback settings editable
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "");
      nameInput.blur();
    });
    expect(nameInput.value).toBe("none");
    expect(row!.textContent).toBe("none: 350ms ease 0s");
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationName",
        })
      )
    ).toBe(false);
    expect(document.querySelector("[data-floating-panel]")).not.toBeNull();
  });

  test("clicking Global Root link in Animations dropdown description jumps to Global Root local source, switches to the defining breakpoint, and opens matching keyframe definition", async () => {
    setupProject();
    // Pre-select a token on Global Root to verify jump resets to root local source
    $selectedStyleSources.set(new Map([[ROOT_INSTANCE_ID, "root-token"]]));
    // Reference base-only slideUp from mobile breakpoint to verify breakpoint jump to base
    $selectedBreakpointId.set("mobile");
    selectInstance(["childId", "parentId", "bodyId"]);
    $styles.set(
      new Map($styles.get()).set(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "mobile",
          property: "animationName",
        }),
        {
          styleSourceId: "child-local",
          breakpointId: "mobile",
          property: "animationName",
          value: {
            type: "layers",
            value: [{ type: "unparsed", value: "slideUp" }],
          },
        }
      )
    );

    const BothSections = () => (
      <>
        <AnimationsSection />
        <KeyframesSection />
      </>
    );

    const container = renderSection(<BothSections />);
    const row = getListItemButton(container, "0");
    expect(row).not.toBeNull();
    act(() => {
      row!.click();
    });

    const panel = await vi.waitFor(() => {
      const floating = document.querySelector<HTMLElement>(
        "[data-floating-panel]"
      );
      expect(floating).not.toBeNull();
      return floating!;
    });
    // Guidance is not rendered outside the dropdown
    expect(panel.querySelector("a")).toBeNull();

    openAnimationNameDropdown(panel);

    const link = await vi.waitFor(() => {
      const description = getDropdownDescription();
      expect(description).not.toBeNull();
      const anchor = Array.from(description!.querySelectorAll("a")).find(
        (el) => el.textContent === "Global Root"
      );
      expect(anchor).toBeDefined();
      return anchor!;
    });

    act(() => {
      link.click();
    });

    expect($selectedInstance.get()?.id).toBe(ROOT_INSTANCE_ID);
    expect($selectedStyleSource.get()?.type).toBe("local");
    expect($selectedStyleSource.get()?.id).toBe("root-local");
    expect($selectedBreakpointId.get()).toBe("base");

    // The matching Global Root keyframe FloatingPanel opens with Name input set to slideUp
    await vi.waitFor(() => {
      const panels = Array.from(
        document.querySelectorAll<HTMLElement>("[data-floating-panel]")
      );
      const slideUpPanel = panels.find((floatingPanel) =>
        floatingPanel.textContent?.includes("slideUp")
      );
      expect(slideUpPanel).toBeDefined();
      const nameField = slideUpPanel!.querySelector<HTMLInputElement>("input");
      expect(nameField?.value).toBe("slideUp");
    });
  });

  test("jumping to a conditional keyframe selects its defining breakpoint", () => {
    setupProject();
    const declaration: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "desktop",
      property: "@keyframes desktopOnly",
      value: kfValue,
    };
    $styles.set(
      new Map($styles.get()).set(getStyleDeclKey(declaration), declaration)
    );
    selectInstance(["childId", "parentId", "bodyId"]);

    expect($availableKeyframeNames.get()).toContain("desktopOnly");
    jumpToGlobalRootKeyframes("desktopOnly");

    expect($selectedInstance.get()?.id).toBe(ROOT_INSTANCE_ID);
    expect($selectedBreakpointId.get()).toBe("desktop");
    expect($keyframesFocusRequest.get()?.name).toBe("desktopOnly");
  });

  test("AnimationNameControl shows exact Global Root error for syntactically valid but unavailable names, allows none, and rejects invalid keywords", async () => {
    setupProject();
    selectInstance(["childId", "parentId", "bodyId"]);
    $styles.set(
      new Map($styles.get()).set(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationName",
        }),
        {
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationName",
          value: {
            type: "layers",
            value: [{ type: "unparsed", value: "fadeIn" }],
          },
        }
      )
    );

    const container = renderSection(<AnimationsSection />);
    const row = getListItemButton(container, "0");
    expect(row).not.toBeNull();
    act(() => {
      row!.click();
    });

    const nameInput = await vi.waitFor(() => {
      const input = document.querySelector<HTMLInputElement>(
        '[data-floating-panel] input[name="animation-name"]'
      );
      expect(input).not.toBeNull();
      return input!;
    });
    expect(nameInput.value).toBe("fadeIn");

    // Blur with a syntactically valid name absent from Global Root keyframes
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "doesNotExist");
      nameInput.blur();
    });

    expect(nameInput.value).toBe("fadeIn");
    expect(row!.textContent).toBe("fadeIn: 0s ease 0s");
    expect(
      $styles.get().get(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationName",
        })
      )?.value
    ).toEqual({
      type: "layers",
      value: [{ type: "unparsed", value: "fadeIn" }],
    });

    await vi.waitFor(() => {
      const tooltips = Array.from(
        document.querySelectorAll<HTMLElement>('[role="tooltip"]')
      );
      expect(
        tooltips.some(
          (tooltip) =>
            tooltip.textContent === "Choose a keyframe defined on Global Root."
        )
      ).toBe(true);
    });

    // Editing clears the error, and pressing Enter on another valid unavailable name shows it again
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "bounceIn");
    });
    await vi.waitFor(() => {
      expect(document.body.textContent).not.toContain(
        "Choose a keyframe defined on Global Root."
      );
    });

    act(() => {
      nameInput.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });
    expect(nameInput.value).toBe("fadeIn");
    await vi.waitFor(() => {
      const tooltips = Array.from(
        document.querySelectorAll<HTMLElement>('[role="tooltip"]')
      );
      expect(
        tooltips.some(
          (tooltip) =>
            tooltip.textContent === "Choose a keyframe defined on Global Root."
        )
      ).toBe(true);
    });

    // Syntactically invalid keyword shows syntax validation error instead of unavailable-name error
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "initial");
      nameInput.blur();
    });
    expect(nameInput.value).toBe("fadeIn");
    await vi.waitFor(() => {
      const tooltips = Array.from(
        document.querySelectorAll<HTMLElement>('[role="tooltip"]')
      );
      expect(tooltips.length).toBeGreaterThan(0);
      expect(
        tooltips.some(
          (tooltip) =>
            tooltip.textContent === "Choose a keyframe defined on Global Root."
        )
      ).toBe(false);
    });

    // Typing "none" clears animation-name cleanly without error and keeps the panel open
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "none");
      nameInput.blur();
    });
    expect(nameInput.value).toBe("none");
    expect(row!.textContent).toBe("none: 0s ease 0s");
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
    expect(document.querySelector("[data-floating-panel]")).not.toBeNull();
  });

  test("AnimationNameControl renders Global Root guidance in dropdown description slot for both populated and empty Global Root keyframes", async () => {
    setupProject();
    selectInstance(["childId", "parentId", "bodyId"]);
    $styles.set(
      new Map($styles.get()).set(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationName",
        }),
        {
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationName",
          value: {
            type: "layers",
            value: [
              { type: "unparsed", value: "fadeIn" },
              { type: "keyword", value: "none" },
              { type: "unparsed", value: "missingKeyframe" },
              { type: "unparsed", value: "hiddenGlobal" },
            ],
          },
        }
      )
    );

    const container = renderSection(<AnimationsSection />);

    // For every entry state, separate Global Root text is NOT shown below the property,
    // and opening the dropdown renders the guidance inside the design-system description slot.
    for (const [entryId, expectedInput, expectedFocusName] of [
      ["0", "fadeIn", "fadeIn"],
      ["1", "none", undefined],
      ["2", "missingKeyframe", undefined],
      ["3", "hiddenGlobal", undefined],
    ] as const) {
      act(() => {
        selectInstance(["childId", "parentId", "bodyId"]);
      });
      $keyframesFocusRequest.set(undefined);
      act(() => {
        getListItemButton(container, entryId)!.click();
      });
      const panel = await vi.waitFor(() => {
        const floating = document.querySelector<HTMLElement>(
          "[data-floating-panel]"
        );
        const input = floating?.querySelector<HTMLInputElement>(
          'input[name="animation-name"]'
        );
        expect(input?.value).toBe(expectedInput);
        return floating!;
      });
      expect(panel.textContent).not.toContain(
        "Defined on Global Root and available across the project."
      );
      expect(panel.querySelector("a")).toBeNull();

      openAnimationNameDropdown(panel);
      const description = await vi.waitFor(() => {
        const slot = getDropdownDescription();
        expect(slot).not.toBeNull();
        return slot!;
      });
      expect(description.textContent).toBe(
        "Defined on Global Root and available across the project."
      );
      const link = Array.from(description.querySelectorAll("a")).find(
        (anchor) => anchor.textContent === "Global Root"
      );
      expect(link).toBeDefined();
      act(() => {
        link!.click();
      });
      expect($selectedInstance.get()?.id).toBe(ROOT_INSTANCE_ID);
      expect($keyframesFocusRequest.get()?.name).toBe(expectedFocusName);
    }

    // Even when NO global keyframes exist on Global Root, adding an animation creates NO keyframes,
    // keeps playback editable, and opening the dropdown still shows the Global Root description slot.
    setupProject();
    $styles.set(new Map());
    selectInstance(["childId", "parentId", "bodyId"]);
    const emptyContainer = renderSection(<AnimationsSection />);
    const addButton = getSectionAddButton(emptyContainer);
    act(() => {
      addButton.click();
    });
    expect(
      Array.from($styles.get().values()).some((decl) =>
        decl.property.startsWith("@keyframes ")
      )
    ).toBe(false);
    const emptyRow = getListItemButton(emptyContainer, "0");
    expect(emptyRow?.textContent).toBe("none: 0s ease 0s");
    act(() => {
      emptyRow!.click();
    });
    const emptyPanel = await vi.waitFor(() => {
      const floating = document.querySelector<HTMLElement>(
        "[data-floating-panel]"
      );
      expect(floating).not.toBeNull();
      return floating!;
    });
    openAnimationNameDropdown(emptyPanel);
    const emptyDescription = await vi.waitFor(() => {
      const slot = getDropdownDescription();
      expect(slot).not.toBeNull();
      return slot!;
    });
    expect(emptyDescription.textContent).toBe(
      "Defined on Global Root and available across the project."
    );
    const emptyGlobalRootLink = Array.from(
      emptyDescription.querySelectorAll("a")
    ).find((anchor) => anchor.textContent === "Global Root");
    expect(emptyGlobalRootLink).toBeDefined();
    act(() => {
      emptyGlobalRootLink!.click();
    });
    expect($selectedInstance.get()?.id).toBe(ROOT_INSTANCE_ID);
    expect($keyframesFocusRequest.get()?.name).toBeUndefined();
  });

  test("Global Root Keyframes section creates literal @keyframes, renames across breakpoints and references, protects referenced delete, and disables edits on tokens", async () => {
    setupProject();
    // Add animationName and shorthand animation references on child
    const nextStyles = new Map($styles.get());
    const childAnimName: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationName",
      value: {
        type: "layers",
        value: [{ type: "unparsed", value: "fadeIn" }],
      },
    };
    const parentAnimShorthand: StyleDecl = {
      styleSourceId: "parent-local",
      breakpointId: "base",
      property: "animation" as StyleDecl["property"],
      value: { type: "unparsed", value: "fadeIn 500ms ease" },
    };
    nextStyles.set(getStyleDeclKey(childAnimName), childAnimName);
    nextStyles.set(getStyleDeclKey(parentAnimShorthand), parentAnimShorthand);
    $styles.set(nextStyles);

    selectInstance([ROOT_INSTANCE_ID]);
    const container = renderSection(<KeyframesSection />);

    // Add a new global keyframe -> creates @keyframes animation on root-local
    const addButton = getSectionAddButton(container);
    act(() => {
      addButton.click();
    });
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes animation",
        })
      )
    ).toBe(true);

    // Rename fadeIn -> heroFadeIn across base, mobile, and references
    const fadeInRow = getListItemButton(container, "fadeIn");
    expect(fadeInRow).not.toBeNull();
    act(() => {
      fadeInRow!.click();
    });

    const nameInput = await vi.waitFor(() => {
      const input = document.querySelector<HTMLInputElement>(
        "[data-floating-panel] input"
      );
      expect(input).not.toBeNull();
      return input!;
    });
    act(() => {
      setInputValue(nameInput, "heroFadeIn");
      nameInput.blur();
    });

    // Old @keyframes fadeIn removed from both base and mobile; @keyframes heroFadeIn written on both
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes fadeIn",
        })
      )
    ).toBe(false);
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes heroFadeIn",
        })
      )
    ).toBe(true);
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "mobile",
          property: "@keyframes heroFadeIn",
        })
      )
    ).toBe(true);

    // Child reference updated to heroFadeIn
    expect($styles.get().get(getStyleDeclKey(childAnimName))?.value).toEqual({
      type: "layers",
      value: [{ type: "unparsed", value: "heroFadeIn" }],
    });
    // Parent animation shorthand expanded/cleared with updated animationName
    expect($styles.get().has(getStyleDeclKey(parentAnimShorthand))).toBe(false);
    expect(
      $styles.get().get(
        getStyleDeclKey({
          styleSourceId: "parent-local",
          breakpointId: "base",
          property: "animationName",
        })
      )?.value
    ).toEqual({ type: "unparsed", value: "heroFadeIn" });

    // Deleting referenced heroFadeIn opens confirmation dialog
    const heroRow = getListItemButton(container, "heroFadeIn");
    expect(heroRow).not.toBeNull();
    const deleteButtons = getListItemActionButtons(heroRow!);
    const deleteButton = deleteButtons[deleteButtons.length - 1];
    act(() => {
      deleteButton.click();
    });
    await vi.waitFor(() => {
      expect(document.body.textContent).toContain("Delete confirmation");
      expect(document.body.textContent).toContain("heroFadeIn");
    });

    // Selecting a token on Global Root disables creating/editing keyframes
    act(() => {
      $selectedStyleSources.set(new Map([[ROOT_INSTANCE_ID, "root-token"]]));
    });
    expect(addButton.disabled).toBe(true);
  });

  test("confirms reset of referenced keyframes and opens usage search", async () => {
    setupProject();
    const tagStyleSourceId = "tag-style:div";
    $styleSources.set(
      new Map($styleSources.get()).set(tagStyleSourceId, {
        type: "tag",
        id: tagStyleSourceId,
        tag: "div",
      })
    );
    const childAnimation: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "fadeIn" },
    };
    const tagAnimation: StyleDecl = {
      ...childAnimation,
      styleSourceId: tagStyleSourceId,
    };
    const bodyAnimation: StyleDecl = {
      styleSourceId: "body-local",
      breakpointId: "mobile",
      property: "animationName",
      value: { type: "unparsed", value: "slideUp" },
    };
    $styles.set(
      new Map($styles.get())
        .set(getStyleDeclKey(childAnimation), childAnimation)
        .set(getStyleDeclKey(tagAnimation), tagAnimation)
        .set(getStyleDeclKey(bodyAnimation), bodyAnimation)
    );
    selectInstance([ROOT_INSTANCE_ID]);

    const container = renderSection(
      <>
        <KeyframesSection />
        <CommandPanel />
      </>
    );
    const keyframesLabel = Array.from(
      container.querySelectorAll<HTMLElement>('[role="button"]')
    ).find((element) => element.textContent === "Keyframes");
    expect(keyframesLabel).toBeDefined();
    act(() => {
      keyframesLabel!.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          altKey: true,
        })
      );
    });

    const dialog = await vi.waitFor(() => {
      const element = document.querySelector<HTMLElement>('[role="dialog"]');
      expect(element).not.toBeNull();
      expect(element?.textContent).toContain("Reset keyframes?");
      expect(element?.textContent).toContain(
        "fadeIn is referenced by 2 animation styles."
      );
      expect(element?.textContent).toContain(
        "slideUp is referenced by 1 animation style."
      );
      expect(element?.textContent).toContain(
        "Resetting these keyframes will stop the listed animations from playing."
      );
      return element!;
    });

    // Body keeps per-keyframe text with no buttons; footer holds Reset and a single Find usages (no Cancel)
    const dialogBody = dialog.children[1] as HTMLElement;
    const dialogFooter = dialog.lastElementChild as HTMLElement;
    expect(dialogBody.querySelectorAll("button")).toHaveLength(0);
    expect(
      Array.from(
        dialogFooter.querySelectorAll<HTMLButtonElement>("button")
      ).map((button) => button.textContent?.trim())
    ).toEqual(["Reset", "Find usages"]);
    expect(
      Array.from(dialog.querySelectorAll<HTMLButtonElement>("button")).filter(
        (button) => button.textContent?.trim() === "Find usages"
      )
    ).toHaveLength(1);
    expect(
      Array.from(dialog.querySelectorAll<HTMLButtonElement>("button")).some(
        (button) => button.textContent?.trim() === "Cancel"
      )
    ).toBe(false);

    const findUsagesButton = Array.from(
      dialogFooter.querySelectorAll<HTMLButtonElement>("button")
    ).find((button) => button.textContent?.trim() === "Find usages");
    expect(findUsagesButton).toBeDefined();
    await act(async () => {
      findUsagesButton!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    // Clicking Find usages immediately closes the confirmation dialog while opening the usage list
    // with the shown keyframe names prefilled in Command Panel's search state and visible input
    expect(document.body.textContent).not.toContain("Reset keyframes?");
    expect(
      Array.from(
        document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')
      ).some((button) => button.textContent?.trim() === "Reset")
    ).toBe(false);
    const searchInput = document.querySelector<HTMLInputElement>(
      'input[placeholder="Search instances..."]'
    );
    expect(searchInput).not.toBeNull();
    expect($commandSearch.get()).toBe("fadeIn, slideUp");
    expect(searchInput!.value).toBe("fadeIn, slideUp");
    // Combined usage list includes the union of instance IDs across both fadeIn (childId, parentId) and slideUp (bodyId)
    const getVisibleUsageIds = () =>
      Array.from(document.querySelectorAll<HTMLElement>("[cmdk-item]")).map(
        (item) => item.getAttribute("data-value")
      );
    expect(new Set(getVisibleUsageIds())).toEqual(
      new Set(["bodyId", "parentId", "childId"])
    );

    // Narrowing to one keyframe name filters to that keyframe's usages
    act(() => {
      setInputValue(searchInput!, "slideUp");
    });
    expect($commandSearch.get()).toBe("slideUp");
    expect(getVisibleUsageIds()).toEqual(["bodyId"]);

    // Appending an instance label after the initial multi-keyframe query narrows the shown usages
    act(() => {
      setInputValue(searchInput!, "fadeIn, slideUp Body");
    });
    expect(getVisibleUsageIds()).toEqual(["bodyId"]);

    // Clearing search shows all usages again
    act(() => {
      setInputValue(searchInput!, "");
    });
    expect(new Set(getVisibleUsageIds())).toEqual(
      new Set(["bodyId", "parentId", "childId"])
    );

    // Clicking Go back resets command search and returns to the main Command Panel
    const backButton = document.querySelector<HTMLButtonElement>(
      'button[aria-label="Go back"]'
    );
    expect(backButton).not.toBeNull();
    act(() => {
      backButton!.click();
    });
    expect($commandSearch.get()).toBe("");
    expect(
      document.querySelector<HTMLInputElement>(
        'input[placeholder="Type a command or search..."]'
      )
    ).not.toBeNull();
    act(() => closeCommandPanel());
    expect($commandSearch.get()).toBe("");

    // Re-open confirmation and confirm Reset
    act(() => {
      keyframesLabel!.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          altKey: true,
        })
      );
    });
    const resetButton = await vi.waitFor(() => {
      const button = Array.from(
        document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')
      ).find((candidate) => candidate.textContent?.trim() === "Reset");
      expect(button).toBeDefined();
      return button!;
    });
    act(() => resetButton.click());
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes fadeIn",
        })
      )
    ).toBe(false);
    expect($styles.get().get(getStyleDeclKey(childAnimation))?.value).toEqual(
      childAnimation.value
    );
    expect($styles.get().get(getStyleDeclKey(bodyAnimation))?.value).toEqual(
      bodyAnimation.value
    );
  });

  test("closes removal confirmation when selecting a Global Root usage from Find usages while Global Root is already selected", async () => {
    setupProject();
    const rootAnimation: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "fadeIn" },
    };
    $styles.set(
      new Map($styles.get()).set(getStyleDeclKey(rootAnimation), rootAnimation)
    );
    selectInstance([ROOT_INSTANCE_ID]);

    const container = renderSection(
      <>
        <KeyframesSection />
        <CommandPanel />
      </>
    );
    const keyframesLabel = Array.from(
      container.querySelectorAll<HTMLElement>('[role="button"]')
    ).find((element) => element.textContent === "Keyframes");
    expect(keyframesLabel).toBeDefined();
    act(() => {
      keyframesLabel!.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          altKey: true,
        })
      );
    });

    await vi.waitFor(() => {
      expect(document.body.textContent).toContain("Reset keyframes?");
    });

    const findUsagesButton = Array.from(
      document.querySelectorAll<HTMLButtonElement>("button")
    ).find((button) => button.textContent === "Find usages");
    expect(findUsagesButton).toBeDefined();
    await act(async () => {
      findUsagesButton!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    // Dialog closes immediately while Command Panel usage list remains open
    expect(document.body.textContent).not.toContain("Reset keyframes?");
    expect(
      document.querySelector('input[placeholder="Search instances..."]')
    ).not.toBeNull();

    const rootItem = Array.from(
      document.querySelectorAll<HTMLElement>("[cmdk-item]")
    ).find((item) => item.getAttribute("data-value") === ROOT_INSTANCE_ID);
    expect(rootItem).toBeDefined();

    await act(async () => {
      rootItem!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    await vi.waitFor(() => {
      expect(
        document.querySelector('input[placeholder="Search instances..."]')
      ).toBeNull();
      expect(document.body.textContent).not.toContain("Reset keyframes?");
    });
    expect($selectedInstance.get()?.id).toBe(ROOT_INSTANCE_ID);
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes fadeIn",
        })
      )
    ).toBe(true);
  });

  test("autocompletes global animation names in Advanced styles", async () => {
    setupProject();
    selectInstance(["childId", "parentId", "bodyId"]);

    const doc = "animation-name: fa";
    const state = EditorState.create({
      doc,
      extensions: [cssBlockLanguage],
    });
    const context = new CompletionContext(state, doc.length, true);
    const result = await blockCompletionSource(
      [],
      new Map(),
      $availableKeyframeNames.get()
    )(context);
    const labels = result?.options.map((option) => option.label) ?? [];
    expect(labels).toContain("fadeIn");
    expect(labels).not.toContain("hiddenGlobal");
  });

  test("disables real CssValueInput transform controls when shared Keyframes is rendered readonly", async () => {
    setupProject();
    selectInstance(["childId", "parentId", "bodyId"]);
    const value: KeyframesValue["value"] = [
      {
        offset: 0,
        styles: { opacity: { type: "unit", unit: "number", value: 0 } },
      },
      {
        offset: 1,
        styles: { opacity: { type: "unit", unit: "number", value: 1 } },
      },
    ];

    const container = renderSection(
      <ReadonlyProvider value={true}>
        <Keyframes
          value={value}
          disabled={true}
          getCssVars={() => new Map()}
          getAvailableVariables={() => []}
          getAvailableUnitVariables={() => []}
          onChange={() => {}}
        />
      </ReadonlyProvider>
    );

    const stopItem = container.querySelector<HTMLButtonElement>(
      'button[aria-haspopup="dialog"]'
    );
    expect(stopItem).not.toBeNull();
    act(() => {
      stopItem!.click();
    });

    await vi.waitFor(() => {
      const inputs = Array.from(
        document.querySelectorAll<HTMLInputElement>(
          "[data-floating-panel] input"
        )
      );
      expect(inputs.length).toBeGreaterThan(0);
      for (const input of inputs) {
        expect(input.disabled).toBe(true);
      }
    });
  });

  test("does not materialize unset playback longhands on toggle/delete and aligns playback layers on add/delete", () => {
    setupProject();
    selectInstance(["childId", "parentId", "bodyId"]);

    const container = renderSection(<AnimationsSection />);
    const addButton = getSectionAddButton(container);

    // Add first animation
    act(() => {
      addButton.click();
    });
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationDuration",
        })
      )
    ).toBe(false);

    // Toggle visibility on first animation -> still does not materialize animationDuration
    const firstRow = getListItemButton(container, "0")!;
    const [toggleBtn] = getListItemActionButtons(firstRow);
    act(() => {
      toggleBtn.click();
    });
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationDuration",
        })
      )
    ).toBe(false);

    // Set duration on entry 0, then add entry 1 -> entry 1 gets initial 0s instead of inheriting entry 0's duration
    act(() => {
      $styles.set(
        new Map($styles.get()).set(
          getStyleDeclKey({
            styleSourceId: "child-local",
            breakpointId: "base",
            property: "animationDuration",
          }),
          {
            styleSourceId: "child-local",
            breakpointId: "base",
            property: "animationDuration",
            value: { type: "unit", unit: "ms", value: 400 },
          }
        )
      );
    });
    act(() => {
      addButton.click();
    });
    const durationDecl = $styles.get().get(
      getStyleDeclKey({
        styleSourceId: "child-local",
        breakpointId: "base",
        property: "animationDuration",
      })
    );
    expect(durationDecl?.value.type).toBe("layers");
    if (durationDecl?.value.type === "layers") {
      expect(durationDecl.value.value).toHaveLength(2);
      expect(durationDecl.value.value[0]).toMatchObject({
        type: "unit",
        unit: "ms",
        value: 400,
      });
      expect(durationDecl.value.value[1]).toMatchObject({
        type: "unit",
        unit: "s",
        value: 0,
      });
    }

    // Delete entry 0 -> remaining entry keeps its own 0s duration
    const updatedFirstRow = getListItemButton(container, "0")!;
    const deleteBtn = getListItemActionButtons(updatedFirstRow)[1];
    act(() => {
      deleteBtn.click();
    });
    const afterDelete = $styles.get().get(
      getStyleDeclKey({
        styleSourceId: "child-local",
        breakpointId: "base",
        property: "animationDuration",
      })
    );
    expect(afterDelete?.value).toEqual({
      type: "layers",
      value: [{ type: "unit", unit: "s", value: 0 }],
    });
  });

  test("resetting Name preserves playback properties on single and multi-animation entries", async () => {
    setupProject();
    selectInstance(["childId", "parentId", "bodyId"]);
    const nextStyles = new Map($styles.get());
    nextStyles.set(
      getStyleDeclKey({
        styleSourceId: "child-local",
        breakpointId: "base",
        property: "animationName",
      }),
      {
        styleSourceId: "child-local",
        breakpointId: "base",
        property: "animationName",
        value: {
          type: "layers",
          value: [
            { type: "unparsed", value: "fadeIn" },
            { type: "unparsed", value: "slideUp" },
          ],
        },
      }
    );
    nextStyles.set(
      getStyleDeclKey({
        styleSourceId: "child-local",
        breakpointId: "base",
        property: "animationDuration",
      }),
      {
        styleSourceId: "child-local",
        breakpointId: "base",
        property: "animationDuration",
        value: {
          type: "layers",
          value: [
            { type: "unit", unit: "ms", value: 300 },
            { type: "unit", unit: "ms", value: 600 },
          ],
        },
      }
    );
    $styles.set(nextStyles);

    const container = renderSection(<AnimationsSection />);
    const secondRow = getListItemButton(container, "1")!;
    act(() => {
      secondRow.click();
    });

    const panel = await vi.waitFor(() => {
      const floating = document.querySelector<HTMLElement>(
        "[data-floating-panel]"
      );
      expect(floating).not.toBeNull();
      return floating!;
    });
    const nameLabelButton = Array.from(
      panel.querySelectorAll<HTMLButtonElement>("button")
    ).find((button) => button.textContent === "Keyframes");
    expect(nameLabelButton).toBeDefined();

    // Alt+click resets animation-name for entry 1 only
    act(() => {
      nameLabelButton!.dispatchEvent(
        new MouseEvent("click", { bubbles: true, altKey: true })
      );
    });

    const updatedNames = $styles.get().get(
      getStyleDeclKey({
        styleSourceId: "child-local",
        breakpointId: "base",
        property: "animationName",
      })
    );
    expect(updatedNames?.value).toEqual({
      type: "layers",
      value: [
        { type: "unparsed", value: "fadeIn" },
        { type: "keyword", value: "none" },
      ],
    });
    // Playback durations untouched
    const updatedDurations = $styles.get().get(
      getStyleDeclKey({
        styleSourceId: "child-local",
        breakpointId: "base",
        property: "animationDuration",
      })
    );
    expect(updatedDurations?.value).toEqual({
      type: "layers",
      value: [
        { type: "unit", unit: "ms", value: 300 },
        { type: "unit", unit: "ms", value: 600 },
      ],
    });

    // Alt+click Duration label resets only entry 1's duration while preserving entry 0
    const durationLabelButton = Array.from(
      panel.querySelectorAll<HTMLButtonElement>("button")
    ).find((button) => button.textContent === "Duration");
    expect(durationLabelButton).toBeDefined();
    act(() => {
      durationLabelButton!.dispatchEvent(
        new MouseEvent("click", { bubbles: true, altKey: true })
      );
    });
    expect(
      $styles.get().get(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationDuration",
        })
      )?.value
    ).toEqual({
      type: "layers",
      value: [
        { type: "unit", unit: "ms", value: 300 },
        { type: "unit", unit: "s", value: 0 },
      ],
    });
  });

  test("jumpToGlobalRootKeyframes prefers the current breakpoint definition over map insertion order", () => {
    setupProject();
    // fadeIn is defined on both base (inserted first) and mobile (inserted second).
    // Jumping from mobile should stay on mobile rather than jumping to base.
    $selectedBreakpointId.set("mobile");
    selectInstance(["childId", "parentId", "bodyId"]);
    jumpToGlobalRootKeyframes("fadeIn");
    expect($selectedInstance.get()?.id).toBe(ROOT_INSTANCE_ID);
    expect($selectedBreakpointId.get()).toBe("mobile");

    // Jumping from base should stay on base even if mobile was inserted first.
    const reversed = new Map<string, StyleDecl>();
    const mobileDecl = $styles
      .get()
      .get("root-local:mobile:@keyframes fadeIn:")!;
    const baseDecl = $styles.get().get("root-local:base:@keyframes fadeIn:")!;
    reversed.set(getStyleDeclKey(mobileDecl), mobileDecl);
    reversed.set(getStyleDeclKey(baseDecl), baseDecl);
    $styles.set(reversed);
    $selectedBreakpointId.set("base");
    selectInstance(["childId", "parentId", "bodyId"]);
    jumpToGlobalRootKeyframes("fadeIn");
    expect($selectedInstance.get()?.id).toBe(ROOT_INSTANCE_ID);
    expect($selectedBreakpointId.get()).toBe("base");
  });

  test("Global Root Keyframes section rejects invalid syntax and duplicate names while allowing ordinary custom names", async () => {
    setupProject();
    selectInstance([ROOT_INSTANCE_ID]);
    const container = renderSection(<KeyframesSection />);

    const fadeInRow = getListItemButton(container, "fadeIn");
    expect(fadeInRow).not.toBeNull();
    act(() => {
      fadeInRow!.click();
    });

    const nameInput = await vi.waitFor(() => {
      const input = document.querySelector<HTMLInputElement>(
        "[data-floating-panel] input"
      );
      expect(input).not.toBeNull();
      return input!;
    });

    // Duplicate name rejected
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "slideUp");
      nameInput.blur();
    });
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes fadeIn",
        })
      )
    ).toBe(true);

    // Invalid CSS keyword rejected
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "none");
      nameInput.blur();
    });
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes fadeIn",
        })
      )
    ).toBe(true);

    // Ordinary custom name (even hash-looking) accepted
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "hero-fade-a1b2c3d4");
      nameInput.blur();
    });
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes hero-fade-a1b2c3d4",
        })
      )
    ).toBe(true);
  });

  test("renaming a global keyframe ignores deleted-breakpoint declarations and $availableKeyframeNames excludes deleted-breakpoint-only keyframes", async () => {
    setupProject();
    const existingFadeIn = $styles.get().get(
      getStyleDeclKey({
        styleSourceId: "root-local",
        breakpointId: "base",
        property: "@keyframes fadeIn",
      })
    )!;
    const styles = new Map($styles.get());
    const staleRootKf: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "deleted-bp",
      property: "@keyframes fadeIn",
      value: existingFadeIn.value,
    };
    const staleOnlyKf: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "deleted-bp",
      property: "@keyframes orphanOnly",
      value: existingFadeIn.value,
    };
    const staleRef: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "deleted-bp",
      property: "animationName",
      value: { type: "unparsed", value: "fadeIn" },
    };
    styles.set(getStyleDeclKey(staleRootKf), staleRootKf);
    styles.set(getStyleDeclKey(staleOnlyKf), staleOnlyKf);
    styles.set(getStyleDeclKey(staleRef), staleRef);
    $styles.set(styles);

    expect($availableKeyframeNames.get()).not.toContain("orphanOnly");

    selectInstance([ROOT_INSTANCE_ID]);
    const container = renderSection(<KeyframesSection />);

    const fadeInRow = getListItemButton(container, "fadeIn");
    expect(fadeInRow).not.toBeNull();
    act(() => {
      fadeInRow!.click();
    });
    const nameInput = await vi.waitFor(() => {
      const input = document.querySelector<HTMLInputElement>(
        "[data-floating-panel] input"
      );
      expect(input).not.toBeNull();
      return input!;
    });
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "heroFadeIn");
      nameInput.blur();
    });
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes heroFadeIn",
        })
      )
    ).toBe(true);
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes fadeIn",
        })
      )
    ).toBe(false);
  });

  test("closing a Keyframe panel with an uncommitted rename commits without re-opening the panel", async () => {
    setupProject();
    selectInstance([ROOT_INSTANCE_ID]);
    const container = renderSection(<KeyframesSection />);

    const fadeInRow = getListItemButton(container, "fadeIn");
    expect(fadeInRow).not.toBeNull();
    act(() => {
      fadeInRow!.click();
    });

    const nameInput = await vi.waitFor(() => {
      const input = document.querySelector<HTMLInputElement>(
        "[data-floating-panel] input"
      );
      expect(input).not.toBeNull();
      return input!;
    });

    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "closedRename");
    });

    // Click the FloatingPanel close button so the panel closes and unmounts KeyframeNameInput before blur
    const closeButton = document.querySelector<HTMLButtonElement>(
      '[data-floating-panel] button[aria-label="Close"]'
    );
    expect(closeButton).not.toBeNull();
    act(() => {
      closeButton!.click();
    });

    await vi.waitFor(() => {
      expect(
        $styles.get().has(
          getStyleDeclKey({
            styleSourceId: "root-local",
            breakpointId: "base",
            property: "@keyframes closedRename",
          })
        )
      ).toBe(true);
    });

    // Panel must stay closed instead of popping back open via stale closure
    expect(document.querySelector("[data-floating-panel]")).toBeNull();
  });

  test("Keyframes section PropertyInfo tooltip formats @keyframes rules cleanly, shows visible empty rules, and omits hidden entries", async () => {
    setupProject();
    const existingFadeIn = $styles.get().get(
      getStyleDeclKey({
        styleSourceId: "root-local",
        breakpointId: "base",
        property: "@keyframes fadeIn",
      })
    )!;
    const styles = new Map($styles.get());
    const emptyVisibleKf: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes emptyAnim",
      value: {
        type: "keyframes",
        value: [],
      },
    };
    const hiddenKf: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes hiddenFade",
      value: {
        ...(existingFadeIn.value as KeyframesValue),
        hidden: true,
      },
    };
    styles.set(getStyleDeclKey(emptyVisibleKf), emptyVisibleKf);
    styles.set(getStyleDeclKey(hiddenKf), hiddenKf);
    $styles.set(styles);

    selectInstance([ROOT_INSTANCE_ID]);
    const container = renderSection(<KeyframesSection />);

    const labelButton = Array.from(
      container.querySelectorAll<HTMLButtonElement>("button")
    ).find((button) => button.textContent?.trim() === "Keyframes");
    expect(labelButton).toBeDefined();
    act(() => {
      labelButton!.click();
    });

    await vi.waitFor(() => {
      const tooltipText = document.body.textContent ?? "";
      expect(tooltipText).toContain("@keyframes fadeIn {");
      expect(tooltipText).toContain("@keyframes emptyAnim {}");
      expect(tooltipText).not.toContain("@keyframes fadeIn:");
      expect(tooltipText).not.toContain("@keyframes hiddenFade");
    });
  });

  test("Keyframes section ignores deleted-breakpoint references on delete and reset", async () => {
    setupProject();
    const styles = new Map($styles.get());
    const staleSlideUpRef: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "deleted-bp",
      property: "animationName",
      value: { type: "unparsed", value: "slideUp" },
    };
    const staleFadeInRef: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "deleted-bp",
      property: "animationName",
      value: { type: "unparsed", value: "fadeIn" },
    };
    const liveFadeInRef: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "fadeIn" },
    };
    styles.set(getStyleDeclKey(staleSlideUpRef), staleSlideUpRef);
    styles.set(getStyleDeclKey(staleFadeInRef), staleFadeInRef);
    styles.set(getStyleDeclKey(liveFadeInRef), liveFadeInRef);
    $styles.set(styles);

    selectInstance([ROOT_INSTANCE_ID]);
    const container = renderSection(<KeyframesSection />);

    // Deleting slideUp (only referenced on a deleted breakpoint) deletes directly without confirmation
    const slideUpRow = getListItemButton(container, "slideUp");
    expect(slideUpRow).not.toBeNull();
    const [, slideUpDeleteButton] = getListItemActionButtons(slideUpRow!);
    act(() => {
      slideUpDeleteButton.click();
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes slideUp",
        })
      )
    ).toBe(false);

    // Resetting counts only the live reference on fadeIn (1, not 2)
    const labelButton = Array.from(
      container.querySelectorAll<HTMLButtonElement>("button")
    ).find((button) => button.textContent?.trim() === "Keyframes");
    expect(labelButton).toBeDefined();
    act(() => {
      labelButton!.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          altKey: true,
        })
      );
    });
    await vi.waitFor(() => {
      expect(document.body.textContent).toContain("Reset keyframes?");
      expect(document.body.textContent).toContain(
        "fadeIn is referenced by 1 animation style."
      );
    });
  });

  test("Keyframes section exposes click-to-reset affordance in PropertyInfo tooltip when declarations are resettable", async () => {
    setupProject();
    selectInstance([ROOT_INSTANCE_ID]);
    const container = renderSection(<KeyframesSection />);

    const getKeyframesLabelButton = () =>
      Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
        (button) => button.textContent?.trim() === "Keyframes"
      );

    const getVisibleTooltipResetButtons = () =>
      Array.from(
        document.querySelectorAll<HTMLButtonElement>(
          "[data-radix-popper-content-wrapper] button"
        )
      ).filter(
        (button) =>
          button.closest('[role="tooltip"]') === null &&
          button.textContent?.includes("Reset value")
      );

    // On base breakpoint with local root declarations, clicking Keyframes exposes one enabled Reset value button
    const labelButton = getKeyframesLabelButton();
    expect(labelButton).toBeDefined();
    act(() => {
      labelButton!.click();
    });

    const resetButton = await vi.waitFor(() => {
      const buttons = getVisibleTooltipResetButtons();
      expect(buttons).toHaveLength(1);
      expect(buttons[0].disabled).toBe(false);
      return buttons[0];
    });

    // Clicking the tooltip Reset value button resets local base keyframes
    act(() => {
      resetButton.click();
    });
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes fadeIn",
        })
      )
    ).toBe(false);
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes slideUp",
        })
      )
    ).toBe(false);

    // When declarations are not resettable on the selected source (e.g. token on Global Root), no Reset value button is shown
    setupProject();
    selectInstance([ROOT_INSTANCE_ID]);
    act(() => {
      $selectedStyleSources.set(new Map([[ROOT_INSTANCE_ID, "root-token"]]));
    });
    const tokenContainer = renderSection(<KeyframesSection />);
    const tokenLabelButton = Array.from(
      tokenContainer.querySelectorAll<HTMLButtonElement>("button")
    ).find((button) => button.textContent?.trim() === "Keyframes");
    expect(tokenLabelButton).toBeDefined();
    act(() => {
      tokenLabelButton!.click();
    });
    await vi.waitFor(() => {
      expect(document.body.textContent).toContain("@keyframes fadeIn {");
    });
    expect(getVisibleTooltipResetButtons()).toHaveLength(0);

    // When readonly, the tooltip Reset value button is disabled and does not reset
    setupProject();
    selectInstance([ROOT_INSTANCE_ID]);
    const readonlyContainer = renderSection(
      <ReadonlyProvider value={true}>
        <KeyframesSection />
      </ReadonlyProvider>
    );
    const readonlyLabelButton = Array.from(
      readonlyContainer.querySelectorAll<HTMLButtonElement>("button")
    ).find((button) => button.textContent?.trim() === "Keyframes");
    expect(readonlyLabelButton).toBeDefined();
    act(() => {
      readonlyLabelButton!.click();
    });
    await vi.waitFor(() => {
      const buttons = getVisibleTooltipResetButtons();
      expect(buttons).toHaveLength(1);
      expect(buttons[0].disabled).toBe(true);
    });
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes fadeIn",
        })
      )
    ).toBe(true);
  });

  test("Global Root Keyframes section confirms deletion of referenced keyframes and toggles visibility", async () => {
    setupProject();
    const styles = new Map($styles.get());
    const childAnimName: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "fadeIn" },
    };
    const bodyOtherAnimName: StyleDecl = {
      styleSourceId: "body-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "slideUp" },
    };
    styles.set(getStyleDeclKey(childAnimName), childAnimName);
    styles.set(getStyleDeclKey(bodyOtherAnimName), bodyOtherAnimName);
    $styles.set(styles);

    selectInstance([ROOT_INSTANCE_ID]);
    const container = renderSection(
      <>
        <KeyframesSection />
        <CommandPanel />
      </>
    );

    const fadeInRow = getListItemButton(container, "fadeIn");
    expect(fadeInRow).not.toBeNull();
    const [eyeButton, deleteButton] = getListItemActionButtons(fadeInRow!);

    // Toggle visibility on and back off
    act(() => {
      eyeButton.click();
    });
    const hiddenDecl = $styles.get().get(
      getStyleDeclKey({
        styleSourceId: "root-local",
        breakpointId: "base",
        property: "@keyframes fadeIn",
      })
    );
    expect(
      hiddenDecl?.value.type === "keyframes" ? hiddenDecl.value.hidden : false
    ).toBe(true);

    act(() => {
      eyeButton.click();
    });
    const unhiddenDecl = $styles.get().get(
      getStyleDeclKey({
        styleSourceId: "root-local",
        breakpointId: "base",
        property: "@keyframes fadeIn",
      })
    );
    expect(
      unhiddenDecl?.value.type === "keyframes"
        ? unhiddenDecl.value.hidden
        : true
    ).toBe(false);

    // Clicking delete opens single-keyframe confirmation with Find usages in the footer and no Cancel button
    act(() => {
      deleteButton.click();
    });
    const dialog = await vi.waitFor(() => {
      const element = document.querySelector<HTMLElement>('[role="dialog"]');
      expect(element).not.toBeNull();
      return element!;
    });
    const dialogBody = dialog.children[1] as HTMLElement;
    const dialogFooter = dialog.lastElementChild as HTMLElement;
    expect(dialogBody.querySelectorAll("button")).toHaveLength(0);
    expect(
      Array.from(
        dialogFooter.querySelectorAll<HTMLButtonElement>("button")
      ).map((button) => button.textContent?.trim())
    ).toEqual(["Delete", "Find usages"]);

    // Find usages in single-keyframe delete immediately closes the dialog and opens only that keyframe's usages (childId, not bodyId)
    const findUsagesButton = Array.from(
      dialogFooter.querySelectorAll<HTMLButtonElement>("button")
    ).find((candidate) => candidate.textContent?.trim() === "Find usages")!;
    await act(async () => {
      findUsagesButton.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(document.body.textContent).not.toContain("Delete confirmation");
    const singleUsageSearchInput = document.querySelector<HTMLInputElement>(
      'input[placeholder="Search instances..."]'
    );
    expect(singleUsageSearchInput).not.toBeNull();
    expect($commandSearch.get()).toBe("fadeIn");
    expect(singleUsageSearchInput!.value).toBe("fadeIn");
    const usageIds = Array.from(
      document.querySelectorAll<HTMLElement>("[cmdk-item]")
    ).map((item) => item.getAttribute("data-value"));
    expect(usageIds).toEqual(["childId"]);

    // Selecting an instance from the usage list navigates to it and closes the Command Panel
    const childUsageItem = document.querySelector<HTMLElement>(
      '[cmdk-item][data-value="childId"]'
    );
    expect(childUsageItem).not.toBeNull();
    await act(async () => {
      childUsageItem!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    await vi.waitFor(() => {
      expect(
        document.querySelector('input[placeholder="Search instances..."]')
      ).toBeNull();
    });
    expect($commandSearch.get()).toBe("");
    expect($selectedInstance.get()?.id).toBe("childId");

    // Return to Global Root and verify Escape dismisses the single-keyframe delete dialog without deleting fadeIn
    act(() => {
      selectInstance([ROOT_INSTANCE_ID]);
    });
    const reopenDeleteButton = getListItemActionButtons(
      getListItemButton(container, "fadeIn")!
    )[1];
    act(() => {
      reopenDeleteButton.click();
    });
    await vi.waitFor(() => {
      expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    });
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      );
    });
    await vi.waitFor(() => {
      expect(document.querySelector('[role="dialog"]')).toBeNull();
    });
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes fadeIn",
        })
      )
    ).toBe(true);

    // Re-opening and confirming deletes the keyframe
    act(() => {
      reopenDeleteButton.click();
    });
    const confirmDeleteButton = await vi.waitFor(() => {
      const button = Array.from(
        document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')
      ).find((candidate) => candidate.textContent?.trim() === "Delete");
      expect(button).toBeDefined();
      return button!;
    });
    act(() => {
      confirmDeleteButton.click();
    });
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes fadeIn",
        })
      )
    ).toBe(false);
  });

  test("getReorderedOpenIndex tracks the open animation entry across drags", () => {
    expect(getReorderedOpenIndex(undefined, 0, 2)).toBeUndefined();
    expect(getReorderedOpenIndex(1, 1, 2)).toBe(2);
    expect(getReorderedOpenIndex(1, 0, 2)).toBe(0);
    expect(getReorderedOpenIndex(1, 2, 0)).toBe(2);
    expect(getReorderedOpenIndex(0, 1, 2)).toBe(0);
  });

  test("hidden playback layers display stored values, ignore Backspace reset, and preserve hidden flags on write", async () => {
    setupProject();
    selectInstance(["childId", "parentId", "bodyId"]);
    const nextStyles = new Map($styles.get());
    nextStyles.set(
      getStyleDeclKey({
        styleSourceId: "child-local",
        breakpointId: "base",
        property: "animationName",
      }),
      {
        styleSourceId: "child-local",
        breakpointId: "base",
        property: "animationName",
        value: {
          type: "layers",
          value: [
            { type: "unparsed", value: "fadeIn" },
            { type: "unparsed", value: "slideUp" },
          ],
        },
      }
    );
    nextStyles.set(
      getStyleDeclKey({
        styleSourceId: "child-local",
        breakpointId: "base",
        property: "animationDuration",
      }),
      {
        styleSourceId: "child-local",
        breakpointId: "base",
        property: "animationDuration",
        value: {
          type: "layers",
          value: [
            { type: "unit", unit: "ms", value: 400 },
            { type: "unit", unit: "ms", value: 600 },
          ],
        },
      }
    );
    nextStyles.set(
      getStyleDeclKey({
        styleSourceId: "child-local",
        breakpointId: "base",
        property: "animationTimingFunction",
      }),
      {
        styleSourceId: "child-local",
        breakpointId: "base",
        property: "animationTimingFunction",
        value: {
          type: "layers",
          value: [
            {
              type: "unparsed",
              value: "cubic-bezier(0.2, 0.8, 0.2, 1)",
            },
            { type: "keyword", value: "ease-out" },
          ],
        },
      }
    );
    nextStyles.set(
      getStyleDeclKey({
        styleSourceId: "child-local",
        breakpointId: "base",
        property: "animationDirection",
      }),
      {
        styleSourceId: "child-local",
        breakpointId: "base",
        property: "animationDirection",
        value: {
          type: "layers",
          value: [
            { type: "keyword", value: "alternate" },
            { type: "keyword", value: "normal" },
          ],
        },
      }
    );
    nextStyles.set(
      getStyleDeclKey({
        styleSourceId: "child-local",
        breakpointId: "base",
        property: "animationDelay",
      }),
      {
        styleSourceId: "child-local",
        breakpointId: "base",
        property: "animationDelay",
        value: {
          type: "layers",
          value: [
            { type: "var", value: "delay" },
            { type: "unit", unit: "s", value: 0 },
          ],
        },
      }
    );
    $styles.set(nextStyles);

    const container = renderSection(<AnimationsSection />);
    const firstRow = getListItemButton(container, "0")!;
    act(() => {
      firstRow.click();
    });

    const panel = await vi.waitFor(() => {
      const floating = document.querySelector<HTMLElement>(
        "[data-floating-panel]"
      );
      expect(floating).not.toBeNull();
      return floating!;
    });

    // Toggle entry 0 hidden while its floating panel is open
    const [toggleButton] = getListItemActionButtons(firstRow);
    act(() => {
      toggleButton.click();
    });

    const durationInput = panel.querySelector<HTMLInputElement>(
      'input[name="animation-duration"]'
    )!;
    const easingInput = panel.querySelector<HTMLInputElement>(
      'input[name="animation-timing-function"]'
    )!;
    const directionInput = panel.querySelector<HTMLInputElement>(
      'input[name="animation-direction"]'
    )!;
    const delayInput = panel.querySelector<HTMLInputElement>(
      'input[name="animation-delay"]'
    )!;

    expect(durationInput.value).toBe("400");
    expect(easingInput.value).toBe("cubic-bezier(0.2, 0.8, 0.2, 1)");
    expect(directionInput.value).toBe("alternate");
    expect(delayInput.value).toBe("--delay");

    act(() => {
      delayInput.focus();
    });
    expect(delayInput.value).toBe("var(--delay)");

    // Pressing Backspace on a focused hidden keyword input must not reset the stored value
    act(() => {
      directionInput.focus();
      directionInput.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Backspace", bubbles: true })
      );
    });
    expect(
      $styles.get().get(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationDirection",
        })
      )?.value
    ).toEqual({
      type: "layers",
      value: [
        { type: "keyword", value: "alternate", hidden: true },
        { type: "keyword", value: "normal" },
      ],
    });

    // Editing a hidden playback layer updates its value while preserving hidden: true
    act(() => {
      directionInput.focus();
      setInputValue(directionInput, "reverse");
      directionInput.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });
    expect(
      $styles.get().get(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationDirection",
        })
      )?.value
    ).toEqual({
      type: "layers",
      value: [
        { type: "keyword", value: "reverse", hidden: true },
        { type: "keyword", value: "normal" },
      ],
    });
  });

  test("uncommitted animation-name draft does not commit across instance, breakpoint, or token switches before blur", async () => {
    setupProject();
    $styleSources.set(
      new Map($styleSources.get()).set("shared-token", {
        type: "token",
        id: "shared-token",
        name: "SharedToken",
      })
    );
    $styleSourceSelections.set(
      new Map($styleSourceSelections.get()).set("childId", {
        instanceId: "childId",
        values: ["shared-token", "child-local"],
      })
    );
    const fadeInLayers: StyleDecl["value"] = {
      type: "layers",
      value: [{ type: "unparsed", value: "fadeIn" }],
    };
    $styles.set(
      new Map($styles.get())
        .set(
          getStyleDeclKey({
            styleSourceId: "child-local",
            breakpointId: "base",
            property: "animationName",
          }),
          {
            styleSourceId: "child-local",
            breakpointId: "base",
            property: "animationName",
            value: fadeInLayers,
          }
        )
        .set(
          getStyleDeclKey({
            styleSourceId: "parent-local",
            breakpointId: "base",
            property: "animationName",
          }),
          {
            styleSourceId: "parent-local",
            breakpointId: "base",
            property: "animationName",
            value: fadeInLayers,
          }
        )
    );

    selectInstance(["childId", "parentId", "bodyId"]);
    const container = renderSection(<AnimationsSection />);

    // 1. Instance switch before blur
    act(() => {
      getListItemButton(container, "0")!.click();
    });
    const firstInput = await vi.waitFor(() => {
      const input = document.querySelector<HTMLInputElement>(
        '[data-floating-panel] input[name="animation-name"]'
      );
      expect(input).not.toBeNull();
      return input!;
    });
    act(() => {
      firstInput.focus();
      setInputValue(firstInput, "slideUp");
    });
    act(() => {
      selectInstance(["parentId", "bodyId"]);
    });
    expect(
      $styles.get().get(
        getStyleDeclKey({
          styleSourceId: "parent-local",
          breakpointId: "base",
          property: "animationName",
        })
      )?.value
    ).toEqual(fadeInLayers);
    expect(
      $styles.get().get(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationName",
        })
      )?.value
    ).toEqual(fadeInLayers);

    // 2. Breakpoint switch before blur
    act(() => {
      selectInstance(["childId", "parentId", "bodyId"]);
    });
    act(() => {
      getListItemButton(container, "0")!.click();
    });
    const breakpointInput = await vi.waitFor(() => {
      const input = document.querySelector<HTMLInputElement>(
        '[data-floating-panel] input[name="animation-name"]'
      );
      expect(input).not.toBeNull();
      return input!;
    });
    act(() => {
      breakpointInput.focus();
      setInputValue(breakpointInput, "slideUp");
    });
    act(() => {
      $selectedBreakpointId.set("mobile");
    });
    act(() => {
      breakpointInput.blur();
    });
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "mobile",
          property: "animationName",
        })
      )
    ).toBe(false);
    expect(breakpointInput.value).toBe("fadeIn");

    // Subsequent edit on the new breakpoint commits normally
    act(() => {
      breakpointInput.focus();
      setInputValue(breakpointInput, "slideUp");
      breakpointInput.blur();
    });
    expect(
      $styles.get().get(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "mobile",
          property: "animationName",
        })
      )?.value
    ).toEqual({
      type: "layers",
      value: [{ type: "unparsed", value: "slideUp" }],
    });

    // 3. Token switch before blur
    act(() => {
      $selectedBreakpointId.set("base");
    });
    act(() => {
      breakpointInput.focus();
      setInputValue(breakpointInput, "slideUp");
    });
    act(() => {
      $selectedStyleSources.set(new Map([["childId", "shared-token"]]));
    });
    act(() => {
      breakpointInput.blur();
    });
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "shared-token",
          breakpointId: "base",
          property: "animationName",
        })
      )
    ).toBe(false);
    expect(
      $styles.get().get(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationName",
        })
      )?.value
    ).toEqual(fadeInLayers);

    // 4. Closing panel without blur on the same target still commits
    act(() => {
      $selectedStyleSources.set(new Map([["childId", "child-local"]]));
    });
    act(() => {
      breakpointInput.focus();
      setInputValue(breakpointInput, "slideUp");
    });
    const closeButton = document.querySelector<HTMLButtonElement>(
      '[data-floating-panel] button[aria-label="Close"]'
    );
    expect(closeButton).not.toBeNull();
    act(() => {
      closeButton!.click();
    });
    await vi.waitFor(() => {
      expect(
        $styles.get().get(
          getStyleDeclKey({
            styleSourceId: "child-local",
            breakpointId: "base",
            property: "animationName",
          })
        )?.value
      ).toEqual({
        type: "layers",
        value: [{ type: "unparsed", value: "slideUp" }],
      });
    });
  });

  test("quoted animation-name values match Global Root keyframes by CSS semantics while preserving ambiguous/invalid quoted strings", async () => {
    setupProject();
    selectInstance(["childId", "parentId", "bodyId"]);
    $styles.set(
      new Map($styles.get()).set(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationName",
        }),
        {
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationName",
          value: {
            type: "layers",
            value: [
              { type: "unparsed", value: '"fadeIn"' },
              { type: "unparsed", value: "'slideUp'" },
              { type: "unparsed", value: "\\66 adeIn" },
              { type: "unparsed", value: '"none"' },
              { type: "unparsed", value: '""' },
              { type: "unparsed", value: '"initial"' },
              { type: "unparsed", value: '"default"' },
              { type: "unparsed", value: '"fade in"' },
            ],
          },
        }
      )
    );

    const container = renderSection(<AnimationsSection />);

    // List labels display resolved valid keyframe names and preserve quotes for empty/keyword/non-identifier values
    expect(getListItemButton(container, "0")?.textContent).toContain("fadeIn:");
    expect(getListItemButton(container, "1")?.textContent).toContain(
      "slideUp:"
    );
    expect(getListItemButton(container, "2")?.textContent).toContain("fadeIn:");
    expect(getListItemButton(container, "3")?.textContent).toContain('"none":');
    expect(getListItemButton(container, "4")?.textContent).toContain('"":');
    expect(getListItemButton(container, "5")?.textContent).toContain(
      '"initial":'
    );
    expect(getListItemButton(container, "6")?.textContent).toContain(
      '"default":'
    );
    expect(getListItemButton(container, "7")?.textContent).toContain(
      '"fade in":'
    );

    const openEntryPanel = async (entryId: string) => {
      act(() => {
        getListItemButton(container, entryId)!.click();
      });
      return vi.waitFor(() => {
        const panel = document.querySelector<HTMLElement>(
          "[data-floating-panel]"
        );
        expect(panel).not.toBeNull();
        return panel!;
      });
    };

    const closePanel = async (panel: HTMLElement) => {
      act(() => {
        panel
          .querySelector<HTMLButtonElement>('button[aria-label="Close"]')!
          .click();
      });
      await vi.waitFor(() => {
        expect(document.querySelector("[data-floating-panel]")).toBeNull();
      });
    };

    // Entry 0: double-quoted "fadeIn" matches Global Root fadeIn
    const firstPanel = await openEntryPanel("0");
    const nameInput = openAnimationNameDropdown(firstPanel);
    expect(nameInput.value).toBe("fadeIn");
    expect(firstPanel.textContent).not.toContain("Defined on Global Root");
    const firstSelectedOption = await vi.waitFor(() => {
      const selected = document.querySelector<HTMLElement>(
        '[role="option"][aria-current="true"]'
      );
      expect(selected).not.toBeNull();
      return selected!;
    });
    expect(firstSelectedOption.textContent).toBe("fadeIn");
    expect(getDropdownDescription()?.textContent).toContain(
      "Defined on Global Root"
    );

    // Typing a quoted name in the input resolves and selects the matching Global Root keyframe
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, '"slideUp"');
      nameInput.blur();
    });
    expect(
      $styles.get().get(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationName",
        })
      )?.value
    ).toEqual({
      type: "layers",
      value: [
        { type: "unparsed", value: "slideUp" },
        { type: "unparsed", value: "'slideUp'" },
        { type: "unparsed", value: "\\66 adeIn" },
        { type: "unparsed", value: '"none"' },
        { type: "unparsed", value: '""' },
        { type: "unparsed", value: '"initial"' },
        { type: "unparsed", value: '"default"' },
        { type: "unparsed", value: '"fade in"' },
      ],
    });
    await closePanel(firstPanel);

    // Entry 1: single-quoted 'slideUp' matches Global Root slideUp
    const secondPanel = await openEntryPanel("1");
    expect(openAnimationNameDropdown(secondPanel).value).toBe("slideUp");
    expect(secondPanel.textContent).not.toContain("Defined on Global Root");
    await vi.waitFor(() => {
      expect(
        document.querySelector<HTMLElement>(
          '[role="option"][aria-current="true"]'
        )?.textContent
      ).toBe("slideUp");
    });
    await closePanel(secondPanel);

    // Entry 2: CSS-escaped \66 adeIn matches Global Root fadeIn
    const escapedPanel = await openEntryPanel("2");
    expect(openAnimationNameDropdown(escapedPanel).value).toBe("fadeIn");
    expect(escapedPanel.textContent).not.toContain("Defined on Global Root");
    await vi.waitFor(() => {
      expect(
        document.querySelector<HTMLElement>(
          '[role="option"][aria-current="true"]'
        )?.textContent
      ).toBe("fadeIn");
    });
    await closePanel(escapedPanel);

    // Entries 3-7: quoted "none", empty "", quoted "initial"/"default", and invalid identifier "fade in"
    // do not match Global Root keyframes and preserve their raw quoted CSS form.
    for (const [entryId, expectedRaw] of [
      ["3", '"none"'],
      ["4", '""'],
      ["5", '"initial"'],
      ["6", '"default"'],
      ["7", '"fade in"'],
    ] as const) {
      const panel = await openEntryPanel(entryId);
      expect(openAnimationNameDropdown(panel).value).toBe(expectedRaw);
      expect(panel.textContent).not.toContain("Defined on Global Root");
      await vi.waitFor(() => {
        expect(
          document.querySelectorAll('[role="option"]').length
        ).toBeGreaterThan(0);
      });
      expect(
        document.querySelector('[role="option"][aria-current="true"]')
      ).toBeNull();
      await closePanel(panel);
    }
  });

  test("renameGlobalKeyframeAcrossProject guards missing style sources and returns false when mutation aborts", () => {
    setupProject();

    // 1. Orphan style referencing fadeIn whose styleSourceId is missing from $styleSources
    const orphanDecl: StyleDecl = {
      styleSourceId: "missing-source",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "fadeIn" },
    };
    const validRef: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "fadeIn" },
    };
    $styleSourceSelections.set(
      new Map($styleSourceSelections.get()).set("parentId", {
        instanceId: "parentId",
        values: ["parent-local", "missing-source"],
      })
    );
    $styles.set(
      new Map($styles.get())
        .set(getStyleDeclKey(orphanDecl), orphanDecl)
        .set(getStyleDeclKey(validRef), validRef)
    );

    expect(renameGlobalKeyframeAcrossProject("fadeIn", "fadeInSafe")).toBe(
      true
    );
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes fadeInSafe",
        })
      )
    ).toBe(true);
    expect($styles.get().get(getStyleDeclKey(validRef))?.value).toEqual({
      type: "unparsed",
      value: "fadeInSafe",
    });

    // 2. Mutation abort (e.g. template page selected without template edit permission) returns false
    const previousAuthPermit = $authPermit.get();
    const pages = $pages.get()!;
    pages.pageTemplates = new Map([
      [
        "template-page",
        {
          id: "template-page",
          name: "Template",
          title: `"Template"`,
          meta: {},
          rootInstanceId: "bodyId",
        },
      ],
    ]);
    $pages.set({ ...pages });
    $authPermit.set("edit");
    $selectedPageId.set("template-page");
    expect($canOpenPageTemplates.get()).toBe(false);
    try {
      expect(
        renameGlobalKeyframeAcrossProject("fadeInSafe", "fadeInAborted")
      ).toBe(false);
      expect(
        $styles.get().has(
          getStyleDeclKey({
            styleSourceId: "root-local",
            breakpointId: "base",
            property: "@keyframes fadeInSafe",
          })
        )
      ).toBe(true);
      expect(
        $styles.get().has(
          getStyleDeclKey({
            styleSourceId: "root-local",
            breakpointId: "base",
            property: "@keyframes fadeInAborted",
          })
        )
      ).toBe(false);
    } finally {
      $authPermit.set(previousAuthPermit);
    }
  });

  test("renaming a keyframe on blur keeps its floating panel mounted and does not swallow clicks", async () => {
    setupProject();
    selectInstance([ROOT_INSTANCE_ID]);
    const container = renderSection(<KeyframesSection />);

    // Open fadeIn (currently sorted before slideUp)
    const fadeInRow = Array.from(
      container.querySelectorAll<HTMLElement>("[data-id]")
    ).find((el) => el.getAttribute("data-id") === "fadeIn")!;
    act(() => {
      fadeInRow.click();
    });

    const panelBefore = await vi.waitFor(() => {
      const panel = document.querySelector<HTMLElement>(
        "[data-floating-panel]"
      );
      expect(panel).not.toBeNull();
      return panel!;
    });

    const nameInput = panelBefore.querySelector<HTMLInputElement>("input")!;
    const closeButtonBefore = panelBefore.querySelector<HTMLButtonElement>(
      'button[aria-label="Close"]'
    )!;
    expect(nameInput.value).toBe("fadeIn");
    expect(closeButtonBefore).not.toBeNull();

    // Rename fadeIn -> zoomIn (changes alphabetical sort position past slideUp)
    // and simulate clicking Close (mousedown -> blur -> mouseup -> click)
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "zoomIn");
    });
    act(() => {
      closeButtonBefore.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true })
      );
      nameInput.blur();
    });

    // Panel and button DOM nodes must remain mounted (not remounted by key change)
    const panelAfterBlur = document.querySelector<HTMLElement>(
      "[data-floating-panel]"
    );
    expect(panelAfterBlur).toBe(panelBefore);
    expect(panelAfterBlur?.contains(closeButtonBefore)).toBe(true);
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes zoomIn",
        })
      )
    ).toBe(true);

    // Completing the click on the same button closes the panel without being swallowed
    act(() => {
      closeButtonBefore.dispatchEvent(
        new MouseEvent("mouseup", { bubbles: true })
      );
      closeButtonBefore.click();
    });
    await vi.waitFor(() => {
      expect(document.querySelector("[data-floating-panel]")).toBeNull();
    });
  });

  test("playback settings stay visible and editable without animation-name, after resetting Name, and across toggle/add/delete", async () => {
    setupProject();
    // Playback-only declaration with no animation-name set
    $styles.set(
      new Map($styles.get()).set(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationDuration",
        }),
        {
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationDuration",
          value: { type: "unit", unit: "ms", value: 500 },
        }
      )
    );
    selectInstance(["childId", "parentId", "bodyId"]);

    const container = renderSection(<AnimationsSection />);
    const row = getListItemButton(container, "0");
    expect(row).not.toBeNull();
    expect(row!.textContent).toBe("none: 500ms ease 0s");

    // Open popover and edit delay without selecting animation-name
    act(() => {
      row!.click();
    });
    const panel = await vi.waitFor(() => {
      const floating = document.querySelector<HTMLElement>(
        "[data-floating-panel]"
      );
      expect(floating).not.toBeNull();
      return floating!;
    });
    const delayInput = panel.querySelector<HTMLInputElement>(
      'input[name="animation-delay"]'
    )!;
    act(() => {
      delayInput.focus();
      setInputValue(delayInput, "150ms");
      delayInput.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });
    expect(row!.textContent).toBe("none: 500ms ease 150ms");
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationName",
        })
      )
    ).toBe(false);

    // Optionally selecting a keyframe sets animation-name while preserving playback settings
    const nameInput = openAnimationNameDropdown(panel);
    const fadeInOption = await vi.waitFor(() => {
      const option = Array.from(
        document.querySelectorAll<HTMLElement>('[role="option"]')
      ).find((item) => item.textContent === "fadeIn");
      expect(option).toBeDefined();
      return option!;
    });
    act(() => {
      fadeInOption.click();
    });
    expect(row!.textContent).toBe("fadeIn: 500ms ease 150ms");

    // Resetting Keyframes on this single entry deletes animation-name while keeping the row and panel open
    const nameLabelButton = Array.from(
      panel.querySelectorAll<HTMLButtonElement>("button")
    ).find((button) => button.textContent === "Keyframes")!;
    act(() => {
      nameLabelButton.dispatchEvent(
        new MouseEvent("click", { bubbles: true, altKey: true })
      );
    });
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationName",
        })
      )
    ).toBe(false);
    expect(nameInput.value).toBe("none");
    expect(document.querySelector("[data-floating-panel]")).not.toBeNull();
    expect(row!.textContent).toBe("none: 500ms ease 150ms");

    // Playback settings remain editable after Name reset
    const durationInput = panel.querySelector<HTMLInputElement>(
      'input[name="animation-duration"]'
    )!;
    act(() => {
      durationInput.focus();
      setInputValue(durationInput, "800ms");
      durationInput.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });
    expect(row!.textContent).toBe("none: 800ms ease 150ms");

    // Toggling visibility, adding a second entry, and deleting work without materializing animation-name
    const [toggleButton] = getListItemActionButtons(row!);
    act(() => {
      toggleButton.click();
    });
    expect(toggleButton.getAttribute("aria-pressed")).toBe("true");
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationName",
        })
      )
    ).toBe(false);

    const addButton = getSectionAddButton(container);
    act(() => {
      addButton.click();
    });
    expect(getListItemButton(container, "1")?.textContent).toBe(
      "none: 0s ease 0s"
    );
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationName",
        })
      )
    ).toBe(false);

    const [, deleteFirstButton] = getListItemActionButtons(
      getListItemButton(container, "0")!
    );
    act(() => {
      deleteFirstButton.click();
    });
    expect(getListItemButton(container, "0")?.textContent).toBe(
      "none: 0s ease 0s"
    );
    expect(getListItemButton(container, "1")).toBeNull();
  });

  test("Find usages search query includes only keyframe names that have shown instance usages", async () => {
    setupProject();
    // unattached-token references slideUp with no attached instance; child-local references fadeIn
    $styleSources.set(
      new Map($styleSources.get()).set("unattached-token", {
        type: "token",
        id: "unattached-token",
        name: "UnattachedToken",
      })
    );
    const childFadeIn: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "fadeIn" },
    };
    const tokenSlideUp: StyleDecl = {
      styleSourceId: "unattached-token",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "slideUp" },
    };
    $styles.set(
      new Map($styles.get())
        .set(getStyleDeclKey(childFadeIn), childFadeIn)
        .set(getStyleDeclKey(tokenSlideUp), tokenSlideUp)
    );
    selectInstance([ROOT_INSTANCE_ID]);

    const container = renderSection(
      <>
        <KeyframesSection />
        <CommandPanel />
      </>
    );
    const keyframesLabel = Array.from(
      container.querySelectorAll<HTMLElement>('[role="button"]')
    ).find((element) => element.textContent === "Keyframes")!;
    act(() => {
      keyframesLabel.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          altKey: true,
        })
      );
    });

    const findUsagesButton = await vi.waitFor(() => {
      const button = Array.from(
        document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')
      ).find((candidate) => candidate.textContent?.trim() === "Find usages");
      expect(button).toBeDefined();
      return button!;
    });
    await act(async () => {
      findUsagesButton.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    const searchInput = document.querySelector<HTMLInputElement>(
      'input[placeholder="Search instances..."]'
    );
    expect(searchInput).not.toBeNull();
    expect($commandSearch.get()).toBe("fadeIn");
    expect(searchInput!.value).toBe("fadeIn");
    expect(
      Array.from(document.querySelectorAll<HTMLElement>("[cmdk-item]")).map(
        (item) => item.getAttribute("data-value")
      )
    ).toEqual(["childId"]);
  });

  test("clearing animation-name on mobile writes a local none override over cascaded base name and PropertyLabel reset returns to cascade", async () => {
    setupProject();
    const baseNameKey = getStyleDeclKey({
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationName",
    });
    const baseDurationKey = getStyleDeclKey({
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationDuration",
    });
    const mobileNameKey = getStyleDeclKey({
      styleSourceId: "child-local",
      breakpointId: "mobile",
      property: "animationName",
    });
    $styles.set(
      new Map($styles.get())
        .set(baseNameKey, {
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationName",
          value: {
            type: "layers",
            value: [{ type: "unparsed", value: "fadeIn" }],
          },
        })
        .set(baseDurationKey, {
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationDuration",
          value: { type: "unit", unit: "ms", value: 500 },
        })
    );
    $selectedBreakpointId.set("mobile");
    selectInstance(["childId", "parentId", "bodyId"]);

    const container = renderSection(<AnimationsSection />);
    const row = getListItemButton(container, "0");
    expect(row?.textContent).toBe("fadeIn: 500ms ease 0s");

    act(() => {
      row!.click();
    });

    const panel = await vi.waitFor(() => {
      const floating = document.querySelector<HTMLElement>(
        "[data-floating-panel]"
      );
      expect(floating).not.toBeNull();
      return floating!;
    });
    const nameInput = panel.querySelector<HTMLInputElement>(
      'input[name="animation-name"]'
    )!;
    const nameLabelButton = Array.from(
      panel.querySelectorAll<HTMLButtonElement>("button")
    ).find((button) => button.textContent === "Keyframes")!;
    expect(nameInput.value).toBe("fadeIn");

    // 1. Cascaded base -> mobile (no local mobile declaration yet):
    // clearing Name writes a local "none" override on mobile instead of deleting
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "");
      nameInput.blur();
    });
    expect($styles.get().get(mobileNameKey)?.value).toEqual({
      type: "layers",
      value: [{ type: "keyword", value: "none" }],
    });
    expect(row!.textContent).toBe("none: 500ms ease 0s");
    expect(nameInput.value).toBe("none");

    // PropertyLabel reset deletes the mobile override and returns to base's fadeIn
    act(() => {
      nameLabelButton.dispatchEvent(
        new MouseEvent("click", { bubbles: true, altKey: true })
      );
    });
    expect($styles.get().has(mobileNameKey)).toBe(false);
    expect(row!.textContent).toBe("fadeIn: 500ms ease 0s");
    expect(nameInput.value).toBe("fadeIn");

    // 2. Local mobile override over base's fadeIn:
    // set mobile to slideUp, then clear via typing "none" -> writes local "none" instead of reverting to base
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "slideUp");
      nameInput.blur();
    });
    expect($styles.get().get(mobileNameKey)?.value).toEqual({
      type: "layers",
      value: [{ type: "unparsed", value: "slideUp" }],
    });
    expect(row!.textContent).toBe("slideUp: 500ms ease 0s");
    expect(nameInput.value).toBe("slideUp");

    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "none");
      nameInput.blur();
    });
    expect($styles.get().get(mobileNameKey)?.value).toEqual({
      type: "layers",
      value: [{ type: "keyword", value: "none" }],
    });
    expect(row!.textContent).toBe("none: 500ms ease 0s");
    expect(nameInput.value).toBe("none");

    // PropertyLabel reset deletes the local "none" override and restores cascaded fadeIn
    act(() => {
      nameLabelButton.dispatchEvent(
        new MouseEvent("click", { bubbles: true, altKey: true })
      );
    });
    expect($styles.get().has(mobileNameKey)).toBe(false);
    expect(row!.textContent).toBe("fadeIn: 500ms ease 0s");
    expect(nameInput.value).toBe("fadeIn");
  });

  test("editing an unset playback property on a hidden playback-only animation preserves hidden state", async () => {
    setupProject();
    const delayKey = getStyleDeclKey({
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationDelay",
    });
    const durationKey = getStyleDeclKey({
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationDuration",
    });
    const nameKey = getStyleDeclKey({
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationName",
    });
    $styles.set(
      new Map($styles.get()).set(delayKey, {
        styleSourceId: "child-local",
        breakpointId: "base",
        property: "animationDelay",
        value: { type: "unit", unit: "ms", value: 200 },
      })
    );
    selectInstance(["childId", "parentId", "bodyId"]);

    const container = renderSection(<AnimationsSection />);
    const row = getListItemButton(container, "0");
    expect(row?.textContent).toBe("none: 0s ease 200ms");

    // Open the floating panel first, then hide the playback-only entry while the panel is open
    act(() => {
      row!.click();
    });
    const panel = await vi.waitFor(() => {
      const floating = document.querySelector<HTMLElement>(
        "[data-floating-panel]"
      );
      expect(floating).not.toBeNull();
      return floating!;
    });

    const [toggleButton] = getListItemActionButtons(row!);
    act(() => {
      toggleButton.click();
    });
    expect(toggleButton.getAttribute("aria-pressed")).toBe("true");
    expect(row!.disabled).toBe(true);
    expect($styles.get().get(delayKey)?.value).toEqual({
      type: "layers",
      value: [{ type: "unit", unit: "ms", value: 200, hidden: true }],
    });

    // Edit previously unset animation-duration on the hidden playback-only entry
    const durationInput = panel.querySelector<HTMLInputElement>(
      'input[name="animation-duration"]'
    )!;
    act(() => {
      durationInput.focus();
      setInputValue(durationInput, "500ms");
      durationInput.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });

    expect($styles.get().has(nameKey)).toBe(false);
    expect($styles.get().get(durationKey)?.value).toEqual({
      type: "layers",
      value: [{ type: "unit", unit: "ms", value: 500, hidden: true }],
    });
    expect(row!.textContent).toBe("none: 500ms ease 200ms");
    expect(toggleButton.getAttribute("aria-pressed")).toBe("true");
    expect(row!.disabled).toBe(true);

    // Toggling visibility again unhides both playback properties cleanly
    act(() => {
      toggleButton.click();
    });
    expect(toggleButton.getAttribute("aria-pressed")).toBe("false");
    expect($styles.get().get(durationKey)?.value).toEqual({
      type: "layers",
      value: [{ type: "unit", unit: "ms", value: 500 }],
    });
    expect($styles.get().get(delayKey)?.value).toEqual({
      type: "layers",
      value: [{ type: "unit", unit: "ms", value: 200 }],
    });
  });

  test("Global Root description link is keyboard reachable and dropdown dismisses cleanly when focus leaves", async () => {
    setupProject();
    $styles.set(
      new Map($styles.get()).set(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationDuration",
        }),
        {
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationDuration",
          value: { type: "unit", unit: "ms", value: 300 },
        }
      )
    );
    selectInstance(["childId", "parentId", "bodyId"]);

    const container = renderSection(<AnimationsSection />);
    act(() => {
      getListItemButton(container, "0")!.click();
    });
    const panel = await vi.waitFor(() => {
      const floating = document.querySelector<HTMLElement>(
        "[data-floating-panel]"
      );
      expect(floating).not.toBeNull();
      return floating!;
    });

    const nameInput = panel.querySelector<HTMLInputElement>(
      'input[name="animation-name"]'
    )!;
    const toggleButton =
      nameInput.parentElement?.querySelector<HTMLButtonElement>("button")!;
    const durationInput = panel.querySelector<HTMLInputElement>(
      'input[name="animation-duration"]'
    )!;

    // 0. Populated keyframes: opening via toggle button focuses input so immediate Tab reaches Global Root link
    act(() => {
      toggleButton.focus();
      toggleButton.click();
    });
    const toggleOpenedLink = await vi.waitFor(() => {
      const anchor =
        getDropdownDescription()?.querySelector<HTMLAnchorElement>("a");
      expect(anchor?.textContent).toBe("Global Root");
      return anchor!;
    });
    expect(document.activeElement).toBe(nameInput);
    await act(async () => {
      nameInput.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          bubbles: true,
          cancelable: true,
        })
      );
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(document.activeElement).toBe(toggleOpenedLink);
    expect(getDropdownDescription()).not.toBeNull();
    await act(async () => {
      toggleOpenedLink.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        })
      );
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(getDropdownDescription()).toBeNull();
    expect(document.activeElement).toBe(nameInput);

    // 1. Populated keyframes: open dropdown with ArrowDown, Tab to Global Root link
    act(() => {
      nameInput.focus();
      nameInput.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowDown",
          bubbles: true,
          cancelable: true,
        })
      );
    });
    const link = await vi.waitFor(() => {
      const description = getDropdownDescription();
      expect(description).not.toBeNull();
      const anchor = description!.querySelector<HTMLAnchorElement>("a");
      expect(anchor?.textContent).toBe("Global Root");
      return anchor!;
    });

    await act(async () => {
      nameInput.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          bubbles: true,
          cancelable: true,
        })
      );
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(document.activeElement).toBe(link);
    expect(getDropdownDescription()).not.toBeNull();
    expect(document.querySelector("[data-floating-panel]")).not.toBeNull();

    // Shift+Tab returns focus to input while keeping dropdown open
    await act(async () => {
      link.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        })
      );
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(document.activeElement).toBe(nameInput);
    expect(getDropdownDescription()).not.toBeNull();

    // Escape from the link dismisses dropdown, returns focus to input, and keeps FloatingPanel open
    act(() => {
      nameInput.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          bubbles: true,
          cancelable: true,
        })
      );
    });
    expect(document.activeElement).toBe(link);
    await act(async () => {
      link.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        })
      );
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(getDropdownDescription()).toBeNull();
    expect(document.activeElement).toBe(nameInput);
    expect(document.querySelector("[data-floating-panel]")).not.toBeNull();

    // Moving focus out of the link to another field dismisses the dropdown
    act(() => {
      nameInput.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowDown",
          bubbles: true,
          cancelable: true,
        })
      );
    });
    const reopenedLink = await vi.waitFor(() => {
      const anchor =
        getDropdownDescription()?.querySelector<HTMLAnchorElement>("a");
      expect(anchor).not.toBeNull();
      return anchor!;
    });
    act(() => {
      nameInput.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          bubbles: true,
          cancelable: true,
        })
      );
    });
    expect(document.activeElement).toBe(reopenedLink);
    act(() => {
      durationInput.focus();
    });
    await vi.waitFor(() => {
      expect(getDropdownDescription()).toBeNull();
    });

    // Forward Tab from the link dismisses the dropdown and moves focus out
    act(() => {
      nameInput.focus();
      nameInput.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowDown",
          bubbles: true,
          cancelable: true,
        })
      );
    });
    const tabOutLink = await vi.waitFor(() => {
      const anchor =
        getDropdownDescription()?.querySelector<HTMLAnchorElement>("a");
      expect(anchor).not.toBeNull();
      return anchor!;
    });
    act(() => {
      nameInput.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          bubbles: true,
          cancelable: true,
        })
      );
    });
    expect(document.activeElement).toBe(tabOutLink);
    act(() => {
      tabOutLink.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          bubbles: true,
          cancelable: true,
        })
      );
    });
    await vi.waitFor(() => {
      expect(getDropdownDescription()).toBeNull();
    });
    expect(document.activeElement).not.toBe(tabOutLink);

    // Pressing Enter on the focused Global Root link jumps to Global Root
    act(() => {
      nameInput.focus();
      nameInput.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowDown",
          bubbles: true,
          cancelable: true,
        })
      );
    });
    const enterLink = await vi.waitFor(() => {
      const anchor =
        getDropdownDescription()?.querySelector<HTMLAnchorElement>("a");
      expect(anchor).not.toBeNull();
      return anchor!;
    });
    act(() => {
      nameInput.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          bubbles: true,
          cancelable: true,
        })
      );
    });
    expect(document.activeElement).toBe(enterLink);
    act(() => {
      enterLink.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
          cancelable: true,
        })
      );
    });
    expect($selectedInstance.get()?.id).toBe(ROOT_INSTANCE_ID);
  });

  test("empty-state AnimationNameControl toggle button exposes button semantics and keyboard access to Global Root link", async () => {
    setupProject();
    $styles.set(new Map());
    selectInstance(["childId", "parentId", "bodyId"]);

    const container = renderSection(<AnimationsSection />);
    act(() => {
      getSectionAddButton(container).click();
    });
    act(() => {
      getListItemButton(container, "0")!.click();
    });
    const panel = await vi.waitFor(() => {
      const floating = document.querySelector<HTMLElement>(
        "[data-floating-panel]"
      );
      expect(floating).not.toBeNull();
      return floating!;
    });

    const nameInput = panel.querySelector<HTMLInputElement>(
      'input[name="animation-name"]'
    )!;
    const toggleButton =
      nameInput.parentElement?.querySelector<HTMLButtonElement>("button")!;
    const combobox = nameInput.closest<HTMLElement>('[role="combobox"]')!;

    expect(toggleButton).not.toBeNull();
    expect(toggleButton.getAttribute("type")).toBe("button");
    expect(toggleButton.getAttribute("aria-label")).toBe("Toggle menu");
    expect(toggleButton.getAttribute("aria-expanded")).toBe("false");
    expect(combobox.getAttribute("aria-expanded")).toBe("false");

    // Clicking toggle button opens empty-state dropdown, focuses input, and updates aria-expanded
    act(() => {
      toggleButton.click();
    });
    const link = await vi.waitFor(() => {
      const anchor =
        getDropdownDescription()?.querySelector<HTMLAnchorElement>("a");
      expect(anchor?.textContent).toBe("Global Root");
      return anchor!;
    });
    expect(toggleButton.getAttribute("aria-expanded")).toBe("true");
    expect(combobox.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(nameInput);

    // Tab moves focus to Global Root link in empty-state dropdown and keeps it open
    await act(async () => {
      nameInput.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          bubbles: true,
          cancelable: true,
        })
      );
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(document.activeElement).toBe(link);
    expect(getDropdownDescription()).not.toBeNull();

    // Clicking toggle button closes the menu and resets aria-expanded
    act(() => {
      toggleButton.click();
    });
    await vi.waitFor(() => {
      expect(getDropdownDescription()).toBeNull();
    });
    expect(toggleButton.getAttribute("aria-expanded")).toBe("false");
    expect(combobox.getAttribute("aria-expanded")).toBe("false");

    // ArrowDown -> Tab -> Enter activates the Global Root link in empty state
    act(() => {
      nameInput.focus();
      nameInput.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowDown",
          bubbles: true,
          cancelable: true,
        })
      );
    });
    const emptyLink = await vi.waitFor(() => {
      const anchor =
        getDropdownDescription()?.querySelector<HTMLAnchorElement>("a");
      expect(anchor).not.toBeNull();
      return anchor!;
    });
    act(() => {
      nameInput.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          bubbles: true,
          cancelable: true,
        })
      );
    });
    expect(document.activeElement).toBe(emptyLink);
    act(() => {
      emptyLink.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
          cancelable: true,
        })
      );
    });
    expect($selectedInstance.get()?.id).toBe(ROOT_INSTANCE_ID);
  });

  const seedGlobalKeyframes = (names: string[], breakpointId = "base") => {
    const styles = new Map<string, StyleDecl>();
    for (const name of names) {
      const decl: StyleDecl = {
        styleSourceId: "root-local",
        breakpointId,
        property: `@keyframes ${name}`,
        value: kfValue,
      };
      styles.set(getStyleDeclKey(decl), decl);
    }
    $styles.set(styles);
  };

  const getVisibleKeyframeIds = (container: HTMLElement) =>
    Array.from(
      container.querySelectorAll<HTMLButtonElement>("button[data-id]")
    ).map((button) => button.getAttribute("data-id"));

  const getShowMoreButton = (container: HTMLElement) =>
    Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
      (button) => button.textContent === "Show more"
    );

  test("Global Root Keyframes section renders all 20 keyframes without a Show more button", () => {
    setupProject();
    const names = Array.from(
      { length: 20 },
      (_, index) => `keyframe${String(index + 1).padStart(2, "0")}`
    );
    seedGlobalKeyframes(names);
    selectInstance([ROOT_INSTANCE_ID]);

    const container = renderSection(<KeyframesSection />);
    expect(getVisibleKeyframeIds(container)).toEqual(names);
    expect(getShowMoreButton(container)).toBeUndefined();
  });

  test("Global Root Keyframes section paginates 45 keyframes in batches of 20 with Show more at the bottom", () => {
    setupProject();
    const names = Array.from(
      { length: 45 },
      (_, index) => `keyframe${String(index + 1).padStart(2, "0")}`
    );
    seedGlobalKeyframes(names);
    selectInstance([ROOT_INSTANCE_ID]);

    const container = renderSection(<KeyframesSection />);
    const getVisibleRows = () =>
      Array.from(
        container.querySelectorAll<HTMLButtonElement>("button[data-id]")
      );

    // Initially 20 rows are shown and Show more appears after the last visible row
    const initialRows = getVisibleRows();
    expect(initialRows.map((row) => row.getAttribute("data-id"))).toEqual(
      names.slice(0, 20)
    );
    const firstShowMoreButton = getShowMoreButton(container);
    expect(firstShowMoreButton).toBeDefined();
    expect(
      initialRows.at(-1)!.compareDocumentPosition(firstShowMoreButton!) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    // First click reveals 20 additional items (40 total) and keeps Show more at the bottom
    act(() => {
      firstShowMoreButton!.click();
    });
    const secondPageRows = getVisibleRows();
    expect(secondPageRows.map((row) => row.getAttribute("data-id"))).toEqual(
      names.slice(0, 40)
    );
    const secondShowMoreButton = getShowMoreButton(container);
    expect(secondShowMoreButton).toBeDefined();
    expect(
      secondPageRows.at(-1)!.compareDocumentPosition(secondShowMoreButton!) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    // Second click reveals the remaining 5 items (45 total) and hides Show more
    act(() => {
      secondShowMoreButton!.click();
    });
    const finalRows = getVisibleRows();
    expect(finalRows.map((row) => row.getAttribute("data-id"))).toEqual(names);
    expect(getShowMoreButton(container)).toBeUndefined();
  });

  test("renaming an open keyframe past the visible slice reveals it, preserves FloatingPanel across blur-click, and never leaves openDefinitionName targeting an unrendered row", async () => {
    setupProject();
    const names = Array.from(
      { length: 30 },
      (_, index) => `keyframe${String(index + 1).padStart(2, "0")}`
    );
    seedGlobalKeyframes(names);
    selectInstance([ROOT_INSTANCE_ID]);

    const container = renderSection(<KeyframesSection />);
    expect(getVisibleKeyframeIds(container)).toEqual(names.slice(0, 20));

    // Open keyframe01
    act(() => {
      getListItemButton(container, "keyframe01")!.click();
    });
    const panelBefore = await vi.waitFor(() => {
      const panel = document.querySelector<HTMLElement>(
        "[data-floating-panel]"
      );
      expect(panel).not.toBeNull();
      return panel!;
    });

    const nameInput = panelBefore.querySelector<HTMLInputElement>("input")!;
    expect(nameInput.value).toBe("keyframe01");

    // Rename keyframe01 -> keyframe25z (sorts at index 24, beyond initial 20) via Enter
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "keyframe25z");
      nameInput.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });

    expect(document.querySelector("[data-floating-panel]")).toBe(panelBefore);
    expect(getListItemButton(container, "keyframe25z")).not.toBeNull();
    expect(getVisibleKeyframeIds(container)).toHaveLength(25);
    expect(getVisibleKeyframeIds(container).at(-1)).toBe("keyframe25z");
    expect(getShowMoreButton(container)).toBeDefined();

    // Rename keyframe25z -> zzzMoved (sorts at index 29, beyond current 25-item slice)
    // on blur while clicking Close (mousedown -> blur -> mouseup -> click)
    const closeButtonBefore = panelBefore.querySelector<HTMLButtonElement>(
      'button[aria-label="Close"]'
    )!;
    expect(closeButtonBefore).not.toBeNull();
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "zzzMoved");
    });
    act(() => {
      closeButtonBefore.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true })
      );
      nameInput.blur();
    });

    const panelAfterBlur = document.querySelector<HTMLElement>(
      "[data-floating-panel]"
    );
    expect(panelAfterBlur).toBe(panelBefore);
    expect(panelAfterBlur?.contains(closeButtonBefore)).toBe(true);
    expect(getListItemButton(container, "zzzMoved")).not.toBeNull();
    expect(getVisibleKeyframeIds(container)).toHaveLength(30);
    expect(getShowMoreButton(container)).toBeUndefined();

    // Completing the click on Close is not swallowed and closes the panel
    act(() => {
      closeButtonBefore.dispatchEvent(
        new MouseEvent("mouseup", { bubbles: true })
      );
      closeButtonBefore.click();
    });
    await vi.waitFor(() => {
      expect(document.querySelector("[data-floating-panel]")).toBeNull();
    });

    // Opening a row past the first 20 and resetting pagination clears openDefinitionName
    // instead of reopening a stale FloatingPanel when Show more is clicked later
    act(() => {
      getListItemButton(container, "keyframe25")!.click();
    });
    await vi.waitFor(() => {
      expect(document.querySelector("[data-floating-panel]")).not.toBeNull();
    });
    act(() => {
      $selectedBreakpointId.set("mobile");
    });
    await vi.waitFor(() => {
      expect(getVisibleKeyframeIds(container)).toHaveLength(20);
      expect(document.querySelector("[data-floating-panel]")).toBeNull();
    });
    act(() => {
      getShowMoreButton(container)!.click();
    });
    expect(getListItemButton(container, "keyframe25")).not.toBeNull();
    expect(document.querySelector("[data-floating-panel]")).toBeNull();
  });

  test("$keyframesFocusRequest targeting an item beyond the current slice reveals it and opens its FloatingPanel", async () => {
    setupProject();
    const names = Array.from(
      { length: 30 },
      (_, index) => `keyframe${String(index + 1).padStart(2, "0")}`
    );
    seedGlobalKeyframes(names);
    selectInstance([ROOT_INSTANCE_ID]);

    const container = renderSection(<KeyframesSection />);
    expect(getVisibleKeyframeIds(container)).toEqual(names.slice(0, 20));
    expect(getListItemButton(container, "keyframe25")).toBeNull();

    // Direct $keyframesFocusRequest while on Global Root reveals up to keyframe25 and opens its panel
    act(() => {
      $keyframesFocusRequest.set({ name: "keyframe25" });
    });
    const firstNameInput = await vi.waitFor(() => {
      const input = document.querySelector<HTMLInputElement>(
        "[data-floating-panel] input"
      );
      expect(input?.value).toBe("keyframe25");
      return input!;
    });
    expect(firstNameInput.value).toBe("keyframe25");
    expect(getVisibleKeyframeIds(container)).toEqual(names.slice(0, 25));
    expect(getListItemButton(container, "keyframe25")).not.toBeNull();
    expect(getShowMoreButton(container)).toBeDefined();

    // jumpToGlobalRootKeyframes across instance, style source, and breakpoint reset
    // still reveals keyframe28 and opens its panel
    act(() => {
      $selectedStyleSources.set(new Map([[ROOT_INSTANCE_ID, "root-token"]]));
      $selectedBreakpointId.set("mobile");
      selectInstance(["childId", "parentId", "bodyId"]);
    });
    act(() => {
      jumpToGlobalRootKeyframes("keyframe28");
    });
    const secondNameInput = await vi.waitFor(() => {
      const input = document.querySelector<HTMLInputElement>(
        "[data-floating-panel] input"
      );
      expect(input?.value).toBe("keyframe28");
      return input!;
    });
    expect(secondNameInput.value).toBe("keyframe28");
    expect(getVisibleKeyframeIds(container)).toEqual(names.slice(0, 28));
    expect(getListItemButton(container, "keyframe28")).not.toBeNull();
    expect(getShowMoreButton(container)).toBeDefined();
  });

  test("Keyframes pagination caps Show more at list length, clamps after shrink, and resets on project, instance, breakpoint, and style source changes", () => {
    setupProject();
    const makeNames = (count: number) =>
      Array.from(
        { length: count },
        (_, index) => `keyframe${String(index + 1).padStart(2, "0")}`
      );
    seedGlobalKeyframes(makeNames(25));
    selectInstance([ROOT_INSTANCE_ID]);

    const container = renderSection(<KeyframesSection />);
    expect(getVisibleKeyframeIds(container)).toHaveLength(20);

    // 1. Cap Show more at list length: 25-item list reaches 25, not 40
    act(() => {
      getShowMoreButton(container)!.click();
    });
    expect(getVisibleKeyframeIds(container)).toHaveLength(25);
    expect(getShowMoreButton(container)).toBeUndefined();

    // Adding 5 more items proves visibleCount stayed capped at 25 instead of overshooting to 40
    act(() => {
      seedGlobalKeyframes(makeNames(30));
    });
    expect(getVisibleKeyframeIds(container)).toHaveLength(25);
    expect(getShowMoreButton(container)).toBeDefined();

    // 2. Clamp count after list shrink
    act(() => {
      seedGlobalKeyframes(makeNames(45));
    });
    act(() => {
      getShowMoreButton(container)!.click();
    });
    expect(getVisibleKeyframeIds(container)).toHaveLength(45);
    // Shrink from 45 down to 25, then grow to 30 -> clamped at 25
    act(() => {
      seedGlobalKeyframes(makeNames(25));
    });
    expect(getVisibleKeyframeIds(container)).toHaveLength(25);
    expect(getShowMoreButton(container)).toBeUndefined();
    act(() => {
      seedGlobalKeyframes(makeNames(30));
    });
    expect(getVisibleKeyframeIds(container)).toHaveLength(25);
    expect(getShowMoreButton(container)).toBeDefined();

    // Shrink below default page size (10), then grow to 25 -> clamped at 20
    act(() => {
      seedGlobalKeyframes(makeNames(10));
    });
    expect(getVisibleKeyframeIds(container)).toHaveLength(10);
    expect(getShowMoreButton(container)).toBeUndefined();
    act(() => {
      seedGlobalKeyframes(makeNames(25));
    });
    expect(getVisibleKeyframeIds(container)).toHaveLength(20);
    expect(getShowMoreButton(container)).toBeDefined();

    // 3. Reset to 20 on project, selected instance, breakpoint, and selected style source changes
    act(() => {
      seedGlobalKeyframes(makeNames(30));
    });

    // Project change
    act(() => {
      getShowMoreButton(container)!.click();
    });
    expect(getVisibleKeyframeIds(container)).toHaveLength(30);
    act(() => {
      $project.set({ id: "otherProjectId" } as Project);
    });
    expect(getVisibleKeyframeIds(container)).toHaveLength(20);
    expect(getShowMoreButton(container)).toBeDefined();

    // Selected instance change hides KeyframesSection and resets pagination on return
    act(() => {
      getShowMoreButton(container)!.click();
    });
    expect(getVisibleKeyframeIds(container)).toHaveLength(30);
    act(() => {
      selectInstance(["childId", "parentId", "bodyId"]);
    });
    expect(getVisibleKeyframeIds(container)).toHaveLength(0);
    expect(getShowMoreButton(container)).toBeUndefined();
    act(() => {
      selectInstance([ROOT_INSTANCE_ID]);
    });
    expect(getVisibleKeyframeIds(container)).toHaveLength(20);
    expect(getShowMoreButton(container)).toBeDefined();

    // Breakpoint change
    act(() => {
      getShowMoreButton(container)!.click();
    });
    expect(getVisibleKeyframeIds(container)).toHaveLength(30);
    act(() => {
      $selectedBreakpointId.set("mobile");
    });
    expect(getVisibleKeyframeIds(container)).toHaveLength(20);
    expect(getShowMoreButton(container)).toBeDefined();

    // Selected style source change
    act(() => {
      getShowMoreButton(container)!.click();
    });
    expect(getVisibleKeyframeIds(container)).toHaveLength(30);
    act(() => {
      $selectedStyleSources.set(new Map([[ROOT_INSTANCE_ID, "root-token"]]));
    });
    expect(getVisibleKeyframeIds(container)).toHaveLength(20);
    expect(getShowMoreButton(container)).toBeDefined();
  });

  test("clicking + reveals the newly added keyframe even when its generated name sorts beyond the visible slice", () => {
    setupProject();
    const beforeNames = Array.from(
      { length: 22 },
      (_, index) => `aa${String(index + 1).padStart(2, "0")}`
    );
    const afterNames = ["zz01", "zz02", "zz03"];
    seedGlobalKeyframes([...beforeNames, ...afterNames]);
    selectInstance([ROOT_INSTANCE_ID]);

    const container = renderSection(<KeyframesSection />);
    expect(getVisibleKeyframeIds(container)).toEqual(beforeNames.slice(0, 20));
    expect(getShowMoreButton(container)).toBeDefined();

    // Clicking + creates "animation", which sorts after aa22 (index 22, beyond initial 20)
    const addButton = getSectionAddButton(container);
    act(() => {
      addButton.click();
    });
    expect(getListItemButton(container, "animation")).not.toBeNull();
    expect(getVisibleKeyframeIds(container)).toEqual([
      ...beforeNames,
      "animation",
    ]);
    expect(getShowMoreButton(container)).toBeDefined();

    // Clicking + again creates "animation-1", which sorts at index 23 (beyond current 23-item slice)
    act(() => {
      addButton.click();
    });
    expect(getListItemButton(container, "animation-1")).not.toBeNull();
    expect(getVisibleKeyframeIds(container)).toEqual([
      ...beforeNames,
      "animation",
      "animation-1",
    ]);
    expect(getShowMoreButton(container)).toBeDefined();
  });

  test("Global Root keyframe editor Find usages button opens global search with matching usages and keeps the editor panel open", async () => {
    setupProject();
    const childFadeIn: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "fadeIn" },
    };
    const bodySlideUp: StyleDecl = {
      styleSourceId: "body-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "slideUp" },
    };
    const rootUnusedAnim: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes unusedAnim",
      value: kfValue,
    };
    $styles.set(
      new Map($styles.get())
        .set(getStyleDeclKey(childFadeIn), childFadeIn)
        .set(getStyleDeclKey(bodySlideUp), bodySlideUp)
        .set(getStyleDeclKey(rootUnusedAnim), rootUnusedAnim)
    );
    selectInstance([ROOT_INSTANCE_ID]);

    const container = renderSection(
      <>
        <KeyframesSection />
        <CommandPanel />
      </>
    );

    act(() => {
      getListItemButton(container, "fadeIn")!.click();
    });
    const floatingPanel = await vi.waitFor(() => {
      const panel = document.querySelector<HTMLElement>(
        "[data-floating-panel]"
      );
      expect(panel).not.toBeNull();
      return panel!;
    });

    const closeButton = floatingPanel.querySelector<HTMLButtonElement>(
      'button[aria-label="Close"]'
    );
    const findUsagesButton = floatingPanel.querySelector<HTMLButtonElement>(
      'button[aria-label="Find usages"]'
    );
    expect(closeButton).not.toBeNull();
    expect(findUsagesButton).not.toBeNull();
    expect(findUsagesButton!.parentElement).toBe(closeButton!.parentElement);
    expect(findUsagesButton!.querySelector("svg")).not.toBeNull();

    await act(async () => {
      findUsagesButton!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    const searchInput = document.querySelector<HTMLInputElement>(
      'input[placeholder="Search instances..."]'
    );
    expect(searchInput).not.toBeNull();
    expect($commandSearch.get()).toBe("fadeIn");
    expect(searchInput!.value).toBe("fadeIn");
    expect(
      Array.from(document.querySelectorAll<HTMLElement>("[cmdk-item]")).map(
        (item) => item.getAttribute("data-value")
      )
    ).toEqual(["childId"]);

    // Keyframe editing FloatingPanel remains open while global search is open
    expect(document.querySelector("[data-floating-panel]")).toBe(floatingPanel);
    expect(floatingPanel.querySelector<HTMLInputElement>("input")?.value).toBe(
      "fadeIn"
    );

    // Interacting with and closing global search still leaves the editor panel open
    act(() => {
      setInputValue(searchInput!, "fadeIn div");
    });
    await act(async () => {
      closeCommandPanel({ restoreFocus: true });
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(document.querySelector("[data-floating-panel]")).toBe(floatingPanel);

    // Closing the editor panel normally still works after global search closes
    act(() => {
      closeButton!.click();
    });
    await vi.waitFor(() => {
      expect(document.querySelector("[data-floating-panel]")).toBeNull();
    });

    // Unused keyframes also populate the visible search query and keep the editor panel open
    act(() => {
      getListItemButton(container, "unusedAnim")!.click();
    });
    const unusedPanel = await vi.waitFor(() => {
      const panel = document.querySelector<HTMLElement>(
        "[data-floating-panel]"
      );
      expect(panel?.querySelector<HTMLInputElement>("input")?.value).toBe(
        "unusedAnim"
      );
      return panel!;
    });
    const unusedFindUsagesButton = unusedPanel.querySelector<HTMLButtonElement>(
      'button[aria-label="Find usages"]'
    );
    expect(unusedFindUsagesButton).not.toBeNull();
    await act(async () => {
      unusedFindUsagesButton!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    const unusedSearchInput = document.querySelector<HTMLInputElement>(
      'input[placeholder="Search instances..."]'
    );
    expect(unusedSearchInput).not.toBeNull();
    expect($commandSearch.get()).toBe("unusedAnim");
    expect(unusedSearchInput!.value).toBe("unusedAnim");
    expect(document.querySelectorAll("[cmdk-item]")).toHaveLength(0);
    expect(document.body.textContent).toContain("No instances found");
    expect(document.querySelector("[data-floating-panel]")).toBe(unusedPanel);
  });

  test("AnimationNameControl keeps Global Root link visible when filtering yields zero matching keyframes", async () => {
    setupProject();
    selectInstance(["childId", "parentId", "bodyId"]);
    $styles.set(
      new Map($styles.get()).set(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationName",
        }),
        {
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationName",
          value: { type: "unparsed", value: "fadeIn" },
        }
      )
    );

    const container = renderSection(<AnimationsSection />);
    act(() => {
      getListItemButton(container, "0")!.click();
    });
    const panel = await vi.waitFor(() => {
      const floating = document.querySelector<HTMLElement>(
        "[data-floating-panel]"
      );
      expect(floating).not.toBeNull();
      return floating!;
    });

    const nameInput = openAnimationNameDropdown(panel);
    const toggleButton =
      nameInput.parentElement?.querySelector<HTMLButtonElement>("button")!;
    await vi.waitFor(() => {
      expect(
        document.querySelectorAll('[role="option"]').length
      ).toBeGreaterThan(0);
    });

    // Filtering with a matching query and clicking the toggle button must close the dropdown
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "fade");
    });
    await vi.waitFor(() => {
      expect(
        document.querySelectorAll('[role="option"]').length
      ).toBeGreaterThan(0);
    });
    act(() => {
      toggleButton.click();
    });
    await vi.waitFor(() => {
      expect(getDropdownDescription()).toBeNull();
    });

    // Re-open and type a query that matches none of the existing Global Root keyframes
    openAnimationNameDropdown(panel);
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "nonExistentKeyframe");
    });

    await vi.waitFor(() => {
      expect(document.querySelectorAll('[role="option"]')).toHaveLength(0);
      const description = getDropdownDescription();
      expect(description).not.toBeNull();
      const link = description?.querySelector<HTMLAnchorElement>("a");
      expect(link?.textContent).toBe("Global Root");
    });

    const link =
      getDropdownDescription()!.querySelector<HTMLAnchorElement>("a")!;
    act(() => {
      link.click();
    });
    expect($selectedInstance.get()?.id).toBe(ROOT_INSTANCE_ID);
  });

  test("clearing animation-name on a single hidden entry with playback styles preserves hidden state", async () => {
    setupProject();
    $styles.set(
      new Map([
        [
          "child-local:base:animationName:",
          {
            styleSourceId: "child-local",
            breakpointId: "base",
            property: "animationName",
            value: {
              type: "layers",
              value: [{ type: "unparsed", value: "fadeIn" }],
            },
          },
        ],
        [
          "child-local:base:animationDuration:",
          {
            styleSourceId: "child-local",
            breakpointId: "base",
            property: "animationDuration",
            value: {
              type: "layers",
              value: [{ type: "unit", value: 500, unit: "ms" }],
            },
          },
        ],
      ])
    );
    selectInstance(["childId", "parentId", "bodyId"]);

    const container = renderSection(<AnimationsSection />);
    const row = getListItemButton(container, "0")!;
    act(() => {
      row.click();
    });
    const panel = await vi.waitFor(() => {
      const floating = document.querySelector<HTMLElement>(
        "[data-floating-panel]"
      );
      expect(floating).not.toBeNull();
      return floating!;
    });

    // Hide the entry via the eye toggle while the panel is open
    const [toggleButton] = getListItemActionButtons(row);
    act(() => {
      toggleButton.click();
    });
    expect(toggleButton.getAttribute("aria-pressed")).toBe("true");

    // Clear the Name field -> must NOT silently unhide the entry
    const nameInput = openAnimationNameDropdown(panel);
    act(() => {
      setInputValue(nameInput, "");
      nameInput.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });

    expect(toggleButton.getAttribute("aria-pressed")).toBe("true");
    const updatedName = $styles
      .get()
      .get("child-local:base:animationName:")?.value;
    expect(updatedName).toEqual({
      type: "layers",
      value: [{ type: "keyword", value: "none", hidden: true }],
    });
  });

  test("AnimationNameControl reopens via toggle button and ArrowDown after closing a zero-match filtered menu, exposes Name accessible label, and closes when disabled", async () => {
    setupProject();
    $styles.set(
      new Map([
        [
          "root-local:base:@keyframes fadeIn:",
          {
            styleSourceId: "root-local",
            breakpointId: "base",
            property: "@keyframes fadeIn",
            value: kfValue,
          },
        ],
        [
          "child-local:base:animationName:",
          {
            styleSourceId: "child-local",
            breakpointId: "base",
            property: "animationName",
            value: {
              type: "layers",
              value: [{ type: "unparsed", value: "fadeIn" }],
            },
          },
        ],
      ])
    );
    selectInstance(["childId", "parentId", "bodyId"]);

    const container = renderSection(<AnimationsSection />);
    act(() => {
      getListItemButton(container, "0")!.click();
    });
    const panel = await vi.waitFor(() => {
      const floating = document.querySelector<HTMLElement>(
        "[data-floating-panel]"
      );
      expect(floating).not.toBeNull();
      return floating!;
    });

    const nameInput = openAnimationNameDropdown(panel);
    expect(nameInput.getAttribute("aria-label")).toBe("Name");
    const toggleButton =
      nameInput.parentElement?.querySelector<HTMLButtonElement>("button")!;

    // Filter to zero matches -> empty menu is open
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "xyzNoMatch");
    });
    await vi.waitFor(() => {
      expect(document.querySelectorAll('[role="option"]')).toHaveLength(0);
      expect(getDropdownDescription()).not.toBeNull();
    });

    // Click toggle button to close zero-match menu
    act(() => {
      toggleButton.click();
    });
    await vi.waitFor(() => {
      expect(getDropdownDescription()).toBeNull();
    });

    // Click toggle button again -> must reopen zero-match menu on first click
    act(() => {
      toggleButton.click();
    });
    await vi.waitFor(() => {
      expect(getDropdownDescription()).not.toBeNull();
    });

    // Close again, then ArrowDown must reopen zero-match menu without unfiltered options
    act(() => {
      toggleButton.click();
    });
    await vi.waitFor(() => {
      expect(getDropdownDescription()).toBeNull();
    });
    act(() => {
      nameInput.focus();
      nameInput.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowDown",
          bubbles: true,
          cancelable: true,
        })
      );
    });
    await vi.waitFor(() => {
      expect(getDropdownDescription()).not.toBeNull();
      expect(document.querySelectorAll('[role="option"]')).toHaveLength(0);
    });

    // Close again, then ArrowUp must also reopen zero-match menu without unfiltered options
    act(() => {
      toggleButton.click();
    });
    await vi.waitFor(() => {
      expect(getDropdownDescription()).toBeNull();
    });
    act(() => {
      nameInput.focus();
      nameInput.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowUp",
          bubbles: true,
          cancelable: true,
        })
      );
    });
    await vi.waitFor(() => {
      expect(getDropdownDescription()).not.toBeNull();
      expect(document.querySelectorAll('[role="option"]')).toHaveLength(0);
    });

    // Now clear filter so options appear, then transition to disabled (readonly)
    act(() => {
      setInputValue(nameInput, "");
    });
    await vi.waitFor(() => {
      expect(
        document.querySelectorAll('[role="option"]').length
      ).toBeGreaterThan(0);
    });
    act(() => {
      root!.render(
        <TooltipProvider>
          <CollapsibleProvider initialOpen="*">
            <ReadonlyProvider value={true}>
              <AnimationsSection />
            </ReadonlyProvider>
          </CollapsibleProvider>
        </TooltipProvider>
      );
    });
    await vi.waitFor(() => {
      expect(document.querySelectorAll('[role="option"]')).toHaveLength(0);
      expect(getDropdownDescription()).toBeNull();
    });
  });

  test("KeyframesSection clears pendingRemoval dialog when breakpoint or style source changes", async () => {
    setupProject();
    $styles.set(
      new Map([
        [
          "root-local:base:@keyframes fadeIn:",
          {
            styleSourceId: "root-local",
            breakpointId: "base",
            property: "@keyframes fadeIn",
            value: kfValue,
          },
        ],
        [
          "child-local:base:animationName:",
          {
            styleSourceId: "child-local",
            breakpointId: "base",
            property: "animationName",
            value: {
              type: "layers",
              value: [{ type: "unparsed", value: "fadeIn" }],
            },
          },
        ],
      ])
    );
    selectInstance([ROOT_INSTANCE_ID]);

    const container = renderSection(<KeyframesSection />);
    const row = getListItemButton(container, "fadeIn")!;
    const [, deleteButton] = getListItemActionButtons(row);
    act(() => {
      deleteButton.click();
    });
    await vi.waitFor(() => {
      expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();
    });

    // Switching breakpoint while removal dialog is open must dismiss stale pendingRemoval
    act(() => {
      $selectedBreakpointId.set("mobile");
    });
    await vi.waitFor(() => {
      expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    });

    // Reopen on base and switch style source to root-token -> must also dismiss
    act(() => {
      $selectedBreakpointId.set("base");
    });
    const row2 = getListItemButton(container, "fadeIn")!;
    const [, deleteButton2] = getListItemActionButtons(row2);
    act(() => {
      deleteButton2.click();
    });
    await vi.waitFor(() => {
      expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();
    });
    act(() => {
      $selectedStyleSources.set(new Map([[ROOT_INSTANCE_ID, "root-token"]]));
    });
    await vi.waitFor(() => {
      expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    });
  });

  test("selecting a filtered keyframe in AnimationNameControl does not flash the empty-state dropdown", async () => {
    setupProject();
    selectInstance(["childId", "parentId", "bodyId"]);
    $styles.set(
      new Map($styles.get()).set(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationName",
        }),
        {
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationName",
          value: {
            type: "layers",
            value: [{ type: "keyword", value: "none" }],
          },
        }
      )
    );

    const container = renderSection(<AnimationsSection />);
    const row = getListItemButton(container, "0")!;
    act(() => {
      row.click();
    });
    const nameInput = await vi.waitFor(() => {
      const input = document.querySelector<HTMLInputElement>(
        'input[name="animation-name"]'
      );
      expect(input).not.toBeNull();
      return input!;
    });

    // Type a filter matching fadeIn, then select the matched option while observing DOM mutations
    await act(async () => {
      await userEvent.clear(nameInput);
      await userEvent.type(nameInput, "fade");
    });

    const option = await vi.waitFor(() => {
      const item = Array.from(
        document.body.querySelectorAll<HTMLElement>('[role="option"]')
      ).find((el) => el.textContent === "fadeIn");
      expect(item).toBeDefined();
      return item!;
    });

    let sawEmptyMenuDuringSelect = false;
    const observer = new MutationObserver(() => {
      const listbox = document.body.querySelector('[role="listbox"]');
      const hasOptions =
        document.body.querySelectorAll('[role="option"]').length > 0;
      if (
        listbox === null &&
        hasOptions === false &&
        document.body.textContent?.includes("Defined on Global Root.")
      ) {
        sawEmptyMenuDuringSelect = true;
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    try {
      await act(async () => {
        await userEvent.click(option);
      });
    } finally {
      observer.disconnect();
    }

    expect(sawEmptyMenuDuringSelect).toBe(false);
    expect(nameInput.value).toBe("fadeIn");
  });

  test("exposes accessible names on icon-only controls in Animations and Global Keyframes lists", () => {
    setupProject();
    selectInstance(["childId", "parentId", "bodyId"]);
    $styles.set(
      new Map($styles.get()).set(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationName",
        }),
        {
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationName",
          value: {
            type: "layers",
            value: [{ type: "unparsed", value: "fadeIn" }],
          },
        }
      )
    );

    const animationsContainer = renderSection(<AnimationsSection />);
    expect(
      animationsContainer.querySelector('button[aria-label="Add animation"]')
    ).not.toBeNull();
    const hideAnimationButton =
      animationsContainer.querySelector<HTMLButtonElement>(
        'button[aria-label="Hide animation"]'
      );
    expect(hideAnimationButton).not.toBeNull();
    expect(
      animationsContainer.querySelector('button[aria-label="Delete animation"]')
    ).not.toBeNull();

    act(() => {
      hideAnimationButton!.click();
    });
    const showAnimationButton =
      animationsContainer.querySelector<HTMLButtonElement>(
        'button[aria-label="Show animation"]'
      );
    expect(showAnimationButton).not.toBeNull();
    expect(showAnimationButton!.getAttribute("aria-pressed")).toBe("true");

    act(() => root?.unmount());
    root = undefined;
    document.body.innerHTML = "";

    selectInstance([ROOT_INSTANCE_ID]);
    const keyframesContainer = renderSection(<KeyframesSection />);
    expect(
      keyframesContainer.querySelector('button[aria-label="Add keyframe"]')
    ).not.toBeNull();
    const hideKeyframeButton =
      keyframesContainer.querySelector<HTMLButtonElement>(
        'button[aria-label="Hide keyframe"]'
      );
    expect(hideKeyframeButton).not.toBeNull();
    expect(
      keyframesContainer.querySelector('button[aria-label="Delete keyframe"]')
    ).not.toBeNull();

    act(() => {
      hideKeyframeButton!.click();
    });
    const showKeyframeButton =
      keyframesContainer.querySelector<HTMLButtonElement>(
        'button[aria-label="Show keyframe"]'
      );
    expect(showKeyframeButton).not.toBeNull();
    expect(showKeyframeButton!.getAttribute("aria-pressed")).toBe("true");
  });

  test("AnimationNameControl cancels drafts on Escape or item selection, resets across state switches and round-trip switches, and blocks synchronous target-switch blur", async () => {
    setupProject();
    const fadeInLayers: StyleDecl["value"] = {
      type: "layers",
      value: [{ type: "unparsed", value: "fadeIn" }],
    };
    $styles.set(
      new Map($styles.get()).set(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationName",
        }),
        {
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationName",
          value: fadeInLayers,
        }
      )
    );

    selectInstance(["childId", "parentId", "bodyId"]);
    const container = renderSection(<AnimationsSection />);

    act(() => {
      getListItemButton(container, "0")!.click();
    });
    const nameInput = await vi.waitFor(() => {
      const input = document.querySelector<HTMLInputElement>(
        '[data-floating-panel] input[name="animation-name"]'
      );
      expect(input).not.toBeNull();
      return input!;
    });

    // 1. Escape cancels a valid draft and subsequent blur/close does not commit it
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "slideUp");
      nameInput.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        })
      );
      nameInput.blur();
    });
    expect(nameInput.value).toBe("fadeIn");
    expect(
      $styles.get().get(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationName",
        })
      )?.value
    ).toEqual(fadeInLayers);

    // 2. State switch before blur resets the field and never writes into :hover
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "slideUp");
    });
    act(() => {
      $selectedStyleState.set(":hover");
    });
    expect(nameInput.value).toBe("fadeIn");
    act(() => {
      nameInput.blur();
    });
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          state: ":hover",
          property: "animationName",
        })
      )
    ).toBe(false);

    // 3. Round-trip target switch (base -> mobile -> base) does not resurrect discarded draft
    act(() => {
      $selectedStyleState.set(undefined);
    });
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "slideUp");
    });
    act(() => {
      $selectedBreakpointId.set("mobile");
    });
    expect(nameInput.value).toBe("fadeIn");
    act(() => {
      $selectedBreakpointId.set("base");
    });
    expect(nameInput.value).toBe("fadeIn");
    act(() => {
      nameInput.blur();
    });
    expect(
      $styles.get().get(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationName",
        })
      )?.value
    ).toEqual(fadeInLayers);

    // 4. Synchronous target switch + blur before React re-renders does not commit into new target
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "slideUp");
    });
    act(() => {
      $selectedBreakpointId.set("mobile");
      nameInput.blur();
    });
    expect(nameInput.value).toBe("fadeIn");
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "mobile",
          property: "animationName",
        })
      )
    ).toBe(false);

    // 5. Explicit selection from dropdown cancels a valid typed draft and does not overwrite on blur
    $styles.set(
      new Map($styles.get()).set(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes slide",
        }),
        {
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes slide",
          value: kfValue,
        }
      )
    );
    act(() => {
      $selectedBreakpointId.set("base");
    });
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "slide");
    });
    const slideUpOption = await vi.waitFor(() => {
      const option = Array.from(
        document.querySelectorAll<HTMLElement>('[role="option"]')
      ).find((el) => el.textContent === "slideUp");
      expect(option).toBeDefined();
      return option!;
    });
    act(() => {
      slideUpOption.click();
    });
    act(() => {
      nameInput.blur();
    });
    expect(nameInput.value).toBe("slideUp");
    expect(
      $styles.get().get(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationName",
        })
      )?.value
    ).toEqual({
      type: "layers",
      value: [{ type: "unparsed", value: "slideUp" }],
    });
  });

  test("KeyframeNameInput cancels on Escape and does not commit stale drafts across instance, breakpoint, style source, or state switches", async () => {
    setupProject();
    selectInstance([ROOT_INSTANCE_ID]);
    const container = renderSection(<KeyframesSection />);

    const openFadeInInput = async () => {
      const fadeInRow = getListItemButton(container, "fadeIn");
      expect(fadeInRow).not.toBeNull();
      act(() => {
        fadeInRow!.click();
      });
      return vi.waitFor(() => {
        const input = document.querySelector<HTMLInputElement>(
          "[data-floating-panel] input"
        );
        expect(input).not.toBeNull();
        return input!;
      });
    };

    const nameInput = await openFadeInInput();

    // 1. Escape cancels draft rename even when followed by blur and panel close
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "cancelledRename");
      nameInput.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        })
      );
      nameInput.blur();
    });
    expect(nameInput.value).toBe("fadeIn");
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes cancelledRename",
        })
      )
    ).toBe(false);

    // 2. Breakpoint switch resets input and does not commit on blur
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "breakpointSwitchDraft");
    });
    act(() => {
      $selectedBreakpointId.set("mobile");
    });
    expect(nameInput.value).toBe("fadeIn");
    act(() => {
      nameInput.blur();
    });
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes breakpointSwitchDraft",
        })
      )
    ).toBe(false);

    // 3. State switch resets input and does not commit on blur
    act(() => {
      $selectedBreakpointId.set("base");
    });
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "stateSwitchDraft");
    });
    act(() => {
      $selectedStyleState.set(":hover");
    });
    expect(nameInput.value).toBe("fadeIn");
    act(() => {
      nameInput.blur();
    });
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes stateSwitchDraft",
        })
      )
    ).toBe(false);

    // 4. Style source switch resets input and does not commit on blur or return
    act(() => {
      $selectedStyleState.set(undefined);
    });
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "tokenSwitchDraft");
    });
    act(() => {
      $selectedStyleSources.set(new Map([[ROOT_INSTANCE_ID, "root-token"]]));
    });
    expect(nameInput.value).toBe("fadeIn");
    act(() => {
      nameInput.blur();
    });
    act(() => {
      $selectedStyleSources.set(new Map([[ROOT_INSTANCE_ID, "root-local"]]));
    });
    expect(nameInput.value).toBe("fadeIn");
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes tokenSwitchDraft",
        })
      )
    ).toBe(false);

    // 5. Instance switch away from Global Root unmounts panel without committing draft
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "instanceSwitchDraft");
    });
    act(() => {
      selectInstance(["childId", "parentId", "bodyId"]);
    });
    expect(document.querySelector("[data-floating-panel]")).toBeNull();
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes instanceSwitchDraft",
        })
      )
    ).toBe(false);
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes fadeIn",
        })
      )
    ).toBe(true);

    // 6. Returning to Global Root and renaming on Enter commits normally
    act(() => {
      selectInstance([ROOT_INSTANCE_ID]);
    });
    const reopenedInput = await openFadeInInput();
    act(() => {
      reopenedInput.focus();
      setInputValue(reopenedInput, "renamedAfterSwitches");
      reopenedInput.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes renamedAfterSwitches",
        })
      )
    ).toBe(true);
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes fadeIn",
        })
      )
    ).toBe(false);
  });

  test("Global Keyframes UI exposes per-keyframe Easing on non-final stops and persists animation-timing-function in @keyframes styles", async () => {
    setupProject();
    selectInstance([ROOT_INSTANCE_ID]);

    const container = renderSection(<KeyframesSection />);
    const keyframeRow = getListItemButton(container, "fadeIn");
    expect(keyframeRow).not.toBeNull();
    act(() => {
      keyframeRow!.click();
    });
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    // Open 0% stop inside the Global Keyframes panel
    const firstStopButton = Array.from(
      document.querySelectorAll<HTMLElement>('[role="button"], button')
    ).find((el) => el.textContent?.trim() === "0%");
    expect(firstStopButton).toBeDefined();
    act(() => {
      firstStopButton!.click();
    });
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    const easingInput = document.querySelector<HTMLInputElement>(
      'input[aria-label="Easing"]'
    );
    expect(easingInput).not.toBeNull();
    expect(easingInput!.value).toBe("");
    expect(easingInput!.placeholder).toBe("");

    act(() => {
      easingInput!.focus();
      setInputValue(easingInput!, "ease-out");
      easingInput!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });

    const savedDecl = $styles.get().get(
      getStyleDeclKey({
        styleSourceId: "root-local",
        breakpointId: "base",
        property: "@keyframes fadeIn",
      })
    );
    expect(savedDecl?.value.type).toBe("keyframes");
    if (savedDecl?.value.type === "keyframes") {
      expect("easing" in savedDecl.value.value[0]).toBe(false);
      expect(
        savedDecl.value.value[0].styles["animation-timing-function"]
      ).toEqual({
        type: "keyword",
        value: "ease-out",
      });
    }

    // Final stop (100%) hides the Easing input
    act(() => {
      firstStopButton!.click();
    });
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    const finalStopButton = Array.from(
      document.querySelectorAll<HTMLElement>('[role="button"], button')
    ).find((el) => el.textContent?.trim() === "100%");
    expect(finalStopButton).toBeDefined();
    act(() => {
      finalStopButton!.click();
    });
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(
      document.querySelector<HTMLInputElement>('input[aria-label="Easing"]')
    ).toBeNull();
  });
});
