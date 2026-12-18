import type { WebstudioFragment } from "@webstudio-is/sdk";
import { getHtmlCodeDiagnostics } from "./html-code-validation";

export type HtmlEmbedCodeError = {
  message: string;
  value: string;
  expected?: string;
};

export const validateHtmlEmbedCode = (
  value: string
): HtmlEmbedCodeError | undefined => {
  const [diagnostic] = getHtmlCodeDiagnostics(value, {
    context: "body",
    blockingOnly: true,
  });
  if (diagnostic === undefined) {
    return;
  }
  return {
    message: diagnostic.finding.message,
    value,
    ...(diagnostic.autoFix === undefined
      ? {}
      : { expected: diagnostic.autoFix }),
  };
};

export const validateFragmentHtmlEmbedCode = (
  fragment: WebstudioFragment
): HtmlEmbedCodeError | undefined => {
  for (const instance of fragment.instances) {
    if (instance.component !== "HtmlEmbed") {
      continue;
    }
    const code = fragment.props.find(
      (prop) =>
        prop.instanceId === instance.id &&
        prop.name === "code" &&
        prop.type === "string"
    );
    if (code?.type === "string") {
      const error = validateHtmlEmbedCode(code.value);
      if (error !== undefined) {
        return error;
      }
    }
  }
};
