import * as csstree from "css-tree";
import { cssWideKeywords } from "@webstudio-is/css-engine";
import { keywordValues } from "./__generated__/keyword-values";
import {
  cssMathConstants,
  cssNumericFunctionNames,
  cssRoundingStrategyKeywords,
  isValidCustomPropertyValue,
  isValidDeclaration,
  parseCssValueAst,
  parseCssVar,
} from "./parse-css-value";

export const easingKeywords: ReadonlySet<string> = new Set(
  keywordValues["animation-timing-function"].filter(
    (keyword) => !cssWideKeywords.has(keyword)
  )
);

const easingFunctions = new Set(["cubic-bezier", "steps", "linear", "var"]);
const mathFunctionArity = new Map<string, readonly [min: number, max: number]>([
  ["clamp", [3, 3]],
  ["mod", [2, 2]],
  ["rem", [2, 2]],
  ["atan2", [2, 2]],
  ["pow", [2, 2]],
  ["log", [1, 2]],
  ["sin", [1, 1]],
  ["cos", [1, 1]],
  ["tan", [1, 1]],
  ["asin", [1, 1]],
  ["acos", [1, 1]],
  ["atan", [1, 1]],
  ["sqrt", [1, 1]],
  ["exp", [1, 1]],
  ["abs", [1, 1]],
  ["sign", [1, 1]],
]);
const mathOperandTokenTypes = new Set([
  "Number",
  "Percentage",
  "Dimension",
  "Function",
  "Parentheses",
]);
const stepPositionKeywords = new Set([
  "jump-start",
  "jump-end",
  "jump-none",
  "jump-both",
  "start",
  "end",
]);
const validMathBinaryOperators = new Set([" + ", " - ", "*", "/"]);
const linearStopTokens = new Set(["Number", "Percentage", "Function"]);
const walkSkip = (csstree.walk as unknown as { skip: symbol }).skip;

const getMeaningfulNodes = (nodes: Iterable<csstree.CssNode>) =>
  Array.from(nodes).filter(
    (child) => child.type !== "WhiteSpace" && child.type !== "Comment"
  );

const isVarFn = (
  node: csstree.CssNode | undefined
): node is csstree.FunctionNode =>
  node?.type === "Function" && node.name.toLowerCase() === "var";

const splitFunctionArguments = (node: csstree.FunctionNode) => {
  const args: csstree.CssNode[][] = [[]];
  for (const child of getMeaningfulNodes(node.children)) {
    if (child.type === "Operator" && child.value === ",") {
      args.push([]);
    } else {
      args.at(-1)?.push(child);
    }
  }
  return args.some((arg) => arg.length === 0) ? undefined : args;
};

const hasValidNestedVars = (text: string): boolean => {
  let valid = true;
  let varStart = -1;
  let depth = 0;
  csstree.tokenize(text, (type, start, end) => {
    if (!valid) {
      return;
    }
    if (varStart !== -1) {
      if (
        type === csstree.tokenTypes.Function ||
        type === csstree.tokenTypes.LeftParenthesis
      ) {
        depth += 1;
      } else if (type === csstree.tokenTypes.RightParenthesis) {
        depth -= 1;
        if (depth === 0) {
          const ast = parseCssValueAst(text.slice(varStart, end));
          valid = ast !== undefined && inspectVarFunctions(ast).valid;
          varStart = -1;
        }
      }
    } else if (
      type === csstree.tokenTypes.Function &&
      text.slice(start, end - 1).toLowerCase() === "var"
    ) {
      varStart = start;
      depth = 1;
    }
  });
  return valid && varStart === -1;
};

const inspectVarFunctions = (
  node: csstree.CssNode,
  restrictNonVarFunctions = false
) => {
  let valid = true;
  let hasVar = false;
  csstree.walk(node, {
    visit: "Function",
    enter(fn) {
      if (!valid) {
        return walkSkip;
      }
      if (fn.type !== "Function") {
        return;
      }
      const fnName = fn.name.toLowerCase();
      if (fnName !== "var") {
        if (
          restrictNonVarFunctions &&
          fn !== node &&
          !cssNumericFunctionNames.has(fnName)
        ) {
          valid = false;
          return walkSkip;
        }
        return;
      }
      hasVar = true;
      const parsedVar = parseCssVar(fn);
      if (parsedVar === undefined) {
        valid = false;
      } else if (parsedVar.fallback?.type === "unparsed") {
        const text = parsedVar.fallback.value;
        if (text !== "") {
          if (!isValidCustomPropertyValue(text)) {
            valid = false;
          } else {
            const fallbackAst = parseCssValueAst(text);
            valid =
              fallbackAst !== undefined
                ? inspectVarFunctions(fallbackAst).valid
                : hasValidNestedVars(text);
          }
        }
      }
      return walkSkip;
    },
  });
  return { valid, hasVar };
};

const isValidMathOperand = (token: csstree.CssNode) =>
  mathOperandTokenTypes.has(token.type) ||
  (token.type === "Identifier" &&
    cssMathConstants.has(token.name.toLowerCase()));

const isRoundingStrategyArg = (tokens: csstree.CssNode[]) =>
  tokens.length === 1 &&
  tokens[0].type === "Identifier" &&
  cssRoundingStrategyKeywords.has(tokens[0].name.toLowerCase());

const hasValidMathExprTokens = (tokens: csstree.CssNode[]) =>
  tokens.length > 0 &&
  tokens.length % 2 === 1 &&
  tokens.every((token, index) =>
    index % 2 === 1
      ? token.type === "Operator" && validMathBinaryOperators.has(token.value)
      : isValidMathOperand(token)
  );

const hasValidMathOperators = (root: csstree.FunctionNode) => {
  let valid = true;
  csstree.walk(root, {
    enter(child) {
      if (!valid) {
        return walkSkip;
      }
      if (child === root) {
        return;
      }
      if (child.type === "Parentheses") {
        valid = hasValidMathExprTokens(getMeaningfulNodes(child.children));
      } else if (child.type === "Function") {
        const fnName = child.name.toLowerCase();
        if (fnName === "var") {
          return walkSkip;
        }
        if (!cssNumericFunctionNames.has(fnName)) {
          valid = false;
          return walkSkip;
        }
        if (fnName === "calc") {
          valid = hasValidMathExprTokens(getMeaningfulNodes(child.children));
        } else if (fnName === "round") {
          const args = splitFunctionArguments(child);
          if (!args || args.length > 3) {
            valid = false;
          } else if (isRoundingStrategyArg(args[0])) {
            valid =
              args.length >= 2 && args.slice(1).every(hasValidMathExprTokens);
          } else {
            valid =
              (args.length < 3 ||
                (args[0].length === 1 && isVarFn(args[0][0]))) &&
              args.every(hasValidMathExprTokens);
          }
        } else {
          const args = splitFunctionArguments(child);
          const arity = mathFunctionArity.get(fnName);
          valid =
            args !== undefined &&
            (arity === undefined ||
              (args.length <= arity[1] &&
                (args.length >= arity[0] ||
                  args.some((arg) => arg.some(isVarFn))))) &&
            args.every(hasValidMathExprTokens);
        }
      }
      return valid ? undefined : walkSkip;
    },
  });
  return valid;
};

const isInUnitRange = (node: csstree.CssNode) =>
  node.type !== "Number" ||
  (Number(node.value) >= 0 && Number(node.value) <= 1);

const hasValidEasingFunctionStructure = (
  fnName: string,
  node: csstree.FunctionNode
): boolean => {
  const args = splitFunctionArguments(node);
  if (!args || !hasValidMathOperators(node)) {
    return false;
  }
  if (fnName === "cubic-bezier") {
    const validTokens =
      args.length <= 4 &&
      args.every(
        (arg) =>
          arg.length === 1 &&
          (arg[0].type === "Number" || arg[0].type === "Function")
      ) &&
      isInUnitRange(args[0][0]);
    return (
      validTokens &&
      (args.length < 4
        ? args.some(([token]) => isVarFn(token))
        : isInUnitRange(args[2][0]))
    );
  }
  if (fnName === "steps") {
    if (args.length > 2 || args.some((arg) => arg.length !== 1)) {
      return false;
    }
    const [first] = args[0];
    const second = args[1]?.[0];
    if (
      first.type === "Number" &&
      Number(first.value) === 1 &&
      second?.type === "Identifier" &&
      second.name.toLowerCase() === "jump-none"
    ) {
      return false;
    }
    return (
      (first.type === "Number"
        ? /^[+-]?\d+$/.test(first.value) && Number(first.value) >= 1
        : first.type === "Function") &&
      (second === undefined ||
        isVarFn(second) ||
        (second.type === "Identifier" &&
          stepPositionKeywords.has(second.name.toLowerCase())))
    );
  }
  if (args.length < 2) {
    return args.length === 1 && args[0].length === 1 && isVarFn(args[0][0]);
  }
  return args.every(
    (stop) =>
      stop.length >= 1 &&
      stop.length <= 3 &&
      stop.every((token) => linearStopTokens.has(token.type)) &&
      stop.some((token) => token.type !== "Percentage") &&
      stop.filter((token) => token.type === "Number").length <= 1 &&
      (stop.length !== 3 ||
        (stop[1].type !== "Number" &&
          !(
            stop[0].type === "Percentage" &&
            stop[2].type === "Percentage" &&
            !isVarFn(stop[1])
          )))
  );
};

export const isValidSingleEasingValue = (rawValue: string): boolean => {
  const trimmed = rawValue.trim();
  if (trimmed === "" || cssWideKeywords.has(trimmed.toLowerCase())) {
    return false;
  }
  const ast = isValidCustomPropertyValue(trimmed)
    ? parseCssValueAst(trimmed)
    : undefined;
  const meaningful = ast ? getMeaningfulNodes(ast.children) : [];
  const node = meaningful.length === 1 ? meaningful[0] : undefined;
  if (node?.type === "Identifier") {
    return easingKeywords.has(node.name.toLowerCase());
  }
  if (node?.type !== "Function") {
    return false;
  }
  const fnName = node.name.toLowerCase();
  const { valid, hasVar } = easingFunctions.has(fnName)
    ? inspectVarFunctions(node, fnName !== "var")
    : { valid: false, hasVar: false };
  if (
    !valid ||
    (fnName !== "var" && !hasValidEasingFunctionStructure(fnName, node))
  ) {
    return false;
  }
  if (typeof CSS !== "undefined" && typeof CSS.supports === "function") {
    return CSS.supports("animation-timing-function", trimmed);
  }
  return hasVar || isValidDeclaration("animation-timing-function", trimmed);
};
