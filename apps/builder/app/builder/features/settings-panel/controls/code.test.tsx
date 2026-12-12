import { act } from "react-dom/test-utils";
import { userEvent } from "@vitest/browser/context";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { TooltipProvider } from "@webstudio-is/design-system";
import { createBrowserTestRenderer } from "~/shared/test-utils";
import { CodeControl } from "./code";

let renderer: ReturnType<typeof createBrowserTestRenderer>;
const onChange = vi.fn();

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

const renderHtmlCodeControl = (computedValue = "") =>
  renderer.render(
    <TooltipProvider delayDuration={0}>
      <CodeControl
        instanceId="html-embed-1"
        meta={{
          type: "string",
          control: "code",
          language: "html",
          required: false,
        }}
        prop={undefined}
        propName="code"
        computedValue={computedValue}
        onChange={onChange}
      />
    </TooltipProvider>
  );

const hoverAndClickFix = async (
  rangeSelector: ".cm-lintRange-error" | ".cm-lintRange-warning",
  expectedMessage?: string
) => {
  await userEvent.hover(
    document.body.querySelector<HTMLElement>(rangeSelector)!
  );
  await vi.waitFor(() => {
    const tooltip = document.body.querySelector(".cm-tooltip-lint");
    if (expectedMessage !== undefined) {
      expect(tooltip?.textContent).toContain(expectedMessage);
    }
    expect(tooltip?.querySelector(".cm-diagnosticAction")?.textContent).toBe(
      "Fix automatically"
    );
  });
  await userEvent.click(
    document.body.querySelector<HTMLButtonElement>(
      ".cm-tooltip-lint .cm-diagnosticAction"
    )!
  );
};

beforeEach(() => {
  onChange.mockReset();
  renderer = createBrowserTestRenderer();
});

afterEach(() => {
  renderer.unmount();
  vi.restoreAllMocks();
});

test("uses native CodeMirror diagnostics and clickable Fix automatically without a separate InfoCircle tooltip, blocking save only on structural errors", async () => {
  await renderHtmlCodeControl("<div>ok</div>");

  await replaceCodeEditorValue("<div><span></div>");

  // Blocking structural error must not save.
  expect(onChange).not.toHaveBeenCalled();

  await vi.waitFor(() => {
    expect(document.body.querySelector(".cm-lintRange-error")).not.toBeNull();
    expect(
      document.body.querySelector('.cm-content[aria-invalid="true"]')
    ).not.toBeNull();
  });
  expect(document.body.querySelectorAll('[aria-invalid="true"]')).toHaveLength(
    1
  );
  // Separate InfoCircle tooltip button beside the label is removed for HTML code controls.
  expect(document.body.querySelectorAll("label ~ button")).toHaveLength(0);

  await hoverAndClickFix(
    ".cm-lintRange-error",
    "Entered HTML has a validation error."
  );

  await vi.waitFor(() => {
    expect(onChange).toHaveBeenLastCalledWith({
      type: "string",
      value: "<div><span></span></div>",
    });
    expect(document.body.querySelector(".cm-lintRange-error")).toBeNull();
    expect(document.body.querySelector('[aria-invalid="true"]')).toBeNull();
  });
});

test("offers a CodeMirror fix for the incomplete HTML Embed tag `<a`", async () => {
  await renderHtmlCodeControl();
  await replaceCodeEditorValue("<a");

  await vi.waitFor(() => {
    expect(document.body.querySelector(".cm-lintRange-error")).not.toBeNull();
  });
  await hoverAndClickFix(".cm-lintRange-error");

  await vi.waitFor(() => {
    expect(onChange).toHaveBeenLastCalledWith({
      type: "string",
      value: "<a></a>",
    });
    expect(document.body.querySelector(".cm-lintRange-error")).toBeNull();
  });
});

test("saves non-blocking HTML warnings (duplicate attributes, CSS syntax) while showing warning diagnostics", async () => {
  await renderHtmlCodeControl("");

  const warningCode = '<meta name="a" name="b"><style>a { color red; }</style>';
  await replaceCodeEditorValue(warningCode);

  await vi.waitFor(() => {
    expect(onChange).toHaveBeenLastCalledWith({
      type: "string",
      value: warningCode,
    });
    expect(document.body.querySelector(".cm-lintRange-warning")).not.toBeNull();
    expect(document.body.querySelector(".cm-lintRange-error")).toBeNull();
    expect(document.body.querySelector('[aria-invalid="true"]')).toBeNull();
  });
});

test("blocks saving over-50,000-char HTML Embed code without offering a destructive Fix automatically action", async () => {
  await renderHtmlCodeControl(`<!-- ${"a".repeat(50_001 - 9)} -->`);

  await vi.waitFor(() => {
    expect(document.body.querySelector(".cm-lintRange-error")).not.toBeNull();
    expect(
      document.body.querySelector('.cm-content[aria-invalid="true"]')
    ).not.toBeNull();
  });

  await userEvent.hover(
    document.body.querySelector<HTMLElement>(".cm-lintRange-error")!
  );
  await vi.waitFor(() => {
    const tooltip = document.body.querySelector(".cm-tooltip-lint");
    expect(tooltip?.textContent).toContain("50000 character limit");
    expect(tooltip?.querySelector(".cm-diagnosticAction")).toBeNull();
  });
});

test("blocks oversized whitespace-only code in editor state and warns on bare CSS with safe Fix automatically in body context", async () => {
  await renderHtmlCodeControl(" ".repeat(50_001));

  await vi.waitFor(() => {
    expect(document.body.querySelector(".cm-lintRange-error")).not.toBeNull();
    expect(
      document.body.querySelector('.cm-content[aria-invalid="true"]')
    ).not.toBeNull();
  });

  const bareCss = 'a::before { content: "<span>"; }';
  await replaceCodeEditorValue(bareCss);

  await vi.waitFor(() => {
    expect(onChange).toHaveBeenLastCalledWith({
      type: "string",
      value: bareCss,
    });
    expect(document.body.querySelector(".cm-lintRange-warning")).not.toBeNull();
    expect(document.body.querySelector(".cm-lintRange-error")).toBeNull();
    expect(document.body.querySelector('[aria-invalid="true"]')).toBeNull();
  });

  await hoverAndClickFix(".cm-lintRange-warning");

  await vi.waitFor(() => {
    expect(onChange).toHaveBeenLastCalledWith({
      type: "string",
      value: `<style>\n${bareCss}\n</style>`,
    });
    expect(document.body.querySelector(".cm-lintRange-warning")).toBeNull();
  });
});

test("sets initial aria-invalid immediately on mount only for blocking HTML Embed errors", async () => {
  await renderHtmlCodeControl("<div><span></div>");
  expect(
    document.body.querySelector('.cm-content[aria-invalid="true"]')
  ).not.toBeNull();

  renderer.unmount();
  renderer = createBrowserTestRenderer();
  await renderHtmlCodeControl('a::before { content: "<span>"; }');
  expect(document.body.querySelector('[aria-invalid="true"]')).toBeNull();
});
