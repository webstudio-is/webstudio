import type { EditorView } from "@codemirror/view";
import { describe, expect, test, vi } from "vitest";
import { getHtmlCodeEditorDiagnostics } from "./html-code-editor";

const createStubView = (initialDoc: string) => {
  let doc = initialDoc;
  const dispatch = vi.fn(
    (spec: { changes?: { from: number; to: number; insert: string } }) => {
      if (spec.changes) {
        doc =
          doc.slice(0, spec.changes.from) +
          spec.changes.insert +
          doc.slice(spec.changes.to);
      }
    }
  );
  const view = {
    state: {
      doc: {
        toString: () => doc,
        get length() {
          return doc.length;
        },
      },
    },
    dispatch,
  } as unknown as EditorView;
  return { view, dispatch, getDoc: () => doc };
};

describe("getHtmlCodeEditorDiagnostics", () => {
  test("applies Fix automatically for warning-only diagnostics in both body and head contexts", () => {
    const duplicateAttr = '<meta name="a" name="b">';
    for (const context of ["body", "head"] as const) {
      const [diagnostic] = getHtmlCodeEditorDiagnostics(duplicateAttr, context);
      expect(diagnostic?.severity).toBe("warning");
      expect(diagnostic?.message).toBe("Entered HTML has a validation error.");
      expect(diagnostic?.actions?.[0]?.name).toBe("Fix automatically");

      const { view, getDoc } = createStubView(duplicateAttr);
      diagnostic!.actions![0]!.apply(view, diagnostic!.from, diagnostic!.to);
      expect(getDoc()).toBe('<meta name="a">');
    }

    const bareCss = "body { color: red; }";
    for (const context of ["body", "head"] as const) {
      const [diagnostic] = getHtmlCodeEditorDiagnostics(bareCss, context);
      expect(diagnostic?.severity).toBe("warning");
      expect(diagnostic?.message).not.toContain("Publish warning");

      const { view, getDoc } = createStubView(bareCss);
      diagnostic!.actions![0]!.apply(view, diagnostic!.from, diagnostic!.to);
      expect(getDoc()).toBe(`<style>\n${bareCss}\n</style>`);
    }
  });

  test("stale Fix automatically action guards valid edits, rule/severity changes, and recomputes against newer matching edits", () => {
    const [staleHtmlDiag] = getHtmlCodeEditorDiagnostics(
      "<div><span></div>",
      "body"
    );
    const valid = createStubView("<div>fixed</div>");
    staleHtmlDiag!.actions![0]!.apply(
      valid.view,
      staleHtmlDiag!.from,
      staleHtmlDiag!.to
    );
    expect(valid.dispatch).not.toHaveBeenCalled();
    expect(valid.getDoc()).toBe("<div>fixed</div>");

    const edited = createStubView("<div><span>newer</div>");
    staleHtmlDiag!.actions![0]!.apply(
      edited.view,
      staleHtmlDiag!.from,
      staleHtmlDiag!.to
    );
    expect(edited.getDoc()).toBe("<div><span>newer</span></div>");

    // Document changed from bare-CSS warning to structurally broken HTML error:
    // ruleId and severity no longer match, so the stale bare-CSS action must no-op.
    const [staleBareCssDiag] = getHtmlCodeEditorDiagnostics(
      "body { color: red; }",
      "head"
    );
    const mismatched = createStubView("<div><span></div>");
    staleBareCssDiag!.actions![0]!.apply(
      mismatched.view,
      staleBareCssDiag!.from,
      staleBareCssDiag!.to
    );
    expect(mismatched.dispatch).not.toHaveBeenCalled();
    expect(mismatched.getDoc()).toBe("<div><span></div>");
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
});
