import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, test } from "vitest";
import { EditorState } from "@codemirror/state";
import { CompletionContext } from "@codemirror/autocomplete";
import { TooltipProvider } from "@webstudio-is/design-system";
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
import {
  $availableKeyframeNames,
  $availableKeyframes,
} from "../../shared/model";
import { CssValueInput } from "../../shared/css-value-input";
import { Keyframes } from "~/builder/shared/keyframes/animation-keyframes";
import { $visibleAdvancedStyleDeclarations } from "../advanced/stores";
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
  document.body.innerHTML = "";
});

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
  $breakpoints.set(new Map([["base", { id: "base", label: "Base" }]]));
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
    value: {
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
    },
  };
  const bodySlideUp: StyleDecl = {
    styleSourceId: "body-local",
    breakpointId: "base",
    property: "@keyframes slideUp",
    value: {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0 } },
        },
      ],
    },
  };
  const parentFadeInOverride: StyleDecl = {
    styleSourceId: "parent-local",
    breakpointId: "base",
    property: "@keyframes fadeIn",
    value: {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0.5 } },
        },
        {
          offset: 1,
          styles: { opacity: { type: "unit", unit: "number", value: 1 } },
        },
      ],
    },
  };
  $styles.set(
    new Map([
      [getStyleDeclKey(rootFadeIn), rootFadeIn],
      [getStyleDeclKey(bodySlideUp), bodySlideUp],
      [getStyleDeclKey(parentFadeInOverride), parentFadeInOverride],
    ])
  );
  $pages.set(
    createDefaultPages({ rootInstanceId: "bodyId", homePageId: "pageId" })
  );
  $selectedPageId.set("pageId");
};

const renderAnimationsSection = () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <TooltipProvider>
        <CollapsibleProvider initialOpen="*">
          <AnimationsSection />
        </CollapsibleProvider>
      </TooltipProvider>
    );
  });
  return container;
};

describe("Animations style panel section", () => {
  test("is registered directly after Transitions in style panel sections", () => {
    const keys = Array.from(sections.keys());
    const transitionsIndex = keys.indexOf("transitions");
    const animationsIndex = keys.indexOf("animations");
    expect(transitionsIndex).toBeGreaterThan(-1);
    expect(animationsIndex).toBe(transitionsIndex + 1);
  });

  test("resolves in-scope keyframes with CSS variable override semantics and excludes them from Advanced declarations", () => {
    setupProject();

    // Global root sees only root fadeIn
    selectInstance([ROOT_INSTANCE_ID]);
    expect($availableKeyframes.get().map((item) => item.name)).toEqual([
      "fadeIn",
    ]);
    expect($availableKeyframes.get()[0].value.value[0].styles.opacity).toEqual({
      type: "unit",
      unit: "number",
      value: 0,
    });
    expect(
      $visibleAdvancedStyleDeclarations
        .get()
        .some((decl) => decl.property.startsWith("@keyframes "))
    ).toBe(false);

    // Child inherits root/page/parent animations with parent overriding root fadeIn
    selectInstance(["childId", "parentId", "bodyId"]);
    const childKeyframes = $availableKeyframes.get();
    expect(childKeyframes.map((item) => item.name)).toEqual([
      "fadeIn",
      "slideUp",
    ]);
    const resolvedFadeIn = childKeyframes.find(
      (item) => item.name === "fadeIn"
    );
    expect(resolvedFadeIn?.declaration.source.instanceId).toBe("parentId");
    expect(resolvedFadeIn?.value.value[0].styles.opacity).toEqual({
      type: "unit",
      unit: "number",
      value: 0.5,
    });
  });

  test("filters available keyframe suggestions by active breakpoint, state, and hidden flag", () => {
    setupProject();
    $breakpoints.set(
      new Map([
        ["base", { id: "base", label: "Base" }],
        ["mobile", { id: "mobile", label: "Mobile", maxWidth: 767 }],
        ["desktop", { id: "desktop", label: "Desktop", minWidth: 1280 }],
      ])
    );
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
    const nextStyles = new Map($styles.get());
    const extraDecls: StyleDecl[] = [
      {
        styleSourceId: "child-local",
        breakpointId: "base",
        state: ":hover",
        property: "@keyframes hoverOnly",
        value: kfValue,
      },
      {
        styleSourceId: "child-local",
        breakpointId: "mobile",
        property: "@keyframes mobileOnly",
        value: kfValue,
      },
      {
        styleSourceId: "child-local",
        breakpointId: "base",
        property: "@keyframes hiddenAnim",
        value: { ...kfValue, hidden: true },
      },
    ];
    for (const decl of extraDecls) {
      nextStyles.set(getStyleDeclKey(decl), decl);
    }
    $styles.set(nextStyles);
    selectInstance(["childId", "parentId", "bodyId"]);

    try {
      // Base breakpoint + base state: excludes hoverOnly, mobileOnly, and hiddenAnim from suggestions
      $selectedBreakpointId.set("base");
      $selectedStyleState.set(undefined);
      expect($availableKeyframeNames.get()).toEqual(["fadeIn", "slideUp"]);

      // Base breakpoint + :hover state: includes hoverOnly + base definitions, excludes mobileOnly
      $selectedStyleState.set(":hover");
      expect($availableKeyframeNames.get()).toEqual([
        "fadeIn",
        "hoverOnly",
        "slideUp",
      ]);

      // Mobile breakpoint + base state: includes mobileOnly + base definitions, excludes hoverOnly
      $selectedStyleState.set(undefined);
      $selectedBreakpointId.set("mobile");
      expect($availableKeyframeNames.get()).toEqual([
        "fadeIn",
        "mobileOnly",
        "slideUp",
      ]);

      // Desktop (minWidth: 1280) does NOT see mobileOnly (maxWidth: 767)
      $selectedBreakpointId.set("desktop");
      expect($availableKeyframeNames.get()).toEqual(["fadeIn", "slideUp"]);
    } finally {
      $selectedStyleState.set(undefined);
      $selectedBreakpointId.set("base");
    }
  });

  test("renders always-visible animation-name control and adds named keyframe definition via + button", () => {
    setupProject();
    selectInstance(["childId", "parentId", "bodyId"]);

    const container = renderAnimationsSection();
    const animationNameInput = container.querySelector<HTMLInputElement>(
      'input[name="animation-name"]'
    );
    expect(animationNameInput).not.toBeNull();

    // Click + button in section header to add a new keyframe definition
    const buttons = Array.from(container.querySelectorAll("button"));
    const addButton = buttons.find(
      (button) =>
        button.getAttribute("data-state") !== "open" &&
        button.closest("header") !== null
    );
    const plusButton =
      addButton ??
      buttons.find(
        (button) =>
          button.getAttribute("aria-expanded") === null &&
          button.querySelector("svg") !== null
      );
    expect(plusButton).toBeDefined();

    act(() => {
      plusButton!.click();
    });

    const addedDecl = Array.from($styles.get().values()).find(
      (decl) =>
        decl.styleSourceId === "child-local" &&
        decl.property === "@keyframes animation"
    );
    expect(addedDecl).toBeDefined();
    expect(addedDecl?.value).toEqual({
      type: "keyframes",
      value: [
        { offset: 0, styles: {} },
        { offset: 1, styles: {} },
      ],
    });
    // Reused Animation Group Keyframes UI renders inside the opened FloatingPanel
    expect(document.body.textContent).toContain("Keyframes");
    expect(document.body.textContent).toContain("0%");
    expect(document.body.textContent).toContain("100%");

    // Rename newly created definition to an existing in-scope animation ("slideUp") to override it locally
    const nameLabel = Array.from(document.body.querySelectorAll("label")).find(
      (label) => label.textContent === "Name" && label.htmlFor !== ""
    );
    expect(nameLabel).toBeDefined();
    const nameInput = document.getElementById(
      nameLabel!.htmlFor
    ) as HTMLInputElement | null;
    expect(nameInput).not.toBeNull();
    expect(nameInput?.getAttribute("placeholder")).toBeNull();
    act(() => {
      const nativeValueSetter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set;
      nativeValueSetter?.call(nameInput, "slideUp");
      nameInput!.dispatchEvent(new Event("input", { bubbles: true }));
      nameInput!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });
    expect(
      Array.from($styles.get().values()).some(
        (decl) =>
          decl.styleSourceId === "child-local" &&
          decl.property === "@keyframes slideUp"
      )
    ).toBe(true);
    expect(
      Array.from($styles.get().values()).some(
        (decl) =>
          decl.styleSourceId === "child-local" &&
          decl.property === "@keyframes animation"
      )
    ).toBe(false);
    // Page-level definition remains untouched
    expect(
      Array.from($styles.get().values()).some(
        (decl) =>
          decl.styleSourceId === "body-local" &&
          decl.property === "@keyframes slideUp"
      )
    ).toBe(true);
  });

  test("autocompletes in-scope animation names in Advanced styles for animation and animation-name", async () => {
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

  test("disables real CssValueInput transform controls when Keyframes is rendered readonly", async () => {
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
