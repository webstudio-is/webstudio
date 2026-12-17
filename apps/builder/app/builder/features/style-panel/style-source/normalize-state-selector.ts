import { ident, parse, string, tokenize, tokenTypes, walk } from "css-tree";

/** Quote unambiguous attribute values without rewriting the surrounding CSS. */
export const normalizeStateSelector = (selector: string) => {
  let inAttribute = false;
  let afterEquals = false;
  let offset = 0;
  let normalized = "";
  // css-tree's callback overload is missing from its type declarations.
  const tokenizeSelector = tokenize as unknown as (
    source: string,
    onToken: (type: number, start: number, end: number) => void
  ) => void;
  tokenizeSelector(selector, (type, start, end) => {
    const value = selector.slice(start, end);
    if (type === tokenTypes.LeftSquareBracket) {
      inAttribute = true;
      afterEquals = false;
    } else if (type === tokenTypes.RightSquareBracket) {
      inAttribute = false;
      afterEquals = false;
    } else if (inAttribute && type === tokenTypes.Delim && value === "=") {
      afterEquals = true;
    } else if (
      afterEquals &&
      type !== tokenTypes.WhiteSpace &&
      type !== tokenTypes.Comment
    ) {
      afterEquals = false;
      if (
        type === tokenTypes.Ident ||
        type === tokenTypes.Number ||
        type === tokenTypes.Dimension ||
        type === tokenTypes.Percentage
      ) {
        normalized +=
          selector.slice(offset, start) + string.encode(ident.decode(value));
        offset = end;
      }
    }
  });
  normalized += selector.slice(offset);
  try {
    const ast = parse(normalized, { context: "selectorList" });
    let validFlags = true;
    walk(ast, (node) => {
      if (node.type === "AttributeSelector" && node.flags !== null) {
        validFlags &&= ["i", "s"].includes(node.flags.toLowerCase());
      }
    });
    return validFlags ? normalized : selector;
  } catch {
    // Leave ambiguous/malformed input to the existing validation feedback.
    return selector;
  }
};
