import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import { afterAll, afterEach, describe, expect, test, vi } from "vitest";
import { userEvent } from "@vitest/browser/context";
import { toValue } from "@webstudio-is/css-engine";
import { createDefaultPages } from "@webstudio-is/project-build";
import type { Project } from "@webstudio-is/project";
import {
  ROOT_INSTANCE_ID,
  THEME_ATTRIBUTE_NAME,
  getStyleDeclKey,
  type Instance,
  type Prop,
  type StyleDecl,
  type StyleManagerData,
  type StyleSource,
  type StyleSourceSelection,
} from "@webstudio-is/sdk";
import { TooltipProvider } from "@webstudio-is/design-system";
import { __testing__ as builderApiTesting } from "~/shared/builder-api";
import { TokenConflictDialog } from "~/shared/token-conflict-dialog";
import {
  $breakpoints,
  $instances,
  $pages,
  $project,
  $props,
  $styleManager,
  $styleSourceSelections,
  $styleSources,
  $styles,
} from "~/shared/sync/data-stores";
import {
  $authPermit,
  $builderMode,
  $selectedBreakpointId,
  $selectedPageId,
  selectInstance,
} from "~/shared/nano-states";
import { registerContainers } from "~/shared/sync/sync-stores";
import { StyleManagerPanel } from "./style-manager-panel";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
registerContainers();
afterAll(builderApiTesting.useLocalApi());

let container: HTMLDivElement | undefined;
let root: ReturnType<typeof createRoot> | undefined;

const mountPanel = (props: Parameters<typeof StyleManagerPanel>[0] = {}) => {
  container = document.createElement("div");
  container.style.width = "700px";
  container.style.height = "760px";
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <TooltipProvider>
        <StyleManagerPanel {...props} />
        <TokenConflictDialog />
      </TooltipProvider>
    );
  });
  return container;
};

const seedPopulatedState = () => {
  const pages = createDefaultPages({ rootInstanceId: "body" });
  const instances: Instance[] = [
    {
      type: "instance",
      id: "body",
      component: "Body",
      children: [{ type: "id", value: "hero" }],
    },
    { type: "instance", id: "hero", component: "Box", children: [] },
  ];
  const styleSources: StyleSource[] = [
    { id: "root-local", type: "local" },
    { id: "tok-btn", type: "token", name: "Button Primary", locked: true },
    { id: "tok-shared", type: "token", name: "Surface Card" },
    { id: "tok-dark", type: "token", name: "Dark Palette" },
  ];
  const selections: StyleSourceSelection[] = [
    { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
    { instanceId: "hero", values: ["tok-shared"] },
  ];
  const decls: StyleDecl[] = [
    {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "--surface-bg",
      value: { type: "rgb", r: 255, g: 255, b: 255, alpha: 1 },
    },
    {
      styleSourceId: "tok-btn",
      breakpointId: "base",
      property: "paddingLeft",
      value: { type: "unit", value: 16, unit: "px" },
    },
  ];
  const props: Prop[] = [
    {
      id: "prop-theme",
      instanceId: "hero",
      name: THEME_ATTRIBUTE_NAME,
      type: "string",
      value: "dark",
    },
  ];
  const styleManager: StyleManagerData = {
    groups: [
      { id: "g-brand", name: "Brand", tokenIds: ["tok-btn"] },
      { id: "g-actions", name: "Actions", tokenIds: ["tok-btn"] },
    ],
    themes: [
      { id: "t-light", name: "light", tokenIds: [] },
      { id: "t-dark", name: "dark", tokenIds: ["tok-dark", "tok-shared"] },
      { id: "t-hc", name: "high-contrast", tokenIds: ["tok-shared"] },
    ],
    activeThemeId: "t-light",
  };

  $project.set({ id: "p1", title: "Demo" } as Project);
  $authPermit.set("own");
  $builderMode.set("design");
  $pages.set(pages);
  $selectedPageId.set(pages.homePageId);
  $instances.set(new Map(instances.map((i) => [i.id, i])));
  $breakpoints.set(new Map([["base", { id: "base", label: "Base" }]]));
  $selectedBreakpointId.set("base");
  $styleSources.set(new Map(styleSources.map((s) => [s.id, s])));
  $styleSourceSelections.set(new Map(selections.map((s) => [s.instanceId, s])));
  $styles.set(new Map(decls.map((d) => [getStyleDeclKey(d), d])));
  $props.set(new Map(props.map((p) => [p.id, p])));
  $styleManager.set(styleManager);
  selectInstance(["hero", "body"]);
};

afterEach(() => {
  if (root !== undefined) {
    act(() => {
      root!.unmount();
    });
    root = undefined;
  }
  container?.remove();
  container = undefined;
  $styleSources.set(new Map());
  $styleSourceSelections.set(new Map());
  $styles.set(new Map());
  $props.set(new Map());
  $styleManager.set({ groups: [], themes: [] });
  selectInstance(undefined);
});

describe("StyleManagerPanel", () => {
  test("filters tokens by overlapping groups and toggles group membership", async () => {
    seedPopulatedState();
    const el = mountPanel({ defaultTab: "tokens" });

    expect(el.textContent).toContain("All tokens (3)");
    expect(el.textContent).toContain("Button Primary");
    expect(el.textContent).toContain("Surface Card");

    // Click "Brand" group in the left sidebar -> only Button Primary visible
    const brandFilter = Array.from(
      el.querySelectorAll<HTMLElement>('[role="option"], button')
    ).find((node) => node.textContent?.startsWith("Brand"));
    expect(brandFilter).toBeDefined();
    await act(async () => {
      await userEvent.click(brandFilter!);
    });
    expect(el.textContent).toContain("Brand (1)");
    expect(el.textContent).toContain("Button Primary");
    expect(
      el.querySelector('button[aria-label="Button Primary actions"]')
    ).not.toBeNull();
    expect(
      el.querySelector('button[aria-label="Surface Card actions"]')
    ).toBeNull();

    // Expand Button Primary and uncheck Brand group membership
    const tokenBtn = Array.from(el.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Button Primary")
    );
    act(() => {
      tokenBtn!.click();
    });
    const brandCheckbox = el.querySelector<HTMLButtonElement>(
      "#token-group-tok-btn-g-brand"
    );
    expect(brandCheckbox?.getAttribute("aria-checked")).toBe("true");
    act(() => {
      brandCheckbox!.click();
    });
    expect(
      $styleManager.get().groups.find((g) => g.id === "g-brand")?.tokenIds
    ).toEqual([]);
  });

  test("renders all New actions using the plus icon button pattern and opens creation dialogs", async () => {
    seedPopulatedState();
    const el = mountPanel({ defaultTab: "tokens" });

    for (const label of ["New group", "New theme", "New token"]) {
      const btn = el.querySelector<HTMLButtonElement>(
        `button[aria-label="${label}"]`
      );
      expect(btn, `Expected plus icon button for "${label}"`).not.toBeNull();
      expect(btn?.textContent?.trim()).toBe("");
      expect(btn?.querySelector("svg")).not.toBeNull();
    }

    const newTokenBtn = el.querySelector<HTMLButtonElement>(
      'button[aria-label="New token"]'
    );
    await act(async () => {
      await userEvent.click(newTokenBtn!);
    });
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      "New token"
    );
    const cancelTokenBtn = Array.from(
      document.querySelector('[role="dialog"]')?.querySelectorAll("button") ??
        []
    ).find((btn) => btn.textContent === "Cancel");
    await act(async () => {
      await userEvent.click(cancelTokenBtn!);
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    // Switch to CSS variables view -> header New action uses the same plus icon button pattern
    const cssVarsNav = Array.from(
      el.querySelectorAll<HTMLElement>('[role="option"], button')
    ).find((node) => node.textContent?.startsWith("CSS variables"));
    await act(async () => {
      await userEvent.click(cssVarsNav!);
    });

    const newCssVarBtn = el.querySelector<HTMLButtonElement>(
      'button[aria-label="New CSS variable"]'
    );
    expect(newCssVarBtn).not.toBeNull();
    expect(newCssVarBtn?.textContent?.trim()).toBe("");
    expect(newCssVarBtn?.querySelector("svg")).not.toBeNull();

    await act(async () => {
      await userEvent.click(newCssVarBtn!);
    });
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      "New CSS variable"
    );
  });

  test("applies suggested CSS variable type metadata on click without boxed button styling", () => {
    seedPopulatedState();
    const el = mountPanel({ defaultTab: "cssVariables" });

    const suggestedBtn = Array.from(el.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Suggested: Color")
    );
    expect(suggestedBtn).toBeDefined();
    expect(suggestedBtn?.textContent).toBe("Suggested: Color");
    expect(suggestedBtn?.getAttribute("data-button-color")).toBeNull();
    const computed = getComputedStyle(suggestedBtn!);
    expect(computed.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(computed.borderTopWidth).toBe("0px");
    expect(computed.paddingLeft).toBe("0px");

    act(() => {
      suggestedBtn!.click();
    });

    const decl = Array.from($styles.get().values()).find(
      (item) => item.property === "--surface-bg"
    );
    expect(decl?.type).toBe("color");
  });

  test("renders theme deletion dialog with shared-token impact and deletes theme + shared tokens", () => {
    seedPopulatedState();
    mountPanel({
      defaultTab: "themes",
      initialDeleteThemeId: "t-dark",
      initialDeleteMode: "delete",
    });

    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain("Delete theme");
    expect(dialog?.textContent).toContain("Shared tokens");
    expect(dialog?.textContent).toContain("Surface Card (high-contrast · 1)");

    const confirmBtn = Array.from(
      dialog?.querySelectorAll("button") ?? []
    ).find((btn) => btn.textContent === "Delete");
    expect(confirmBtn).toBeDefined();
    act(() => {
      confirmBtn!.click();
    });

    expect($styleManager.get().themes.map((t) => t.name)).toEqual([
      "light",
      "high-contrast",
    ]);
    expect($styleSources.get().has("tok-shared")).toBe(false);
    expect($styleSources.get().has("tok-dark")).toBe(false);
  });

  test("single Theme picker follows canvas selection from element to site root without element subtitle", () => {
    seedPopulatedState();
    const el = mountPanel({ defaultTab: "tokens" });

    const nav = el.querySelector("nav");
    const themeSelect = el.querySelector<HTMLElement>(
      '[role="combobox"][aria-label="Theme"]'
    );
    expect(themeSelect).not.toBeNull();
    // "hero" (Box) is selected and has data-theme="dark", with no element subtitle rendered
    expect(themeSelect?.textContent).toContain("dark");
    expect(nav?.textContent).not.toContain("Box");

    // Clear canvas selection -> same Theme picker automatically targets document root ("light")
    act(() => {
      selectInstance(undefined);
    });
    expect(themeSelect?.textContent).toContain("light");
  });

  test("DTCG import uses shared TokenConflictDialog instead of bespoke conflict radios", async () => {
    seedPopulatedState();
    const conflictingDoc = {
      surface: {
        bg: {
          $type: "color",
          $value: { colorSpace: "srgb", components: [0.1, 0.2, 0.3] },
        },
      },
    };
    mountPanel({
      defaultTab: "cssVariables",
      initialDialog: "import",
      initialImportDocument: conflictingDoc,
    });

    const importDialog = document.querySelector('[role="dialog"]');
    expect(importDialog?.textContent).toContain("Import DTCG");
    expect(importDialog?.textContent).toContain("Conflicts: 1");
    expect(importDialog?.textContent).not.toContain("Name conflicts");
    expect(importDialog?.textContent).not.toContain("Overwrite");

    const importBtn = Array.from(
      importDialog?.querySelectorAll("button") ?? []
    ).find((btn) => btn.textContent === "Import");
    expect(importBtn).toBeDefined();
    await act(async () => {
      await userEvent.click(importBtn!);
    });

    const conflictDialog = document.querySelector('[role="dialog"]');
    expect(conflictDialog?.textContent).toContain("Token conflict detected");
    expect(conflictDialog?.textContent).toContain("--surface-bg");
    expect(conflictDialog?.textContent).toContain("Theirs");
    expect(conflictDialog?.textContent).toContain("Ours");
    expect(conflictDialog?.textContent).toContain("Merge");

    const continueBtn = Array.from(
      conflictDialog?.querySelectorAll("button") ?? []
    ).find((btn) => btn.textContent === "Continue");
    expect(continueBtn).toBeDefined();
    await act(async () => {
      await userEvent.click(continueBtn!);
    });

    // Default option in TokenConflictDialog is "Theirs" -> creates --surface-bg-1
    expect(
      toValue($styles.get().get("root-local:base:--surface-bg:")!.value)
    ).toBe("rgb(255 255 255 / 1)");
    expect($styles.get().get("root-local:base:--surface-bg-1:")).toBeDefined();
  });

  test("group view renders Assign tokens checklist and preserves overlapping memberships", async () => {
    seedPopulatedState();
    const el = mountPanel({
      defaultView: { type: "group", groupId: "g-brand" },
    });

    expect(el.textContent).toContain("Assign tokens");
    const surfaceCheckbox = el.querySelector<HTMLButtonElement>(
      "#group-token-g-brand-tok-shared"
    );
    expect(surfaceCheckbox?.getAttribute("aria-checked")).toBe("false");

    await act(async () => {
      await userEvent.click(surfaceCheckbox!);
    });
    expect(
      $styleManager.get().groups.find((group) => group.id === "g-brand")
        ?.tokenIds
    ).toEqual(["tok-btn", "tok-shared"]);
    // Overlapping Actions membership for Button Primary remains intact
    expect(
      $styleManager.get().groups.find((group) => group.id === "g-actions")
        ?.tokenIds
    ).toEqual(["tok-btn"]);
  });

  test("confirms token and CSS variable deletion through existing shared confirmation dialogs", async () => {
    seedPopulatedState();
    const el = mountPanel({ defaultTab: "tokens" });

    const tokenMenuBtn = el.querySelector<HTMLButtonElement>(
      'button[aria-label="Button Primary actions"]'
    );
    expect(tokenMenuBtn).not.toBeNull();
    await act(async () => {
      await userEvent.click(tokenMenuBtn!);
    });
    const deleteTokenItem = Array.from(
      document.querySelectorAll<HTMLElement>('[role="menuitem"]')
    ).find((item) => item.textContent === "Delete");
    expect(deleteTokenItem).toBeDefined();
    await act(async () => {
      await userEvent.click(deleteTokenItem!);
    });

    const tokenDeleteDialog = document.querySelector('[role="dialog"]');
    expect(tokenDeleteDialog?.textContent).toContain("Delete confirmation");
    expect(tokenDeleteDialog?.textContent).toContain(
      'Delete "Button Primary" token from the project including all of its styles?'
    );
    // Cancel keeps the token
    const cancelBtn = Array.from(
      tokenDeleteDialog?.querySelectorAll("button") ?? []
    ).find((btn) => btn.textContent === "Cancel");
    await act(async () => {
      await userEvent.click(cancelBtn!);
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect($styleSources.get().has("tok-btn")).toBe(true);

    // Re-open and confirm delete
    await act(async () => {
      await userEvent.click(tokenMenuBtn!);
    });
    const deleteTokenItemAgain = Array.from(
      document.querySelectorAll<HTMLElement>('[role="menuitem"]')
    ).find((item) => item.textContent === "Delete");
    await act(async () => {
      await userEvent.click(deleteTokenItemAgain!);
    });
    const confirmTokenBtn = Array.from(
      document.querySelector('[role="dialog"]')?.querySelectorAll("button") ??
        []
    ).find((btn) => btn.textContent === "Delete");
    await act(async () => {
      await userEvent.click(confirmTokenBtn!);
    });
    expect($styleSources.get().has("tok-btn")).toBe(false);

    // Switch to CSS variables and confirm variable deletion dialog
    const cssVarsNav = Array.from(
      el.querySelectorAll<HTMLElement>('[role="option"], button')
    ).find((node) => node.textContent?.startsWith("CSS variables"));
    await act(async () => {
      await userEvent.click(cssVarsNav!);
    });
    const varMenuBtn = el.querySelector<HTMLButtonElement>(
      'button[aria-label="--surface-bg actions"]'
    );
    expect(varMenuBtn).not.toBeNull();
    await act(async () => {
      await userEvent.click(varMenuBtn!);
    });
    const deleteVarItem = Array.from(
      document.querySelectorAll<HTMLElement>('[role="menuitem"]')
    ).find((item) => item.textContent === "Delete");
    await act(async () => {
      await userEvent.click(deleteVarItem!);
    });
    const varDeleteDialog = document.querySelector('[role="dialog"]');
    expect(varDeleteDialog?.textContent).toContain("Delete confirmation");
    expect(varDeleteDialog?.textContent).toContain(
      'Delete CSS variable "--surface-bg" from the project?'
    );
    // Cancel keeps the CSS variable
    const cancelVarBtn = Array.from(
      varDeleteDialog?.querySelectorAll("button") ?? []
    ).find((btn) => btn.textContent === "Cancel");
    await act(async () => {
      await userEvent.click(cancelVarBtn!);
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect($styles.get().has("root-local:base:--surface-bg:")).toBe(true);

    // Re-open and confirm CSS variable delete
    await act(async () => {
      await userEvent.click(varMenuBtn!);
    });
    const deleteVarItemAgain = Array.from(
      document.querySelectorAll<HTMLElement>('[role="menuitem"]')
    ).find((item) => item.textContent === "Delete");
    await act(async () => {
      await userEvent.click(deleteVarItemAgain!);
    });
    const confirmVarBtn = Array.from(
      document.querySelector('[role="dialog"]')?.querySelectorAll("button") ??
        []
    ).find((btn) => btn.textContent === "Delete");
    await act(async () => {
      await userEvent.click(confirmVarBtn!);
    });
    expect($styles.get().has("root-local:base:--surface-bg:")).toBe(false);
  });

  test("global search matches token CSS properties/values and CSS variable values/types", () => {
    seedPopulatedState();
    const styles = new Map($styles.get());
    const surface = styles.get("root-local:base:--surface-bg:")!;
    styles.set("root-local:base:--surface-bg:", {
      ...surface,
      type: "color",
    });
    $styles.set(styles);

    // Match token by hyphenated CSS property ("padding-left")
    const el1 = mountPanel({ initialSearchQuery: "padding-left" });
    expect(el1.textContent).toContain("Button Primary");
    expect(el1.textContent).not.toContain("Surface Card");

    // Unmount and search by CSS variable type label ("color")
    act(() => {
      root!.unmount();
    });
    container!.remove();
    const el2 = mountPanel({ initialSearchQuery: "color" });
    expect(el2.textContent).toContain("--surface-bg");

    // Search by CSS variable value ("255 255 255")
    act(() => {
      root!.unmount();
    });
    container!.remove();
    const el3 = mountPanel({ initialSearchQuery: "255 255 255" });
    expect(el3.textContent).toContain("--surface-bg");

    // Search by `:root` alias matches root CSS variables
    act(() => {
      root!.unmount();
    });
    container!.remove();
    const el4 = mountPanel({ initialSearchQuery: ":root" });
    expect(el4.textContent).toContain("--surface-bg");
  });

  test("DtcgImportDialog clears stale valid plan on malformed second file, guards close during async read, and enables Import for identical default site-theme activation", async () => {
    seedPopulatedState();
    mountPanel({ defaultTab: "tokens", initialDialog: "import" });

    const getDialog = () => document.querySelector('[role="dialog"]');
    const getFileInput = () =>
      getDialog()?.querySelector<HTMLInputElement>('input[type="file"]');
    const getImportButton = () =>
      Array.from(getDialog()?.querySelectorAll("button") ?? []).find(
        (btn) => btn.textContent === "Import"
      );

    const selectFiles = async (inputEl: HTMLInputElement, files: File[]) => {
      const transfer = new DataTransfer();
      for (const file of files) {
        transfer.items.add(file);
      }
      inputEl.files = transfer.files;
      await act(async () => {
        inputEl.dispatchEvent(new Event("change", { bubbles: true }));
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
    };

    // 1. Upload valid DTCG file -> plan appears and Import is enabled
    const validFile = new File(
      [
        JSON.stringify({
          color: {
            brand: {
              $type: "color",
              $value: { colorSpace: "srgb", components: [0.2, 0.4, 0.8] },
            },
          },
        }),
      ],
      "valid.tokens.json",
      { type: "application/json" }
    );
    const input = getFileInput();
    expect(input).not.toBeNull();
    await selectFiles(input!, [validFile]);
    expect(getDialog()?.textContent).toContain("CSS variables: +1");
    expect(getImportButton()?.disabled).toBe(false);
    expect(input!.value).toBe("");

    // 2. Upload malformed JSON second -> clears stale plan and disables Import
    const malformedFile = new File(["{ not valid json"], "broken.json", {
      type: "application/json",
    });
    await selectFiles(input!, [malformedFile]);
    expect(getDialog()?.textContent).toContain("Invalid JSON in broken.json");
    expect(getDialog()?.textContent).not.toContain("CSS variables: +1");
    expect(getImportButton()?.disabled).toBe(true);
    expect(input!.value).toBe("");

    // 3. Re-selecting the exact same valid file works because input.value was cleared
    await selectFiles(input!, [validFile]);
    expect(getDialog()?.textContent).toContain("CSS variables: +1");
    expect(getImportButton()?.disabled).toBe(false);

    // 4. Close dialog while an async file.text() read is pending -> late resolve is ignored
    let resolveDelayedText!: (value: string) => void;
    const delayedFile = new File(["{}"], "delayed.tokens.json", {
      type: "application/json",
    });
    delayedFile.text = () =>
      new Promise<string>((resolve) => {
        resolveDelayedText = resolve;
      });
    const dt = new DataTransfer();
    dt.items.add(delayedFile);
    input!.files = dt.files;
    act(() => {
      input!.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const cancelBtn = Array.from(
      getDialog()?.querySelectorAll("button") ?? []
    ).find((btn) => btn.textContent === "Cancel");
    await act(async () => {
      await userEvent.click(cancelBtn!);
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(getDialog()).toBeNull();
    // Resolve late file read after dialog closed
    await act(async () => {
      resolveDelayedText(
        JSON.stringify({
          color: {
            late: {
              $type: "color",
              $value: { colorSpace: "srgb", components: [1, 0, 0] },
            },
          },
        })
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    // Reopen Import dialog via header menu -> must start clean (no stale or late plan)
    const moreBtn = container!.querySelector<HTMLButtonElement>(
      'button[aria-label="More actions"]'
    );
    await act(async () => {
      await userEvent.click(moreBtn!);
    });
    const importMenuItem = Array.from(
      document.querySelectorAll<HTMLElement>('[role="menuitem"]')
    ).find((item) => item.textContent === "Import DTCG");
    await act(async () => {
      await userEvent.click(importMenuItem!);
    });
    expect(getDialog()?.textContent).not.toContain("CSS variables:");
    expect(getImportButton()?.disabled).toBe(true);

    // 5. Identical existing base variable + identical existing default context ("light")
    // with site theme currently "dark": Set default context as site theme is the ONLY change,
    // so Import is enabled and switches activeThemeId to "light" without conflicts
    const typedStyles = new Map($styles.get());
    typedStyles.set("root-local:base:--surface-bg:", {
      ...typedStyles.get("root-local:base:--surface-bg:")!,
      type: "color",
    });
    act(() => {
      $styles.set(typedStyles);
      $styleManager.set({
        ...$styleManager.get(),
        activeThemeId: "t-dark",
      });
    });
    const identicalLightResolver = new File(
      [
        JSON.stringify({
          version: "2025.10",
          sets: {
            base: {
              sources: [
                {
                  surface: {
                    bg: {
                      $type: "color",
                      $value: { colorSpace: "srgb", components: [1, 1, 1] },
                    },
                  },
                },
              ],
            },
          },
          modifiers: {
            theme: {
              default: "light",
              contexts: {
                light: [{}],
              },
            },
          },
          resolutionOrder: [
            { $ref: "#/sets/base" },
            { $ref: "#/modifiers/theme" },
          ],
        }),
      ],
      "light-default.resolver.json",
      { type: "application/json" }
    );
    await selectFiles(getFileInput()!, [identicalLightResolver]);
    expect(getImportButton()?.disabled).toBe(false);
    await act(async () => {
      await userEvent.click(getImportButton()!);
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect($styleManager.get().activeThemeId).toBe("t-light");
  });

  test("DtcgExportDialog resyncs newly added groups and themes when reopened", async () => {
    seedPopulatedState();
    mountPanel({ defaultTab: "tokens", initialDialog: "export" });

    const getDialog = () => document.querySelector('[role="dialog"]');
    // Close export dialog first
    const closeBtn = Array.from(
      getDialog()?.querySelectorAll("button") ?? []
    ).find((btn) => btn.textContent === "Close");
    await act(async () => {
      await userEvent.click(closeBtn!);
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(getDialog()).toBeNull();

    // Add a new group and a new theme while dialog is closed
    $styleManager.set({
      ...$styleManager.get(),
      groups: [
        ...$styleManager.get().groups,
        { id: "g-new", name: "NewGroup", tokenIds: [] },
      ],
      themes: [
        ...$styleManager.get().themes,
        { id: "t-new", name: "sunset", tokenIds: [] },
      ],
    });

    // Reopen Export dialog via header menu
    const moreBtn = container!.querySelector<HTMLButtonElement>(
      'button[aria-label="More actions"]'
    );
    await act(async () => {
      await userEvent.click(moreBtn!);
    });
    const exportMenuItem = Array.from(
      document.querySelectorAll<HTMLElement>('[role="menuitem"]')
    ).find((item) => item.textContent === "Export DTCG");
    await act(async () => {
      await userEvent.click(exportMenuItem!);
    });

    // Switch scope to Groups -> newly added group is checked by default
    const groupsRadio = getDialog()?.querySelector<HTMLButtonElement>(
      "#dtcg-export-groups"
    );
    await act(async () => {
      await userEvent.click(groupsRadio!);
    });
    expect(
      getDialog()
        ?.querySelector("#dtcg-exp-group-g-new")
        ?.getAttribute("aria-checked")
    ).toBe("true");

    // Switch scope to Themes -> newly added theme is checked by default
    const themesRadio = getDialog()?.querySelector<HTMLButtonElement>(
      "#dtcg-export-themes"
    );
    await act(async () => {
      await userEvent.click(themesRadio!);
    });
    expect(
      getDialog()
        ?.querySelector("#dtcg-exp-theme-t-new")
        ?.getAttribute("aria-checked")
    ).toBe("true");
  });

  test("DtcgImportDialog imports schema-less DTCG variables with absent or unsupported $type as type undefined and renders generic Style Value Input", async () => {
    seedPopulatedState();
    mountPanel({ defaultTab: "cssVariables", initialDialog: "import" });

    const getDialog = () => document.querySelector('[role="dialog"]');
    const input =
      getDialog()?.querySelector<HTMLInputElement>('input[type="file"]');
    expect(input).not.toBeNull();

    // Schema-less DTCG document containing both absent $type and unsupported $type
    const untypedFile = new File(
      [
        JSON.stringify({
          customRule: { $value: "1px solid red" },
          customSpacing: { $type: "spacing", $value: "12px" },
        }),
      ],
      "untyped.tokens.json",
      { type: "application/json" }
    );
    const transfer = new DataTransfer();
    transfer.items.add(untypedFile);
    input!.files = transfer.files;
    await act(async () => {
      input!.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(getDialog()?.textContent).toContain("CSS variables: +2");
    const importBtn = Array.from(
      getDialog()?.querySelectorAll("button") ?? []
    ).find((btn) => btn.textContent === "Import");
    expect(importBtn?.disabled).toBe(false);

    await act(async () => {
      await userEvent.click(importBtn!);
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    // Persisted declarations keep type undefined
    const ruleDecl = $styles.get().get("root-local:base:--customrule:");
    expect(ruleDecl).toBeDefined();
    expect(ruleDecl?.type).toBeUndefined();
    const spacingDecl = $styles.get().get("root-local:base:--customspacing:");
    expect(spacingDecl).toBeDefined();
    expect(spacingDecl?.type).toBeUndefined();

    // CSS Variables tab renders both with Type selector "None" and the generic Style Value Input
    expect(container?.textContent).toContain("--customrule");
    expect(container?.textContent).toContain("--customspacing");
    const ruleTypeSelect = container?.querySelector<HTMLButtonElement>(
      'button[aria-label="--customrule (:root · base) Type"]'
    );
    expect(ruleTypeSelect?.textContent).toBe("None");
    const ruleValueInput = container?.querySelector<HTMLInputElement>(
      'input[aria-label="--customrule (:root · base) value"]'
    );
    expect(ruleValueInput).not.toBeNull();
    expect(ruleValueInput?.value).toBe("1px solid red");

    const spacingTypeSelect = container?.querySelector<HTMLButtonElement>(
      'button[aria-label="--customspacing (:root · base) Type"]'
    );
    expect(spacingTypeSelect?.textContent).toBe("None");
    const spacingValueInput = container?.querySelector<HTMLInputElement>(
      'input[aria-label="--customspacing (:root · base) value"]'
    );
    expect(spacingValueInput).not.toBeNull();
    expect(spacingValueInput?.value).toBe("12px");
  });

  test("DtcgExportDialog skips export serialization while closed and computes only when opened", async () => {
    seedPopulatedState();
    const stringifySpy = vi.spyOn(JSON, "stringify");
    mountPanel({ defaultTab: "tokens" });

    // Mutate styles while export dialog is closed
    await act(async () => {
      const nextStyles = new Map($styles.get());
      nextStyles.set("root-local:base:--closed-export-sentinel:", {
        styleSourceId: "root-local",
        breakpointId: "base",
        property: "--closed-export-sentinel",
        type: "color",
        value: { type: "rgb", r: 10, g: 20, b: 30, alpha: 1 },
      });
      $styles.set(nextStyles);
    });

    const serializedClosedSentinel = stringifySpy.mock.calls.some(
      ([arg]: [unknown, ...unknown[]]) =>
        typeof arg === "object" &&
        arg !== null &&
        Object.prototype.hasOwnProperty.call(arg, "closed-export-sentinel")
    );
    expect(serializedClosedSentinel).toBe(false);
    stringifySpy.mockRestore();

    // Open Export DTCG dialog via More actions menu
    const moreBtn = container?.querySelector<HTMLButtonElement>(
      'button[aria-label="More actions"]'
    );
    expect(moreBtn).not.toBeNull();
    await act(async () => {
      await userEvent.click(moreBtn!);
    });
    const exportItem = Array.from(
      document.querySelectorAll('[role="menuitem"]')
    ).find((el) => el.textContent?.includes("Export DTCG"));
    expect(exportItem).toBeDefined();
    await act(async () => {
      await userEvent.click(exportItem!);
    });

    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain("closed-export-sentinel");
  });

  test("color, fontFamily, and fontWeight CSS variable controls expose distinct definition-specific aria-labels", () => {
    seedPopulatedState();
    const nextStyles = new Map($styles.get());
    const addDecl = (
      styleSourceId: string,
      property: `--${string}`,
      type: StyleDecl["type"],
      value: StyleDecl["value"]
    ) => {
      nextStyles.set(`${styleSourceId}:base:${property}:`, {
        styleSourceId,
        breakpointId: "base",
        property,
        type,
        value,
      });
    };
    addDecl("root-local", "--brand-color", "color", {
      type: "rgb",
      r: 10,
      g: 20,
      b: 30,
      alpha: 1,
    });
    addDecl("tok-dark", "--brand-color", "color", {
      type: "rgb",
      r: 200,
      g: 210,
      b: 220,
      alpha: 1,
    });
    addDecl("root-local", "--brand-font", "fontFamily", {
      type: "fontFamily",
      value: ["Inter"],
    });
    addDecl("tok-dark", "--brand-font", "fontFamily", {
      type: "fontFamily",
      value: ["Georgia"],
    });
    addDecl("root-local", "--brand-weight", "fontWeight", {
      type: "keyword",
      value: "400",
    });
    addDecl("tok-dark", "--brand-weight", "fontWeight", {
      type: "keyword",
      value: "700",
    });
    $styles.set(nextStyles);

    mountPanel({ defaultTab: "cssVariables" });

    expect(
      container?.querySelector(
        'input[aria-label="--brand-color (:root · base) value"]'
      )
    ).not.toBeNull();
    expect(
      container?.querySelector(
        'input[aria-label="--brand-color (Dark Palette · base) value"]'
      )
    ).not.toBeNull();
    expect(
      container?.querySelector(
        'input[aria-label="--brand-font (:root · base) value"]'
      )
    ).not.toBeNull();
    expect(
      container?.querySelector(
        'input[aria-label="--brand-font (Dark Palette · base) value"]'
      )
    ).not.toBeNull();
    expect(
      container?.querySelector(
        'button[aria-label="--brand-weight (:root · base) value"]'
      )
    ).not.toBeNull();
    expect(
      container?.querySelector(
        'button[aria-label="--brand-weight (Dark Palette · base) value"]'
      )
    ).not.toBeNull();
  });

  const getDialog = () => document.querySelector('[role="dialog"]');
  const getDialogButton = (label: string) =>
    Array.from(getDialog()?.querySelectorAll("button") ?? []).find(
      (btn) => btn.textContent === label
    );
  const pressEnterOn = async (target: HTMLElement) => {
    await act(async () => {
      target.focus();
      await userEvent.keyboard("{Enter}");
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
  };
  const openMenuItem = async (
    scope: HTMLElement,
    buttonSelector: string,
    itemLabel: string
  ) => {
    const trigger = scope.querySelector<HTMLButtonElement>(buttonSelector);
    expect(trigger).not.toBeNull();
    await act(async () => {
      await userEvent.click(trigger!);
    });
    const menuItem = Array.from(
      document.querySelectorAll<HTMLElement>('[role="menuitem"]')
    ).find((item) => item.textContent === itemLabel);
    expect(menuItem).toBeDefined();
    await act(async () => {
      await userEvent.click(menuItem!);
    });
  };

  test("group and theme create/rename dialogs cancel on Enter when Cancel is focused and still submit on input or primary button Enter", async () => {
    seedPopulatedState();
    const el = mountPanel({ defaultTab: "tokens" });

    // 1. Create group: Enter while Cancel is focused closes without creating
    await act(async () => {
      await userEvent.click(
        el.querySelector<HTMLButtonElement>('button[aria-label="New group"]')!
      );
    });
    const createGroupInput = getDialog()?.querySelector<HTMLInputElement>(
      'input[aria-label="New group"]'
    );
    expect(createGroupInput).not.toBeNull();
    await act(async () => {
      await userEvent.type(createGroupInput!, "CancelledGroup");
    });
    await pressEnterOn(getDialogButton("Cancel")!);
    expect(getDialog()).toBeNull();
    expect($styleManager.get().groups.map((g) => g.name)).toEqual([
      "Brand",
      "Actions",
    ]);

    // Create group: Enter while input is focused submits and creates group
    await act(async () => {
      await userEvent.click(
        el.querySelector<HTMLButtonElement>('button[aria-label="New group"]')!
      );
    });
    const createGroupInput2 = getDialog()?.querySelector<HTMLInputElement>(
      'input[aria-label="New group"]'
    );
    await act(async () => {
      await userEvent.type(createGroupInput2!, "KeyboardGroup");
    });
    await pressEnterOn(createGroupInput2!);
    expect(getDialog()).toBeNull();
    expect($styleManager.get().groups.map((g) => g.name)).toEqual([
      "Brand",
      "Actions",
      "KeyboardGroup",
    ]);

    // 2. Rename group (active view is now KeyboardGroup): Enter on Cancel keeps name
    const main = el.querySelector("main")!;
    await openMenuItem(
      main,
      'button[aria-label="KeyboardGroup actions"]',
      "Rename"
    );
    const renameGroupInput = getDialog()?.querySelector<HTMLInputElement>(
      'input[aria-label="Rename group"]'
    );
    expect(renameGroupInput).not.toBeNull();
    await act(async () => {
      await userEvent.clear(renameGroupInput!);
      await userEvent.type(renameGroupInput!, "CancelledRename");
    });
    await pressEnterOn(getDialogButton("Cancel")!);
    expect(getDialog()).toBeNull();
    expect($styleManager.get().groups.map((g) => g.name)).toEqual([
      "Brand",
      "Actions",
      "KeyboardGroup",
    ]);

    // Rename group: Enter while primary Rename button is focused submits normally
    await openMenuItem(
      main,
      'button[aria-label="KeyboardGroup actions"]',
      "Rename"
    );
    const renameGroupInput2 = getDialog()?.querySelector<HTMLInputElement>(
      'input[aria-label="Rename group"]'
    );
    await act(async () => {
      await userEvent.clear(renameGroupInput2!);
      await userEvent.type(renameGroupInput2!, "RenamedGroup");
    });
    await pressEnterOn(getDialogButton("Rename")!);
    expect(getDialog()).toBeNull();
    expect($styleManager.get().groups.map((g) => g.name)).toEqual([
      "Brand",
      "Actions",
      "RenamedGroup",
    ]);

    // 3. Create theme: Enter while Cancel is focused closes without creating
    await act(async () => {
      await userEvent.click(
        el.querySelector<HTMLButtonElement>('button[aria-label="New theme"]')!
      );
    });
    const createThemeInput = getDialog()?.querySelector<HTMLInputElement>(
      'input[aria-label="New theme"]'
    );
    expect(createThemeInput).not.toBeNull();
    await act(async () => {
      await userEvent.type(createThemeInput!, "cancelled-theme");
    });
    await pressEnterOn(getDialogButton("Cancel")!);
    expect(getDialog()).toBeNull();
    expect($styleManager.get().themes.map((t) => t.name)).toEqual([
      "light",
      "dark",
      "high-contrast",
    ]);

    // Create theme: Enter while input is focused submits and creates theme
    await act(async () => {
      await userEvent.click(
        el.querySelector<HTMLButtonElement>('button[aria-label="New theme"]')!
      );
    });
    const createThemeInput2 = getDialog()?.querySelector<HTMLInputElement>(
      'input[aria-label="New theme"]'
    );
    await act(async () => {
      await userEvent.type(createThemeInput2!, "ocean");
    });
    await pressEnterOn(createThemeInput2!);
    expect(getDialog()).toBeNull();
    expect($styleManager.get().themes.map((t) => t.name)).toEqual([
      "light",
      "dark",
      "high-contrast",
      "ocean",
    ]);

    // 4. Rename theme (active view is now ocean): Enter on Cancel keeps name
    await openMenuItem(main, 'button[aria-label="ocean actions"]', "Rename");
    const renameThemeInput = getDialog()?.querySelector<HTMLInputElement>(
      'input[aria-label="Rename theme"]'
    );
    expect(renameThemeInput).not.toBeNull();
    await act(async () => {
      await userEvent.clear(renameThemeInput!);
      await userEvent.type(renameThemeInput!, "cancelled-ocean");
    });
    await pressEnterOn(getDialogButton("Cancel")!);
    expect(getDialog()).toBeNull();
    expect($styleManager.get().themes.map((t) => t.name)).toEqual([
      "light",
      "dark",
      "high-contrast",
      "ocean",
    ]);

    // Rename theme: Enter while input is focused submits and renames theme
    await openMenuItem(main, 'button[aria-label="ocean actions"]', "Rename");
    const renameThemeInput2 = getDialog()?.querySelector<HTMLInputElement>(
      'input[aria-label="Rename theme"]'
    );
    await act(async () => {
      await userEvent.clear(renameThemeInput2!);
      await userEvent.type(renameThemeInput2!, "midnight");
    });
    await pressEnterOn(renameThemeInput2!);
    expect(getDialog()).toBeNull();
    expect($styleManager.get().themes.map((t) => t.name)).toEqual([
      "light",
      "dark",
      "high-contrast",
      "midnight",
    ]);
  });

  test("token create and rename dialogs cancel on Enter when Cancel is focused and submit on input Enter", async () => {
    seedPopulatedState();
    const el = mountPanel({ defaultTab: "tokens" });

    const getTokenNames = () =>
      Array.from($styleSources.get().values())
        .filter((source) => source.type === "token")
        .map((source) => source.name);

    // 1. Create token: Enter while Cancel is focused closes without creating
    await act(async () => {
      await userEvent.click(
        el.querySelector<HTMLButtonElement>('button[aria-label="New token"]')!
      );
    });
    const createTokenInput = getDialog()?.querySelector<HTMLInputElement>(
      'input[aria-label="New token"]'
    );
    expect(createTokenInput).not.toBeNull();
    await act(async () => {
      await userEvent.type(createTokenInput!, "Cancelled Token");
    });
    await pressEnterOn(getDialogButton("Cancel")!);
    expect(getDialog()).toBeNull();
    expect(getTokenNames()).not.toContain("Cancelled Token");

    // Create token: Enter while input is focused creates token
    await act(async () => {
      await userEvent.click(
        el.querySelector<HTMLButtonElement>('button[aria-label="New token"]')!
      );
    });
    const createTokenInput2 = getDialog()?.querySelector<HTMLInputElement>(
      'input[aria-label="New token"]'
    );
    await act(async () => {
      await userEvent.type(createTokenInput2!, "Keyboard Token");
    });
    await pressEnterOn(createTokenInput2!);
    expect(getDialog()).toBeNull();
    expect(getTokenNames()).toContain("Keyboard Token");

    // 2. Rename token: Enter while Cancel is focused keeps existing token name
    await openMenuItem(
      el,
      'button[aria-label="Surface Card actions"]',
      "Rename"
    );
    const renameTokenInput = getDialog()?.querySelector<HTMLInputElement>(
      'input[aria-label="Rename token"]'
    );
    expect(renameTokenInput).not.toBeNull();
    await act(async () => {
      await userEvent.clear(renameTokenInput!);
      await userEvent.type(renameTokenInput!, "Cancelled Card");
    });
    await pressEnterOn(getDialogButton("Cancel")!);
    expect(getDialog()).toBeNull();
    expect($styleSources.get().get("tok-shared")).toMatchObject({
      name: "Surface Card",
    });

    // Rename token: Enter while input is focused submits rename
    await openMenuItem(
      el,
      'button[aria-label="Surface Card actions"]',
      "Rename"
    );
    const renameTokenInput2 = getDialog()?.querySelector<HTMLInputElement>(
      'input[aria-label="Rename token"]'
    );
    await act(async () => {
      await userEvent.clear(renameTokenInput2!);
      await userEvent.type(renameTokenInput2!, "Renamed Card");
    });
    await pressEnterOn(renameTokenInput2!);
    expect(getDialog()).toBeNull();
    expect($styleSources.get().get("tok-shared")).toMatchObject({
      name: "Renamed Card",
    });
  });

  test("CSS variable create and rename dialogs cancel on Enter when Cancel is focused and preserve input/select/button Enter behavior", async () => {
    seedPopulatedState();
    const el = mountPanel({ defaultTab: "cssVariables" });

    // 1. Create CSS variable: Enter while Cancel is focused closes without creating
    await act(async () => {
      await userEvent.click(
        el.querySelector<HTMLButtonElement>(
          'button[aria-label="New CSS variable"]'
        )!
      );
    });
    const nameInput =
      getDialog()?.querySelector<HTMLInputElement>("#sm-new-var-name");
    const valueInput =
      getDialog()?.querySelector<HTMLInputElement>("#sm-new-var-value");
    expect(nameInput).not.toBeNull();
    expect(valueInput).not.toBeNull();
    await act(async () => {
      await userEvent.clear(nameInput!);
      await userEvent.type(nameInput!, "--cancelled-var");
      await userEvent.type(valueInput!, "12px");
    });
    await pressEnterOn(getDialogButton("Cancel")!);
    expect(getDialog()).toBeNull();
    expect($styles.get().has("root-local:base:--cancelled-var:")).toBe(false);

    // Create CSS variable: Enter while Type select trigger is focused does not submit dialog
    await act(async () => {
      await userEvent.click(
        el.querySelector<HTMLButtonElement>(
          'button[aria-label="New CSS variable"]'
        )!
      );
    });
    const nameInputForSelect =
      getDialog()?.querySelector<HTMLInputElement>("#sm-new-var-name");
    const valueInputForSelect =
      getDialog()?.querySelector<HTMLInputElement>("#sm-new-var-value");
    await act(async () => {
      await userEvent.clear(nameInputForSelect!);
      await userEvent.type(nameInputForSelect!, "--select-var");
      await userEvent.type(valueInputForSelect!, "8px");
    });
    const typeSelectTrigger = getDialog()?.querySelector<HTMLButtonElement>(
      'button[aria-label="Type"]'
    );
    expect(typeSelectTrigger).not.toBeNull();
    await pressEnterOn(typeSelectTrigger!);
    expect(getDialog()).not.toBeNull();
    expect($styles.get().has("root-local:base:--select-var:")).toBe(false);
    // Close open select menu (if opened), then submit via Enter on Name input
    await act(async () => {
      await userEvent.keyboard("{Escape}");
    });
    await pressEnterOn(
      getDialog()!.querySelector<HTMLInputElement>("#sm-new-var-name")!
    );
    expect(getDialog()).toBeNull();
    expect($styles.get().has("root-local:base:--select-var:")).toBe(true);

    // Create CSS variable: Enter while Value input is focused submits and creates variable
    await act(async () => {
      await userEvent.click(
        el.querySelector<HTMLButtonElement>(
          'button[aria-label="New CSS variable"]'
        )!
      );
    });
    const nameInput2 =
      getDialog()?.querySelector<HTMLInputElement>("#sm-new-var-name");
    const valueInput2 =
      getDialog()?.querySelector<HTMLInputElement>("#sm-new-var-value");
    await act(async () => {
      await userEvent.clear(nameInput2!);
      await userEvent.type(nameInput2!, "--from-value");
      await userEvent.type(valueInput2!, "24px");
    });
    await pressEnterOn(valueInput2!);
    expect(getDialog()).toBeNull();
    const createdFromValue = $styles.get().get("root-local:base:--from-value:");
    expect(createdFromValue).toBeDefined();
    expect(toValue(createdFromValue!.value)).toBe("24px");

    // 2. Rename CSS variable: Enter while Cancel is focused keeps existing variable name
    await openMenuItem(
      el,
      'button[aria-label="--surface-bg actions"]',
      "Rename"
    );
    const renameVarInput = getDialog()?.querySelector<HTMLInputElement>(
      'input[aria-label="Rename CSS variable"]'
    );
    expect(renameVarInput).not.toBeNull();
    await act(async () => {
      await userEvent.clear(renameVarInput!);
      await userEvent.type(renameVarInput!, "--cancelled-bg");
    });
    await pressEnterOn(getDialogButton("Cancel")!);
    expect(getDialog()).toBeNull();
    expect($styles.get().has("root-local:base:--surface-bg:")).toBe(true);
    expect($styles.get().has("root-local:base:--cancelled-bg:")).toBe(false);

    // Rename CSS variable: Enter while input is focused submits rename
    await openMenuItem(
      el,
      'button[aria-label="--surface-bg actions"]',
      "Rename"
    );
    const renameVarInput2 = getDialog()?.querySelector<HTMLInputElement>(
      'input[aria-label="Rename CSS variable"]'
    );
    await act(async () => {
      await userEvent.clear(renameVarInput2!);
      await userEvent.type(renameVarInput2!, "--canvas-bg");
    });
    await pressEnterOn(renameVarInput2!);
    expect(getDialog()).toBeNull();
    expect($styles.get().has("root-local:base:--surface-bg:")).toBe(false);
    expect($styles.get().has("root-local:base:--canvas-bg:")).toBe(true);
  });

  test.each([
    { label: "New group", invalidNames: ["", "brand"] },
    { label: "New theme", invalidNames: ["", 'bad"theme', "DARK"] },
  ])(
    "$label keeps invalid submissions open without changing the project",
    async ({ label, invalidNames }) => {
      seedPopulatedState();
      const before = structuredClone($styleManager.get());
      const el = mountPanel();
      await act(async () => {
        await userEvent.click(
          el.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!
        );
      });
      const input = getDialog()!.querySelector<HTMLInputElement>(
        `input[aria-label="${label}"]`
      )!;
      for (const name of invalidNames) {
        if (name !== "") {
          await act(async () => {
            await userEvent.clear(input);
            await userEvent.type(input, name);
          });
        }
        await pressEnterOn(input);
        expect(getDialog()?.contains(input)).toBe(true);
        expect($styleManager.get()).toEqual(before);
      }
    }
  );

  test("applies a suggested variable type to a locked token without unlocking or attaching it", () => {
    seedPopulatedState();
    const declaration: StyleDecl = {
      styleSourceId: "tok-btn",
      breakpointId: "base",
      property: "--gap",
      value: { type: "unit", value: 8, unit: "px" },
    };
    const key = getStyleDeclKey(declaration);
    $styles.set(new Map($styles.get()).set(key, declaration));
    const selections = structuredClone($styleSourceSelections.get());
    const el = mountPanel({ defaultTab: "cssVariables" });
    const suggestion = Array.from(el.querySelectorAll("button")).find(
      (button) => button.textContent === "Suggested: Dimension"
    );
    act(() => {
      suggestion!.click();
    });
    expect($styles.get().get(key)).toMatchObject({
      ...declaration,
      type: "dimension",
    });
    expect($styleSources.get().get("tok-btn")).toMatchObject({ locked: true });
    expect($styleSourceSelections.get()).toEqual(selections);
  });
});
