import { forwardRef, useMemo, useState, type ComponentProps } from "react";
import { linter, type Diagnostic } from "@codemirror/lint";
import { EditorView } from "@codemirror/view";
import {
  getHtmlCodeDiagnostics,
  type HtmlFragmentContext,
} from "@webstudio-is/project-build/runtime";
import { CodeEditor } from "./code-editor";

const htmlCodeLintDelayMs = 250;
const maxEditorDiagnostics = 500;

const isEditorEditable = (view: EditorView) =>
  view.state.readOnly === false &&
  view.state.facet(EditorView.editable) &&
  view.dom.closest("fieldset:disabled") === null;

export const getHtmlCodeEditorDiagnostics = (
  code: string,
  context: HtmlFragmentContext,
  options?: { allowAutoFix?: boolean }
): Diagnostic[] => {
  const allowAutoFix = options?.allowAutoFix ?? true;
  const allDiagnostics = getHtmlCodeDiagnostics(code, { context });
  const isTruncated = allDiagnostics.length > maxEditorDiagnostics;
  const diagnostics: Diagnostic[] = (
    isTruncated
      ? allDiagnostics.slice(0, maxEditorDiagnostics - 1)
      : allDiagnostics
  ).map(({ finding, from, to, autoFix }) => ({
    from,
    to,
    severity: finding.severity,
    message: finding.message,
    ...(allowAutoFix &&
      autoFix !== undefined && {
        actions: [
          {
            name: "Fix automatically",
            apply: (view) => {
              if (isEditorEditable(view) === false) {
                return;
              }
              const currentCode = view.state.doc.toString();
              const nextCode =
                currentCode === code
                  ? autoFix
                  : getHtmlCodeDiagnostics(currentCode, { context }).find(
                      (diagnostic) =>
                        diagnostic.finding.ruleId === finding.ruleId &&
                        diagnostic.finding.severity === finding.severity &&
                        diagnostic.autoFix !== undefined
                    )?.autoFix;
              if (nextCode !== undefined && nextCode !== currentCode) {
                view.dispatch({
                  changes: {
                    from: 0,
                    to: view.state.doc.length,
                    insert: nextCode,
                  },
                });
              }
            },
          },
        ],
      }),
  }));
  if (isTruncated) {
    diagnostics.push({
      from: 0,
      to: code.length,
      severity: "warning",
      message: `${allDiagnostics.length - maxEditorDiagnostics + 1} additional audit findings were omitted from this report.`,
    });
  }
  return diagnostics;
};

export const HtmlCodeEditor = forwardRef<
  HTMLDivElement,
  Omit<ComponentProps<typeof CodeEditor>, "lang" | "color" | "invalid"> & {
    context: HtmlFragmentContext;
  }
>(({ context, languageExtensions, ...props }, ref) => {
  const [hasBlockingError, setHasBlockingError] = useState(
    () =>
      getHtmlCodeDiagnostics(props.value, { context, blockingOnly: true })
        .length > 0
  );

  const extensions = useMemo(
    () => [
      ...(languageExtensions ?? []),
      linter(
        (view) => {
          const diagnostics = getHtmlCodeEditorDiagnostics(
            view.state.doc.toString(),
            context,
            { allowAutoFix: props.readOnly !== true && isEditorEditable(view) }
          );
          setHasBlockingError(
            diagnostics.some(({ severity }) => severity === "error")
          );
          return diagnostics;
        },
        { delay: htmlCodeLintDelayMs }
      ),
    ],
    [context, languageExtensions, props.readOnly]
  );

  return (
    <CodeEditor
      ref={ref}
      {...props}
      lang="html"
      invalid={hasBlockingError}
      languageExtensions={extensions}
    />
  );
});

HtmlCodeEditor.displayName = "HtmlCodeEditor";
