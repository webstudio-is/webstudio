import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, test, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { CompletionContext } from "@codemirror/autocomplete";
import { Label, TooltipProvider } from "@webstudio-is/design-system";
import "@webstudio-is/design-system/global.css";
import {
  isGlobalKeyframesValue,
  isLocalKeyframesValue,
  type KeyframesValue,
} from "@webstudio-is/css-engine";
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
  $registeredComponentMetas,
  $selectedBreakpointId,
  $selectedPageId,
  $selectedStyleSources,
  $selectedStyleState,
  selectInstance,
} from "~/shared/nano-states";
import { $availableKeyframeNames, $globalKeyframes } from "../../shared/model";
import { ReadonlyProvider } from "../../shared/readonly";
import { $visibleAdvancedStyleDeclarations } from "../advanced/stores";
import { getOwnedEditableKeyframes } from "../advanced/keyframes-css";
import { formatStyleSources } from "../advanced/style-block-sources";
import { Section as AdvancedSection } from "../advanced/advanced";
import { Section as KeyframesSection } from "../keyframes/keyframes";
import { sections } from "../sections";
import { Section as AnimationsSection } from "./animations";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

registerContainers();
$registeredComponentMetas.set(
  new Map(Object.entries({ ...defaultMetas, ...coreMetas }))
);

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  $selectedStyleSources.set(new Map());
  $selectedStyleState.set(undefined);
  $selectedBreakpointId.set("base");
  document.body.innerHTML = "";
});

const kfValue: StyleDecl["value"] = {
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
        { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
      ],
      ["bodyId", { instanceId: "bodyId", values: ["body-local"] }],
      ["parentId", { instanceId: "parentId", values: ["parent-local"] }],
      ["childId", { instanceId: "childId", values: ["child-local"] }],
    ])
  );
  const rootFadeIn: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "base",
    property: "@keyframes -a1b2c3d4",
    value: { ...kfValue, name: "fadeIn" },
  };
  const rootMobileFadeIn: StyleDecl = {
    styleSourceId: "root-local",
    breakpointId: "mobile",
    property: "@keyframes -a1b2c3d4",
    value: {
      type: "keyframes",
      name: "fadeIn",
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
    property: "@keyframes -b2c3d4e5",
    value: { ...kfValue, name: "hiddenGlobal", hidden: true },
  };
  const childLocalKf: StyleDecl = {
    styleSourceId: "child-local",
    breakpointId: "base",
    property: "@keyframes -c3d4e5f6",
    value: kfValue,
  };
  $styles.set(
    new Map([
      [getStyleDeclKey(rootFadeIn), rootFadeIn],
      [getStyleDeclKey(rootMobileFadeIn), rootMobileFadeIn],
      [getStyleDeclKey(rootHidden), rootHidden],
      [getStyleDeclKey(childLocalKf), childLocalKf],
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

  test("shows global keyframes as CSS in Advanced, allows root local/global coexistence, and excludes hidden/local/invalid entries from global suggestions", () => {
    setupProject();
    // Add invalid stateful root keyframe, non-root global keyframe, and valid root local keyframe
    const nextStyles = new Map($styles.get());
    const statefulRoot: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      state: ":hover",
      property: "@keyframes -d4e5f6a7",
      value: { ...kfValue, name: "hoverGlobal" },
    };
    const nonRootNamed: StyleDecl = {
      styleSourceId: "parent-local",
      breakpointId: "base",
      property: "@keyframes -e5f6a7b8",
      value: { ...kfValue, name: "leakedLocal" },
    };
    const rootLocalKf: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes -f6a7b8c9",
      value: kfValue,
    };
    nextStyles.set(getStyleDeclKey(statefulRoot), statefulRoot);
    nextStyles.set(getStyleDeclKey(nonRootNamed), nonRootNamed);
    nextStyles.set(getStyleDeclKey(rootLocalKf), rootLocalKf);
    $styles.set(nextStyles);

    selectInstance(["childId", "parentId", "bodyId"]);
    expect($globalKeyframes.get().map((item) => item.name)).toEqual([
      "fadeIn",
      "hiddenGlobal",
    ]);
    expect($availableKeyframeNames.get()).toEqual(["fadeIn"]);

    selectInstance([ROOT_INSTANCE_ID]);
    const rootKeyframes = new Map(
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
      { localKeyframes: rootKeyframes }
    );
    expect(advancedStyles).toContain("@keyframes fadeIn {");
    expect(advancedStyles).toContain("@keyframes -f6a7b8c9 {");
    expect(advancedStyles).toContain("0% {");
    expect(advancedStyles).not.toContain("@keyframes hiddenGlobal {");
  });

  test("adds local animation row with private keyframes and transition-style row summary", async () => {
    setupProject();
    selectInstance(["childId", "parentId", "bodyId"]);
    // Author inside :hover state to confirm local @keyframes is still stored stateless
    $selectedStyleState.set(":hover");

    const container = renderSection(<AnimationsSection />);
    const plusButton = Array.from(container.querySelectorAll("button")).find(
      (button) =>
        button.getAttribute("aria-expanded") === null &&
        button.querySelector("svg") !== null
    );
    expect(plusButton).toBeDefined();

    act(() => {
      plusButton!.click();
    });

    const styles = Array.from($styles.get().values());
    const addedAnimName = styles.find(
      (decl) =>
        decl.styleSourceId === "child-local" &&
        decl.property === "animationName" &&
        decl.state === ":hover"
    );
    expect(addedAnimName?.value.type).toBe("layers");
    const firstLayer =
      addedAnimName?.value.type === "layers"
        ? addedAnimName.value.value[0]
        : undefined;
    expect(firstLayer?.type).toBe("unparsed");
    const generatedLocalName =
      firstLayer?.type === "unparsed" ? firstLayer.value : "";
    expect(generatedLocalName).toMatch(/^k[0-9a-z]+$/);

    // Local @keyframes must be stored stateless (state: undefined) without an authored name
    const addedLocalKf = styles.find(
      (decl) =>
        decl.styleSourceId === "child-local" &&
        decl.property === `@keyframes ${generatedLocalName}`
    );
    expect(addedLocalKf).toBeDefined();
    expect(addedLocalKf?.state).toBeUndefined();
    expect(
      addedLocalKf !== undefined && isLocalKeyframesValue(addedLocalKf.value)
    ).toBe(true);

    expect(
      document.body.querySelector('input[name="animation-name"]')
    ).toBeNull();
    const animationTrigger = Array.from(
      container.querySelectorAll<HTMLButtonElement>(
        'button[aria-haspopup="dialog"]'
      )
    ).find((button) => button.textContent?.includes("Animation 1"));
    expect(animationTrigger).toBeDefined();
    await act(async () => {
      animationTrigger!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    // The animation-name value and editable keyframes share one always-visible section.
    expect(document.body.textContent).toContain("Keyframes");
    expect(document.body.textContent).toContain("0%");
    expect(document.body.textContent).toContain("100%");
    expect(document.body.textContent).not.toContain(
      "This animation uses a unique generated name."
    );

    const animationNameLabel = Array.from(
      document.body.querySelectorAll("button")
    ).find((button) => button.textContent === "Name");
    const keyframesTitle = Array.from(document.body.querySelectorAll("*")).find(
      (element) =>
        element.childElementCount === 0 && element.textContent === "Keyframes"
    );
    expect(animationNameLabel).toBeDefined();
    expect(keyframesTitle).toBeDefined();
    expect(
      keyframesTitle!.compareDocumentPosition(animationNameLabel!) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    const keyframesAddButton = keyframesTitle!.parentElement?.querySelectorAll(
      "button"
    )[1] as HTMLButtonElement | undefined;
    expect(keyframesAddButton?.disabled).toBe(false);
    expect(
      document.body.querySelector<HTMLInputElement>(
        'input[name="animation-name"]'
      )?.value
    ).toBe("Animation 1");
    expect(container.textContent).not.toContain("Label");

    const updatedAnimName = Array.from($styles.get().values()).find(
      (decl) =>
        decl.styleSourceId === "child-local" &&
        decl.property === "animationName" &&
        decl.state === ":hover"
    );
    expect(updatedAnimName?.value).toEqual({
      type: "layers",
      value: [{ type: "unparsed", value: generatedLocalName }],
    });
    expect(container.textContent).toContain("Animation 1: 0s ease 0s");
    expect(container.textContent).not.toContain(generatedLocalName);

    act(() => {
      plusButton!.click();
    });
    const secondAnimationTrigger = Array.from(
      container.querySelectorAll<HTMLButtonElement>(
        'button[aria-haspopup="dialog"]'
      )
    ).find((button) => button.textContent?.includes("Animation 2"));
    expect(secondAnimationTrigger).toBeDefined();
    await act(async () => {
      secondAnimationTrigger!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(
      document.body.querySelector<HTMLInputElement>(
        'input[name="animation-name"]'
      )?.value
    ).toBe("Animation 2");
  });

  test("animation properties use resettable property labels", async () => {
    setupProject();
    const animationName: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationName",
      value: {
        type: "layers",
        value: [{ type: "unparsed", value: "-c3d4e5f6" }],
      },
    };
    const animationDuration: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationDuration",
      value: { type: "unparsed", value: "200ms" },
    };
    const styles = new Map($styles.get());
    for (const styleDecl of [animationName, animationDuration]) {
      styles.set(getStyleDeclKey(styleDecl), styleDecl);
    }
    $styles.set(styles);
    selectInstance(["childId", "parentId", "bodyId"]);

    const container = renderSection(<AnimationsSection />);
    const animationTrigger = container.querySelector<HTMLButtonElement>(
      'button[aria-haspopup="dialog"]'
    );
    expect(animationTrigger).not.toBeNull();
    await act(async () => {
      animationTrigger!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    const durationLabel = Array.from(
      document.body.querySelectorAll<HTMLButtonElement>("button")
    ).find((button) => button.textContent === "Duration");
    expect(durationLabel).toBeDefined();
    act(() => durationLabel!.click());

    const resetButton = Array.from(
      document.body.querySelectorAll<HTMLButtonElement>("button")
    ).find((button) => button.textContent?.includes("Reset value"));
    expect(resetButton).toBeDefined();
    act(() => resetButton!.click());

    expect(
      Array.from($styles.get().values()).some(
        (styleDecl) =>
          styleDecl.styleSourceId === "child-local" &&
          styleDecl.property === "animationDuration"
      )
    ).toBe(false);
  });

  test("hides local keyframe stops when a global keyframe name is selected", async () => {
    setupProject();
    const childAnimation: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "layers", value: [{ type: "unparsed", value: "fadeIn" }] },
    };
    $styles.set(
      new Map($styles.get()).set(
        getStyleDeclKey(childAnimation),
        childAnimation
      )
    );
    selectInstance(["childId", "parentId", "bodyId"]);

    const container = renderSection(<AnimationsSection />);
    const animationTrigger = container.querySelector<HTMLButtonElement>(
      'button[aria-haspopup="dialog"]'
    );
    expect(animationTrigger).not.toBeNull();
    await act(async () => {
      animationTrigger!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    expect(
      document.body.querySelector<HTMLInputElement>(
        'input[name="animation-name"]'
      )?.value
    ).toBe("fadeIn");
    expect(document.body.textContent).not.toContain("0%");
    expect(document.body.textContent).not.toContain("100%");

    const keyframesTitle = Array.from(document.body.querySelectorAll("*")).find(
      (element) =>
        element.childElementCount === 0 && element.textContent === "Keyframes"
    );
    expect(keyframesTitle).toBeDefined();
    const keyframesAddButton = keyframesTitle!.parentElement?.querySelectorAll(
      "button"
    )[1] as HTMLButtonElement | undefined;
    expect(keyframesAddButton?.disabled).toBe(true);
  });

  test("keeps local keyframes unnamed with stable internal IDs and switches to global keyframes from combobox suggestions", async () => {
    setupProject();
    selectInstance(["childId", "parentId", "bodyId"]);

    const container = renderSection(
      <>
        <AnimationsSection />
        <AdvancedSection />
      </>
    );
    const waitFrame = async () => {
      await act(async () => {
        await new Promise((resolve) => requestAnimationFrame(resolve));
      });
    };
    const addButton = Array.from(container.querySelectorAll("button")).find(
      (button) =>
        button.getAttribute("aria-expanded") === null &&
        button.querySelector("svg") !== null
    );
    expect(addButton).toBeDefined();
    act(() => addButton!.click());

    const animationTrigger = Array.from(
      container.querySelectorAll<HTMLButtonElement>(
        'button[aria-haspopup="dialog"]'
      )
    ).find((button) => button.textContent?.includes("Animation 1"));
    expect(animationTrigger).toBeDefined();
    await act(async () => {
      animationTrigger!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    const nameInput = document.body.querySelector<HTMLInputElement>(
      'input[name="animation-name"]'
    )!;
    expect(nameInput.value).toBe("Animation 1");
    const originalAnimation = Array.from($styles.get().values()).find(
      (decl) =>
        decl.styleSourceId === "child-local" &&
        decl.breakpointId === "base" &&
        decl.property === "animationName"
    );
    const originalId =
      originalAnimation?.value.type === "layers" &&
      originalAnimation.value.value[0]?.type === "unparsed"
        ? originalAnimation.value.value[0].value
        : "";
    expect(originalId).toMatch(/^k[0-9a-z]+$/);

    // Typing a custom name does NOT rename local keyframes; it reverts to "Animation 1".
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "Hero-fade");
      nameInput.blur();
    });
    await waitFrame();
    expect(nameInput.value).toBe("Animation 1");
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: `@keyframes ${originalId}`,
        })
      )
    ).toBe(true);
    expect(container.querySelector(".cm-content")?.textContent).toContain(
      `@keyframes ${originalId}`
    );

    // Clearing the input also restores "Animation 1" without changing the local keyframe ID.
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "");
      nameInput.blur();
    });
    await waitFrame();
    expect(nameInput.value).toBe("Animation 1");
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: `@keyframes ${originalId}`,
        })
      )
    ).toBe(true);

    // Clicking a global suggestion switches to the global keyframe and cleans up the local keyframe.
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "fade");
    });
    const globalOption = Array.from(
      document.body.querySelectorAll<HTMLLIElement>('[role="option"]')
    ).find((option) => option.textContent === "fadeIn");
    expect(globalOption).toBeDefined();
    await act(async () => {
      const mousedown = new MouseEvent("mousedown", {
        bubbles: true,
        cancelable: true,
      });
      globalOption!.dispatchEvent(mousedown);
      expect(mousedown.defaultPrevented).toBe(true);
      globalOption!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    await waitFrame();
    const advancedAfterGlobalSelect =
      container.querySelector(".cm-content")?.textContent ?? "";
    expect(advancedAfterGlobalSelect).toContain("animation-name: fadeIn;");
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: `@keyframes ${originalId}`,
        })
      )
    ).toBe(false);
  });

  test("Global Root Keyframes section reuses shared editor, preserves stable ID on rename across breakpoints and references, and protects referenced delete", async () => {
    setupProject();
    // Add an animation-name reference on childId pointing to global fadeIn.
    const childAnimDecl: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationName",
      value: {
        type: "layers",
        value: [{ type: "unparsed", value: "fadeIn" }],
      },
    };
    const nextStyles = new Map($styles.get());
    nextStyles.set(getStyleDeclKey(childAnimDecl), childAnimDecl);
    $styles.set(nextStyles);

    selectInstance([ROOT_INSTANCE_ID]);
    // Even if a state is selected on Global Root, root keyframes mutations remain stateless
    $selectedStyleState.set(":hover");

    const container = renderSection(<KeyframesSection />);

    const addButton = Array.from(
      container.querySelectorAll<HTMLButtonElement>("button")
    ).find(
      (button) =>
        button.getAttribute("aria-expanded") === null &&
        button.querySelector("svg") !== null
    );
    expect(addButton).toBeDefined();
    act(() => addButton!.click());
    const addedGlobal = Array.from($styles.get().values()).find(
      (decl) =>
        isGlobalKeyframesValue(decl.value) && decl.value.name === "animation"
    );
    expect(addedGlobal).toBeDefined();
    expect(addedGlobal?.property).toMatch(/^@keyframes k[0-9a-z]+$/);
    expect(document.body.textContent).not.toContain("Offset");

    // Open fadeIn item to rename it
    const fadeInTrigger = Array.from(
      container.querySelectorAll<HTMLButtonElement>(
        'button[aria-haspopup="dialog"]'
      )
    ).find((button) => button.textContent?.includes("fadeIn"));
    expect(fadeInTrigger).toBeDefined();

    await act(async () => {
      fadeInTrigger!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    expect(document.body.textContent).toContain("Keyframes");
    expect(document.body.textContent).toContain("0%");
    expect(document.body.textContent).toContain("100%");

    const nameLabel = Array.from(document.body.querySelectorAll("label")).find(
      (label) => label.textContent === "Name" && label.htmlFor !== ""
    );
    expect(nameLabel).toBeDefined();
    const nameInput = document.getElementById(
      nameLabel!.htmlFor
    ) as HTMLInputElement | null;
    expect(nameInput).not.toBeNull();

    act(() => {
      setInputValue(nameInput!, "fadeSlow");
      nameInput!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });

    const afterRename = Array.from($styles.get().values());
    // Both base and mobile breakpoint definitions keep the SAME stable internal ID and rename value.name
    expect(
      afterRename.filter(
        (decl) =>
          decl.styleSourceId === "root-local" &&
          decl.property === "@keyframes -a1b2c3d4" &&
          isGlobalKeyframesValue(decl.value) &&
          decl.value.name === "fadeSlow" &&
          decl.state === undefined
      )
    ).toHaveLength(2);
    expect(
      afterRename.some(
        (decl) =>
          isGlobalKeyframesValue(decl.value) && decl.value.name === "fadeIn"
      )
    ).toBe(false);
    // Child reference is updated to fadeSlow without adding display metadata.
    const updatedChildRef = afterRename.find(
      (decl) =>
        decl.styleSourceId === "child-local" &&
        decl.property === "animationName"
    );
    expect(updatedChildRef?.value).toEqual({
      type: "layers",
      value: [{ type: "unparsed", value: "fadeSlow" }],
    });

    // Remove mobile breakpoint definition so base is the sole definition, then click Delete
    const singleDefStyles = new Map(
      Array.from($styles.get()).filter(
        ([, decl]) =>
          !(
            decl.property === "@keyframes -a1b2c3d4" &&
            decl.breakpointId === "mobile"
          )
      )
    );
    act(() => {
      $styles.set(singleDefStyles);
    });

    const fadeSlowTrigger = Array.from(
      container.querySelectorAll<HTMLButtonElement>(
        'button[aria-haspopup="dialog"]'
      )
    ).find((button) => button.textContent?.includes("fadeSlow"));
    expect(fadeSlowTrigger).toBeDefined();
    const fadeSlowDeleteButton = Array.from(
      fadeSlowTrigger!.parentElement?.querySelectorAll<HTMLButtonElement>(
        "button"
      ) ?? []
    ).at(-1);
    expect(fadeSlowDeleteButton).toBeDefined();
    expect(fadeSlowDeleteButton?.disabled).toBe(false);
    await act(async () => {
      fadeSlowDeleteButton!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    // Referenced global keyframe is NOT silently deleted; confirmation dialog opens
    expect(
      Array.from($styles.get().values()).some(
        (decl) =>
          decl.property === "@keyframes -a1b2c3d4" &&
          isGlobalKeyframesValue(decl.value) &&
          decl.value.name === "fadeSlow"
      )
    ).toBe(true);
    expect(document.body.textContent).toContain("Delete confirmation");
    expect(document.body.textContent).toContain(
      '"fadeSlow" is referenced by 1'
    );
  });

  test("autocompletes global animation names in Advanced styles", async () => {
    const source = blockCompletionSource([], new Map(), ["fadeIn", "slideUp"]);

    const nameState = EditorState.create({
      doc: "animation-name: fa",
      extensions: [cssBlockLanguage],
    });
    const nameResult = await source(
      new CompletionContext(nameState, nameState.doc.length, true)
    );
    expect(nameResult?.options.map((option) => option.label)).toContain(
      "fadeIn"
    );
    expect(nameResult?.options.map((option) => option.label)).toContain(
      "slideUp"
    );

    const shorthandState = EditorState.create({
      doc: "animation: sl",
      extensions: [cssBlockLanguage],
    });
    const shorthandResult = await source(
      new CompletionContext(shorthandState, shorthandState.doc.length, true)
    );
    expect(shorthandResult?.options.map((option) => option.label)).toContain(
      "slideUp"
    );
  });

  test("disables real CssValueInput transform controls when shared Keyframes is rendered readonly", async () => {
    setupProject();
    selectInstance(["childId", "parentId", "bodyId"]);

    const container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const changes: unknown[] = [];
    act(() => {
      root!.render(
        <TooltipProvider>
          <Keyframes
            value={[
              {
                offset: 0,
                styles: {
                  translate: {
                    type: "tuple",
                    value: [
                      { type: "unit", value: 10, unit: "px" },
                      { type: "unit", value: 20, unit: "px" },
                    ],
                  },
                  scale: {
                    type: "tuple",
                    value: [
                      { type: "unit", value: 120, unit: "%" },
                      { type: "unit", value: 80, unit: "%" },
                    ],
                  },
                  rotate: {
                    type: "tuple",
                    value: [{ type: "unit", value: 45, unit: "deg" }],
                  },
                  opacity: { type: "unit", value: 50, unit: "%" },
                },
              },
            ]}
            disabled
            getCssVars={() => new Map()}
            getAvailableVariables={() => []}
            getAvailableUnitVariables={() => []}
            onChange={(next) => {
              changes.push(next);
            }}
          />
        </TooltipProvider>
      );
    });

    const keyframeTrigger = container.querySelector<HTMLButtonElement>(
      'button[aria-haspopup="dialog"]'
    );
    expect(keyframeTrigger).not.toBeNull();
    await act(async () => {
      keyframeTrigger!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    const transformInputs = Array.from(
      document.body.querySelectorAll<HTMLInputElement>(
        'input[name="translate"], input[name="scale"], input[name="rotate"], input[name="opacity"]'
      )
    );
    expect(transformInputs.length).toBeGreaterThanOrEqual(7);
    for (const input of transformInputs) {
      expect(input.disabled).toBe(true);
    }

    const scaleLinkToggle = document.body.querySelector<HTMLButtonElement>(
      "button[aria-pressed]"
    );
    expect(scaleLinkToggle?.disabled).toBe(true);
    act(() => {
      scaleLinkToggle?.click();
    });
    expect(changes).toHaveLength(0);
  });

  test("does not materialize unset playback longhands on toggle/delete and keeps playback valid when only hidden animations remain", () => {
    setupProject();
    selectInstance(["childId", "parentId", "bodyId"]);
    const container = renderSection(<AnimationsSection />);
    const addButton = Array.from(container.querySelectorAll("button")).find(
      (button) =>
        button.getAttribute("aria-expanded") === null &&
        button.querySelector("svg") !== null
    );
    expect(addButton).toBeDefined();
    act(() => addButton!.click());
    act(() => addButton!.click());

    // Toggle first animation hidden: unset default longhands must not be materialized.
    const toggleButtons = Array.from(
      container.querySelectorAll<HTMLButtonElement>("button[aria-pressed]")
    );
    expect(toggleButtons).toHaveLength(2);
    act(() => toggleButtons[0]!.click());

    const childPropsAfterToggle = Array.from($styles.get().values())
      .filter((decl) => decl.styleSourceId === "child-local")
      .map((decl) => decl.property);
    expect(childPropsAfterToggle).not.toContain("animationDuration");
    expect(childPropsAfterToggle).not.toContain("animationDelay");

    // Set an explicit animationDuration on both layers, then delete the visible second entry.
    const durationDecl: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationDuration",
      value: {
        type: "layers",
        value: [
          { type: "unit", unit: "s", value: 1, hidden: true },
          { type: "unit", unit: "s", value: 2 },
        ],
      },
    };
    act(() => {
      $styles.set(
        new Map($styles.get()).set(getStyleDeclKey(durationDecl), durationDecl)
      );
    });

    const rowDeleteButtons = Array.from(
      container.querySelectorAll<HTMLButtonElement>(
        'button[aria-haspopup="dialog"]'
      )
    ).map((trigger) => trigger.parentElement?.querySelectorAll("button")[2]);
    expect(rowDeleteButtons[1]).toBeDefined();
    act(() => rowDeleteButtons[1]!.click());

    // Remaining hidden animation must not leave `animationDuration` all-hidden (`none`).
    const remainingDuration = $styles.get().get(getStyleDeclKey(durationDecl));
    expect(remainingDuration?.value).toEqual({
      type: "layers",
      value: [{ type: "unit", unit: "s", value: 1 }],
    });

    // Adding a new visible entry while all existing entries are hidden must hide
    // the previous entry's duration so it does not bleed onto the new entry.
    act(() => addButton!.click());
    const durationAfterAdd = $styles.get().get(getStyleDeclKey(durationDecl));
    expect(durationAfterAdd?.value).toEqual({
      type: "layers",
      value: [
        { type: "unit", unit: "s", value: 1, hidden: true },
        { type: "unit", unit: "s", value: 0 },
      ],
    });
  });

  test("preserves local-before-global combobox index order when filtering matches both", async () => {
    setupProject();
    const animationDecl: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationName",
      value: {
        type: "layers",
        value: [{ type: "unparsed", value: "-c3d4e5f6" }],
      },
    };
    const nextStyles = new Map($styles.get());
    nextStyles.set(getStyleDeclKey(animationDecl), animationDecl);
    $styles.set(nextStyles);
    selectInstance(["childId", "parentId", "bodyId"]);

    const container = renderSection(<AnimationsSection />);
    const trigger = container.querySelector<HTMLButtonElement>(
      'button[aria-haspopup="dialog"]'
    );
    await act(async () => {
      trigger!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    const nameInput = document.body.querySelector<HTMLInputElement>(
      'input[name="animation-name"]'
    )!;
    act(() => {
      nameInput.focus();
      setInputValue(nameInput, "a");
    });
    const options = Array.from(
      document.body.querySelectorAll<HTMLLIElement>('[role="option"]')
    );
    expect(options.map((el) => el.textContent)).toEqual([
      "Animation 1",
      "fadeIn",
    ]);
    await act(async () => {
      options[1]!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    const updatedAnim = $styles.get().get(getStyleDeclKey(animationDecl));
    expect(updatedAnim?.value).toEqual({
      type: "layers",
      value: [{ type: "unparsed", value: "fadeIn" }],
    });
  });

  test("editing an earlier layer duration or adding a second animation does not leak timing across entries", async () => {
    setupProject();
    const animDecl: StyleDecl = {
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
    };
    const nextStyles = new Map($styles.get());
    nextStyles.set(getStyleDeclKey(animDecl), animDecl);
    $styles.set(nextStyles);
    selectInstance(["childId", "parentId", "bodyId"]);

    const container = renderSection(<AnimationsSection />);
    const triggers = container.querySelectorAll<HTMLButtonElement>(
      'button[aria-haspopup="dialog"]'
    );
    await act(async () => {
      triggers[0]!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    const durationInput = document.body.querySelector<HTMLInputElement>(
      'input[name="animation-duration"]'
    )!;
    act(() => {
      durationInput.focus();
      setInputValue(durationInput, "2s");
      durationInput.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });

    const durationKey = "child-local:base:animationDuration:";
    expect($styles.get().get(durationKey)?.value).toEqual({
      type: "layers",
      value: [
        { type: "unit", unit: "s", value: 2 },
        { type: "unit", unit: "s", value: 0 },
      ],
    });

    // Adding a 3rd animation appends default 0s instead of repeating earlier durations.
    const addButton = Array.from(container.querySelectorAll("button")).find(
      (button) =>
        button.getAttribute("aria-expanded") === null &&
        button.querySelector("svg") !== null
    );
    expect(addButton).toBeDefined();
    act(() => {
      addButton!.click();
    });
    expect($styles.get().get(durationKey)?.value).toEqual({
      type: "layers",
      value: [
        { type: "unit", unit: "s", value: 2 },
        { type: "unit", unit: "s", value: 0 },
        { type: "unit", unit: "s", value: 0 },
      ],
    });
  });

  test("deleting a local animation removes responsive @keyframes breakpoint overrides and clears stale animation shorthand on rename", async () => {
    setupProject();
    const localName = "-a1b2c3d4";
    const baseKf: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: `@keyframes ${localName}`,
      value: kfValue,
    };
    const mobileKf: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "mobile",
      property: `@keyframes ${localName}`,
      value: kfValue,
    };
    const globalShorthandDecl: StyleDecl = {
      styleSourceId: "parent-local",
      breakpointId: "base",
      property: "animation" as StyleDecl["property"],
      value: { type: "unparsed", value: "fadeIn 1s ease" },
    };
    const globalVarShorthandDecl: StyleDecl = {
      styleSourceId: "body-local",
      breakpointId: "base",
      property: "animation" as StyleDecl["property"],
      value: { type: "unparsed", value: "fadeIn var(--dur)" },
    };
    const nextStyles = new Map($styles.get());
    nextStyles.set(getStyleDeclKey(baseKf), baseKf);
    nextStyles.set(getStyleDeclKey(mobileKf), mobileKf);
    nextStyles.set(getStyleDeclKey(globalShorthandDecl), globalShorthandDecl);
    nextStyles.set(
      getStyleDeclKey(globalVarShorthandDecl),
      globalVarShorthandDecl
    );
    $styles.set(nextStyles);

    // 1. Renaming global keyframe via KeyframesSection panel dismiss (outside click / unmount)
    //    commits the rename while preserving the stable internal ID, deletes the stale expanded
    //    `animation` shorthand on parent-local, and rewrites the var()-containing shorthand on body-local.
    selectInstance([ROOT_INSTANCE_ID]);
    const kfContainer = renderSection(<KeyframesSection />);
    const kfTrigger = kfContainer.querySelector<HTMLButtonElement>(
      'button[aria-haspopup="dialog"]'
    )!;
    await act(async () => {
      kfTrigger.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    const globalNameInput = Array.from(
      document.body.querySelectorAll<HTMLInputElement>("input")
    ).find((input) => input.value === "fadeIn")!;
    expect(globalNameInput).toBeDefined();
    act(() => {
      setInputValue(globalNameInput, "fadeRenamed");
    });
    // Dismiss FloatingPanel via outside pointerdown without blurring (while KeyframesSection stays mounted).
    await act(async () => {
      document.body.dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true, cancelable: true })
      );
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    // Panel must stay closed.
    expect(
      Array.from(
        document.body.querySelectorAll<HTMLInputElement>("input")
      ).find((input) => input.value === "fadeRenamed")
    ).toBeUndefined();
    const renamedRootDecl = $styles
      .get()
      .get("root-local:base:@keyframes -a1b2c3d4:");
    expect(
      renamedRootDecl !== undefined &&
        isGlobalKeyframesValue(renamedRootDecl.value)
        ? renamedRootDecl.value.name
        : undefined
    ).toBe("fadeRenamed");
    expect($styles.get().has(getStyleDeclKey(globalShorthandDecl))).toBe(false);
    expect(
      $styles.get().get("parent-local:base:animationName:")?.value
    ).toEqual({
      type: "unparsed",
      value: "fadeRenamed",
    });
    expect(
      $styles.get().get(getStyleDeclKey(globalVarShorthandDecl))?.value
    ).toEqual({
      type: "unparsed",
      value: "fadeRenamed var(--dur)",
    });

    // 2. Deleting a local animation removes both base and mobile @keyframes declarations.
    const animDecl: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationName",
      value: {
        type: "layers",
        value: [{ type: "unparsed", value: localName }],
      },
    };
    const updatedStyles = new Map($styles.get());
    updatedStyles.set(getStyleDeclKey(animDecl), animDecl);
    $styles.set(updatedStyles);
    selectInstance(["childId", "parentId", "bodyId"]);

    const animContainer = renderSection(<AnimationsSection />);
    const rowDeleteButton = animContainer
      .querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')
      ?.parentElement?.querySelectorAll("button")[2];
    expect(rowDeleteButton).toBeDefined();
    act(() => {
      rowDeleteButton!.click();
    });
    expect($styles.get().has(getStyleDeclKey(baseKf))).toBe(false);
    expect($styles.get().has(getStyleDeclKey(mobileKf))).toBe(false);
  });

  test("truncates excess playback layers on add/delete and deletes single-animation longhand on clear", async () => {
    setupProject();
    const animDecl: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationName",
      value: {
        type: "layers",
        value: [{ type: "unparsed", value: "fadeIn" }],
      },
    };
    const excessDurationDecl: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationDuration",
      value: {
        type: "layers",
        value: [
          { type: "unit", unit: "s", value: 1 },
          { type: "unit", unit: "s", value: 2 },
        ],
      },
    };
    const nextStyles = new Map($styles.get());
    nextStyles.set(getStyleDeclKey(animDecl), animDecl);
    nextStyles.set(getStyleDeclKey(excessDurationDecl), excessDurationDecl);
    $styles.set(nextStyles);
    selectInstance(["childId", "parentId", "bodyId"]);

    const container = renderSection(<AnimationsSection />);
    const addButton = Array.from(container.querySelectorAll("button")).find(
      (button) =>
        button.getAttribute("aria-expanded") === null &&
        button.querySelector("svg") !== null
    )!;
    act(() => addButton.click());
    expect(
      $styles.get().get(getStyleDeclKey(excessDurationDecl))?.value
    ).toEqual({
      type: "layers",
      value: [
        { type: "unit", unit: "s", value: 1 },
        { type: "unit", unit: "s", value: 0 },
      ],
    });

    // Restore excess duration on a single entry, then delete the sole animation -> deletes duration cleanly.
    const singleWithExcess = new Map($styles.get());
    singleWithExcess.set(getStyleDeclKey(animDecl), animDecl);
    singleWithExcess.set(
      getStyleDeclKey(excessDurationDecl),
      excessDurationDecl
    );
    act(() => $styles.set(singleWithExcess));

    const deleteButton = container
      .querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')
      ?.parentElement?.querySelectorAll("button")[2];
    act(() => deleteButton!.click());
    expect($styles.get().has(getStyleDeclKey(excessDurationDecl))).toBe(false);

    // Clearing a playback input on a single animation deletes the declaration instead of setting 0s.
    const singleDurationDecl: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationDuration",
      value: { type: "layers", value: [{ type: "unit", unit: "s", value: 3 }] },
    };
    const singleState = new Map($styles.get());
    singleState.set(getStyleDeclKey(animDecl), animDecl);
    singleState.set(getStyleDeclKey(singleDurationDecl), singleDurationDecl);
    act(() => $styles.set(singleState));

    const trigger = container.querySelector<HTMLButtonElement>(
      'button[aria-haspopup="dialog"]'
    )!;
    await act(async () => {
      trigger.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    const durationInput = document.body.querySelector<HTMLInputElement>(
      'input[name="animation-duration"]'
    )!;
    act(() => {
      durationInput.focus();
      setInputValue(durationInput, "");
      durationInput.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });
    expect($styles.get().has(getStyleDeclKey(singleDurationDecl))).toBe(false);
  });

  test("Global Root Keyframes section header indicates source color and resets only active style source definitions", async () => {
    setupProject();
    $styleSources.set(
      new Map($styleSources.get()).set("root-token", {
        type: "token",
        id: "root-token",
        name: "Theme",
      })
    );
    $styleSourceSelections.set(
      new Map($styleSourceSelections.get()).set(ROOT_INSTANCE_ID, {
        instanceId: ROOT_INSTANCE_ID,
        values: ["root-token", "root-local"],
      })
    );
    const tokenBaseFadeIn: StyleDecl = {
      styleSourceId: "root-token",
      breakpointId: "base",
      property: "@keyframes -a1b2c3d4",
      value: { ...kfValue, name: "fadeIn" },
    };
    const tokenBaseInherited: StyleDecl = {
      styleSourceId: "root-token",
      breakpointId: "base",
      property: "@keyframes -b2c3d4e5",
      value: { ...kfValue, name: "tokenOnly" },
    };
    const localBaseFadeIn: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes -a1b2c3d4",
      value: { ...kfValue, name: "fadeIn" },
    };
    const localBaseSlideUp: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes -c3d4e5f6",
      value: { ...kfValue, name: "slideUp" },
    };
    const localMobileOnly: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "mobile",
      property: "@keyframes -d4e5f6a7",
      value: { ...kfValue, name: "mobileOnly" },
    };
    const localPrivateKf: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes -e5f6a7b8",
      value: kfValue,
    };
    $styles.set(
      new Map(
        [
          tokenBaseFadeIn,
          tokenBaseInherited,
          localBaseFadeIn,
          localBaseSlideUp,
          localMobileOnly,
          localPrivateKf,
        ].map((decl) => [getStyleDeclKey(decl), decl])
      )
    );
    selectInstance([ROOT_INSTANCE_ID]);
    // Reset stays stateless even when a state is selected on Global Root
    $selectedStyleState.set(":hover");

    const container = renderSection(
      <>
        <KeyframesSection />
        <Label color="local" data-ref="local">
          Local
        </Label>
        <Label color="remote" data-ref="remote">
          Remote
        </Label>
        <Label color="overwritten" data-ref="overwritten">
          Overwritten
        </Label>
      </>
    );
    const getHeaderLabel = () => {
      const label = Array.from(
        container.querySelectorAll<HTMLButtonElement>("button")
      ).find((button) => button.textContent === "Keyframes");
      expect(label).toBeDefined();
      return label!;
    };
    const getRefBackground = (color: "local" | "remote" | "overwritten") =>
      getComputedStyle(
        container.querySelector<HTMLElement>(`[data-ref="${color}"]`)!
      ).backgroundColor;

    // 1. On mobile with root-local active: local color, Alt+click clears only mobile local definition
    act(() => {
      $selectedBreakpointId.set("mobile");
    });
    const headerLabel = getHeaderLabel();
    await vi.waitFor(() => {
      expect(getComputedStyle(headerLabel).backgroundColor).toBe(
        getRefBackground("local")
      );
    });
    act(() => {
      headerLabel.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          altKey: true,
        })
      );
    });
    expect($styles.get().has(getStyleDeclKey(localMobileOnly))).toBe(false);
    expect($styles.get().has(getStyleDeclKey(localBaseFadeIn))).toBe(true);
    expect($styles.get().has(getStyleDeclKey(localBaseSlideUp))).toBe(true);
    expect($styles.get().has(getStyleDeclKey(tokenBaseInherited))).toBe(true);
    await vi.waitFor(() => {
      expect(getComputedStyle(headerLabel).backgroundColor).toBe(
        getRefBackground("remote")
      );
    });

    // 2. On base with root-local active: tooltip Reset clears root-local global keyframes only
    act(() => {
      $selectedBreakpointId.set("base");
    });
    await vi.waitFor(() => {
      expect(getComputedStyle(headerLabel).backgroundColor).toBe(
        getRefBackground("local")
      );
    });
    act(() => headerLabel.click());
    const resetButton = Array.from(
      document.body.querySelectorAll<HTMLButtonElement>("button")
    ).find((button) => button.textContent?.includes("Reset value"));
    expect(resetButton).toBeDefined();
    expect(resetButton?.disabled).toBe(false);
    act(() => resetButton!.click());

    expect($styles.get().has(getStyleDeclKey(localBaseFadeIn))).toBe(false);
    expect($styles.get().has(getStyleDeclKey(localBaseSlideUp))).toBe(false);
    expect($styles.get().has(getStyleDeclKey(tokenBaseFadeIn))).toBe(true);
    expect($styles.get().has(getStyleDeclKey(tokenBaseInherited))).toBe(true);
    expect($styles.get().has(getStyleDeclKey(localPrivateKf))).toBe(true);

    // Header now reflects remote source color, has no Reset button, and ignores Alt+click
    await vi.waitFor(() => {
      expect(getComputedStyle(headerLabel).backgroundColor).toBe(
        getRefBackground("remote")
      );
    });
    act(() => headerLabel.click());
    expect(
      Array.from(
        document.body.querySelectorAll<HTMLButtonElement>("button")
      ).find((button) => button.textContent?.includes("Reset value"))
    ).toBeUndefined();
    act(() => {
      headerLabel.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          altKey: true,
        })
      );
    });
    expect($styles.get().has(getStyleDeclKey(tokenBaseFadeIn))).toBe(true);
    expect($styles.get().has(getStyleDeclKey(tokenBaseInherited))).toBe(true);

    // 3. Overwritten source: root-token active while root-local overrides fadeIn
    act(() => {
      $styles.set(
        new Map($styles.get()).set(
          getStyleDeclKey(localBaseFadeIn),
          localBaseFadeIn
        )
      );
      $selectedStyleSources.set(new Map([[ROOT_INSTANCE_ID, "root-token"]]));
    });
    await vi.waitFor(() => {
      expect(getComputedStyle(headerLabel).backgroundColor).toBe(
        getRefBackground("overwritten")
      );
    });
    act(() => {
      headerLabel.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          altKey: true,
        })
      );
    });
    expect($styles.get().has(getStyleDeclKey(tokenBaseFadeIn))).toBe(false);
    expect($styles.get().has(getStyleDeclKey(tokenBaseInherited))).toBe(false);
    expect($styles.get().has(getStyleDeclKey(localBaseFadeIn))).toBe(true);
    await vi.waitFor(() => {
      expect(getComputedStyle(headerLabel).backgroundColor).toBe(
        getRefBackground("remote")
      );
    });

    // 4. Readonly mode disables reset
    act(() => {
      $selectedStyleSources.set(new Map([[ROOT_INSTANCE_ID, "root-local"]]));
    });
    const readonlyContainer = renderSection(
      <ReadonlyProvider value={true}>
        <KeyframesSection />
      </ReadonlyProvider>
    );
    const readonlyHeader = Array.from(
      readonlyContainer.querySelectorAll<HTMLButtonElement>("button")
    ).find((button) => button.textContent === "Keyframes")!;
    act(() => {
      readonlyHeader.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          altKey: true,
        })
      );
    });
    expect($styles.get().has(getStyleDeclKey(localBaseFadeIn))).toBe(true);
    act(() => readonlyHeader.click());
    const readonlyResetButton = Array.from(
      document.body.querySelectorAll<HTMLButtonElement>("button")
    ).find((button) => button.textContent?.includes("Reset value"));
    expect(readonlyResetButton?.disabled).toBe(true);
  });

  test("resetting Name on a single animation preserves playback properties and cleans up only unreferenced local keyframes", async () => {
    setupProject();
    const childLocalName: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationName",
      value: {
        type: "layers",
        value: [{ type: "unparsed", value: "-c3d4e5f6" }],
      },
    };
    const childLocalKeyframes: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "@keyframes -c3d4e5f6",
      value: kfValue,
    };
    const childDuration: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationDuration",
      value: { type: "layers", value: [{ type: "unit", unit: "s", value: 1 }] },
    };
    const childEasing: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationTimingFunction",
      value: { type: "layers", value: [{ type: "keyword", value: "ease-in" }] },
    };
    const childDelay: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationDelay",
      value: {
        type: "layers",
        value: [{ type: "unit", unit: "ms", value: 200 }],
      },
    };
    const nextStyles = new Map($styles.get());
    for (const decl of [
      childLocalName,
      childLocalKeyframes,
      childDuration,
      childEasing,
      childDelay,
    ]) {
      nextStyles.set(getStyleDeclKey(decl), decl);
    }
    $styles.set(nextStyles);
    selectInstance(["childId", "parentId", "bodyId"]);

    const container = renderSection(<AnimationsSection />);
    const openFirstEditor = async () => {
      const trigger = container.querySelector<HTMLButtonElement>(
        'button[aria-haspopup="dialog"]'
      )!;
      expect(trigger).not.toBeNull();
      await act(async () => {
        trigger.click();
        await new Promise((resolve) => requestAnimationFrame(resolve));
      });
    };
    const clickResetName = () => {
      const nameLabel = Array.from(
        document.body.querySelectorAll<HTMLButtonElement>("button")
      ).find((button) => button.textContent === "Name");
      expect(nameLabel).toBeDefined();
      act(() => nameLabel!.click());
      const resetButton = Array.from(
        document.body.querySelectorAll<HTMLButtonElement>("button")
      ).find((button) => button.textContent?.includes("Reset value"));
      expect(resetButton).toBeDefined();
      act(() => resetButton!.click());
    };

    // 1. Unreferenced generated local keyframe: cleaned up, playback properties preserved
    expect($styles.get().has(getStyleDeclKey(childLocalKeyframes))).toBe(true);
    await openFirstEditor();
    clickResetName();
    expect($styles.get().has(getStyleDeclKey(childLocalName))).toBe(false);
    expect($styles.get().has(getStyleDeclKey(childLocalKeyframes))).toBe(false);
    expect($styles.get().get(getStyleDeclKey(childDuration))?.value).toEqual(
      childDuration.value
    );
    expect($styles.get().get(getStyleDeclKey(childEasing))?.value).toEqual(
      childEasing.value
    );
    expect($styles.get().get(getStyleDeclKey(childDelay))?.value).toEqual(
      childDelay.value
    );

    // 2. Global keyframe: animationName removed, playback preserved, global @keyframes untouched
    const childGlobalName: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationName",
      value: {
        type: "layers",
        value: [{ type: "unparsed", value: "fadeIn" }],
      },
    };
    act(() => {
      $styles.set(
        new Map($styles.get()).set(
          getStyleDeclKey(childGlobalName),
          childGlobalName
        )
      );
    });
    await openFirstEditor();
    clickResetName();
    expect($styles.get().has(getStyleDeclKey(childGlobalName))).toBe(false);
    expect($styles.get().has("root-local:base:@keyframes -a1b2c3d4:")).toBe(
      true
    );
    expect($styles.get().get(getStyleDeclKey(childDuration))?.value).toEqual(
      childDuration.value
    );

    // 3. Local keyframe referenced elsewhere (another style source): @keyframes preserved
    const sharedKf: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "@keyframes -b2c3d4e5",
      value: kfValue,
    };
    const childSharedName: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationName",
      value: {
        type: "layers",
        value: [{ type: "unparsed", value: "-b2c3d4e5" }],
      },
    };
    const parentRef: StyleDecl = {
      styleSourceId: "parent-local",
      breakpointId: "base",
      property: "animationName",
      value: {
        type: "layers",
        value: [{ type: "unparsed", value: "-b2c3d4e5" }],
      },
    };
    act(() => {
      const updated = new Map($styles.get());
      updated.set(getStyleDeclKey(sharedKf), sharedKf);
      updated.set(getStyleDeclKey(childSharedName), childSharedName);
      updated.set(getStyleDeclKey(parentRef), parentRef);
      $styles.set(updated);
    });
    await openFirstEditor();
    clickResetName();
    expect($styles.get().has(getStyleDeclKey(childSharedName))).toBe(false);
    expect($styles.get().has(getStyleDeclKey(sharedKf))).toBe(true);
    expect($styles.get().get(getStyleDeclKey(childDuration))?.value).toEqual(
      childDuration.value
    );
  });

  test("resetting Name in a multi-animation list resets only that animation-name layer and preserves all playback properties and other entries", async () => {
    setupProject();
    const kfFirst: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "@keyframes -a1b2c3d4",
      value: kfValue,
    };
    const kfSecond: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "@keyframes -b2c3d4e5",
      value: kfValue,
    };
    const multiName: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationName",
      value: {
        type: "layers",
        value: [
          { type: "unparsed", value: "-a1b2c3d4" },
          { type: "unparsed", value: "-b2c3d4e5" },
        ],
      },
    };
    const multiDuration: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationDuration",
      value: {
        type: "layers",
        value: [
          { type: "unit", unit: "s", value: 1 },
          { type: "unit", unit: "s", value: 2 },
        ],
      },
    };
    const multiEasing: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationTimingFunction",
      value: {
        type: "layers",
        value: [
          { type: "keyword", value: "ease-in" },
          { type: "keyword", value: "linear" },
        ],
      },
    };
    const multiDelay: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationDelay",
      value: {
        type: "layers",
        value: [
          { type: "unit", unit: "ms", value: 100 },
          { type: "unit", unit: "ms", value: 300 },
        ],
      },
    };
    const nextStyles = new Map($styles.get());
    for (const decl of [
      kfFirst,
      kfSecond,
      multiName,
      multiDuration,
      multiEasing,
      multiDelay,
    ]) {
      nextStyles.set(getStyleDeclKey(decl), decl);
    }
    $styles.set(nextStyles);
    selectInstance(["childId", "parentId", "bodyId"]);

    const container = renderSection(<AnimationsSection />);
    const firstTrigger = container.querySelectorAll<HTMLButtonElement>(
      'button[aria-haspopup="dialog"]'
    )[0];
    expect(firstTrigger).toBeDefined();
    await act(async () => {
      firstTrigger!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    const nameLabel = Array.from(
      document.body.querySelectorAll<HTMLButtonElement>("button")
    ).find((button) => button.textContent === "Name")!;
    expect(nameLabel).toBeDefined();
    act(() => nameLabel.click());
    const resetButton = Array.from(
      document.body.querySelectorAll<HTMLButtonElement>("button")
    ).find((button) => button.textContent?.includes("Reset value"))!;
    expect(resetButton).toBeDefined();
    act(() => resetButton.click());

    // Only layer 0 animation-name resets to none; all playback layers and entry 1 remain intact
    expect($styles.get().get(getStyleDeclKey(multiName))?.value).toEqual({
      type: "layers",
      value: [
        { type: "keyword", value: "none" },
        { type: "unparsed", value: "-b2c3d4e5" },
      ],
    });
    expect($styles.get().get(getStyleDeclKey(multiDuration))?.value).toEqual(
      multiDuration.value
    );
    expect($styles.get().get(getStyleDeclKey(multiEasing))?.value).toEqual(
      multiEasing.value
    );
    expect($styles.get().get(getStyleDeclKey(multiDelay))?.value).toEqual(
      multiDelay.value
    );
    expect($styles.get().has(getStyleDeclKey(kfFirst))).toBe(false);
    expect($styles.get().has(getStyleDeclKey(kfSecond))).toBe(true);

    // When both layers reference the same local keyframe, resetting layer 0 preserves the shared @keyframes
    act(() => {
      $styles.set(
        new Map($styles.get()).set(getStyleDeclKey(multiName), {
          ...multiName,
          value: {
            type: "layers",
            value: [
              { type: "unparsed", value: "-b2c3d4e5" },
              { type: "unparsed", value: "-b2c3d4e5" },
            ],
          },
        })
      );
    });
    const resetAgainLabel = Array.from(
      document.body.querySelectorAll<HTMLButtonElement>("button")
    ).find((button) => button.textContent === "Name")!;
    act(() => {
      resetAgainLabel.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          altKey: true,
        })
      );
    });
    expect($styles.get().get(getStyleDeclKey(multiName))?.value).toEqual({
      type: "layers",
      value: [
        { type: "keyword", value: "none" },
        { type: "unparsed", value: "-b2c3d4e5" },
      ],
    });
    expect($styles.get().has(getStyleDeclKey(kfSecond))).toBe(true);
  });

  test("shows error tooltips for invalid syntax and duplicate names while allowing ordinary hash-looking and ws-kf-* global names", async () => {
    setupProject();
    selectInstance([ROOT_INSTANCE_ID]);

    const container = renderSection(<KeyframesSection />);
    const fadeInTrigger = Array.from(
      container.querySelectorAll<HTMLButtonElement>(
        'button[aria-haspopup="dialog"]'
      )
    ).find((button) => button.textContent?.includes("fadeIn"));
    expect(fadeInTrigger).toBeDefined();

    await act(async () => {
      fadeInTrigger!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    const nameLabel = Array.from(document.body.querySelectorAll("label")).find(
      (label) => label.textContent === "Name" && label.htmlFor !== ""
    );
    expect(nameLabel).toBeDefined();
    const nameInput = document.getElementById(
      nameLabel!.htmlFor
    ) as HTMLInputElement | null;
    expect(nameInput).not.toBeNull();

    const getErrorTooltipText = () =>
      document.body.querySelector('[role="tooltip"]')?.textContent ?? null;
    const getRootFadeName = () => {
      const decl = $styles.get().get("root-local:base:@keyframes -a1b2c3d4:");
      return decl !== undefined && isGlobalKeyframesValue(decl.value)
        ? decl.value.name
        : undefined;
    };

    // Product contract: exact approved user-facing error copy.
    const syntaxError =
      "Use a CSS identifier, such as `fade-in`. Spaces and reserved names such as `none`, `default`, and `inherit` aren’t allowed.";
    const duplicateError = "A global keyframe with this name already exists.";

    // 1. Invalid syntax (spaces) via Enter shows syntax error tooltip and preserves draft text
    act(() => {
      nameInput!.focus();
      setInputValue(nameInput!, "fade in");
      nameInput!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });
    await vi.waitFor(() => {
      expect(getErrorTooltipText()).toBe(syntaxError);
    });
    expect(nameInput!.value).toBe("fade in");
    expect(nameInput!.getAttribute("data-color")).toBe("error");
    expect(getRootFadeName()).toBe("fadeIn");

    // 2. Editing clears error; reserved CSS name via blur shows syntax error tooltip
    act(() => {
      setInputValue(nameInput!, "none");
    });
    await vi.waitFor(() => {
      expect(getErrorTooltipText()).toBeNull();
    });
    expect(nameInput!.getAttribute("data-color")).toBeNull();
    act(() => {
      nameInput!.blur();
    });
    await vi.waitFor(() => {
      expect(getErrorTooltipText()).toBe(syntaxError);
    });
    expect(nameInput!.value).toBe("none");
    expect(getRootFadeName()).toBe("fadeIn");

    // 3. Existing global keyframe name shows duplicate-specific tooltip
    act(() => {
      nameInput!.focus();
      setInputValue(nameInput!, "hiddenGlobal");
      nameInput!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });
    await vi.waitFor(() => {
      expect(getErrorTooltipText()).toBe(duplicateError);
    });
    expect(nameInput!.value).toBe("hiddenGlobal");
    expect(getRootFadeName()).toBe("fadeIn");

    // 4. Escape reverts to current name and dismisses error tooltip
    act(() => {
      nameInput!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      );
    });
    await vi.waitFor(() => {
      expect(getErrorTooltipText()).toBeNull();
    });
    expect(nameInput!.value).toBe("fadeIn");
    expect(nameInput!.getAttribute("data-color")).toBeNull();

    // 5. Ordinary hash-looking global names and ws-kf-* prefix commit cleanly on the same stable ID
    for (const allowedName of [
      "fade-in-a1b2c3d4",
      "-a1b2c3d4",
      "ws-kf-custom",
      "fade-in",
    ]) {
      act(() => {
        nameInput!.focus();
        setInputValue(nameInput!, allowedName);
        nameInput!.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
        );
      });
      expect(getErrorTooltipText()).toBeNull();
      expect(getRootFadeName()).toBe(allowedName);
      expect(container.textContent).toContain(allowedName);
    }
  });

  test("shows syntax error tooltip in Animations keyframe-name input while preserving revert and selection behavior", async () => {
    setupProject();
    selectInstance(["childId", "parentId", "bodyId"]);

    const container = renderSection(<AnimationsSection />);
    const addButton = Array.from(container.querySelectorAll("button")).find(
      (button) =>
        button.getAttribute("aria-expanded") === null &&
        button.querySelector("svg") !== null
    );
    expect(addButton).toBeDefined();
    act(() => addButton!.click());

    const animationTrigger = container.querySelector<HTMLButtonElement>(
      'button[aria-haspopup="dialog"]'
    );
    expect(animationTrigger).not.toBeNull();
    await act(async () => {
      animationTrigger!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    const nameInput = document.body.querySelector<HTMLInputElement>(
      'input[name="animation-name"]'
    );
    expect(nameInput).not.toBeNull();
    expect(nameInput!.value).toBe("Animation 1");

    const getChildAnimationName = () => {
      const decl = Array.from($styles.get().values()).find(
        (styleDecl) =>
          styleDecl.styleSourceId === "child-local" &&
          styleDecl.breakpointId === "base" &&
          styleDecl.property === "animationName"
      );
      return decl?.value.type === "layers" &&
        decl.value.value[0]?.type === "unparsed"
        ? decl.value.value[0].value
        : undefined;
    };
    const originalId = getChildAnimationName();
    expect(originalId).toMatch(/^k[0-9a-z]+$/);

    const getErrorTooltipText = () =>
      document.body.querySelector('[role="tooltip"]')?.textContent ?? null;

    // Product contract: exact approved user-facing syntax error copy.
    const syntaxError =
      "Use a CSS identifier, such as `fade-in`. Spaces and reserved names such as `none`, `default`, and `inherit` aren’t allowed.";

    // 1. Invalid syntax (space) on local animation shows tooltip, reverts input, and preserves local keyframe
    act(() => {
      nameInput!.focus();
      setInputValue(nameInput!, "Hero fade");
      nameInput!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });
    await vi.waitFor(() => {
      expect(getErrorTooltipText()).toBe(syntaxError);
    });
    expect(nameInput!.value).toBe("Animation 1");
    expect(nameInput!.getAttribute("data-color")).toBe("error");
    expect(getChildAnimationName()).toBe(originalId);

    // 2. Typing clears tooltip; valid non-global identifier reverts without renaming local keyframe
    act(() => {
      setInputValue(nameInput!, "Hero-fade");
    });
    await vi.waitFor(() => {
      expect(getErrorTooltipText()).toBeNull();
    });
    expect(nameInput!.getAttribute("data-color")).toBeNull();
    act(() => {
      nameInput!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });
    expect(getChildAnimationName()).toBe(originalId);
    expect(nameInput!.value).toBe("Animation 1");
    expect(getErrorTooltipText()).toBeNull();

    // 3. Reserved CSS keyword via blur shows syntax error tooltip and reverts to current label
    act(() => {
      nameInput!.focus();
      setInputValue(nameInput!, "inherit");
      nameInput!.blur();
    });
    await vi.waitFor(() => {
      expect(getErrorTooltipText()).toBe(syntaxError);
    });
    expect(nameInput!.value).toBe("Animation 1");
    expect(getChildAnimationName()).toBe(originalId);

    // 4. Escape clears error tooltip
    act(() => {
      nameInput!.focus();
      nameInput!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      );
    });
    await vi.waitFor(() => {
      expect(getErrorTooltipText()).toBeNull();
    });
    expect(nameInput!.getAttribute("data-color")).toBeNull();

    // 5. Selecting global keyframe works; unknown valid identifier reverts without syntax error
    act(() => {
      nameInput!.focus();
      setInputValue(nameInput!, "fadeIn");
      nameInput!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });
    expect(getChildAnimationName()).toBe("fadeIn");
    expect(nameInput!.value).toBe("fadeIn");
    expect(getErrorTooltipText()).toBeNull();

    act(() => {
      nameInput!.focus();
      setInputValue(nameInput!, "unknownGlobal");
      nameInput!.blur();
    });
    expect(nameInput!.value).toBe("fadeIn");
    expect(getChildAnimationName()).toBe("fadeIn");
    expect(getErrorTooltipText()).toBeNull();

    // 6. Invalid syntax while global keyframe is selected shows tooltip and preserves selection
    act(() => {
      nameInput!.focus();
      setInputValue(nameInput!, "bad name");
      nameInput!.blur();
    });
    await vi.waitFor(() => {
      expect(getErrorTooltipText()).toBe(syntaxError);
    });
    expect(nameInput!.value).toBe("fadeIn");
    expect(getChildAnimationName()).toBe("fadeIn");

    // 7. Selecting local option from the combobox clears tooltip and switches back to local keyframes
    const toggleButton =
      nameInput!.parentElement?.querySelector<HTMLButtonElement>("button");
    expect(toggleButton).not.toBeNull();
    act(() => {
      toggleButton!.click();
    });
    const localOption = Array.from(
      document.body.querySelectorAll<HTMLLIElement>('[role="option"]')
    ).find((option) => option.textContent === "Animation 1");
    expect(localOption).toBeDefined();
    await act(async () => {
      localOption!.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    await vi.waitFor(() => {
      expect(getErrorTooltipText()).toBeNull();
    });
    const switchedBackId = getChildAnimationName();
    expect(switchedBackId).toMatch(/^k[0-9a-z]+$/);
    const switchedBackDecl = $styles.get().get(
      getStyleDeclKey({
        styleSourceId: "child-local",
        breakpointId: "base",
        property: `@keyframes ${switchedBackId}`,
      })
    );
    expect(
      switchedBackDecl !== undefined &&
        isLocalKeyframesValue(switchedBackDecl.value)
    ).toBe(true);
  });

  test("marks root token global keyframe as overwritten when a later root source overrides the same authored name under a different internal ID", () => {
    const tokenKeyframes: KeyframesValue = {
      type: "keyframes",
      name: "fadeIn",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0.1 } },
        },
        {
          offset: 1,
          styles: { opacity: { type: "unit", unit: "number", value: 1 } },
        },
      ],
    };
    const localKeyframes: KeyframesValue = {
      type: "keyframes",
      name: "fadeIn",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0.6 } },
        },
        {
          offset: 1,
          styles: { opacity: { type: "unit", unit: "number", value: 1 } },
        },
      ],
    };
    const tokenDecl: StyleDecl = {
      styleSourceId: "root-token",
      breakpointId: "base",
      property: "@keyframes ktoken1",
      value: tokenKeyframes,
    };
    const localDecl: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes klocal2",
      value: localKeyframes,
    };

    setupProject();
    $styleSources.set(
      new Map([
        ["root-token", { id: "root-token", type: "token", name: "Theme" }],
        ["root-local", { id: "root-local", type: "local" }],
        ["body-local", { id: "body-local", type: "local" }],
        ["parent-local", { id: "parent-local", type: "local" }],
        ["child-local", { id: "child-local", type: "local" }],
      ])
    );
    $styleSourceSelections.set(
      new Map([
        [
          ROOT_INSTANCE_ID,
          {
            instanceId: ROOT_INSTANCE_ID,
            values: ["root-token", "root-local"],
          },
        ],
        ["bodyId", { instanceId: "bodyId", values: ["body-local"] }],
        ["parentId", { instanceId: "parentId", values: ["parent-local"] }],
        ["childId", { instanceId: "childId", values: ["child-local"] }],
      ])
    );
    $styles.set(
      new Map([
        [getStyleDeclKey(tokenDecl), tokenDecl],
        [getStyleDeclKey(localDecl), localDecl],
      ])
    );
    selectInstance([ROOT_INSTANCE_ID]);
    $selectedStyleSources.set(new Map([[ROOT_INSTANCE_ID, "root-token"]]));

    const globals = $globalKeyframes.get();
    expect(globals).toHaveLength(1);
    expect(globals[0]?.id).toBe("ktoken1");
    expect(globals[0]?.property).toBe("@keyframes ktoken1");
    expect(globals[0]?.value).toEqual(tokenKeyframes);
    expect(globals[0]?.declaration.source).toMatchObject({
      name: "overwritten",
      styleSourceId: "root-local",
      breakpointId: "base",
    });

    // Render the section while root-token is selected and verify delete removes ktoken1 (not klocal2)
    const container = renderSection(<KeyframesSection />);
    const itemButtons = Array.from(
      container.querySelectorAll<HTMLButtonElement>("button")
    ).filter((button) => button.getAttribute("aria-haspopup") === null);
    // Delete button is the last action button on the single global keyframe row
    const rowDeleteButton = itemButtons.at(-1);
    expect(rowDeleteButton?.disabled).toBe(false);

    act(() => {
      rowDeleteButton?.click();
    });

    expect($styles.get().has(getStyleDeclKey(tokenDecl))).toBe(false);
    expect($styles.get().has(getStyleDeclKey(localDecl))).toBe(true);
  });
});
