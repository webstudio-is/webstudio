import * as csstree from "css-tree";
import {
  isValidCustomPropertyValue,
  keywordValues,
} from "@webstudio-is/css-data";
import { cssWideKeywords } from "@webstudio-is/css-engine";

export const easingKeywords = new Set(
  keywordValues["animation-timing-function"].filter(
    (keyword) => !cssWideKeywords.has(keyword)
  )
);

const easingFunctions = new Set(["cubic-bezier", "steps", "linear", "var"]);
const cssMathFunctions = new Set([
  "calc",
  "min",
  "max",
  "clamp",
  "round",
  "mod",
  "rem",
  "sin",
  "cos",
  "tan",
  "asin",
  "acos",
  "atan",
  "atan2",
  "pow",
  "sqrt",
  "hypot",
  "log",
  "exp",
  "abs",
  "sign",
]);
const cssMathConstants = new Set(["e", "pi", "infinity", "-infinity", "nan"]);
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
const roundingStrategyKeywords = new Set(["nearest", "up", "down", "to-zero"]);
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

const isValidCustomPropertyIdent = (node: csstree.CssNode | undefined) =>
  node?.type === "Identifier" &&
  node.name.startsWith("--") &&
  node.name.length > 2;

const parseValueAst = (rawValue: string): csstree.Value | undefined => {
  if (!isValidCustomPropertyValue(rawValue)) {
    return;
  }
  let hasError = false;
  try {
    const ast = csstree.parse(rawValue, {
      context: "value",
      onParseError: () => {
        hasError = true;
      },
    });
    return hasError || ast.type !== "Value" ? undefined : ast;
  } catch {
    return;
  }
};

const parseSingleValueNode = (rawValue: string) => {
  const ast = parseValueAst(rawValue);
  const meaningful = ast ? getMeaningfulNodes(ast.children) : [];
  return meaningful.length === 1 ? meaningful[0] : undefined;
};

export const parseBareVarName = (rawValue: string): string | undefined => {
  const node = parseSingleValueNode(rawValue.trim());
  const children = isVarFn(node) ? getMeaningfulNodes(node.children) : [];
  return children.length === 1 && isValidCustomPropertyIdent(children[0])
    ? (children[0] as csstree.Identifier).name.slice("--".length)
    : undefined;
};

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
          !cssMathFunctions.has(fnName)
        ) {
          valid = false;
          return walkSkip;
        }
        return;
      }
      hasVar = true;
      const [nameNode, commaNode, ...rest] = getMeaningfulNodes(fn.children);
      if (!isValidCustomPropertyIdent(nameNode)) {
        valid = false;
      } else if (commaNode !== undefined) {
        if (commaNode.type !== "Operator" || commaNode.value !== ",") {
          valid = false;
        } else {
          const text = csstree
            .generate({
              type: "Value",
              loc: null,
              children: new csstree.List<csstree.CssNode>().fromArray(rest),
            })
            .trim();
          if (text !== "") {
            if (!isValidCustomPropertyValue(text)) {
              valid = false;
            } else {
              const fallbackAst = parseValueAst(text);
              if (fallbackAst !== undefined) {
                valid = inspectVarFunctions(fallbackAst).valid;
              }
            }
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
  roundingStrategyKeywords.has(tokens[0].name.toLowerCase());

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
        if (!cssMathFunctions.has(fnName)) {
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

const hasValidVarBearingEasingStructure = (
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
  const node = parseSingleValueNode(trimmed);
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
    (fnName !== "var" &&
      hasVar &&
      !hasValidVarBearingEasingStructure(fnName, node))
  ) {
    return false;
  }
  return (
    typeof CSS !== "undefined" &&
    typeof CSS.supports === "function" &&
    CSS.supports("animation-timing-function", trimmed)
  );
};
