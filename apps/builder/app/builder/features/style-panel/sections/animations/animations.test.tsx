import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, test } from "vitest";
import { EditorState } from "@codemirror/state";
import { CompletionContext } from "@codemirror/autocomplete";
import { TooltipProvider } from "@webstudio-is/design-system";
import {
  isLocalKeyframesName,
  type CssStyleMap,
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
import { preserveAssetLayers } from "~/builder/shared/css-editor/preserve-asset-layers";
import {
  blockCompletionSource,
  cssBlockLanguage,
  parseBlock,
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

  test("exposes only stateless non-local Global Root keyframes in $globalKeyframes and excludes @keyframes from Advanced", () => {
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
    expect(
      $visibleAdvancedStyleDeclarations
        .get()
        .some((decl) => decl.property.startsWith("@keyframes "))
    ).toBe(false);
  });

  test("adds local animation row with private generated keyframes, shared Keyframes editor, and separate editable row label", () => {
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

    // The animation-name value and editable keyframes share one always-visible section.
    expect(document.body.textContent).toContain("Keyframes");
    expect(document.body.textContent).toContain("0%");
    expect(document.body.textContent).toContain("100%");

    // The animation entry label is separate from the CSS animation-name.
    const nameLabel = Array.from(document.body.querySelectorAll("label")).find(
      (label) => label.textContent === "Label" && label.htmlFor !== ""
    );
    expect(nameLabel).toBeDefined();
    const nameInput = document.getElementById(
      nameLabel!.htmlFor
    ) as HTMLInputElement | null;
    expect(nameInput).not.toBeNull();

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
    ).toBe("local");

    act(() => {
      setInputValue(nameInput!, "Hero entrance");
      nameInput!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });

    const updatedAnimName = Array.from($styles.get().values()).find(
      (decl) =>
        decl.styleSourceId === "child-local" &&
        decl.property === "animationName" &&
        decl.state === ":hover"
    );
    expect(updatedAnimName?.value).toEqual({
      type: "layers",
      value: [
        {
          type: "unparsed",
          value: generatedLocalName,
          label: "Hero entrance",
        },
      ],
    });
    expect(container.textContent).toContain("Hero entrance: 1s ease 0s");
    expect(container.textContent).not.toContain(generatedLocalName);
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

  test("Global Root Keyframes section reuses shared editor, renames across breakpoints and references, and protects referenced delete", async () => {
    setupProject();
    // Add a labeled animation-name reference on childId pointing to global fadeIn
    const childAnimDecl: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationName",
      value: {
        type: "layers",
        value: [{ type: "unparsed", value: "fadeIn", label: "Card fade" }],
      },
    };
    const nextStyles = new Map($styles.get());
    nextStyles.set(getStyleDeclKey(childAnimDecl), childAnimDecl);
    $styles.set(nextStyles);

    selectInstance([ROOT_INSTANCE_ID]);
    // Even if a state is selected on Global Root, root keyframes mutations remain stateless
    $selectedStyleState.set(":hover");

    const container = renderSection(<KeyframesSection />);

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
    // Child reference updated to fadeSlow while preserving its custom row label
    const updatedChildRef = afterRename.find(
      (decl) =>
        decl.styleSourceId === "child-local" &&
        decl.property === "animationName"
    );
    expect(updatedChildRef?.value).toEqual({
      type: "layers",
      value: [{ type: "unparsed", value: "fadeSlow", label: "Card fade" }],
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

  test("autocompletes global animation names in Advanced styles and preserves row labels across Advanced CSS edits", async () => {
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

    // Editing animation-name or animation shorthand in Advanced CSS preserves labels by list position
    const stored: CssStyleMap = new Map([
      [
        "animation-name",
        {
          type: "layers",
          value: [
            { type: "unparsed", value: "fadeIn", label: "First row" },
            { type: "unparsed", value: "slideUp", label: "Second row" },
          ],
        },
      ],
    ]);
    const initialParsed = parseBlock(
      "animation-name: fadeIn, slideUp;"
    ).styleMap;
    const editedName = parseBlock(
      "animation-name: bounce, pulse, spin;"
    ).styleMap;
    const preservedName = preserveAssetLayers(
      stored,
      initialParsed,
      editedName
    );
    expect(preservedName.get("animation-name")).toEqual({
      type: "layers",
      value: [
        { type: "unparsed", value: "bounce", label: "First row" },
        { type: "unparsed", value: "pulse", label: "Second row" },
        { type: "unparsed", value: "spin" },
      ],
    });

    const editedShorthand = parseBlock(
      "animation: bounce 1s ease, pulse 2s linear;"
    ).styleMap;
    const preservedShorthand = preserveAssetLayers(
      stored,
      initialParsed,
      editedShorthand
    );
    expect(preservedShorthand.get("animation-name")).toEqual({
      type: "layers",
      value: [
        { type: "unparsed", value: "bounce", label: "First row" },
        { type: "unparsed", value: "pulse", label: "Second row" },
      ],
    });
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
});
