import type { WebstudioFragment } from "@webstudio-is/sdk";
import {
  getSafeHtmlAutoFix,
  htmlCodeMaxChars,
  inspectHtmlFragment,
  isBareCssStylesheet,
  trimAsciiWhitespace,
} from "./html-fragment";

export type HtmlEmbedCodeError = {
  message: string;
  value: string;
  expected?: string;
};

export const validateHtmlEmbedCode = (
  value: string
): HtmlEmbedCodeError | undefined => {
  if (value.length > htmlCodeMaxChars) {
    return {
      message: `The HTML Embed code exceeds ${htmlCodeMaxChars} character limit.`,
      value,
    };
  }

  if (trimAsciiWhitespace(value).length === 0 || isBareCssStylesheet(value)) {
    return;
  }

  const { fragment, hasStructuralError, parseErrors } = inspectHtmlFragment(
    value,
    {
      context: "body",
    }
  );

  if (hasStructuralError === false) {
    return;
  }

  const expected = getSafeHtmlAutoFix(value, fragment, {
    context: "body",
    parseErrors,
  });
  return {
    message: "Entered HTML has a validation error.",
    value,
    ...(expected === undefined ? {} : { expected }),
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
