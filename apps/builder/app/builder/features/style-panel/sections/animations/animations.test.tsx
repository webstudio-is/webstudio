import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, test } from "vitest";
import { EditorState } from "@codemirror/state";
import { CompletionContext } from "@codemirror/autocomplete";
import { TooltipProvider } from "@webstudio-is/design-system";
import {
  getLocalKeyframesCustomName,
  isLocalKeyframesName,
  isValidKeyframesName,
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
import { Keyframes } from "~/builder/shared/keyframes/animation-keyframes";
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
  $selectedStyleState,
  selectInstance,
} from "~/shared/nano-states";
import { $availableKeyframeNames, $globalKeyframes } from "../../shared/model";
import { CssValueInput } from "../../shared/css-value-input";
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
    property: "@keyframes fadeIn",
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
  const childLocalKf: StyleDecl = {
    styleSourceId: "child-local",
    breakpointId: "base",
    property: "@keyframes ws-kf-local1",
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

  test("shows global keyframes as CSS in Advanced and excludes them from animation suggestions", () => {
    setupProject();
    // Add invalid stateful root keyframe and non-root named keyframe to verify filtering
    const nextStyles = new Map($styles.get());
    const statefulRoot: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      state: ":hover",
      property: "@keyframes hoverGlobal",
      value: kfValue,
    };
    const nonRootNamed: StyleDecl = {
      styleSourceId: "parent-local",
      breakpointId: "base",
      property: "@keyframes leakedLocal",
      value: kfValue,
    };
    nextStyles.set(getStyleDeclKey(statefulRoot), statefulRoot);
    nextStyles.set(getStyleDeclKey(nonRootNamed), nonRootNamed);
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
    expect(isLocalKeyframesName(generatedLocalName)).toBe(true);

    // Local @keyframes must be stored stateless (state: undefined)
    const addedLocalKf = styles.find(
      (decl) =>
        decl.styleSourceId === "child-local" &&
        decl.property === `@keyframes ${generatedLocalName}`
    );
    expect(addedLocalKf).toBeDefined();
    expect(addedLocalKf?.state).toBeUndefined();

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
        value: [{ type: "unparsed", value: "ws-kf-local1" }],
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

  test("includes a validated custom name in generated local keyframes", async () => {
    setupProject();
    selectInstance(["childId", "parentId", "bodyId"]);

    const container = renderSection(
      <>
        <AnimationsSection />
        <AdvancedSection />
      </>
    );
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
    );
    expect(nameInput?.value).toBe("Animation 1");
    const originalAnimation = Array.from($styles.get().values()).find(
      (decl) =>
        decl.styleSourceId === "child-local" &&
        decl.breakpointId === "base" &&
        decl.property === "animationName"
    );
    const originalName =
      originalAnimation?.value.type === "layers" &&
      originalAnimation.value.value[0]?.type === "unparsed"
        ? originalAnimation.value.value[0].value
        : "";
    expect(isLocalKeyframesName(originalName)).toBe(true);
    const responsiveKeyframes: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "mobile",
      property: `@keyframes ${originalName}`,
      value: kfValue,
    };
    const hoverAnimation: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      state: ":hover",
      property: "animationName",
      value: {
        type: "layers",
        value: [{ type: "unparsed", value: originalName }],
      },
    };
    const shorthandAnimation: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "mobile",
      property: "animation" as StyleDecl["property"],
      value: { type: "unparsed", value: `1s ease ${originalName}` },
    };
    const stylesWithReferences = new Map($styles.get());
    for (const styleDecl of [
      responsiveKeyframes,
      hoverAnimation,
      shorthandAnimation,
    ]) {
      stylesWithReferences.set(getStyleDeclKey(styleDecl), styleDecl);
    }
    $styles.set(stylesWithReferences);

    act(() => {
      nameInput!.focus();
      setInputValue(nameInput!, "Hero fade");
      nameInput!.blur();
    });
    const afterInvalidName = Array.from($styles.get().values()).find(
      (decl) =>
        decl.styleSourceId === "child-local" &&
        decl.breakpointId === "base" &&
        decl.property === "animationName"
    );
    expect(afterInvalidName?.value).toMatchObject({
      type: "layers",
      value: [{ type: "unparsed", value: originalName }],
    });

    act(() => {
      nameInput!.focus();
      setInputValue(nameInput!, "Hero-fade");
      nameInput!.blur();
    });

    const savedAnimation = Array.from($styles.get().values()).find(
      (decl) =>
        decl.styleSourceId === "child-local" &&
        decl.breakpointId === "base" &&
        decl.property === "animationName"
    );
    const savedName =
      savedAnimation?.value.type === "layers"
        ? savedAnimation.value.value[0]
        : undefined;
    expect(savedName?.type).toBe("unparsed");
    const generatedName = savedName?.type === "unparsed" ? savedName.value : "";
    expect(generatedName).not.toBe(originalName);
    expect(getLocalKeyframesCustomName(generatedName)).toBe("Hero-fade");
    expect(isValidKeyframesName(generatedName)).toBe(true);
    expect(savedName?.type === "unparsed" ? savedName.label : undefined).toBe(
      undefined
    );
    expect(
      Array.from($styles.get().values()).some(
        (decl) =>
          decl.styleSourceId === "child-local" &&
          decl.property === `@keyframes ${generatedName}`
      )
    ).toBe(true);
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(container.querySelector(".cm-content")?.textContent).toContain(
      `@keyframes ${generatedName}`
    );
    expect(
      Array.from($styles.get().values()).some(
        (decl) =>
          decl.styleSourceId === "child-local" &&
          decl.property === `@keyframes ${originalName}`
      )
    ).toBe(false);
    expect(
      $styles.get().has(
        getStyleDeclKey({
          ...responsiveKeyframes,
          property: `@keyframes ${generatedName}`,
        })
      )
    ).toBe(true);
    expect(
      $styles.get().get(getStyleDeclKey(hoverAnimation))?.value
    ).toMatchObject({
      type: "layers",
      value: [{ type: "unparsed", value: generatedName }],
    });
    const renamedShorthandAnimationName = Array.from(
      $styles.get().values()
    ).find(
      (decl) =>
        decl.styleSourceId === "child-local" &&
        decl.breakpointId === "mobile" &&
        decl.property === "animationName"
    );
    expect(renamedShorthandAnimationName?.value).toMatchObject({
      type: "unparsed",
      value: generatedName,
    });
    expect(container.textContent).toContain("Hero-fade: 0s ease 0s");

    act(() => {
      nameInput!.focus();
      setInputValue(nameInput!, "");
      nameInput!.blur();
    });
    const clearedAnimation = Array.from($styles.get().values()).find(
      (decl) =>
        decl.styleSourceId === "child-local" &&
        decl.breakpointId === "base" &&
        decl.property === "animationName"
    );
    const clearedName =
      clearedAnimation?.value.type === "layers"
        ? clearedAnimation.value.value[0]
        : undefined;
    const clearedGeneratedName =
      clearedName?.type === "unparsed" ? clearedName.value : "";
    expect(clearedGeneratedName).not.toBe(generatedName);
    expect(getLocalKeyframesCustomName(clearedGeneratedName)).toBeUndefined();
    expect(container.textContent).toContain("Animation 1: 0s ease 0s");
  });

  test("commits custom local keyframe names to Advanced styles with open combobox suggestions and on panel dismiss", async () => {
    setupProject();
    selectInstance(["childId", "parentId", "bodyId"]);

    const container = renderSection(
      <>
        <AnimationsSection />
        <AdvancedSection />
      </>
    );
    const typeSequentially = (input: HTMLInputElement, value: string) => {
      act(() => setInputValue(input, ""));
      let current = "";
      for (const ch of value) {
        current += ch;
        act(() => setInputValue(input, current));
      }
    };
    const openAnimationPopover = async () => {
      const trigger = Array.from(
        container.querySelectorAll<HTMLButtonElement>(
          'button[aria-haspopup="dialog"]'
        )
      )[0];
      expect(trigger).toBeDefined();
      await act(async () => {
        trigger!.click();
        await new Promise((resolve) => requestAnimationFrame(resolve));
      });
      return document.body.querySelector<HTMLInputElement>(
        'input[name="animation-name"]'
      )!;
    };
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

    // 1. Typing a name that matches a global suggestion ("fade" -> "fadeIn")
    // and pressing Enter without highlighting a menu item commits the local name.
    let nameInput = await openAnimationPopover();
    act(() => nameInput.focus());
    typeSequentially(nameInput, "fade");
    act(() => {
      nameInput.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });
    await waitFrame();
    expect(container.querySelector(".cm-content")?.textContent).toMatch(
      /@keyframes ws-kf-fade-[A-Za-z0-9_-]{8}/
    );

    // 2. Typing a name that matches the current local suggestion ("fa" -> "fade")
    // and blurring commits the local name instead of clearing the input.
    act(() => nameInput.focus());
    typeSequentially(nameInput, "fa");
    act(() => {
      nameInput.blur();
    });
    await waitFrame();
    expect(nameInput.value).toBe("fa");
    expect(container.querySelector(".cm-content")?.textContent).toMatch(
      /@keyframes ws-kf-fa-[A-Za-z0-9_-]{8}/
    );

    // 3. Typing a custom name and clicking outside the floating panel commits
    // before the panel unmounts.
    act(() => nameInput.focus());
    typeSequentially(nameInput, "pulse");
    await act(async () => {
      document.body.dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true, cancelable: true })
      );
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    await waitFrame();
    const advancedAfterDismiss =
      container.querySelector(".cm-content")?.textContent ?? "";
    expect(advancedAfterDismiss).toMatch(
      /animation-name: ws-kf-pulse-[A-Za-z0-9_-]{8};/
    );
    expect(advancedAfterDismiss).toMatch(
      /@keyframes ws-kf-pulse-[A-Za-z0-9_-]{8}/
    );

    // 4. Escape discards the draft so closing the panel does not rename.
    nameInput = await openAnimationPopover();
    act(() => nameInput.focus());
    typeSequentially(nameInput, "discarded");
    act(() => {
      nameInput.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      );
    });
    expect(nameInput.value).toBe("pulse");
    await act(async () => {
      document.body.dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true, cancelable: true })
      );
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    await waitFrame();
    expect(container.querySelector(".cm-content")?.textContent).toBe(
      advancedAfterDismiss
    );

    // 5. Clicking a global suggestion prevents blur-commit and selects the global
    // keyframe instead of renaming the local keyframe to the typed prefix.
    nameInput = await openAnimationPopover();
    act(() => nameInput.focus());
    typeSequentially(nameInput, "fade");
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
    expect(advancedAfterGlobalSelect).not.toContain("ws-kf-fade-");
  });

  test("Global Root Keyframes section reuses shared editor, renames across breakpoints and references, and protects referenced delete", async () => {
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
    expect(
      Array.from($styles.get().values()).some(
        (decl) => decl.property === "@keyframes animation"
      )
    ).toBe(true);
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
    // Both base and mobile breakpoint definitions renamed and remain stateless
    expect(
      afterRename.filter(
        (decl) =>
          decl.styleSourceId === "root-local" &&
          decl.property === "@keyframes fadeSlow" &&
          decl.state === undefined
      )
    ).toHaveLength(2);
    expect(
      afterRename.some((decl) => decl.property === "@keyframes fadeIn")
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
            decl.property === "@keyframes fadeSlow" &&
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
        (decl) => decl.property === "@keyframes fadeSlow"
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
            CssValueInput={CssValueInput}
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
        value: [{ type: "unparsed", value: "ws-kf-myFade-12345678" }],
      },
    };
    const localKfDecl: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "@keyframes ws-kf-myFade-12345678",
      value: kfValue,
    };
    const nextStyles = new Map($styles.get());
    nextStyles.set(getStyleDeclKey(animationDecl), animationDecl);
    nextStyles.set(getStyleDeclKey(localKfDecl), localKfDecl);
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
      setInputValue(nameInput, "fade");
    });
    const options = Array.from(
      document.body.querySelectorAll<HTMLLIElement>('[role="option"]')
    );
    expect(options.map((el) => el.textContent)).toEqual(["myFade", "fadeIn"]);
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
    const localName = "ws-kf-box-12345678";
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
    //    commits the rename, deletes the stale expanded `animation` shorthand on parent-local,
    //    and preserves & rewrites the var()-containing `animation` shorthand on body-local.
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
    // Panel must stay closed (stale openDefinitionName closure must not re-open it).
    expect(
      Array.from(
        document.body.querySelectorAll<HTMLInputElement>("input")
      ).find((input) => input.value === "fadeRenamed")
    ).toBeUndefined();
    expect($styles.get().has("root-local:base:@keyframes fadeRenamed:")).toBe(
      true
    );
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
});
