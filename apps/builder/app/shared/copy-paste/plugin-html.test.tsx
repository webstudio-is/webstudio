import { afterAll, afterEach, expect, test, vi } from "vitest";
import { setEnv } from "@webstudio-is/feature-flags";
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
import { registerContainers } from "../sync/sync-stores";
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
  $selectedPageId,
  selectInstance,
} from "../nano-states";
import { __testing__ as builderApiTesting } from "../builder-api";
import { html } from "./plugin-html";
import { pasteHandled, pasteIgnored } from "./copy-paste";

const { api: builderApi } = builderApiTesting;

afterAll(builderApiTesting.useLocalApi());

afterEach(() => {
  vi.restoreAllMocks();
});

setEnv("*");
registerContainers();
$registeredComponentMetas.set(
  new Map(Object.entries({ ...defaultMetas, ...coreMetas }))
);

test("paste html fragment", async () => {
  const data = renderData(
    <ws.element ws:tag="body" ws:id="bodyId">
      <ws.element ws:tag="div" ws:id="divId"></ws.element>
    </ws.element>
  );
  $project.set({ id: "" } as Project);
  $instances.set(data.instances);
  $pages.set(
    createDefaultPages({ rootInstanceId: "bodyId", homePageId: "pageId" })
  );
  $selectedPageId.set("pageId");
  selectInstance(["divId", "bodyId"]);
  expect(
    await html.onPaste?.(`
      <section>
        <h1>It works</h1>
      </section>
    `)
  ).toEqual(pasteHandled);
  const [_bodyId, _divId, sectionId, headingId] = $instances.get().keys();
  expect(sectionId).toBeTruthy();
  expect(headingId).toBeTruthy();
  expect($instances.get()).toEqual(
    renderData(
      <ws.element ws:tag="body" ws:id="bodyId">
        <ws.element ws:tag="div" ws:id="divId">
          <ws.element ws:tag="section" ws:id={sectionId}>
            <ws.element ws:tag="h1" ws:id={headingId}>
              It works
            </ws.element>
          </ws.element>
        </ws.element>
      </ws.element>
    ).instances
  );
});

test("ignore html without any tags", async () => {
  const data = renderData(
    <ws.element ws:tag="body" ws:id="bodyId">
      <ws.element ws:tag="div" ws:id="divId"></ws.element>
    </ws.element>
  );
  $project.set({ id: "" } as Project);
  $instances.set(data.instances);
  $pages.set(
    createDefaultPages({ rootInstanceId: "bodyId", homePageId: "pageId" })
  );
  $selectedPageId.set("pageId");
  selectInstance(["divId", "bodyId"]);
  expect(await html.onPaste?.(`It works`)).toEqual(pasteIgnored);
  expect($instances.get()).toEqual(data.instances);
});

test("skip whitespace-only text nodes between element siblings", async () => {
  const data = renderData(
    <ws.element ws:tag="body" ws:id="bodyId">
      <ws.element ws:tag="div" ws:id="divId"></ws.element>
    </ws.element>
  );
  $project.set({ id: "" } as Project);
  $instances.set(data.instances);
  $pages.set(
    createDefaultPages({ rootInstanceId: "bodyId", homePageId: "pageId" })
  );
  $selectedPageId.set("pageId");
  selectInstance(["divId", "bodyId"]);

  // Regression test: whitespace between elements should not create separate text nodes
  // but the space should be preserved as part of one of the adjacent span instances
  // This ensures the second span gets text-content control in settings panel
  expect(
    await html.onPaste?.(`<div><span>✓</span> <span>text</span></div>`)
  ).toEqual(pasteHandled);

  const instances = Array.from($instances.get().values()).filter(
    (i) => i.id !== "bodyId" && i.id !== "divId"
  );

  const divs = instances.filter((i) => i.tag === "div");
  expect(divs.length).toBeGreaterThan(0);

  const pastedDiv = divs[0];
  expect(pastedDiv?.children).toHaveLength(2);

  // Both children should be element ids (the two spans), not a text node for the space
  expect(pastedDiv?.children[0].type).toBe("id");
  expect(pastedDiv?.children[1].type).toBe("id");
  expect(pastedDiv?.children.some((c) => c.type === "text")).toBe(false);

  // Verify the space is preserved in one of the spans' text content
  const child0 = pastedDiv?.children[0];
  const child1 = pastedDiv?.children[1];
  const span1Id = child0?.type === "id" ? child0.value : undefined;
  const span2Id = child1?.type === "id" ? child1.value : undefined;

  const span1 = span1Id ? $instances.get().get(span1Id) : undefined;
  const span2 = span2Id ? $instances.get().get(span2Id) : undefined;

  const span1Text =
    span1?.children[0]?.type === "text" ? span1.children[0].value : "";
  const span2Text =
    span2?.children[0]?.type === "text" ? span2.children[0].value : "";

  // Space should be preserved as part of one of the spans, not lost
  const combinedText = span1Text + span2Text;
  expect(combinedText).toContain("✓");
  expect(combinedText).toContain("text");
  expect(combinedText).toContain(" ");
});

const setupKeyframesProject = () => {
  const data = renderData(
    <ws.element ws:tag="body" ws:id="bodyId">
      <ws.element ws:tag="div" ws:id="divId"></ws.element>
    </ws.element>
  );
  $project.set({ id: "projectId" } as Project);
  $instances.set(data.instances);
  $breakpoints.set(new Map([["base", { id: "base", label: "Base" }]]));
  $styleSources.set(new Map());
  $styleSourceSelections.set(new Map());
  $styles.set(new Map());
  $pages.set(
    createDefaultPages({ rootInstanceId: "bodyId", homePageId: "pageId" })
  );
  $selectedPageId.set("pageId");
  selectInstance(["divId", "bodyId"]);
};

test("paste <style> with @keyframes imports into :root style source without creating HtmlEmbed", async () => {
  setupKeyframesProject();

  expect(
    await html.onPaste?.(`
      <style>
        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
      </style>
    `)
  ).toEqual(pasteHandled);

  expect(
    Array.from($instances.get().values()).some(
      (instance) => instance.component === "HtmlEmbed"
    )
  ).toBe(false);

  const rootStyleSourceId = $styleSourceSelections.get().get(ROOT_INSTANCE_ID)
    ?.values[0];
  expect(rootStyleSourceId).toBeDefined();
  const decl = Array.from($styles.get().values()).find(
    (style) =>
      style.styleSourceId === rootStyleSourceId &&
      style.property === "@keyframes fadeIn"
  );
  expect(decl?.property).toBe("@keyframes fadeIn");
  expect(decl?.value).toEqual({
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
  });
});

test("resolves conflicting pasted @keyframes with the existing root style conflict dialog", async () => {
  setupKeyframesProject();
  $styleSources.set(
    new Map([["root-local", { type: "local", id: "root-local" }]])
  );
  $styleSourceSelections.set(
    new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
      ],
    ])
  );
  const existingDecl: StyleDecl = {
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
  $styles.set(new Map([[getStyleDeclKey(existingDecl), existingDecl]]));

  const incomingHtml = `
    <style>
      @keyframes fadeIn {
        from { opacity: 0.5; }
        to { opacity: 1; }
      }
    </style>
  `;

  const getRootFadeInDecls = () =>
    Array.from($styles.get().values()).filter(
      (style) =>
        style.styleSourceId === "root-local" &&
        style.property === "@keyframes fadeIn"
    );

  // "ours" keeps existing keyframes
  const conflictSpy = vi
    .spyOn(builderApi, "showRootStyleConflictDialog")
    .mockResolvedValueOnce("ours");
  expect(await html.onPaste?.(incomingHtml)).toEqual(pasteHandled);
  expect(conflictSpy).toHaveBeenCalledTimes(1);
  expect(getRootFadeInDecls()).toHaveLength(1);
  expect($styles.get().get(getStyleDeclKey(existingDecl))).toEqual(
    existingDecl
  );

  // "theirs" replaces stops under @keyframes fadeIn
  conflictSpy.mockResolvedValueOnce("theirs");
  expect(await html.onPaste?.(incomingHtml)).toEqual(pasteHandled);
  expect(conflictSpy).toHaveBeenCalledTimes(2);
  expect(getRootFadeInDecls()).toHaveLength(1);
  const replacedDecl = $styles.get().get(getStyleDeclKey(existingDecl));
  expect(replacedDecl?.property).toBe("@keyframes fadeIn");
  expect(replacedDecl?.value).toEqual({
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
  });

  // Identical keyframes do not trigger conflict dialog
  expect(await html.onPaste?.(incomingHtml)).toEqual(pasteHandled);
  expect(conflictSpy).toHaveBeenCalledTimes(2);
  expect(getRootFadeInDecls()).toHaveLength(1);
  expect($styles.get().get(getStyleDeclKey(existingDecl))?.property).toBe(
    "@keyframes fadeIn"
  );

  // "keepBoth" preserves existing @keyframes fadeIn, renames incoming to fadeIn-1, and rewrites animation references
  const thirdIncomingHtml = `
    <style>
      @keyframes fadeIn { from { opacity: 0.2; } to { opacity: 1; } }
      .hero { animation: fadeIn 1s ease; }
    </style>
    <div class="hero">Keep both</div>
  `;
  conflictSpy.mockResolvedValueOnce("keepBoth");
  expect(await html.onPaste?.(thirdIncomingHtml)).toEqual(pasteHandled);
  expect(conflictSpy).toHaveBeenCalledTimes(3);
  expect($styles.get().has("root-local:base:@keyframes fadeIn:")).toBe(true);
  expect($styles.get().has("root-local:base:@keyframes fadeIn-1:")).toBe(true);
  expect(
    Array.from($styles.get().values()).some(
      (styleDecl) =>
        styleDecl.property === "animationName" &&
        styleDecl.value.type === "unparsed" &&
        styleDecl.value.value === "fadeIn-1"
    )
  ).toBe(true);

  // "cancel" aborts the paste without adding new instances or keyframes
  const instanceCountBeforeCancel = $instances.get().size;
  const stylesCountBeforeCancel = $styles.get().size;
  conflictSpy.mockResolvedValueOnce("cancel");
  expect(await html.onPaste?.(thirdIncomingHtml)).toEqual(pasteHandled);
  expect($instances.get().size).toBe(instanceCountBeforeCancel);
  expect($styles.get().size).toBe(stylesCountBeforeCancel);

  // When :root is selected (un-insertable target), pasting HTML with children and conflicting keyframes must not open the conflict dialog
  selectInstance([ROOT_INSTANCE_ID]);
  const callsBeforeRootPaste = conflictSpy.mock.calls.length;
  expect(await html.onPaste?.(thirdIncomingHtml)).toEqual(pasteHandled);
  expect(conflictSpy).toHaveBeenCalledTimes(callsBeforeRootPaste);
});
