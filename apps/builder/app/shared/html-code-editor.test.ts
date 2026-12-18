import { createElement } from "react";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { Diagnostic } from "@codemirror/lint";
import { userEvent } from "@vitest/browser/context";
import { describe, expect, test, vi } from "vitest";
import { TooltipProvider } from "@webstudio-is/design-system";
import { createBrowserTestRenderer } from "./test-utils";
import {
  getHtmlCodeEditorDiagnostics,
  HtmlCodeEditor,
} from "./html-code-editor";

const applyDiagnosticAction = (
  diagnostic: Diagnostic,
  initialDoc: string,
  options?: { extensions?: Extension[]; disabledFieldset?: boolean }
) => {
  const host = document.createElement(
    options?.disabledFieldset ? "fieldset" : "div"
  );
  if (host instanceof HTMLFieldSetElement) {
    host.disabled = true;
  }
  document.body.appendChild(host);
  const view = new EditorView({
    parent: host,
    state: EditorState.create({
      doc: initialDoc,
      extensions: options?.extensions,
    }),
  });
  const dispatch = vi.spyOn(view, "dispatch");
  try {
    diagnostic.actions![0]!.apply(view, diagnostic.from, diagnostic.to);
    return {
      doc: view.state.doc.toString(),
      dispatched: dispatch.mock.calls.length,
    };
  } finally {
    view.destroy();
    host.remove();
  }
};

describe("getHtmlCodeEditorDiagnostics", () => {
  test("applies Fix automatically for warning-only diagnostics in both body and head contexts", () => {
    const duplicateAttr = '<meta name="a" name="b">';
    for (const context of ["body", "head"] as const) {
      const [diagnostic] = getHtmlCodeEditorDiagnostics(duplicateAttr, context);
      expect(diagnostic?.severity).toBe("warning");
      expect(diagnostic?.message).toBe("Entered HTML has a validation error.");
      expect(diagnostic?.actions?.[0]?.name).toBe("Fix automatically");
      expect(applyDiagnosticAction(diagnostic!, duplicateAttr).doc).toBe(
        '<meta name="a">'
      );
    }

    const bareCss = "body { color: red; }";
    for (const context of ["body", "head"] as const) {
      const [diagnostic] = getHtmlCodeEditorDiagnostics(bareCss, context);
      expect(diagnostic?.severity).toBe("warning");
      expect(diagnostic?.message).not.toContain("Publish warning");
      expect(applyDiagnosticAction(diagnostic!, bareCss).doc).toBe(
        `<style>\n${bareCss}\n</style>`
      );
    }
  });

  test("stale Fix automatically action guards valid edits, rule/severity changes, and recomputes against newer matching edits", () => {
    const [staleHtmlDiag] = getHtmlCodeEditorDiagnostics(
      "<div><span></div>",
      "body"
    );
    expect(applyDiagnosticAction(staleHtmlDiag!, "<div>fixed</div>")).toEqual({
      doc: "<div>fixed</div>",
      dispatched: 0,
    });
    expect(
      applyDiagnosticAction(staleHtmlDiag!, "<div><span>newer</div>").doc
    ).toBe("<div><span>newer</span></div>");

    // Document changed from bare-CSS warning to structurally broken HTML error:
    // ruleId and severity no longer match, so the stale bare-CSS action must no-op.
    const [staleBareCssDiag] = getHtmlCodeEditorDiagnostics(
      "body { color: red; }",
      "head"
    );
    expect(
      applyDiagnosticAction(staleBareCssDiag!, "<div><span></div>")
    ).toEqual({
      doc: "<div><span></div>",
      dispatched: 0,
    });
  });

  test("caps diagnostics at 500 findings with plain truncation message in both body and head contexts", () => {
    const manyWarnings = "<style>a{color red;}</style>".repeat(505);
    for (const context of ["body", "head"] as const) {
      const diagnostics = getHtmlCodeEditorDiagnostics(manyWarnings, context);
      expect(diagnostics).toHaveLength(500);
      expect(diagnostics.at(-1)).toEqual({
        from: 0,
        to: manyWarnings.length,
        severity: "warning",
        message: "6 additional audit findings were omitted from this report.",
      });
    }
  });

  test("suppresses Fix automatically when allowAutoFix is false and guards apply on read-only or disabled editors", () => {
    const broken = "<div><span></div>";
    const [withoutFix] = getHtmlCodeEditorDiagnostics(broken, "body", {
      allowAutoFix: false,
    });
    expect(withoutFix).toMatchObject({
      severity: "error",
      message: "Entered HTML has a validation error.",
    });
    expect(withoutFix?.actions).toBeUndefined();

    const [withFix] = getHtmlCodeEditorDiagnostics(broken, "body");
    expect(withFix?.actions?.[0]).toBeDefined();
    for (const options of [
      { extensions: [EditorState.readOnly.of(true)] },
      { extensions: [EditorView.editable.of(false)] },
      { disabledFieldset: true },
    ]) {
      expect(applyDiagnosticAction(withFix!, broken, options)).toEqual({
        doc: broken,
        dispatched: 0,
      });
    }
  });

  test("omits Fix automatically in tooltip for readOnly HtmlCodeEditor while preserving diagnostics", async () => {
    const onChange = vi.fn();
    const renderer = createBrowserTestRenderer();
    try {
      await renderer.render(
        createElement(TooltipProvider, {
          delayDuration: 0,
          children: createElement(HtmlCodeEditor, {
            context: "body",
            readOnly: true,
            value: "<div><span></div>",
            onChange,
            onChangeComplete: onChange,
          }),
        })
      );

      await vi.waitFor(() => {
        expect(
          document.body.querySelector(".cm-lintRange-error")
        ).not.toBeNull();
      });
      await userEvent.hover(
        document.body.querySelector<HTMLElement>(".cm-lintRange-error")!
      );
      await vi.waitFor(() => {
        const tooltip = document.body.querySelector(".cm-tooltip-lint");
        expect(tooltip?.textContent).toContain(
          "Entered HTML has a validation error."
        );
        expect(tooltip?.querySelector(".cm-diagnosticAction")).toBeNull();
      });
      expect(onChange).not.toHaveBeenCalled();
    } finally {
      renderer.unmount();
    }
  });
});
