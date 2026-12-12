import { createRoot, type Root } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { userEvent } from "@vitest/browser/context";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { TooltipProvider } from "@webstudio-is/design-system";
import { getHtmlCodeEditorDiagnostics } from "~/shared/html-code-editor";
import { CodeControl } from "./code";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
const onChange = vi.fn();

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

const renderHtmlCodeControl = (computedValue = "") => {
  act(() =>
    root.render(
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
    )
  );
};

beforeEach(() => {
  onChange.mockReset();
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

test("uses native CodeMirror diagnostics and clickable Fix automatically without a separate InfoCircle tooltip, blocking save only on structural errors", async () => {
  renderHtmlCodeControl("<div>ok</div>");

  await replaceCodeEditorValue("<div><span></div>");

  // Blocking structural error must not save.
  expect(onChange).not.toHaveBeenCalled();

  await waitFor(() => {
    expect(document.body.querySelector(".cm-lintRange-error")).not.toBeNull();
    expect(
      document.body.querySelector('.cm-content[aria-invalid="true"]')
    ).not.toBeNull();
  });
  expect(document.body.querySelectorAll('[aria-invalid="true"]')).toHaveLength(
    1
  );

  // Separate InfoCircle tooltip button beside the label is removed for HTML code controls.
  const labelButtons = document.body.querySelectorAll("label ~ button");
  expect(labelButtons).toHaveLength(0);

  await userEvent.hover(
    document.body.querySelector<HTMLElement>(".cm-lintRange-error")!
  );
  await waitFor(() => {
    const tooltip = document.body.querySelector(".cm-tooltip-lint");
    expect(tooltip?.textContent).toContain(
      "Entered HTML has a validation error."
    );
    const fixButton = tooltip?.querySelector<HTMLButtonElement>(
      ".cm-diagnosticAction"
    );
    expect(fixButton?.textContent).toBe("Fix automatically");
  });

  const fixButton = document.body.querySelector<HTMLButtonElement>(
    ".cm-tooltip-lint .cm-diagnosticAction"
  )!;
  await userEvent.click(fixButton);

  await waitFor(() => {
    expect(onChange).toHaveBeenLastCalledWith({
      type: "string",
      value: "<div><span></span></div>",
    });
    expect(document.body.querySelector(".cm-lintRange-error")).toBeNull();
    expect(document.body.querySelector('[aria-invalid="true"]')).toBeNull();
  });
});

test("offers a CodeMirror fix for the incomplete HTML Embed tag `<a`", async () => {
  renderHtmlCodeControl();
  await replaceCodeEditorValue("<a");

  await waitFor(() => {
    expect(document.body.querySelector(".cm-lintRange-error")).not.toBeNull();
  });
  await userEvent.hover(
    document.body.querySelector<HTMLElement>(".cm-lintRange-error")!
  );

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
    expect(onChange).toHaveBeenLastCalledWith({
      type: "string",
      value: "<a></a>",
    });
    expect(document.body.querySelector(".cm-lintRange-error")).toBeNull();
  });
});

test("saves non-blocking HTML warnings (duplicate attributes, CSS syntax) while showing warning diagnostics", async () => {
  renderHtmlCodeControl("");

  const warningCode = '<meta name="a" name="b"><style>a { color red; }</style>';
  await replaceCodeEditorValue(warningCode);

  await waitFor(() => {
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
  const oversized = `<!-- ${"a".repeat(50_001 - 9)} -->`;
  renderHtmlCodeControl(oversized);

  await waitFor(() => {
    expect(document.body.querySelector(".cm-lintRange-error")).not.toBeNull();
    expect(
      document.body.querySelector('.cm-content[aria-invalid="true"]')
    ).not.toBeNull();
  });

  await userEvent.hover(
    document.body.querySelector<HTMLElement>(".cm-lintRange-error")!
  );
  await waitFor(() => {
    const tooltip = document.body.querySelector(".cm-tooltip-lint");
    expect(tooltip?.textContent).toContain("50000 character limit");
    expect(tooltip?.querySelector(".cm-diagnosticAction")).toBeNull();
  });
});

test("blocks oversized whitespace-only code in editor state and warns on bare CSS with safe Fix automatically in body context", async () => {
  renderHtmlCodeControl(" ".repeat(50_001));

  await waitFor(() => {
    expect(document.body.querySelector(".cm-lintRange-error")).not.toBeNull();
    expect(
      document.body.querySelector('.cm-content[aria-invalid="true"]')
    ).not.toBeNull();
  });

  const bareCss = 'a::before { content: "<span>"; }';
  await replaceCodeEditorValue(bareCss);

  await waitFor(() => {
    expect(onChange).toHaveBeenLastCalledWith({
      type: "string",
      value: bareCss,
    });
    expect(document.body.querySelector(".cm-lintRange-warning")).not.toBeNull();
    expect(document.body.querySelector(".cm-lintRange-error")).toBeNull();
    expect(document.body.querySelector('[aria-invalid="true"]')).toBeNull();
  });

  await userEvent.hover(
    document.body.querySelector<HTMLElement>(".cm-lintRange-warning")!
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
    expect(onChange).toHaveBeenLastCalledWith({
      type: "string",
      value: `<style>\n${bareCss}\n</style>`,
    });
    expect(document.body.querySelector(".cm-lintRange-warning")).toBeNull();
  });
});

test("stale Fix automatically action does not overwrite newer valid edits and recomputes against newer invalid edits", () => {
  const [staleDiagnostic] = getHtmlCodeEditorDiagnostics(
    "<div><span></div>",
    "body"
  );
  const action = staleDiagnostic?.actions?.[0];
  expect(action).toBeDefined();

  const parent = document.createElement("div");
  document.body.appendChild(parent);

  // Case 1: document was already edited to valid HTML before stale action runs.
  const validView = new EditorView({
    parent,
    state: EditorState.create({ doc: "<div>fixed</div>" }),
  });
  action?.apply(validView, staleDiagnostic.from, staleDiagnostic.to);
  expect(validView.state.doc.toString()).toBe("<div>fixed</div>");
  validView.destroy();

  // Case 2: document was edited to newer invalid HTML before stale action runs.
  const editedView = new EditorView({
    parent,
    state: EditorState.create({ doc: "<div><span>newer</div>" }),
  });
  action?.apply(editedView, staleDiagnostic.from, staleDiagnostic.to);
  expect(editedView.state.doc.toString()).toBe("<div><span>newer</span></div>");
  editedView.destroy();
});

test("sets initial aria-invalid immediately on mount only for blocking HTML Embed errors", () => {
  renderHtmlCodeControl("<div><span></div>");
  expect(
    document.body.querySelector('.cm-content[aria-invalid="true"]')
  ).not.toBeNull();

  act(() => root.unmount());
  document.body.innerHTML = "";
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);

  renderHtmlCodeControl('a::before { content: "<span>"; }');
  expect(document.body.querySelector('[aria-invalid="true"]')).toBeNull();
});
