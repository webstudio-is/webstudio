import { forwardRef, useMemo, useState, type ComponentProps } from "react";
import { linter, type Diagnostic } from "@codemirror/lint";
import {
  formatPrePublishAuditFinding,
  getHtmlCodeDiagnostics,
  getProjectCustomCodeValidation,
  limitPrePublishAuditFindings,
  validateHtmlEmbedCode,
} from "@webstudio-is/project-build/runtime";
import { CodeEditor } from "./code-editor";

export type HtmlCodeEditorContext = "body" | "head";

const htmlCodeLintDelayMs = 250;

export const getHtmlCodeEditorDiagnostics = (
  code: string,
  context: HtmlCodeEditorContext
): Diagnostic[] => {
  const diagnostics = getHtmlCodeDiagnostics(code, { context });
  const detailsByFinding = new Map(
    diagnostics.map(({ finding, from, to, autoFix }) => [
      finding,
      { from, to, autoFix },
    ])
  );
  return limitPrePublishAuditFindings(
    diagnostics.map(({ finding }) => finding)
  ).map((finding) => {
    const details = detailsByFinding.get(finding);
    const from = details?.from ?? 0;
    const to = details?.to ?? code.length;
    const autoFix = details?.autoFix;
    return {
      from,
      to,
      severity: finding.severity,
      message:
        context === "head"
          ? formatPrePublishAuditFinding(finding)
          : finding.message,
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
    };
  });
};

const hasInitialBlockingError = (
  value: string | undefined,
  context: HtmlCodeEditorContext
) =>
  context === "head"
    ? getProjectCustomCodeValidation(value).issues.length > 0
    : validateHtmlEmbedCode(value ?? "") !== undefined;

export const HtmlCodeEditor = forwardRef<
  HTMLDivElement,
  Omit<ComponentProps<typeof CodeEditor>, "lang" | "color" | "invalid"> & {
    context: HtmlCodeEditorContext;
  }
>(({ context, languageExtensions, ...props }, ref) => {
  const [hasBlockingError, setHasBlockingError] = useState(() =>
    hasInitialBlockingError(props.value, context)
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
      color={hasBlockingError ? "error" : undefined}
      invalid={hasBlockingError}
      languageExtensions={extensions}
    />
  );
});

HtmlCodeEditor.displayName = "HtmlCodeEditor";
