import { forwardRef, useMemo, useState, type ComponentProps } from "react";
import { linter, type Diagnostic } from "@codemirror/lint";
import {
  getHtmlCodeBlockingDiagnostic,
  getHtmlCodeDiagnostics,
} from "@webstudio-is/project-build/runtime";
import { CodeEditor } from "./code-editor";

export type HtmlCodeEditorContext = "body" | "head";

const htmlCodeLintDelayMs = 250;
const maxEditorDiagnostics = 500;

export const getHtmlCodeEditorDiagnostics = (
  code: string,
  context: HtmlCodeEditorContext
): Diagnostic[] => {
  const allDiagnostics = getHtmlCodeDiagnostics(code, { context });
  const visibleDiagnostics =
    allDiagnostics.length <= maxEditorDiagnostics
      ? allDiagnostics
      : [
          ...allDiagnostics.filter(
            ({ finding }) => finding.severity === "error"
          ),
          ...allDiagnostics.filter(
            ({ finding }) => finding.severity !== "error"
          ),
        ].slice(0, maxEditorDiagnostics - 1);
  const editorDiagnostics: Diagnostic[] = visibleDiagnostics.map(
    ({ finding, from, to, autoFix }) => ({
      from,
      to,
      severity: finding.severity,
      message: finding.message,
      ...(autoFix === undefined
        ? {}
        : {
            actions: [
              {
                name: "Fix automatically",
                apply: (view) => {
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
                  if (nextCode === undefined || nextCode === currentCode) {
                    return;
                  }
                  view.dispatch({
                    changes: {
                      from: 0,
                      to: view.state.doc.length,
                      insert: nextCode,
                    },
                  });
                },
              },
            ],
          }),
    })
  );
  if (allDiagnostics.length > maxEditorDiagnostics) {
    const omittedCount = allDiagnostics.length - maxEditorDiagnostics + 1;
    editorDiagnostics.push({
      from: 0,
      to: code.length,
      severity: "warning",
      message: `${omittedCount} additional audit findings were omitted from this report.`,
    });
  }
  return editorDiagnostics;
};

export const HtmlCodeEditor = forwardRef<
  HTMLDivElement,
  Omit<ComponentProps<typeof CodeEditor>, "lang" | "color" | "invalid"> & {
    context: HtmlCodeEditorContext;
  }
>(({ context, languageExtensions, ...props }, ref) => {
  const [hasBlockingError, setHasBlockingError] = useState(
    () => getHtmlCodeBlockingDiagnostic(props.value, { context }) !== undefined
  );

  const extensions = useMemo(
    () => [
      ...(languageExtensions ?? []),
      linter(
        (view) => {
          const diagnostics = getHtmlCodeEditorDiagnostics(
            view.state.doc.toString(),
            context
          );
          setHasBlockingError(
            diagnostics.some(({ severity }) => severity === "error")
          );
          return diagnostics;
        },
        { delay: htmlCodeLintDelayMs }
      ),
    ],
    [context, languageExtensions]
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
