import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, test } from "vitest";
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
import { $settings } from "~/builder/shared/client-settings";
import { Section as AdvancedSection } from "./advanced";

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
  $ephemeralStyles.set([]);
  $selectedStyleState.set(undefined);
  $selectedStyleSources.set(new Map());
  $temporaryTagStyleId.set(undefined);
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
      styleSourceId: "locked-token",
      breakpointId: "base",
      property: "@keyframes lockedAnim",
      value: kfValue,
    },
    {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: "@keyframes ws-kf-local1",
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

const renderAdvanced = () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <TooltipProvider>
        <CollapsibleProvider initialOpen="*">
          <AdvancedSection />
        </CollapsibleProvider>
      </TooltipProvider>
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
    // Keyframes from other style sources are not inherited into this block.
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
        }),
        expect.objectContaining({
          styleSourceId: "root-local",
          breakpointId: "base",
          state: undefined,
          property: "@keyframes slideUp",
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
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes slideUp",
        })
      )
    ).toBe(true);

    // Clear all visible keyframes -> deletes owned fadeIn & slideUp, preserves hidden, stateful, and tokenAnim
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
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-local",
          breakpointId: "base",
          property: "@keyframes slideUp",
        })
      )
    ).toBe(false);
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
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "root-token",
          breakpointId: "base",
          property: "@keyframes tokenAnim",
        })
      )
    ).toBe(true);
  });

  test("enforces non-root local ws-kf-* scope and preserves ineligible entries", () => {
    setupProject();
    selectInstance(["childId", "bodyId"]);
    $selectedStyleState.set(":hover");

    const { view } = renderAdvanced();
    const initialDoc = view.state.doc.toString();

    expect(initialDoc).toContain("@keyframes ws-kf-local1 {");
    expect(initialDoc).not.toContain("@keyframes leakedGlobal");

    // Trying to author a global name on non-root must be rejected and not delete ws-kf-local1
    replaceKeyframesBlockContent(
      view,
      "@keyframes globalNotAllowed { 0% { opacity: 0; } }"
    );
    blurEditor(view);
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "@keyframes globalNotAllowed",
        })
      )
    ).toBe(false);
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "@keyframes ws-kf-local1",
        })
      )
    ).toBe(true);

    // Changing the generated local name is blocked and preserves the existing definition.
    replaceKeyframesBlockContent(
      view,
      "@keyframes ws-kf-local2 { 0% { opacity: 0.4; } 100% { opacity: 1; } }"
    );
    blurEditor(view);

    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "@keyframes ws-kf-local1",
        })
      )
    ).toBe(true);
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "@keyframes ws-kf-local2",
        })
      )
    ).toBe(false);
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "base",
          property: "@keyframes leakedGlobal",
        })
      )
    ).toBe(true);
  });

  test("does not show base breakpoint keyframes on mobile and writes a mobile definition", () => {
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

    // Authoring @keyframes fadeIn on mobile creates a breakpoint-specific definition.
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

  test("edits unlocked token keyframes via selected style source mutations and blocks locked style sources", () => {
    setupProject();
    selectInstance([ROOT_INSTANCE_ID]);
    $selectedStyleSources.set(new Map([[ROOT_INSTANCE_ID, "root-token"]]));

    const first = renderAdvanced();
    expect(first.view.state.doc.toString()).toContain("@keyframes tokenAnim {");
    replaceKeyframesBlockContent(
      first.view,
      "@keyframes tokenAnim { 0% { opacity: 0.6; } 100% { opacity: 1; } }"
    );
    blurEditor(first.view);
    const updatedTokenAnim = $styles.get().get(
      getStyleDeclKey({
        styleSourceId: "root-token",
        breakpointId: "base",
        property: "@keyframes tokenAnim",
      })
    );
    expect(
      updatedTokenAnim?.value.type === "keyframes"
        ? updatedTokenAnim.value.value[0].styles.opacity
        : undefined
    ).toEqual({ type: "unit", unit: "number", value: 0.6 });

    // Switch to locked style source -> editor is read-only and mutations are blocked
    act(() => root?.unmount());
    root = undefined;
    document.body.innerHTML = "";
    $selectedStyleSources.set(new Map([[ROOT_INSTANCE_ID, "locked-token"]]));

    const locked = renderAdvanced();
    expect(locked.view.state.readOnly).toBe(true);
    replaceKeyframesBlockContent(
      locked.view,
      "@keyframes lockedAnim { 0% { opacity: 0.9; } }"
    );
    blurEditor(locked.view);

    const lockedAnim = $styles.get().get(
      getStyleDeclKey({
        styleSourceId: "locked-token",
        breakpointId: "base",
        property: "@keyframes lockedAnim",
      })
    );
    expect(
      lockedAnim?.value.type === "keyframes"
        ? lockedAnim.value.value[0].styles.opacity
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

  test("tag style source only allows local ws-kf-* keyframes and rejects global names", () => {
    setupProject();
    const tagStyleId = getTagStyleId("div");
    $styleSources.set(
      new Map($styleSources.get()).set(tagStyleId, {
        type: "tag",
        id: tagStyleId,
        tag: "div",
      })
    );
    $styles.set(
      new Map($styles.get()).set(
        getStyleDeclKey({
          styleSourceId: tagStyleId,
          breakpointId: "base",
          property: "@keyframes ws-kf-tag1",
        }),
        {
          styleSourceId: tagStyleId,
          breakpointId: "base",
          property: "@keyframes ws-kf-tag1",
          value: kfValue,
        }
      )
    );
    selectInstance(["childId", "bodyId"]);
    $temporaryTagStyleId.set(tagStyleId);
    $selectedStyleSources.set(new Map([["childId", tagStyleId]]));

    const { view } = renderAdvanced();
    replaceKeyframesBlockContent(
      view,
      "@keyframes globalOnTag { 0% { opacity: 0; } }"
    );
    blurEditor(view);
    expect(
      $styles.get().has(
        getStyleDeclKey({
          styleSourceId: tagStyleId,
          breakpointId: "base",
          property: "@keyframes globalOnTag",
        })
      )
    ).toBe(false);

    replaceKeyframesBlockContent(
      view,
      "@keyframes ws-kf-tag1 { 0% { opacity: 0.2; } 100% { opacity: 1; } }"
    );
    blurEditor(view);
    const savedTagKf = $styles.get().get(
      getStyleDeclKey({
        styleSourceId: tagStyleId,
        breakpointId: "base",
        property: "@keyframes ws-kf-tag1",
      })
    );
    expect(savedTagKf?.state).toBeUndefined();
    expect(savedTagKf?.value.type).toBe("keyframes");
  });
});
