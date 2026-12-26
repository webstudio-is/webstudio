import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, test, vi } from "vitest";
import { userEvent } from "@vitest/browser/context";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { TooltipProvider } from "@webstudio-is/design-system";
import { renderData, ws } from "@webstudio-is/template";
import { createDefaultPages } from "@webstudio-is/project-build";
import type { Project } from "@webstudio-is/project";
import {
  coreMetas,
  getStyleDeclKey,
  getTagStyleId,
  ROOT_INSTANCE_ID,
  type StyleDecl,
} from "@webstudio-is/sdk";
import * as defaultMetas from "@webstudio-is/sdk-components-react/metas";
import { CollapsibleProvider } from "~/builder/shared/collapsible-section";
import { ReadonlyProvider } from "../../shared/readonly";
import { $ephemeralStyles } from "~/canvas/stores";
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
  $temporaryTagStyleId,
  selectInstance,
} from "~/shared/nano-states";
import { $settings, getSetting } from "~/builder/shared/client-settings";
import { clientSettingsStorageKey } from "~/shared/color-scheme";
import { $styleBlockEditorOpenFor } from "./style-block-editor-state";
import { CommandPanel } from "../../../command-panel/command-panel";
import {
  $commandSearch,
  closeCommandPanel,
} from "../../../command-panel/command-state";
import { Section as AdvancedSection } from "./advanced";
import { Section as AnimationsSection } from "../animations/animations";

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
  $ephemeralStyles.set([]);
  $styleBlockEditorOpenFor.set(undefined);
  $selectedStyleState.set(undefined);
  $selectedStyleSources.set(new Map());
  $temporaryTagStyleId.set(undefined);
  $selectedBreakpointId.set("base");
  $settings.set({
    ...$settings.get(),
    showGlobalKeyframes: false,
  });
  localStorage.removeItem(clientSettingsStorageKey);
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
      <ws.element ws:tag="div" ws:id="childId" />
    </ws.element>
  );
  $project.set({ id: "projectId" } as Project);
  $instances.set(data.instances);
  $breakpoints.set(
    new Map([
      ["base", { id: "base", label: "Base" }],
      ["mobile", { id: "mobile", label: "Mobile", maxWidth: 767 }],
    ])
  );
  $selectedBreakpointId.set("base");
  $settings.set({
    ...$settings.get(),
    showCascadedStyles: true,
  });
  $styleSources.set(
    new Map([
      ["root-token", { type: "token", id: "root-token", name: "RootToken" }],
      ["root-local", { type: "local", id: "root-local" }],
      [
        "locked-token",
        {
          type: "token",
          id: "locked-token",
          name: "LockedToken",
          locked: true,
        },
      ],
      ["body-local", { type: "local", id: "body-local" }],
      ["child-local", { type: "local", id: "child-local" }],
    ])
  );
  $styleSourceSelections.set(
    new Map([
      [
        ROOT_INSTANCE_ID,
        {
          instanceId: ROOT_INSTANCE_ID,
          values: ["root-token", "root-local", "locked-token"],
        },
      ],
      ["bodyId", { instanceId: "bodyId", values: ["body-local"] }],
      ["childId", { instanceId: "childId", values: ["child-local"] }],
    ])
  );
  $selectedStyleSources.set(new Map([[ROOT_INSTANCE_ID, "root-local"]]));

  const initialDecls: StyleDecl[] = [
    {
      styleSourceId: "root-token",
      breakpointId: "base",
      property: "@keyframes tokenAnim",
      value: kfValue,
    },
    {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes fadeIn",
      value: kfValue,
    },
    {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes hiddenGlobal",
      value: { ...kfValue, hidden: true },
    },
    {
      styleSourceId: "root-local",
      breakpointId: "base",
      state: ":hover",
      property: "@keyframes hoverGlobal",
      value: kfValue,
    },
    {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "@keyframes leakedGlobal",
      value: kfValue,
    },
  ];
  $styles.set(
    new Map(initialDecls.map((decl) => [getStyleDeclKey(decl), decl]))
  );
  $pages.set(
    createDefaultPages({ rootInstanceId: "bodyId", homePageId: "pageId" })
  );
  $selectedPageId.set("pageId");
};

const renderAdvanced = (options?: { readonly?: boolean }) => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <ReadonlyProvider value={options?.readonly === true}>
        <TooltipProvider>
          <CollapsibleProvider initialOpen="*">
            <AdvancedSection />
          </CollapsibleProvider>
        </TooltipProvider>
      </ReadonlyProvider>
    );
  });
  const editor = container.querySelector<HTMLElement>(".cm-content")!;
  const view = EditorView.findFromDOM(editor)!;
  return { container, view };
};

const replaceKeyframesBlockContent = (
  view: EditorView,
  nextContent: string
) => {
  const doc = view.state.doc.toString();
  const heading = "/* Keyframes */\n";
  const start = doc.indexOf(heading);
  expect(start).toBeGreaterThan(-1);
  const contentStart = start + heading.length;
  const nextHeading = doc.indexOf("\n/* ", contentStart);
  const contentEnd = nextHeading === -1 ? doc.length : nextHeading;
  act(() => {
    view.dispatch({
      changes: { from: contentStart, to: contentEnd, insert: nextContent },
    });
  });
};

const blurEditor = (view: EditorView) => {
  act(() => {
    view.contentDOM.focus();
    view.contentDOM.blur();
  });
};

describe("Advanced editable authored @keyframes", () => {
  test("creates, updates, previews, and deletes Global Root keyframes with state undefined while preserving hidden and stateful entries", () => {
    setupProject();
    selectInstance([ROOT_INSTANCE_ID]);
    // Select :hover to verify @keyframes still previews and saves with state: undefined
    $selectedStyleState.set(":hover");

    const { view } = renderAdvanced();
    const initialDoc = view.state.doc.toString();

    expect(initialDoc).toContain("/* Keyframes */\n@keyframes fadeIn {");
    expect(initialDoc).not.toContain("@keyframes hiddenGlobal");
    expect(initialDoc).not.toContain("@keyframes hoverGlobal");
    // Keyframes from non-local sources are never shown.
    expect(initialDoc).not.toContain("@keyframes tokenAnim");

    // Update fadeIn and create slideUp
    replaceKeyframesBlockContent(
      view,
      [
        "@keyframes fadeIn {",
        "  0% {",
        "    opacity: 0.3;",
        "  }",
        "  100% {",
        "    opacity: 1;",
        "  }",
        "}",
        "",
        "@keyframes slideUp {",
        "  from {",
        "    opacity: 0;",
        "  }",
        "  to {",
        "    opacity: 1;",
        "  }",
        "}",
      ].join("\n")
    );

    // Live preview emits stateless keyframes in $ephemeralStyles
    const ephemeral = $ephemeralStyles.get();
    expect(ephemeral).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          styleSourceId: "root-local",
          breakpointId: "base",
          state: undefined,
          property: "@keyframes fadeIn",
          value: expect.objectContaining({ type: "keyframes" }),
        }),
        expect.objectContaining({
          styleSourceId: "root-local",
          breakpointId: "base",
          state: undefined,
          property: "@keyframes slideUp",
          value: expect.objectContaining({ type: "keyframes" }),
        }),
      ])
    );

    // Blur to apply
    blurEditor(view);
    expect($ephemeralStyles.get()).toEqual([]);

    const savedFadeIn = $styles.get().get(
      getStyleDeclKey({
        styleSourceId: "root-local",
        breakpointId: "base",
        property: "@keyframes fadeIn",
      })
    );
    expect(savedFadeIn?.state).toBeUndefined();
    expect(
      savedFadeIn?.value.type === "keyframes"
        ? savedFadeIn.value.value[0].styles.opacity
        : undefined
    ).toEqual({ type: "unit", unit: "number", value: 0.3 });

    const savedSlideUp = $styles.get().get(
      getStyleDeclKey({
        styleSourceId: "root-local",
        breakpointId: "base",
        property: "@keyframes slideUp",
      })
    );
    expect(savedSlideUp?.state).toBeUndefined();
    expect(savedSlideUp?.value.type).toBe("keyframes");

    // Malformed edit must NOT delete existing definitions
    replaceKeyframesBlockContent(view, "@keyframes slideUp { 0% { opacity: 0;");
    blurEditor(view);
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes fadeIn",
        })
      )
    ).toBe(true);
    expect($styles.get().has(getStyleDeclKey(savedSlideUp!))).toBe(true);

    // Clear all visible keyframes -> deletes owned fadeIn & slideUp, preserves hidden, stateful, and unrelated sources
    replaceKeyframesBlockContent(view, "");
    expect($ephemeralStyles.get()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          property: "@keyframes fadeIn",
          state: undefined,
          value: expect.objectContaining({ hidden: true }),
        }),
        expect.objectContaining({
          property: "@keyframes slideUp",
          state: undefined,
          value: expect.objectContaining({ hidden: true }),
        }),
      ])
    );
    blurEditor(view);
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes fadeIn",
        })
      )
    ).toBe(false);
    expect($styles.get().has(getStyleDeclKey(savedSlideUp!))).toBe(false);
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes hiddenGlobal",
        })
      )
    ).toBe(true);
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          state: ":hover",
          property: "@keyframes hoverGlobal",
        })
      )
    ).toBe(true);
  });

  test("omits editable Keyframes group on non-root instances, tokens on Global Root, and tag style sources", () => {
    setupProject();

    // Non-root instance
    selectInstance(["childId", "bodyId"]);
    const childRender = renderAdvanced();
    expect(childRender.view.state.doc.toString()).not.toContain(
      "/* Keyframes */"
    );
    expect(childRender.view.state.doc.toString()).not.toContain(
      "@keyframes leakedGlobal"
    );
    act(() => root?.unmount());
    root = undefined;
    document.body.innerHTML = "";

    // Token attached to Global Root
    selectInstance([ROOT_INSTANCE_ID]);
    $selectedStyleSources.set(new Map([[ROOT_INSTANCE_ID, "root-token"]]));
    const tokenRender = renderAdvanced();
    expect(tokenRender.view.state.doc.toString()).not.toContain(
      "/* Keyframes */"
    );
    expect(tokenRender.view.state.doc.toString()).not.toContain(
      "@keyframes tokenAnim"
    );
    act(() => root?.unmount());
    root = undefined;
    document.body.innerHTML = "";

    // Locked token attached to Global Root
    $selectedStyleSources.set(new Map([[ROOT_INSTANCE_ID, "locked-token"]]));
    const lockedRender = renderAdvanced();
    expect(lockedRender.view.state.readOnly).toBe(true);
    expect(lockedRender.view.state.doc.toString()).not.toContain(
      "/* Keyframes */"
    );
    act(() => root?.unmount());
    root = undefined;
    document.body.innerHTML = "";

    // Tag style source
    const tagStyleId = getTagStyleId("div");
    $styleSources.set(
      new Map($styleSources.get()).set(tagStyleId, {
        type: "tag",
        id: tagStyleId,
        tag: "div",
      })
    );
    selectInstance(["childId", "bodyId"]);
    $temporaryTagStyleId.set(tagStyleId);
    $selectedStyleSources.set(new Map([["childId", tagStyleId]]));
    const tagRender = renderAdvanced();
    expect(tagRender.view.state.doc.toString()).not.toContain(
      "/* Keyframes */"
    );
  });

  test("does not show base breakpoint keyframes as owned on mobile and writes a mobile definition with the same name", () => {
    setupProject();
    $styles.set(
      new Map($styles.get()).set(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "mobile",
          property: "@keyframes mobileAnim",
        }),
        {
          styleSourceId: "root-local",
          breakpointId: "mobile",
          property: "@keyframes mobileAnim",
          value: kfValue,
        }
      )
    );
    selectInstance([ROOT_INSTANCE_ID]);
    $selectedBreakpointId.set("mobile");

    const { view } = renderAdvanced();
    const initialDoc = view.state.doc.toString();

    expect(initialDoc).not.toContain("@keyframes fadeIn {");

    replaceKeyframesBlockContent(
      view,
      "@keyframes fadeIn { 0% { opacity: 0.5; } 100% { opacity: 1; } }"
    );
    blurEditor(view);

    const mobileFadeIn = $styles.get().get(
      getStyleDeclKey({
        styleSourceId: "root-local",
        breakpointId: "mobile",
        property: "@keyframes fadeIn",
      })
    );
    const baseFadeIn = $styles.get().get(
      getStyleDeclKey({
        styleSourceId: "root-local",
        breakpointId: "base",
        property: "@keyframes fadeIn",
      })
    );
    expect(
      mobileFadeIn?.value.type === "keyframes"
        ? mobileFadeIn.value.value[0].styles.opacity
        : undefined
    ).toEqual({ type: "unit", unit: "number", value: 0.5 });
    expect(
      baseFadeIn?.value.type === "keyframes"
        ? baseFadeIn.value.value[0].styles.opacity
        : undefined
    ).toEqual({ type: "unit", unit: "number", value: 0 });
  });

  test("preserves simultaneous Local and Keyframes previews without clobbering and clears on unmount", () => {
    setupProject();
    selectInstance([ROOT_INSTANCE_ID]);

    const { view } = renderAdvanced();
    const doc = view.state.doc.toString();
    const localStart = doc.indexOf("/* Local */\n") + "/* Local */\n".length;
    act(() => {
      view.dispatch({
        changes: { from: localStart, to: localStart, insert: "color: red;" },
      });
    });
    replaceKeyframesBlockContent(
      view,
      "@keyframes fadeIn { 0% { opacity: 0.7; } 100% { opacity: 1; } }"
    );

    const ephemeral = $ephemeralStyles.get();
    expect(ephemeral).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          property: "color",
          styleSourceId: "root-local",
        }),
        expect.objectContaining({
          property: "@keyframes fadeIn",
          styleSourceId: "root-local",
          state: undefined,
        }),
      ])
    );

    // Unmounting clears ephemeral preview
    act(() => root?.unmount());
    root = undefined;
    expect($ephemeralStyles.get()).toEqual([]);
  });

  test("defaults Show global keyframes to off, toggles on with persistence, and shows read-only global definitions in inline and maximized editors", async () => {
    expect(getSetting("showGlobalKeyframes")).toBe(false);

    setupProject();
    selectInstance(["childId", "bodyId"]);

    const { container, view } = renderAdvanced();
    const initialDoc = view.state.doc.toString();

    // Off by default: non-root shows neither editable Keyframes nor Global keyframes.
    expect(initialDoc).not.toContain("/* Keyframes */");
    expect(initialDoc).not.toContain("/* Global keyframes */");
    expect(initialDoc).not.toContain("@keyframes fadeIn");
    expect(initialDoc).not.toContain("@keyframes tokenAnim");

    // Open Advanced options menu and toggle "Show global keyframes" on.
    const menuButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Advanced"]'
    );
    expect(menuButton).not.toBeNull();
    await act(async () => {
      await userEvent.click(menuButton!);
    });

    const checkboxItem = await vi.waitFor(() => {
      const item = Array.from(
        document.querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]')
      ).find((element) => element.textContent === "Show global keyframes");
      expect(item).toBeDefined();
      return item!;
    });
    expect(checkboxItem.getAttribute("aria-checked")).toBe("false");

    await act(async () => {
      await userEvent.click(checkboxItem);
    });

    expect($settings.get().showGlobalKeyframes).toBe(true);
    expect(
      JSON.parse(localStorage.getItem(clientSettingsStorageKey) ?? "{}")
        .showGlobalKeyframes
    ).toBe(true);

    // Inline editor shows Global Root local keyframes in a distinct read-only group,
    // excluding token, hidden, and stateful entries.
    await vi.waitFor(() => {
      const doc = view.state.doc.toString();
      expect(doc).not.toContain("/* Keyframes */");
      expect(doc).toContain("/* Global keyframes */");
      expect(doc).toContain("@keyframes fadeIn {");
      expect(doc).not.toContain("@keyframes tokenAnim");
      expect(doc).not.toContain("@keyframes hiddenGlobal");
      expect(doc).not.toContain("@keyframes hoverGlobal");
      expect(doc).not.toContain("/* Cascaded or inherited */");
    });

    const inlineDoc = view.state.doc.toString();

    // Editing or deleting inside Global keyframes is blocked and preserves Global Root styles.
    const globalFadeInPos = inlineDoc.indexOf("@keyframes fadeIn");
    expect(globalFadeInPos).toBeGreaterThan(-1);
    const globalOpacityPos = inlineDoc.indexOf("opacity: 0;", globalFadeInPos);
    expect(globalOpacityPos).toBeGreaterThan(-1);
    act(() => {
      view.dispatch({
        changes: {
          from: globalOpacityPos,
          to: globalOpacityPos + "opacity: 0;".length,
          insert: "opacity: 0.5;",
        },
      });
    });
    expect(view.state.doc.toString()).toBe(inlineDoc);
    await vi.waitFor(() => {
      const blockedTooltip = document.querySelector(
        ".cm-style-block-blocked-tooltip"
      );
      expect(blockedTooltip?.textContent).toContain(
        "Global @keyframes are read-only here. Edit them on Global Root."
      );
    });
    act(() => {
      view.dispatch({ selection: { anchor: 0 } });
    });
    blurEditor(view);
    const rootFadeIn = $styles.get().get(
      getStyleDeclKey({
        styleSourceId: "root-local",
        breakpointId: "base",
        property: "@keyframes fadeIn",
      })
    );
    expect(
      rootFadeIn?.value.type === "keyframes"
        ? rootFadeIn.value.value[0].styles.opacity
        : undefined
    ).toEqual({ type: "unit", unit: "number", value: 0 });

    // Hovering a global @keyframes header labels it Global and offers no Reset.
    const remoteHeaderMark = container.querySelector<HTMLElement>(
      ".cm-style-block-remote"
    );
    expect(remoteHeaderMark).not.toBeNull();
    await act(async () => {
      await userEvent.hover(remoteHeaderMark!);
    });
    await vi.waitFor(() => {
      const tooltip = document.querySelector(
        ".cm-style-block-property-tooltip"
      );
      expect(tooltip).not.toBeNull();
      expect(tooltip!.textContent).toContain("Global:");
      expect(tooltip!.textContent).not.toContain("Cascaded:");
      expect(tooltip!.textContent).not.toContain("Inherited:");
      expect(tooltip!.textContent).not.toContain("Reset value");
      expect(tooltip!.textContent).not.toContain("Delete property");
    });

    // Maximized editor shows the exact same content as the inline editor.
    const maximizeButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Edit local styles"]'
    );
    expect(maximizeButton).not.toBeNull();
    await act(async () => {
      await userEvent.click(maximizeButton!);
    });

    const maximizedEditor = await vi.waitFor(() => {
      const editors = Array.from(
        document.querySelectorAll<HTMLElement>(".cm-content")
      );
      const modalEditor = editors.find((element) =>
        element.closest("[data-floating-panel]")
      );
      expect(modalEditor).toBeDefined();
      return modalEditor!;
    });
    const maximizedView = EditorView.findFromDOM(maximizedEditor)!;
    expect(maximizedView.state.doc.toString()).toBe(view.state.doc.toString());

    // Editing Global keyframes in the maximized editor is also blocked.
    const modalDoc = maximizedView.state.doc.toString();
    const modalFadeInPos = modalDoc.indexOf("@keyframes fadeIn");
    act(() => {
      maximizedView.dispatch({
        changes: { from: modalFadeInPos, to: modalFadeInPos + 10, insert: "" },
      });
    });
    expect(maximizedView.state.doc.toString()).toBe(modalDoc);
  });

  test("does not duplicate editable Global Root keyframes in Global keyframes group", () => {
    setupProject();
    $styles.set(
      new Map($styles.get()).set(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "mobile",
          property: "@keyframes mobileAnim",
        }),
        {
          styleSourceId: "root-local",
          breakpointId: "mobile",
          property: "@keyframes mobileAnim",
          value: kfValue,
        }
      )
    );
    $settings.set({
      ...$settings.get(),
      showGlobalKeyframes: true,
    });
    selectInstance([ROOT_INSTANCE_ID]);
    $selectedBreakpointId.set("mobile");

    const { view } = renderAdvanced();
    const doc = view.state.doc.toString();

    // mobileAnim is owned at mobile breakpoint -> shown only in editable Keyframes, not duplicated in Global keyframes.
    expect(doc.match(/@keyframes mobileAnim\b/g)).toHaveLength(1);
    expect(doc).toContain("/* Keyframes */\n@keyframes mobileAnim {");
    // fadeIn cascades from base breakpoint -> shown in read-only Global keyframes without duplication.
    expect(doc).toContain("/* Global keyframes */");
    expect(doc.match(/@keyframes fadeIn\b/g)).toHaveLength(1);
    const globalSection = doc.slice(doc.indexOf("/* Global keyframes */"));
    expect(globalSection).toContain("@keyframes fadeIn {");
    expect(globalSection).not.toContain("@keyframes mobileAnim {");
    expect(globalSection).not.toContain("@keyframes tokenAnim {");
  });

  test("uses unfiltered root keyframe declarations for editable Keyframes header and hover even when showGlobalKeyframes is false", async () => {
    expect(getSetting("showGlobalKeyframes")).toBe(false);
    setupProject();
    // Attach root-token AFTER root-local with a colliding legacy @keyframes fadeIn,
    // and add another root-local-only keyframe on base while viewing mobile/base.
    $styleSourceSelections.set(
      new Map($styleSourceSelections.get()).set(ROOT_INSTANCE_ID, {
        instanceId: ROOT_INSTANCE_ID,
        values: ["root-local", "root-token", "locked-token"],
      })
    );
    const tokenFadeIn: StyleDecl = {
      styleSourceId: "root-token",
      breakpointId: "base",
      property: "@keyframes fadeIn",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0.5 } },
          },
        ],
      },
    };
    $styles.set(
      new Map($styles.get()).set(getStyleDeclKey(tokenFadeIn), tokenFadeIn)
    );

    selectInstance([ROOT_INSTANCE_ID]);
    $selectedStyleSources.set(new Map([[ROOT_INSTANCE_ID, "root-local"]]));

    const { container, view } = renderAdvanced();
    const doc = view.state.doc.toString();

    // Read-only Global keyframes block remains hidden when showGlobalKeyframes is false.
    expect(doc).toContain("/* Keyframes */\n@keyframes fadeIn {");
    expect(doc).not.toContain("/* Global keyframes */");

    // Editable /* Keyframes */ header must use unfiltered root keyframe status (local, not overwritten by root-token).
    expect(container.querySelector(".cm-style-block-overwritten")).toBeNull();
    const localHeaderMark = container.querySelector<HTMLElement>(
      ".cm-style-block-local"
    );
    expect(localHeaderMark).not.toBeNull();

    // Hovering the editable @keyframes header attributes it to Local (not RootToken) and offers Reset.
    await act(async () => {
      await userEvent.hover(localHeaderMark!);
    });
    await vi.waitFor(() => {
      const tooltip = document.querySelector(
        ".cm-style-block-property-tooltip"
      );
      expect(tooltip).not.toBeNull();
      expect(tooltip!.textContent).not.toContain("RootToken");
      expect(tooltip!.textContent).toContain("Reset");
    });

    // When a later root local source overrides fadeIn while showGlobalKeyframes and showCascadedStyles are false,
    // editable /* Keyframes */ reflects overwritten status and still hides /* Global keyframes */.
    act(() => root?.unmount());
    root = undefined;
    document.body.innerHTML = "";

    $styleSources.set(
      new Map($styleSources.get()).set("root-local-2", {
        type: "local",
        id: "root-local-2",
      })
    );
    $styleSourceSelections.set(
      new Map($styleSourceSelections.get()).set(ROOT_INSTANCE_ID, {
        instanceId: ROOT_INSTANCE_ID,
        values: ["root-local", "root-local-2"],
      })
    );
    const laterRootFadeIn: StyleDecl = {
      styleSourceId: "root-local-2",
      breakpointId: "base",
      property: "@keyframes fadeIn",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0.8 } },
          },
        ],
      },
    };
    const otherRootKeyframe: StyleDecl = {
      styleSourceId: "root-local-2",
      breakpointId: "base",
      property: "@keyframes otherRoot",
      value: kfValue,
    };
    const nextStyles = new Map($styles.get());
    nextStyles.set(getStyleDeclKey(laterRootFadeIn), laterRootFadeIn);
    nextStyles.set(getStyleDeclKey(otherRootKeyframe), otherRootKeyframe);
    $styles.set(nextStyles);
    $settings.set({
      ...$settings.get(),
      showCascadedStyles: false,
      showGlobalKeyframes: false,
    });
    $selectedStyleSources.set(new Map([[ROOT_INSTANCE_ID, "root-local"]]));

    const secondRender = renderAdvanced();
    expect(secondRender.view.state.doc.toString()).not.toContain(
      "/* Global keyframes */"
    );
    expect(secondRender.view.state.doc.toString()).not.toContain(
      "@keyframes otherRoot"
    );
    expect(
      secondRender.container.querySelector(".cm-style-block-overwritten")
    ).not.toBeNull();
  });

  test("preserves animation declarations hidden by the Animations eye toggle when making an unrelated Advanced CSS edit", () => {
    setupProject();
    const animNameDecl: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationName",
      value: {
        type: "layers",
        value: [{ type: "unparsed", value: "fadeIn" }],
      },
    };
    const animDurationDecl: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationDuration",
      value: {
        type: "layers",
        value: [{ type: "unit", value: 1, unit: "s" }],
      },
    };
    const styles = new Map($styles.get());
    styles.set(getStyleDeclKey(animNameDecl), animNameDecl);
    styles.set(getStyleDeclKey(animDurationDecl), animDurationDecl);
    $styles.set(styles);

    selectInstance(["childId", "bodyId"]);
    const container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root!.render(
        <TooltipProvider>
          <CollapsibleProvider initialOpen="*">
            <AnimationsSection />
            <AdvancedSection />
          </CollapsibleProvider>
        </TooltipProvider>
      );
    });

    // Click the Animations eye toggle to hide the only animation entry
    const eyeButton = container.querySelector<HTMLButtonElement>(
      'button[aria-pressed="false"]'
    );
    expect(eyeButton).not.toBeNull();
    act(() => {
      eyeButton!.click();
    });

    const editor = container.querySelector<HTMLElement>(".cm-content")!;
    const view = EditorView.findFromDOM(editor)!;
    const beforeDoc = view.state.doc.toString();

    // Perform an unrelated CSS edit in Advanced
    act(() => {
      view.dispatch({
        changes: {
          from: beforeDoc.length,
          to: beforeDoc.length,
          insert: "\ncolor: red;",
        },
      });
    });
    blurEditor(view);

    expect(
      $styles.get().get(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "color",
        })
      )?.value
    ).toEqual({ type: "keyword", value: "red" });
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
      value: [{ type: "unparsed", value: "fadeIn", hidden: true }],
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
      value: [{ type: "unit", value: 1, unit: "s" }],
    });

    // All-hidden playback animation declarations that cannot parse into initialParsedStyles
    // must not be deleted blindly by applyMapChanges on an unrelated valid CSS edit.
    act(() => root?.unmount());
    root = undefined;
    document.body.innerHTML = "";

    const hiddenDuration: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationDuration",
      value: {
        type: "layers",
        value: [{ type: "unit", value: 1, unit: "s", hidden: true }],
      },
    };
    const hiddenTiming: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationTimingFunction",
      value: {
        type: "layers",
        value: [{ type: "keyword", value: "ease", hidden: true }],
      },
    };
    const colorDecl: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "color",
      value: { type: "keyword", value: "red" },
    };
    const allHiddenStyles = new Map($styles.get());
    allHiddenStyles.set(getStyleDeclKey(hiddenDuration), hiddenDuration);
    allHiddenStyles.set(getStyleDeclKey(hiddenTiming), hiddenTiming);
    allHiddenStyles.set(getStyleDeclKey(colorDecl), colorDecl);
    $styles.set(allHiddenStyles);

    const secondRender = renderAdvanced();
    const secondDoc = secondRender.view.state.doc.toString();
    const localHeading = "/* Local */\n";
    const localStart = secondDoc.indexOf(localHeading) + localHeading.length;
    act(() => {
      secondRender.view.dispatch({
        changes: {
          from: localStart,
          to: secondDoc.length,
          insert: "animation-name: none;\ncolor: blue;",
        },
      });
    });
    blurEditor(secondRender.view);

    expect(
      $styles.get().get(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "color",
        })
      )?.value
    ).toEqual({ type: "keyword", value: "blue" });
    expect($styles.get().get(getStyleDeclKey(hiddenDuration))?.value).toEqual(
      hiddenDuration.value
    );
    expect($styles.get().get(getStyleDeclKey(hiddenTiming))?.value).toEqual(
      hiddenTiming.value
    );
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
      value: [{ type: "unparsed", value: "fadeIn", hidden: true }],
    });

    // Deleting a parsed declaration (color) still works while keeping unparsed hidden animation declarations.
    const thirdDoc = secondRender.view.state.doc.toString();
    const thirdLocalStart =
      thirdDoc.indexOf(localHeading) + localHeading.length;
    act(() => {
      secondRender.view.dispatch({
        changes: {
          from: thirdLocalStart,
          to: thirdDoc.length,
          insert: "animation-name: none;",
        },
      });
    });
    blurEditor(secondRender.view);

    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "color",
        })
      )
    ).toBe(false);
    expect($styles.get().get(getStyleDeclKey(hiddenDuration))?.value).toEqual(
      hiddenDuration.value
    );
    expect($styles.get().get(getStyleDeclKey(hiddenTiming))?.value).toEqual(
      hiddenTiming.value
    );
  });

  test("preserves hidden animation-name layers on an unrelated color edit and deletes visible and hidden layers when animation-name is removed", () => {
    setupProject();
    const animNameDecl: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationName",
      value: {
        type: "layers",
        value: [
          { type: "unparsed", value: "fadeIn" },
          { type: "unparsed", value: "slideUp", hidden: true },
          { type: "unparsed", value: "pulse", hidden: true },
        ],
      },
    };
    const colorDecl: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "color",
      value: { type: "keyword", value: "red" },
    };
    const styles = new Map($styles.get());
    styles.set(getStyleDeclKey(animNameDecl), animNameDecl);
    styles.set(getStyleDeclKey(colorDecl), colorDecl);
    $styles.set(styles);

    selectInstance(["childId", "bodyId"]);
    const { view } = renderAdvanced();
    const initialDoc = view.state.doc.toString();
    expect(initialDoc).toContain("animation-name: fadeIn;");
    expect(initialDoc).toContain("color: red;");

    // (a) An unrelated color edit preserves all hidden animation-name layers
    const redStart = initialDoc.indexOf("red");
    act(() => {
      view.dispatch({
        changes: { from: redStart, to: redStart + 3, insert: "blue" },
      });
    });
    blurEditor(view);

    expect($styles.get().get(getStyleDeclKey(colorDecl))?.value).toEqual({
      type: "keyword",
      value: "blue",
    });
    expect($styles.get().get(getStyleDeclKey(animNameDecl))?.value).toEqual({
      type: "layers",
      value: [
        { type: "unparsed", value: "fadeIn" },
        { type: "unparsed", value: "slideUp", hidden: true },
        { type: "unparsed", value: "pulse", hidden: true },
      ],
    });

    // (b) Explicitly deleting the visible animation-name line removes visible and hidden layers
    const afterColorDoc = view.state.doc.toString();
    const animLine = "animation-name: fadeIn;\n";
    const animStart = afterColorDoc.indexOf(animLine);
    expect(animStart).toBeGreaterThan(-1);
    act(() => {
      view.dispatch({
        changes: {
          from: animStart,
          to: animStart + animLine.length,
          insert: "",
        },
      });
    });
    blurEditor(view);

    expect($styles.get().has(getStyleDeclKey(animNameDecl))).toBe(false);
    expect($styles.get().get(getStyleDeclKey(colorDecl))?.value).toEqual({
      type: "keyword",
      value: "blue",
    });
  });

  test("preserves all-hidden animation-name layers on an unrelated color edit and deletes them when animation-name: none is removed", () => {
    setupProject();
    const allHiddenAnimNameDecl: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationName",
      value: {
        type: "layers",
        value: [
          { type: "unparsed", value: "fadeIn", hidden: true },
          { type: "unparsed", value: "slideUp", hidden: true },
        ],
      },
    };
    const colorDecl: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "color",
      value: { type: "keyword", value: "red" },
    };
    const styles = new Map($styles.get());
    styles.set(getStyleDeclKey(allHiddenAnimNameDecl), allHiddenAnimNameDecl);
    styles.set(getStyleDeclKey(colorDecl), colorDecl);
    $styles.set(styles);

    selectInstance(["childId", "bodyId"]);
    const { view } = renderAdvanced();
    const initialDoc = view.state.doc.toString();
    expect(initialDoc).toContain("animation-name: none;");
    expect(initialDoc).toContain("color: red;");

    // (a) An unrelated color edit preserves all hidden animation-name layers
    const redStart = initialDoc.indexOf("red");
    act(() => {
      view.dispatch({
        changes: { from: redStart, to: redStart + 3, insert: "blue" },
      });
    });
    blurEditor(view);

    expect($styles.get().get(getStyleDeclKey(colorDecl))?.value).toEqual({
      type: "keyword",
      value: "blue",
    });
    expect(
      $styles.get().get(getStyleDeclKey(allHiddenAnimNameDecl))?.value
    ).toEqual(allHiddenAnimNameDecl.value);

    // (b) Explicitly deleting the visible animation-name: none line removes all hidden layers
    const afterColorDoc = view.state.doc.toString();
    const noneLine = "animation-name: none;\n";
    const noneStart = afterColorDoc.indexOf(noneLine);
    expect(noneStart).toBeGreaterThan(-1);
    act(() => {
      view.dispatch({
        changes: {
          from: noneStart,
          to: noneStart + noneLine.length,
          insert: "",
        },
      });
    });
    blurEditor(view);

    expect($styles.get().has(getStyleDeclKey(allHiddenAnimNameDecl))).toBe(
      false
    );
    expect($styles.get().get(getStyleDeclKey(colorDecl))?.value).toEqual({
      type: "keyword",
      value: "blue",
    });
  });

  test("renaming a keyframe in Advanced preserves project-wide animation references and responsive definitions", () => {
    setupProject();
    const mobileFadeIn: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "mobile",
      property: "@keyframes fadeIn",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0.4 } },
          },
          {
            offset: 1,
            styles: { opacity: { type: "unit", unit: "number", value: 1 } },
          },
        ],
      },
    };
    const childAnimRef: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "fadeIn" },
    };
    const bodyShorthandRef: StyleDecl = {
      styleSourceId: "body-local",
      breakpointId: "base",
      property: "animation" as StyleDecl["property"],
      value: { type: "unparsed", value: "fadeIn 300ms ease" },
    };
    $styles.set(
      new Map($styles.get())
        .set(getStyleDeclKey(mobileFadeIn), mobileFadeIn)
        .set(getStyleDeclKey(childAnimRef), childAnimRef)
        .set(getStyleDeclKey(bodyShorthandRef), bodyShorthandRef)
    );

    selectInstance([ROOT_INSTANCE_ID]);
    const { view } = renderAdvanced();

    replaceKeyframesBlockContent(
      view,
      [
        "@keyframes fadeInRenamed {",
        "  0% {",
        "    opacity: 0;",
        "  }",
        "  100% {",
        "    opacity: 1;",
        "  }",
        "}",
      ].join("\n")
    );
    blurEditor(view);

    // Base and mobile definitions both move to fadeInRenamed while preserving responsive overrides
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
          breakpointId: "mobile",
          property: "@keyframes fadeIn",
        })
      )
    ).toBe(false);

    const renamedBase = $styles.get().get(
      getStyleDeclKey({
        styleSourceId: "root-local",
        breakpointId: "base",
        property: "@keyframes fadeInRenamed",
      })
    );
    const renamedMobile = $styles.get().get(
      getStyleDeclKey({
        styleSourceId: "root-local",
        breakpointId: "mobile",
        property: "@keyframes fadeInRenamed",
      })
    );
    expect(
      renamedBase?.value.type === "keyframes"
        ? renamedBase.value.value[0].styles.opacity
        : undefined
    ).toEqual({ type: "unit", unit: "number", value: 0 });
    expect(
      renamedMobile?.value.type === "keyframes"
        ? renamedMobile.value.value[0].styles.opacity
        : undefined
    ).toEqual({ type: "unit", unit: "number", value: 0.4 });

    // Project-wide animation references are rewritten
    expect(
      $styles.get().get(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "animationName",
        })
      )?.value
    ).toEqual({ type: "unparsed", value: "fadeInRenamed" });
    expect(
      $styles.get().get(
        getStyleDeclKey({
          styleSourceId: "body-local",
          breakpointId: "base",
          property: "animationName",
        })
      )?.value
    ).toEqual({ type: "unparsed", value: "fadeInRenamed" });
  });

  test("deleting a referenced keyframe in Advanced prompts before deleting, respects cancel/confirm, and deletes redundant mobile overrides directly", async () => {
    setupProject();
    const mobileFadeIn: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "mobile",
      property: "@keyframes fadeIn",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0.4 } },
          },
          {
            offset: 1,
            styles: { opacity: { type: "unit", unit: "number", value: 1 } },
          },
        ],
      },
    };
    const childAnimRef: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "fadeIn" },
    };
    $styles.set(
      new Map($styles.get())
        .set(getStyleDeclKey(mobileFadeIn), mobileFadeIn)
        .set(getStyleDeclKey(childAnimRef), childAnimRef)
    );

    // 1. On mobile, deleting mobile override while base covers fadeIn deletes immediately without prompt
    selectInstance([ROOT_INSTANCE_ID]);
    $selectedBreakpointId.set("mobile");
    const mobileRender = renderAdvanced();
    replaceKeyframesBlockContent(mobileRender.view, "");
    blurEditor(mobileRender.view);

    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect($styles.get().has(getStyleDeclKey(mobileFadeIn))).toBe(false);
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes fadeIn",
        })
      )
    ).toBe(true);

    act(() => root?.unmount());
    root = undefined;
    document.body.innerHTML = "";

    // 2. On base, deleting referenced fadeIn prompts; Escape dismisses, preserves fadeIn, and resyncs editor
    $selectedBreakpointId.set("base");
    const baseRender = renderAdvanced();
    replaceKeyframesBlockContent(baseRender.view, "");
    blurEditor(baseRender.view);

    const dialog = await vi.waitFor(() => {
      const el = document.querySelector<HTMLElement>('[role="dialog"]');
      expect(el).not.toBeNull();
      return el!;
    });
    expect(dialog.textContent).toContain('"fadeIn" is referenced by 1');
    const dialogBody = dialog.children[1] as HTMLElement;
    const dialogFooter = dialog.lastElementChild as HTMLElement;
    expect(dialogBody.querySelectorAll("button")).toHaveLength(0);
    expect(
      Array.from(
        dialogFooter.querySelectorAll<HTMLButtonElement>("button")
      ).map((btn) => btn.textContent?.trim())
    ).toEqual(["Delete", "Find usages"]);
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes fadeIn",
        })
      )
    ).toBe(true);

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
    const resyncedView = EditorView.findFromDOM(
      baseRender.container.querySelector<HTMLElement>(".cm-content")!
    )!;
    expect(resyncedView.state.doc.toString()).toContain("@keyframes fadeIn {");

    // 3. Confirming Delete removes base fadeIn
    replaceKeyframesBlockContent(resyncedView, "");
    blurEditor(resyncedView);

    const confirmDialog = await vi.waitFor(() => {
      const el = document.querySelector<HTMLElement>('[role="dialog"]');
      expect(el).not.toBeNull();
      return el!;
    });
    const deleteButton = Array.from(
      confirmDialog.querySelectorAll("button")
    ).find((btn) => btn.textContent?.trim() === "Delete")!;
    act(() => {
      deleteButton.click();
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
    ).toBe(false);
  });

  test("does not infer a project-wide rename when stop bodies differ on responsive override replacement or delete+add", async () => {
    setupProject();
    const mobileFadeIn: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "mobile",
      property: "@keyframes fadeIn",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0.4 } },
          },
          {
            offset: 1,
            styles: { opacity: { type: "unit", unit: "number", value: 1 } },
          },
        ],
      },
    };
    const childAnimRef: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "fadeIn" },
    };
    $styles.set(
      new Map($styles.get())
        .set(getStyleDeclKey(mobileFadeIn), mobileFadeIn)
        .set(getStyleDeclKey(childAnimRef), childAnimRef)
    );

    // Scenario 1: On mobile, replacing mobile's fadeIn override with a different-body keyframe
    // deletes only the mobile override and adds the new keyframe without renaming base or retargeting references.
    selectInstance([ROOT_INSTANCE_ID]);
    $selectedBreakpointId.set("mobile");
    const mobileRender = renderAdvanced();
    replaceKeyframesBlockContent(
      mobileRender.view,
      [
        "@keyframes mobileSlide {",
        "  0% {",
        "    transform: translateX(0px);",
        "  }",
        "  100% {",
        "    transform: translateX(10px);",
        "  }",
        "}",
      ].join("\n")
    );
    blurEditor(mobileRender.view);

    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect($styles.get().has(getStyleDeclKey(mobileFadeIn))).toBe(false);
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "mobile",
          property: "@keyframes mobileSlide",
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
    ).toBe(true);
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes mobileSlide",
        })
      )
    ).toBe(false);
    expect($styles.get().get(getStyleDeclKey(childAnimRef))?.value).toEqual({
      type: "unparsed",
      value: "fadeIn",
    });

    act(() => root?.unmount());
    root = undefined;
    document.body.innerHTML = "";

    // Scenario 2: On base, deleting referenced fadeIn and adding an unrelated keyframe
    // prompts before deleting fadeIn instead of silently retargeting animation references.
    $selectedBreakpointId.set("base");
    const baseRender = renderAdvanced();
    replaceKeyframesBlockContent(
      baseRender.view,
      [
        "@keyframes spin {",
        "  0% {",
        "    transform: rotate(0deg);",
        "  }",
        "  100% {",
        "    transform: rotate(360deg);",
        "  }",
        "}",
      ].join("\n")
    );
    blurEditor(baseRender.view);

    const dialog = await vi.waitFor(() => {
      const el = document.querySelector<HTMLElement>('[role="dialog"]');
      expect(el).not.toBeNull();
      return el!;
    });
    expect(dialog.textContent).toContain('"fadeIn" is referenced by 1');
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes spin",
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
    ).toBe(true);
    expect($styles.get().get(getStyleDeclKey(childAnimRef))?.value).toEqual({
      type: "unparsed",
      value: "fadeIn",
    });

    const dialogFooter = dialog.lastElementChild as HTMLElement;
    expect(
      Array.from(
        dialogFooter.querySelectorAll<HTMLButtonElement>("button")
      ).map((btn) => btn.textContent?.trim())
    ).toEqual(["Delete", "Find usages"]);

    // Outside click on dialog overlay dismisses the dialog and preserves fadeIn
    await new Promise((resolve) => setTimeout(resolve, 0));
    const overlay = dialog.previousElementSibling as HTMLElement;
    expect(overlay).not.toBeNull();
    act(() => {
      overlay.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          pointerType: "mouse",
        })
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
    expect($styles.get().get(getStyleDeclKey(childAnimRef))?.value).toEqual({
      type: "unparsed",
      value: "fadeIn",
    });
  });

  test("Find usages from Advanced keyframe deletion opens Command Panel with keyframe name in search field", async () => {
    setupProject();
    const childAnimRef: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "fadeIn" },
    };
    $styles.set(
      new Map($styles.get()).set(getStyleDeclKey(childAnimRef), childAnimRef)
    );
    selectInstance([ROOT_INSTANCE_ID]);

    const container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root!.render(
        <TooltipProvider>
          <CollapsibleProvider initialOpen="*">
            <AdvancedSection />
            <CommandPanel />
          </CollapsibleProvider>
        </TooltipProvider>
      );
    });
    const editor = container.querySelector<HTMLElement>(".cm-content")!;
    const view = EditorView.findFromDOM(editor)!;
    replaceKeyframesBlockContent(view, "");
    blurEditor(view);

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

  test("deleting multiple referenced keyframes in Advanced uses Delete confirmation copy and Delete action", async () => {
    setupProject();
    const slideUpDecl: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes slideUp",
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
    const childFadeInRef: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "fadeIn" },
    };
    const childHoverFadeInRef: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      state: ":hover",
      property: "animationName",
      value: { type: "unparsed", value: "fadeIn" },
    };
    const bodySlideUpRef: StyleDecl = {
      styleSourceId: "body-local",
      breakpointId: "base",
      property: "animationName",
      value: { type: "unparsed", value: "slideUp" },
    };
    $styles.set(
      new Map($styles.get())
        .set(getStyleDeclKey(slideUpDecl), slideUpDecl)
        .set(getStyleDeclKey(childFadeInRef), childFadeInRef)
        .set(getStyleDeclKey(childHoverFadeInRef), childHoverFadeInRef)
        .set(getStyleDeclKey(bodySlideUpRef), bodySlideUpRef)
    );
    selectInstance([ROOT_INSTANCE_ID]);

    const container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root!.render(
        <TooltipProvider>
          <CollapsibleProvider initialOpen="*">
            <AdvancedSection />
            <CommandPanel />
          </CollapsibleProvider>
        </TooltipProvider>
      );
    });

    const getView = () =>
      EditorView.findFromDOM(
        container.querySelector<HTMLElement>(".cm-content")!
      )!;

    // Remove both fadeIn and slideUp at once
    replaceKeyframesBlockContent(getView(), "");
    blurEditor(getView());

    const dialog = await vi.waitFor(() => {
      const el = document.querySelector<HTMLElement>('[role="dialog"]');
      expect(el).not.toBeNull();
      return el!;
    });

    expect(dialog.textContent).toContain("Delete confirmation");
    expect(dialog.textContent).not.toContain("Reset keyframes?");
    expect(dialog.textContent).toContain(
      "fadeIn is referenced by 2 animation styles."
    );
    expect(dialog.textContent).toContain(
      "slideUp is referenced by 1 animation style."
    );
    expect(dialog.textContent).toContain(
      "Deleting these keyframes will stop the listed animations from playing."
    );
    expect(dialog.textContent).not.toContain("Resetting these keyframes");

    const dialogFooter = dialog.lastElementChild as HTMLElement;
    expect(
      Array.from(
        dialogFooter.querySelectorAll<HTMLButtonElement>("button")
      ).map((btn) => btn.textContent?.trim())
    ).toEqual(["Delete", "Find usages"]);

    // Find usages opens Command Panel with both keyframe names in the search field
    const findUsagesButton = Array.from(
      dialogFooter.querySelectorAll<HTMLButtonElement>("button")
    ).find((btn) => btn.textContent?.trim() === "Find usages")!;
    await act(async () => {
      findUsagesButton.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    const searchInput = document.querySelector<HTMLInputElement>(
      'input[placeholder="Search instances..."]'
    );
    expect(searchInput?.value).toBe("fadeIn, slideUp");
    expect(
      new Set(
        Array.from(document.querySelectorAll<HTMLElement>("[cmdk-item]")).map(
          (item) => item.getAttribute("data-value")
        )
      )
    ).toEqual(new Set(["bodyId", "childId"]));

    act(() => closeCommandPanel());

    // Confirming Delete removes both keyframes
    replaceKeyframesBlockContent(getView(), "");
    blurEditor(getView());

    const confirmDialog = await vi.waitFor(() => {
      const el = document.querySelector<HTMLElement>('[role="dialog"]');
      expect(el).not.toBeNull();
      return el!;
    });
    const deleteButton = Array.from(
      confirmDialog.querySelectorAll<HTMLButtonElement>("button")
    ).find((btn) => btn.textContent?.trim() === "Delete")!;
    act(() => {
      deleteButton.click();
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
    ).toBe(false);
    expect($styles.get().has(getStyleDeclKey(slideUpDecl))).toBe(false);
  });

  test("invalidates cached parsed document when external CSS vars change without doc edits", async () => {
    setupProject();
    selectInstance([ROOT_INSTANCE_ID]);

    const { view } = renderAdvanced();
    replaceKeyframesBlockContent(
      view,
      "@keyframes fadeIn {\n  0% {\n    padding: var(--pair) 30px;\n  }\n}"
    );

    // Ephemeral preview reflects the initial expanded parse before --pair exists
    const previewKeyframe = $ephemeralStyles
      .get()
      .find((decl) => decl.property === "@keyframes fadeIn");
    expect(previewKeyframe?.value.type).toBe("keyframes");
    if (previewKeyframe?.value.type === "keyframes") {
      expect(previewKeyframe.value.value[0]?.styles["padding-top"]).toEqual({
        type: "var",
        value: "pair",
      });
    }

    // Define --pair as a multi-token value externally via $styles without editing the editor document
    const nextStyles = new Map($styles.get());
    const pairVarDecl: StyleDecl = {
      styleSourceId: "root-token",
      breakpointId: "base",
      property: "--pair",
      value: { type: "unparsed", value: "10px 20px" },
    };
    nextStyles.set(getStyleDeclKey(pairVarDecl), pairVarDecl);
    act(() => {
      $styles.set(nextStyles);
    });

    // Blurring without further doc edits must invalidate the cached parse,
    // preserving the multi-token shorthand instead of applying stale expanded longhands.
    blurEditor(view);

    const savedKeyframe = $styles.get().get(
      getStyleDeclKey({
        styleSourceId: "root-local",
        breakpointId: "base",
        property: "@keyframes fadeIn",
      })
    );
    expect(savedKeyframe?.value).toEqual({
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: {
            padding: { type: "unparsed", value: "var(--pair) 30px" },
          },
        },
      ],
    });
  });

  test("does not commit style edits when wrapped in ReadonlyProvider with an unlocked style source", () => {
    const { view } = renderAdvanced({ readonly: true });
    expect(view.state.facet(EditorState.readOnly)).toBe(true);
    const beforeStyles = new Map($styles.get());
    blurEditor(view);
    expect($styles.get()).toEqual(beforeStyles);
  });
});
