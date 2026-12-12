import { createRoot, type Root } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { userEvent } from "@vitest/browser/context";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { TooltipProvider } from "@webstudio-is/design-system";
import { getHtmlCodeEditorDiagnostics } from "~/shared/html-code-editor";
import { $projectSettings } from "~/shared/sync/data-stores";
import { SectionGeneral } from "./section-general";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let previousSettings: ReturnType<typeof $projectSettings.get>;
const executeMutation = vi.fn(() => ({}) as never);

const waitFor = async (assertion: () => void, timeout = 2000) => {
  const start = Date.now();
  let lastError: unknown;
  while (Date.now() - start < timeout) {
    try {
      assertion();
      return;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
  throw lastError;
};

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
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  $projectSettings.set(previousSettings);
  vi.restoreAllMocks();
});

test("shows native CodeMirror error diagnostics on invalid custom code and clears when fixed while keeping draft saves", async () => {
  $projectSettings.set({
    meta: { code: `<meta name="a">\n<div>unclosed` },
    compiler: {},
  });

  act(() =>
    root.render(
      <TooltipProvider delayDuration={0}>
        <SectionGeneral
          projectId="project-1"
          executeMutation={executeMutation}
        />
      </TooltipProvider>
    )
  );

  // Uses native CodeMirror lint UI rather than a separate PanelBanner.
  expect(document.body.querySelector('[role="status"]')).toBeNull();
  expect(
    document.body.querySelector('.cm-content[aria-invalid="true"]')
  ).not.toBeNull();

  await waitFor(() => {
    const errorRange = document.body.querySelector<HTMLElement>(
      ".cm-lintRange-error"
    );
    expect(errorRange).not.toBeNull();
    // Underlines the unclosed <div> tag rather than the entire document.
    expect(errorRange?.textContent).toBe("<div>");
  });
  await userEvent.hover(
    document.body.querySelector<HTMLElement>(".cm-lintRange-error")!
  );
  await waitFor(() => {
    expect(
      document.body.querySelector(".cm-tooltip-lint")?.textContent
    ).toContain("Entered HTML has a validation error.");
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

  await waitFor(() => {
    expect(document.body.querySelector(".cm-lintRange-error")).toBeNull();
    expect(document.body.querySelector(".cm-lintRange-warning")).toBeNull();
    expect(document.body.querySelector('[aria-invalid="true"]')).toBeNull();
  });
});

test("shows warning-only diagnostics without aria-invalid, uses local ranges for style errors, and saves drafts", async () => {
  act(() =>
    root.render(
      <TooltipProvider delayDuration={0}>
        <SectionGeneral
          projectId="project-1"
          executeMutation={executeMutation}
        />
      </TooltipProvider>
    )
  );

  const styleErrorCode = `<meta name="a"><style>a { color red; }</style>`;
  await replaceCodeEditorValue(styleErrorCode);

  // Draft saves immediately regardless of findings.
  expect(executeMutation).toHaveBeenLastCalledWith({
    id: "projectSettings.update",
    input: { meta: { code: styleErrorCode } },
  });

  await waitFor(() => {
    const warningRange = document.body.querySelector(".cm-lintRange-warning");
    expect(warningRange).not.toBeNull();
    expect(warningRange?.textContent).toBe("red");
  });
  expect(document.body.querySelector(".cm-lintRange-error")).toBeNull();
  expect(document.body.querySelector('[aria-invalid="true"]')).toBeNull();

  const bareCss = "body { color: red; }";
  await replaceCodeEditorValue(bareCss);

  await waitFor(() => {
    const warningRange = document.body.querySelector<HTMLElement>(
      ".cm-lintRange-warning"
    );
    expect(warningRange).not.toBeNull();
    expect(warningRange?.textContent).toBe(bareCss);
  });
  await userEvent.hover(
    document.body.querySelector<HTMLElement>(".cm-lintRange-warning")!
  );
  await waitFor(() => {
    const tooltip =
      document.body.querySelector(".cm-tooltip-lint")?.textContent;
    expect(tooltip).toContain(
      "Custom code contains CSS outside a <style> tag. Wrap CSS in <style>...</style> so browsers apply it instead of rendering it as text."
    );
    expect(tooltip).not.toContain("Publish warning");
  });
  expect(document.body.querySelector('[aria-invalid="true"]')).toBeNull();
});

test("validates asynchronously loaded projectSettings and over-limit custom code with native diagnostics", async () => {
  $projectSettings.set(undefined);

  act(() =>
    root.render(
      <TooltipProvider delayDuration={0}>
        <SectionGeneral
          projectId="project-1"
          executeMutation={executeMutation}
        />
      </TooltipProvider>
    )
  );

  expect(document.body.querySelector('[aria-invalid="true"]')).toBeNull();

  act(() => {
    $projectSettings.set({
      meta: { code: "<style>body { color: red; }" },
      compiler: {},
    });
  });

  await waitFor(() => {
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

  await waitFor(() => {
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

  await waitFor(() => {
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

  act(() =>
    root.render(
      <TooltipProvider delayDuration={0}>
        <SectionGeneral
          projectId="project-1"
          executeMutation={executeMutation}
        />
      </TooltipProvider>
    )
  );

  const editorContent = document.body.querySelector<HTMLElement>(
    '[data-invalid="true"]'
  );
  const maximizeButton =
    editorContent?.parentElement?.querySelector<HTMLButtonElement>(
      'button[type="button"]'
    );
  expect(maximizeButton).not.toBeNull();

  await act(async () => {
    maximizeButton?.click();
  });

  await waitFor(() => {
    const dialog = document.body.querySelector("[data-editor-dialog-content]");
    expect(dialog).not.toBeNull();
    expect(
      dialog?.querySelector('.cm-content[aria-invalid="true"]')
    ).not.toBeNull();
    expect(dialog?.querySelector(".cm-lintRange-error")?.textContent).toBe(
      "<div>"
    );
  });

  const dialog = document.body.querySelector<HTMLElement>(
    "[data-editor-dialog-content]"
  );
  const errorRange = dialog?.querySelector<HTMLElement>(".cm-lintRange-error");
  expect(errorRange).not.toBeNull();
  await userEvent.hover(errorRange!);

  await waitFor(() => {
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

  await waitFor(() => {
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

test("caps custom code editor diagnostics with the shared 500-finding audit limit", () => {
  const manyWarningsCode = "<style>a{color red;}</style>".repeat(505);
  expect(manyWarningsCode.length).toBeLessThan(50_000);

  const diagnostics = getHtmlCodeEditorDiagnostics(manyWarningsCode, "head");
  expect(diagnostics).toHaveLength(500);
  expect(diagnostics.at(-1)).toEqual({
    from: 0,
    to: manyWarningsCode.length,
    severity: "warning",
    message: "6 additional audit findings were omitted from this report.",
  });
});

test("applies clickable native Fix automatically action in Project Settings and omits autofix for over-limit code", async () => {
  $projectSettings.set({
    meta: { code: `<meta name="a">\n<div>unclosed` },
    compiler: {},
  });

  act(() =>
    root.render(
      <TooltipProvider delayDuration={0}>
        <SectionGeneral
          projectId="project-1"
          executeMutation={executeMutation}
        />
      </TooltipProvider>
    )
  );

  await waitFor(() => {
    expect(document.body.querySelector(".cm-lintRange-error")).not.toBeNull();
  });

  await userEvent.hover(
    document.body.querySelector<HTMLElement>(".cm-lintRange-error")!
  );
  await waitFor(() => {
    const fixButton = document.body.querySelector<HTMLButtonElement>(
      ".cm-tooltip-lint .cm-diagnosticAction"
    );
    expect(fixButton?.textContent).toBe("Fix automatically");
  });

  await userEvent.click(
    document.body.querySelector<HTMLButtonElement>(
      ".cm-tooltip-lint .cm-diagnosticAction"
    )!
  );

  await waitFor(() => {
    expect(executeMutation).toHaveBeenLastCalledWith({
      id: "projectSettings.update",
      input: { meta: { code: `<meta name="a">\n<div>unclosed</div>` } },
    });
    expect(document.body.querySelector(".cm-lintRange-error")).toBeNull();
    expect(document.body.querySelector('[aria-invalid="true"]')).toBeNull();
  });

  const oversized = `<!-- ${"a".repeat(50_001 - 9)} -->`;
  expect(
    getHtmlCodeEditorDiagnostics(oversized, "head")[0]?.actions
  ).toBeUndefined();
});
