import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, test, vi } from "vitest";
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
  rootComponent,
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
import { closeCommandPanel } from "../../../command-panel/command-state";
import { $visibleAdvancedStyleDeclarations } from "../advanced/stores";
import { getOwnedEditableKeyframes } from "../advanced/keyframes-css";
import { formatStyleSources } from "../advanced/style-block-sources";
import { Section as KeyframesSection } from "../keyframes/keyframes";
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

  test("Animations UI only chooses existing root keyframes, preserves playback settings, shows exact Global Root link description, and has no local keyframe editor", async () => {
    setupProject();
    selectInstance(["childId", "parentId", "bodyId"]);

    const container = renderSection(<AnimationsSection />);
    const addButton = getSectionAddButton(container);

    act(() => {
      addButton.click();
    });

    // Adding an animation picks the first existing root keyframe and creates NO local @keyframes.
    expect(
      Array.from($styles.get().values()).some(
        (decl) =>
          decl.styleSourceId === "child-local" &&
          decl.property.startsWith("@keyframes ")
      )
    ).toBe(false);

    const row = getListItemButton(container, "0");
    expect(row).not.toBeNull();
    expect(row!.textContent).toBe("fadeIn: 0s ease 0s");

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

    // Exact approved description and Global Root link
    expect(panel.textContent).toContain(
      "Defined on Global Root and available across the project."
    );
    const globalRootLink = Array.from(panel.querySelectorAll("a")).find(
      (link) => link.textContent === "Global Root"
    );
    expect(globalRootLink).toBeDefined();

    // Playback controls remain present
    for (const expectedLabel of [
      "Name",
      "Duration",
      "Delay",
      "Easing",
      "Iterations",
      "Direction",
      "Fill mode",
      "Composition",
    ]) {
      expect(panel.textContent).toContain(expectedLabel);
    }

    // Dropdown only offers existing root keyframes (no "local" option)
    const nameInput = panel.querySelector<HTMLInputElement>(
      'input[name="animation-name"]'
    );
    expect(nameInput).not.toBeNull();
    expect(nameInput!.value).toBe("fadeIn");

    const toggleButton = nameInput!.parentElement?.querySelector("button");
    expect(toggleButton).not.toBeNull();
    act(() => {
      toggleButton!.click();
    });

    const optionTexts = await vi.waitFor(() => {
      const options = Array.from(
        document.querySelectorAll<HTMLElement>('[role="option"]')
      );
      expect(options.length).toBeGreaterThan(0);
      return options.map((option) => option.textContent);
    });
    expect(optionTexts).toEqual(["fadeIn", "slideUp"]);

    // Select slideUp
    const slideUpOption = Array.from(
      document.querySelectorAll<HTMLElement>('[role="option"]')
    ).find((option) => option.textContent === "slideUp");
    expect(slideUpOption).toBeDefined();
    act(() => {
      slideUpOption!.click();
    });
    expect(row!.textContent).toBe("slideUp: 0s ease 0s");

    // Typing an undefined name reverts to current selection instead of referencing it
    act(() => {
      nameInput!.focus();
      setInputValue(nameInput!, "doesNotExist");
      nameInput!.blur();
    });
    expect(nameInput!.value).toBe("slideUp");
    expect(row!.textContent).toBe("slideUp: 0s ease 0s");

    // Typing an invalid CSS identifier shows an error tooltip and keeps valid style
    act(() => {
      nameInput!.focus();
      setInputValue(nameInput!, "none");
      nameInput!.blur();
    });
    expect(nameInput!.value).toBe("slideUp");
  });

  test("clicking Global Root link in Animations jumps to Global Root local source, switches to the defining breakpoint, and opens matching keyframe definition", async () => {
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

    const link = await vi.waitFor(() => {
      const anchor = Array.from(document.querySelectorAll("a")).find(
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
      const slideUpPanel = panels.find((panel) =>
        panel.textContent?.includes("slideUp")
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

  test("AnimationNameControl shows exact Global Root error for syntactically valid but unavailable names and keeps root-only behavior", async () => {
    setupProject();
    selectInstance(["childId", "parentId", "bodyId"]);

    const container = renderSection(<AnimationsSection />);
    const addButton = getSectionAddButton(container);
    act(() => {
      addButton.click();
    });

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
      setInputValue(nameInput, "none");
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
  });

  test("AnimationContent shows Global Root helper only for currently available Global Root keyframes and hides it for none and missing names", async () => {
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

    // Selected available Global Root keyframe shows helper text and link
    act(() => {
      getListItemButton(container, "0")!.click();
    });
    const availablePanel = await vi.waitFor(() => {
      const floating = document.querySelector<HTMLElement>(
        "[data-floating-panel]"
      );
      expect(floating).not.toBeNull();
      return floating!;
    });
    expect(availablePanel.textContent).toContain(
      "Defined on Global Root and available across the project."
    );
    expect(
      Array.from(availablePanel.querySelectorAll("a")).some(
        (link) => link.textContent === "Global Root"
      )
    ).toBe(true);

    // "none" hides helper text and link
    act(() => {
      getListItemButton(container, "1")!.click();
    });
    const nonePanel = await vi.waitFor(() => {
      const floating = document.querySelector<HTMLElement>(
        "[data-floating-panel]"
      );
      const input = floating?.querySelector<HTMLInputElement>(
        'input[name="animation-name"]'
      );
      expect(input?.value).toBe("none");
      return floating!;
    });
    expect(nonePanel.textContent).not.toContain(
      "Defined on Global Root and available across the project."
    );
    expect(
      Array.from(nonePanel.querySelectorAll("a")).some(
        (link) => link.textContent === "Global Root"
      )
    ).toBe(false);

    // Missing keyframe hides helper text and link
    act(() => {
      getListItemButton(container, "2")!.click();
    });
    const missingPanel = await vi.waitFor(() => {
      const floating = document.querySelector<HTMLElement>(
        "[data-floating-panel]"
      );
      const input = floating?.querySelector<HTMLInputElement>(
        'input[name="animation-name"]'
      );
      expect(input?.value).toBe("missingKeyframe");
      return floating!;
    });
    expect(missingPanel.textContent).not.toContain(
      "Defined on Global Root and available across the project."
    );
    expect(
      Array.from(missingPanel.querySelectorAll("a")).some(
        (link) => link.textContent === "Global Root"
      )
    ).toBe(false);

    // Hidden Global Root keyframe is not available, so helper text and link are hidden
    act(() => {
      getListItemButton(container, "3")!.click();
    });
    const hiddenPanel = await vi.waitFor(() => {
      const floating = document.querySelector<HTMLElement>(
        "[data-floating-panel]"
      );
      const input = floating?.querySelector<HTMLInputElement>(
        'input[name="animation-name"]'
      );
      expect(input?.value).toBe("hiddenGlobal");
      return floating!;
    });
    expect(hiddenPanel.textContent).not.toContain(
      "Defined on Global Root and available across the project."
    );
    expect(
      Array.from(hiddenPanel.querySelectorAll("a")).some(
        (link) => link.textContent === "Global Root"
      )
    ).toBe(false);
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
    const secondChildAnimation: StyleDecl = {
      ...childAnimation,
      breakpointId: "mobile",
      value: { type: "unparsed", value: "slideUp" },
    };
    $styles.set(
      new Map($styles.get())
        .set(getStyleDeclKey(childAnimation), childAnimation)
        .set(getStyleDeclKey(tagAnimation), tagAnimation)
        .set(getStyleDeclKey(secondChildAnimation), secondChildAnimation)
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
      expect(document.body.textContent).toContain(
        "fadeIn is referenced by 2 animation styles."
      );
      expect(document.body.textContent).toContain(
        "slideUp is referenced by 1 animation style."
      );
      expect(document.body.textContent).toContain(
        "Resetting these keyframes will stop the listed animations from playing."
      );
    });

    const findUsagesButton = Array.from(
      document.querySelectorAll<HTMLButtonElement>("button")
    ).find((button) => button.textContent === "Find usages");
    expect(findUsagesButton).toBeDefined();
    await act(async () => {
      findUsagesButton!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(
      document.querySelector<HTMLInputElement>(
        'input[placeholder="Search instances..."]'
      )
    ).not.toBeNull();
    expect(document.body.textContent).toContain("<div>");
    act(() => closeCommandPanel());

    const resetButton = Array.from(
      document.querySelectorAll<HTMLButtonElement>("button")
    ).find((button) => button.textContent === "Reset");
    expect(resetButton).toBeDefined();
    act(() => resetButton!.click());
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
    expect(
      $styles.get().get(getStyleDeclKey(secondChildAnimation))?.value
    ).toEqual(secondChildAnimation.value);
  });

  test("closes removal confirmation when selecting a Global Root usage from Find usages while Global Root is already selected", async () => {
    setupProject();
    $instances.set(
      new Map($instances.get()).set(ROOT_INSTANCE_ID, {
        type: "instance",
        id: ROOT_INSTANCE_ID,
        component: rootComponent,
        children: [{ type: "id", value: "bodyId" }],
      })
    );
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
    ).find((button) => button.textContent === "Name");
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
    styles.set(getStyleDeclKey(childAnimName), childAnimName);
    $styles.set(styles);

    selectInstance([ROOT_INSTANCE_ID]);
    const container = renderSection(<KeyframesSection />);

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

    // Clicking delete opens confirmation dialog; confirming deletes the keyframe
    act(() => {
      deleteButton.click();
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
});
