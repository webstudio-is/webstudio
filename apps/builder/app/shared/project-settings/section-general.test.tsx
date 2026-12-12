import { act } from "react-dom/test-utils";
import { userEvent } from "@vitest/browser/context";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { TooltipProvider } from "@webstudio-is/design-system";
import { getHtmlCodeEditorDiagnostics } from "~/shared/html-code-editor";
import { $projectSettings } from "~/shared/sync/data-stores";
import { createBrowserTestRenderer } from "~/shared/test-utils";
import { SectionGeneral } from "./section-general";

let renderer: ReturnType<typeof createBrowserTestRenderer>;
let previousSettings: ReturnType<typeof $projectSettings.get>;
const executeMutation = vi.fn(() => ({}) as never);

const renderSectionGeneral = () =>
  renderer.render(
    <TooltipProvider delayDuration={0}>
      <SectionGeneral projectId="project-1" executeMutation={executeMutation} />
    </TooltipProvider>
  );

const replaceCodeEditorValue = async (value: string) => {
  const cmContent = document.body.querySelector<HTMLElement>(".cm-content");
  if (cmContent === null) {
    throw new Error("CodeEditor .cm-content not found");
  }
  await act(async () => {
    cmContent.focus();
    await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}");
    await userEvent.keyboard("{Backspace}");
    if (value.length > 0) {
      document.execCommand("insertText", false, value);
    }
  });
};

beforeEach(() => {
  previousSettings = $projectSettings.get();
  $projectSettings.set({ meta: {}, compiler: {} });
  executeMutation.mockReset().mockImplementation(() => ({}) as never);
  renderer = createBrowserTestRenderer();
});

afterEach(() => {
  renderer.unmount();
  $projectSettings.set(previousSettings);
  vi.restoreAllMocks();
});

test("shows native CodeMirror error diagnostics, applies Fix automatically, and clears on manual edits while keeping draft saves", async () => {
  $projectSettings.set({
    meta: { code: `<meta name="a">\n<div>unclosed` },
    compiler: {},
  });

  await renderSectionGeneral();

  // Uses native CodeMirror lint UI rather than a separate PanelBanner.
  expect(document.body.querySelector('[role="status"]')).toBeNull();
  expect(
    document.body.querySelector('.cm-content[aria-invalid="true"]')
  ).not.toBeNull();

  await vi.waitFor(() => {
    const errorRange = document.body.querySelector<HTMLElement>(
      ".cm-lintRange-error"
    );
    // Underlines the unclosed <div> tag rather than the entire document.
    expect(errorRange?.textContent).toBe("<div>");
  });
  await userEvent.hover(
    document.body.querySelector<HTMLElement>(".cm-lintRange-error")!
  );
  await vi.waitFor(() => {
    const tooltip = document.body.querySelector(".cm-tooltip-lint");
    expect(tooltip?.textContent).toContain(
      "Entered HTML has a validation error."
    );
    expect(tooltip?.querySelector(".cm-diagnosticAction")?.textContent).toBe(
      "Fix automatically"
    );
  });

  await userEvent.click(
    document.body.querySelector<HTMLButtonElement>(
      ".cm-tooltip-lint .cm-diagnosticAction"
    )!
  );
  await vi.waitFor(() => {
    expect(executeMutation).toHaveBeenLastCalledWith({
      id: "projectSettings.update",
      input: { meta: { code: `<meta name="a">\n<div>unclosed</div>` } },
    });
    expect(document.body.querySelector(".cm-lintRange-error")).toBeNull();
    expect(document.body.querySelector('[aria-invalid="true"]')).toBeNull();
  });

  await replaceCodeEditorValue(`<meta name="a">\n<div>broken`);
  await vi.waitFor(() => {
    expect(document.body.querySelector(".cm-lintRange-error")).not.toBeNull();
  });

  await replaceCodeEditorValue(
    `<meta name="a">\n<style>body { color: red; }</style>`
  );
  expect(executeMutation).toHaveBeenLastCalledWith({
    id: "projectSettings.update",
    input: {
      meta: { code: `<meta name="a">\n<style>body { color: red; }</style>` },
    },
  });
  await vi.waitFor(() => {
    expect(document.body.querySelector(".cm-lintRange-error")).toBeNull();
    expect(document.body.querySelector(".cm-lintRange-warning")).toBeNull();
    expect(document.body.querySelector('[aria-invalid="true"]')).toBeNull();
  });
});

test("shows warning-only diagnostics without aria-invalid, uses local ranges for style errors, and saves drafts", async () => {
  await renderSectionGeneral();

  const styleErrorCode = `<meta name="a"><style>a { color red; }</style>`;
  await replaceCodeEditorValue(styleErrorCode);

  // Draft saves immediately regardless of findings.
  expect(executeMutation).toHaveBeenLastCalledWith({
    id: "projectSettings.update",
    input: { meta: { code: styleErrorCode } },
  });

  await vi.waitFor(() => {
    expect(
      document.body.querySelector(".cm-lintRange-warning")?.textContent
    ).toBe("red");
  });
  expect(document.body.querySelector(".cm-lintRange-error")).toBeNull();
  expect(document.body.querySelector('[aria-invalid="true"]')).toBeNull();

  const bareCss = "body { color: red; }";
  await replaceCodeEditorValue(bareCss);

  await vi.waitFor(() => {
    expect(
      document.body.querySelector<HTMLElement>(".cm-lintRange-warning")
        ?.textContent
    ).toBe(bareCss);
  });
  await userEvent.hover(
    document.body.querySelector<HTMLElement>(".cm-lintRange-warning")!
  );
  await vi.waitFor(() => {
    const tooltip =
      document.body.querySelector(".cm-tooltip-lint")?.textContent;
    expect(tooltip).toContain(
      "Custom code contains CSS outside a <style> tag. Wrap CSS in <style>...</style> so browsers apply it instead of rendering it as text."
    );
    expect(tooltip).not.toContain("Publish warning");
  });
  expect(document.body.querySelector('[aria-invalid="true"]')).toBeNull();
});

test("validates asynchronously loaded projectSettings and over-limit custom code without autofix", async () => {
  $projectSettings.set(undefined);
  await renderSectionGeneral();

  expect(document.body.querySelector('[aria-invalid="true"]')).toBeNull();

  act(() => {
    $projectSettings.set({
      meta: { code: "<style>body { color: red; }" },
      compiler: {},
    });
  });

  await vi.waitFor(() => {
    expect(document.body.querySelector(".cm-lintRange-error")).not.toBeNull();
    expect(
      document.body.querySelector('.cm-content[aria-invalid="true"]')
    ).not.toBeNull();
  });

  // Clear back to valid code first so the over-limit assertion cannot pass
  // vacuously on the previous error state.
  act(() => {
    $projectSettings.set({
      meta: { code: `<meta name="ok">` },
      compiler: {},
    });
  });

  await vi.waitFor(() => {
    expect(document.body.querySelector(".cm-lintRange-error")).toBeNull();
    expect(document.body.querySelector('[aria-invalid="true"]')).toBeNull();
  });

  const oversizedCode = `<!-- ${"a".repeat(50_001 - 9)} -->`;
  act(() => {
    $projectSettings.set({
      meta: { code: oversizedCode },
      compiler: {},
    });
  });

  await vi.waitFor(() => {
    expect(document.body.querySelector(".cm-lintRange-error")).not.toBeNull();
    expect(
      document.body.querySelector('.cm-content[aria-invalid="true"]')
    ).not.toBeNull();
  });
  expect(getHtmlCodeEditorDiagnostics(oversizedCode, "head")).toEqual([
    {
      from: 0,
      to: oversizedCode.length,
      severity: "error",
      message: "Custom code exceeds 50,000 characters.",
    },
  ]);
});

test("applies native lint diagnostics and autofix inside the maximized editor dialog", async () => {
  $projectSettings.set({
    meta: { code: `<meta name="a">\n<div>unclosed` },
    compiler: {},
  });

  await renderSectionGeneral();

  const maximizeButton = document.body
    .querySelector<HTMLElement>('[data-invalid="true"]')
    ?.parentElement?.querySelector<HTMLButtonElement>('button[type="button"]');
  expect(maximizeButton).not.toBeNull();

  await act(async () => {
    maximizeButton?.click();
  });

  await vi.waitFor(() => {
    const dialog = document.body.querySelector("[data-editor-dialog-content]");
    expect(
      dialog?.querySelector('.cm-content[aria-invalid="true"]')
    ).not.toBeNull();
    expect(dialog?.querySelector(".cm-lintRange-error")?.textContent).toBe(
      "<div>"
    );
  });

  await userEvent.hover(
    document.body.querySelector<HTMLElement>(
      "[data-editor-dialog-content] .cm-lintRange-error"
    )!
  );
  await vi.waitFor(() => {
    expect(
      document.body.querySelector(".cm-tooltip-lint .cm-diagnosticAction")
        ?.textContent
    ).toBe("Fix automatically");
  });
  await userEvent.click(
    document.body.querySelector<HTMLButtonElement>(
      ".cm-tooltip-lint .cm-diagnosticAction"
    )!
  );

  await vi.waitFor(() => {
    expect(
      document.body.querySelector("[data-editor-dialog-content]")
    ).not.toBeNull();
    expect(
      document.body.querySelector(
        "[data-editor-dialog-content] .cm-lintRange-error"
      )
    ).toBeNull();
    expect(executeMutation).toHaveBeenLastCalledWith({
      id: "projectSettings.update",
      input: { meta: { code: `<meta name="a">\n<div>unclosed</div>` } },
    });
  });
});
