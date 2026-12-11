import { createRoot, type Root } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { userEvent } from "@vitest/browser/context";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { TooltipProvider } from "@webstudio-is/design-system";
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

test("shows blocking error on initial invalid custom code and clears when fixed while keeping draft saves", async () => {
  $projectSettings.set({
    meta: { code: "<style>body { color: red; }" },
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

  const status = document.body.querySelector('[role="status"]');
  expect(status?.textContent).toContain(
    "Cannot publish: Entered HTML has a validation error."
  );
  expect(
    document.body.querySelector('[aria-invalid="true"]')
  ).not.toBeNull();

  await replaceCodeEditorValue("<style>body { color: red; }</style>");

  expect(executeMutation).toHaveBeenLastCalledWith({
    id: "projectSettings.update",
    input: { meta: { code: "<style>body { color: red; }</style>" } },
  });

  await waitFor(() => {
    expect(document.body.querySelector('[role="status"]')).toBeNull();
    expect(document.body.querySelector('[aria-invalid="true"]')).toBeNull();
  });
});

test("debounces validation while typing, shows warning-only findings without aria-invalid, and saves drafts regardless of findings", async () => {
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

  expect(document.body.querySelector('[role="status"]')).toBeNull();

  const bareCss = "body { color: red; }";
  await replaceCodeEditorValue(bareCss);

  // Draft saves immediately even with findings, while validation is debounced.
  expect(executeMutation).toHaveBeenLastCalledWith({
    id: "projectSettings.update",
    input: { meta: { code: bareCss } },
  });
  expect(document.body.querySelector('[role="status"]')).toBeNull();

  await waitFor(() => {
    const status = document.body.querySelector('[role="status"]');
    expect(status?.textContent).toContain(
      "Publish warning: Custom code contains CSS outside a <style> tag. Wrap CSS in <style>...</style> so browsers apply it instead of rendering it as text."
    );
  });
  expect(document.body.querySelector('[aria-invalid="true"]')).toBeNull();

  const brokenHtml = "<style>body { color: red; }";
  await replaceCodeEditorValue(brokenHtml);

  expect(executeMutation).toHaveBeenLastCalledWith({
    id: "projectSettings.update",
    input: { meta: { code: brokenHtml } },
  });

  await waitFor(() => {
    const status = document.body.querySelector('[role="status"]');
    expect(status?.textContent).toContain(
      "Cannot publish: Entered HTML has a validation error."
    );
    expect(
      document.body.querySelector('[aria-invalid="true"]')
    ).not.toBeNull();
  });
});

test("validates asynchronously loaded projectSettings (dashboard mode) and over-limit custom code", async () => {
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

  expect(document.body.querySelector('[role="status"]')).toBeNull();

  act(() => {
    $projectSettings.set({
      meta: { code: "<style>body { color: red; }" },
      compiler: {},
    });
  });

  expect(document.body.querySelector('[role="status"]')?.textContent).toContain(
    "Cannot publish: Entered HTML has a validation error."
  );
  expect(
    document.body.querySelector('[aria-invalid="true"]')
  ).not.toBeNull();

  act(() => {
    $projectSettings.set({
      meta: { code: `<!-- ${"a".repeat(50_001 - 9)} -->` },
      compiler: {},
    });
  });

  expect(document.body.querySelector('[role="status"]')?.textContent).toContain(
    "Cannot publish: Custom code exceeds 50,000 characters."
  );
  expect(
    document.body.querySelector('[aria-invalid="true"]')
  ).not.toBeNull();
});

test("flushes custom code validation immediately on editor blur", async () => {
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

  await replaceCodeEditorValue("body { color: red; }");
  // Still debounced immediately after edit.
  expect(document.body.querySelector('[role="status"]')).toBeNull();

  const cmContent = document.body.querySelector<HTMLElement>(".cm-content");
  expect(cmContent).not.toBeNull();
  act(() => {
    cmContent?.blur();
  });

  expect(document.body.querySelector('[role="status"]')?.textContent).toContain(
    "Publish warning: Custom code contains CSS outside a <style> tag. Wrap CSS in <style>...</style> so browsers apply it instead of rendering it as text."
  );
  expect(document.body.querySelector('[aria-invalid="true"]')).toBeNull();
});

test("caps rendered custom code findings with the shared audit limit in a bounded scrollable banner", () => {
  const manyWarningsCode = "<script>+</script>".repeat(505);
  expect(manyWarningsCode.length).toBeLessThan(50_000);

  $projectSettings.set({
    meta: { code: manyWarningsCode },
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

  const status = document.body.querySelector<HTMLElement>('[role="status"]');
  expect(status).not.toBeNull();
  expect(status?.textContent).toContain(
    "Publish warning: 6 additional audit findings were omitted from this report."
  );

  const list = status?.querySelector<HTMLElement>("div");
  expect(list).not.toBeNull();
  expect(list?.children).toHaveLength(500);
  const listStyle = list ? window.getComputedStyle(list) : undefined;
  expect(listStyle?.maxHeight).toBe("160px");
  expect(listStyle?.overflowY).toBe("auto");
  expect(document.body.querySelector('[aria-invalid="true"]')).toBeNull();
});
