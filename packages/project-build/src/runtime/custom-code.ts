import * as csstree from "css-tree";
import { defaultTreeAdapter, parseFragment } from "parse5";

export const bareCssInProjectCustomCodeMessage =
  "Custom code contains CSS outside a <style> tag. Wrap CSS in <style>...</style> so browsers apply it instead of rendering it as text.";

const stylesheetAtrules = new Set([
  "charset",
  "color-profile",
  "container",
  "counter-style",
  "document",
  "font-face",
  "font-feature-values",
  "font-features-values",
  "font-palette-values",
  "import",
  "keyframes",
  "layer",
  "media",
  "namespace",
  "page",
  "position-try",
  "property",
  "scope",
  "starting-style",
  "supports",
  "view-transition",
  "viewport",
]);

const getUnprefixedAtruleName = (name: string) =>
  csstree.keyword(name).basename;

const isCssStylesheet = (source: string) => {
  if (source.trim() === "") {
    return false;
  }

  let parseError = false;
  let stylesheet: csstree.StyleSheet;
  try {
    stylesheet = csstree.parse(source, {
      onParseError: () => {
        parseError = true;
      },
    }) as csstree.StyleSheet;
  } catch {
    return false;
  }

  if (parseError || stylesheet.type !== "StyleSheet") {
    return false;
  }

  // Keep the check conservative: plain text and JavaScript-like input either
  // fail parsing or produce raw nodes instead of complete rules.
  return stylesheet.children
    .toArray()
    .some(
      (node) =>
        node.type === "Rule" ||
        (node.type === "Atrule" &&
          stylesheetAtrules.has(getUnprefixedAtruleName(node.name)))
    );
};

export const hasBareCssInProjectCustomCode = (value: string) => {
  const fragment = parseFragment(value, { scriptingEnabled: false });
  return fragment.childNodes.some(
    (node) => defaultTreeAdapter.isTextNode(node) && isCssStylesheet(node.value)
  );
};

export const validateProjectCustomCode = (value: string) =>
  hasBareCssInProjectCustomCode(value)
    ? bareCssInProjectCustomCodeMessage
    : undefined;
