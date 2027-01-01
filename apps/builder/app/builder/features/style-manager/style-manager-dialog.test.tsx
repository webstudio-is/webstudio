import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { expect, test } from "vitest";
import { TooltipProvider } from "@webstudio-is/design-system";
import "@webstudio-is/design-system/global.css";
import {
  getStyleDeclKey,
  ROOT_INSTANCE_ID,
  type StyleDecl,
  type StyleSource,
} from "@webstudio-is/sdk";
import { $isStyleManagerOpen } from "~/shared/nano-states";
import {
  $breakpoints,
  $styles,
  $styleSourceSelections,
  $styleSources,
} from "~/shared/sync/data-stores";
import { StyleManagerDialog } from "./style-manager-dialog";

test("long sections stay in order and each list reveals all checkboxes during selection", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const breakpoints = $breakpoints.get();
  const sources = $styleSources.get();
  const selections = $styleSourceSelections.get();
  const styles = $styles.get();
  const declarations: StyleDecl[] = Array.from({ length: 40 }, (_, index) => ({
    styleSourceId: "local",
    breakpointId: "base",
    property: `--gap-${index}` as const,
    value: { type: "unit", unit: "px", value: index },
  }));
  declarations.push({
    styleSourceId: "local",
    breakpointId: "base",
    property: "display",
    value: { type: "keyword", value: "grid" },
  });
  $breakpoints.set(new Map([["base", { id: "base", label: "Base" }]]));
  $styleSources.set(
    new Map<string, StyleSource>([
      ["local", { type: "local", id: "local" }],
      ["a", { type: "token", id: "a", name: "A" }],
      ["b", { type: "token", id: "b", name: "B" }],
    ])
  );
  $styleSourceSelections.set(
    new Map([
      [ROOT_INSTANCE_ID, { instanceId: ROOT_INSTANCE_ID, values: ["local"] }],
    ])
  );
  $styles.set(
    new Map(declarations.map((decl) => [getStyleDeclKey(decl), decl]))
  );
  $isStyleManagerOpen.set(true);
  try {
    await act(async () =>
      root.render(
        <TooltipProvider>
          <StyleManagerDialog />
        </TooltipProvider>
      )
    );
    const checkbox = (label: string) =>
      document.querySelector<HTMLButtonElement>(
        `[role="dialog"] [role="checkbox"][aria-label="${label}"]`
      )!;
    const variables = document.querySelectorAll<HTMLButtonElement>(
      '[role="dialog"] [role="checkbox"][aria-label^="--gap-"]'
    );
    expect(variables.length).toBe(40);
    const last = variables[variables.length - 1];
    const property = checkbox("display");
    const verifyLayout = () =>
      expect(property.getBoundingClientRect().top).toBeGreaterThan(
        last.getBoundingClientRect().bottom
      );
    verifyLayout();
    property.scrollIntoView({ block: "end" });
    verifyLayout();
    for (const [first, other] of [
      ["Select token A", "Select token B"],
      ["--gap-0", "--gap-1"],
    ]) {
      act(() => checkbox(first).click());
      expect(checkbox(first).getAttribute("aria-checked")).toBe("true");
      expect(getComputedStyle(checkbox(other)).opacity).toBe("1");
    }
  } finally {
    act(() => root.unmount());
    container.remove();
    $isStyleManagerOpen.set(false);
    $styles.set(styles);
    $styleSources.set(sources);
    $styleSourceSelections.set(selections);
    $breakpoints.set(breakpoints);
  }
});
