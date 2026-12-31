import { cssWideKeywords, type CssProperty } from "@webstudio-is/css-engine";
import {
  List,
  parse,
  lexer,
  generate,
  type CssNode,
  type Value,
} from "css-tree";
import warnOnce from "warn-once";
import { shorthandExpansions } from "./__generated__/shorthand-expansions";

const cssWideKeywordsSyntax = Array.from(cssWideKeywords).join(" | ");

const createValueNode = (data?: CssNode[]): Value => ({
  type: "Value",
  loc: null,
  children: new List<CssNode>().fromArray(data ?? []),
});

const createNumber = (value: string): Value => {
  const list = new List<CssNode>();
  list.appendData({
    type: "Number",
    value,
    loc: null,
  });
  return {
    type: "Value",
    loc: null,
    children: list,
  };
};

const createDimension = (value: string, unit: string): Value => {
  const list = new List<CssNode>();
  list.appendData({
    type: "Dimension",
    value,
    unit,
    loc: null,
  });
  return {
    type: "Value",
    loc: null,
    children: list,
  };
};

const createIdentifier = (name: string): Value => {
  const list = new List<CssNode>();
  list.appendData({
    type: "Identifier",
    name,
    loc: null,
  });
  return {
    type: "Value",
    loc: null,
    children: list,
  };
};

const createInitialNode = () => createIdentifier("initial");

const getValueList = (value: CssNode): CssNode[] => {
  const children = "children" in value ? value.children?.toArray() : undefined;
  return children ?? [value];
};

const splitByOperator = (node: CssNode, operator: string) => {
  const list = getValueList(node);
  const lists: Array<CssNode[]> = [[]];
  for (const node of list) {
    if (node.type === "Operator" && node.value === operator) {
      lists.push([]);
    } else {
      lists.at(-1)?.push(node);
    }
  }
  return lists
    .filter((list) => list.length > 0)
    .map((list) => createValueNode(list));
};

const excludedGridLineIdentifiers = new Set([
  ...cssWideKeywords,
  "auto",
  "span",
  "default",
]);

const isGridLineCustomIdentifier = (value: CssNode | undefined) => {
  if (value === undefined) {
    return false;
  }
  const children = getValueList(value);
  const child = children[0];
  return (
    children.length === 1 &&
    child?.type === "Identifier" &&
    excludedGridLineIdentifiers.has(child.name.toLowerCase()) === false
  );
};

const joinByOperator = (list: List<CssNode> | CssNode[], operator: string) => {
  const joined: CssNode[] = [];
  for (const node of list) {
    if (joined.length > 0) {
      joined.push({ type: "Operator", value: operator, loc: null });
    }
    joined.push(...getValueList(node));
  }
  return joined;
};

const parseRepeated = (
  value: CssNode,
  parseSingle: (single: Value) => Value[]
): Value[] => {
  const values: CssNode[][] = [];
  for (const single of splitByOperator(value, ",")) {
    if (single === undefined) {
      continue;
    }
    const singleValues = parseSingle(single);
    singleValues.forEach((singleValue, index) => {
      values[index] = values[index] ?? [];
      values[index].push(singleValue);
    });
  }
  return values.map((list) => createValueNode(joinByOperator(list, ",")));
};

/**
 * Match the list of specified syntaxes with nodes
 * Matches can be placed in different order than the list
 * All specified matches are optional
 * Value Definition Syntax use <Type> || <Type> operator for describe this
 */
const parseUnordered = (syntaxes: string[], value: CssNode) => {
  const matched = new Map<number, Value>();
  const nodes = getValueList(value);
  let cursor = 0;
  while (matched.size < syntaxes.length && cursor < nodes.length) {
    let newCursor = cursor;
    for (let syntaxIndex = 0; syntaxIndex < syntaxes.length; syntaxIndex += 1) {
      if (matched.has(syntaxIndex)) {
        continue;
      }
      const syntax = syntaxes[syntaxIndex];
      const buffer = [];
      let value: undefined | Value;
      for (let nodeIndex = cursor; nodeIndex < nodes.length; nodeIndex += 1) {
        const node = nodes[nodeIndex];
        buffer.push(node);
        const newValue = createValueNode(buffer);
        if (lexer.match(syntax, newValue).matched) {
          value = newValue;
          newCursor = nodeIndex + 1;
        }
      }
      if (value) {
        matched.set(syntaxIndex, value);
        break;
      }
    }
    // last pass is the same as previous one
    // which means infinite loop detected
    if (cursor === newCursor) {
      break;
    }
    cursor = newCursor;
  }
  return [
    ...syntaxes.map((_syntax, index) => matched.get(index)),
    createValueNode(nodes.slice(cursor)),
  ];
};

const assignUnorderedNodes = (syntaxes: string[], value: CssNode) => {
  const assigned = syntaxes.map(() => new List<CssNode>());
  const unresolved = new List<CssNode>();

  for (const node of getValueList(value)) {
    const matchingIndexes: number[] = [];

    syntaxes.forEach((syntax, index) => {
      if (lexer.match(syntax, createValueNode([node])).matched) {
        matchingIndexes.push(index);
      }
    });

    if (matchingIndexes.length === 1) {
      assigned[matchingIndexes[0]].appendData(node);
      continue;
    }

    unresolved.appendData(node);
  }

  return {
    assigned: assigned.map((list) => {
      const nodes = list.toArray();
      return nodes.length === 0 ? undefined : createValueNode(nodes);
    }),
    unresolved:
      unresolved.isEmpty === false
        ? createValueNode(unresolved.toArray())
        : undefined,
  };
};

/**
 *
 * border = <line-width> || <line-style> || <color>
 *
 * should also reset border-image but would bloat
 * resulting data for very rare usecase
 *
 */
const expandLineShorthand = function* (
  property: string,
  syntaxes: [string, string, string],
  value: CssNode
) {
  if (lexer.match(cssWideKeywordsSyntax, value).matched) {
    yield [`${property}-width`, createIdentifier("medium")] as const;
    yield [`${property}-style`, createIdentifier("none")] as const;
    yield [`${property}-color`, createIdentifier("currentcolor")] as const;
    return;
  }

  const values: Array<Value | undefined> = [undefined, undefined, undefined];
  const deferred: Array<{ node: CssNode; matches: number[] }> = [];
  const unresolvedNodes: CssNode[] = [];

  for (const node of getValueList(value)) {
    const matches: number[] = [];
    syntaxes.forEach((syntax, index) => {
      if (lexer.match(syntax, createValueNode([node])).matched) {
        matches.push(index);
      }
    });
    if (matches.length === 1 && values[matches[0]] === undefined) {
      values[matches[0]] = createValueNode([node]);
    } else if (matches.length > 1) {
      deferred.push({ node, matches });
    } else {
      unresolvedNodes.push(node);
    }
  }

  for (const { node, matches } of deferred) {
    const target = matches.find((index) => values[index] === undefined);
    if (target !== undefined) {
      values[target] = createValueNode([node]);
    } else {
      unresolvedNodes.push(node);
    }
  }

  const missing = values
    .map((val, index) => (val === undefined ? index : undefined))
    .filter((index): index is number => index !== undefined);
  let consumedUnresolved = false;
  if (unresolvedNodes.length === 1 && unresolvedNodes[0]?.type === "Function") {
    const fnName = unresolvedNodes[0].name.toLowerCase();
    if (fnName === "color-mix" && values[2] === undefined) {
      values[2] = createValueNode(unresolvedNodes);
      consumedUnresolved = true;
    } else if (
      fnName === "var" &&
      missing.length === 1 &&
      deferred.length === 0
    ) {
      values[missing[0]] = createValueNode(unresolvedNodes);
      consumedUnresolved = true;
    }
  }

  if (
    consumedUnresolved === false &&
    unresolvedNodes.length > 0 &&
    !(
      unresolvedNodes.length <= missing.length &&
      unresolvedNodes.every(
        (node) => node.type === "Function" && node.name.toLowerCase() === "var"
      )
    )
  ) {
    yield [property, value] as const;
    return;
  }

  yield [`${property}-width`, values[0] ?? createIdentifier("medium")] as const;
  yield [`${property}-style`, values[1] ?? createIdentifier("none")] as const;
  yield [
    `${property}-color`,
    values[2] ?? createIdentifier("currentcolor"),
  ] as const;
};

const expandBorder = function* (property: string, value: CssNode) {
  switch (property) {
    case "border":
    case "border-inline":
    case "border-inline-start":
    case "border-inline-end":
    case "border-block":
    case "border-block-start":
    case "border-block-end":
    case "border-top":
    case "border-right":
    case "border-bottom":
    case "border-left":
      yield* expandLineShorthand(
        property,
        ["<line-width>", "<line-style>", "<color>"],
        value
      );
      break;
    default:
      yield [property, value] as const;
  }
};

type GetProperty = (edge: string) => string;

const expandBox = function* (getProperty: GetProperty, value: CssNode) {
  const [top, right, bottom, left] = getValueList(value);
  yield [getProperty("top"), top] as const;
  yield [getProperty("right"), right ?? top] as const;
  yield [getProperty("bottom"), bottom ?? top] as const;
  yield [getProperty("left"), left ?? right ?? top] as const;
};

const expandLogical = function* (getProperty: GetProperty, value: CssNode) {
  const [start, end] = getValueList(value);
  yield [getProperty("start"), start] as const;
  yield [getProperty("end"), end ?? start] as const;
};

/**
 *
 * border-radius = <length-percentage [0,∞]>{1,4} [ / <length-percentage [0,∞]>{1,4} ]?
 *
 */
const expandBorderRadius = function* (value: CssNode) {
  const firstRadius = [];
  const secondRadius = [];
  let hasSecondRadius = false;
  for (const node of getValueList(value)) {
    if (node.type === "Operator" && node.value === "/") {
      hasSecondRadius = true;
    } else if (hasSecondRadius) {
      secondRadius.push(node);
    } else {
      firstRadius.push(node);
    }
  }
  const topLeft = createValueNode();
  const topRight = createValueNode();
  const bottomRight = createValueNode();
  const bottomLeft = createValueNode();
  // add first radius
  const [firstTopLeft, firstTopRight, firstBottomRight, firstBottomLeft] =
    firstRadius;
  topLeft.children.appendData(firstTopLeft);
  topRight.children.appendData(firstTopRight ?? firstTopLeft);
  bottomRight.children.appendData(firstBottomRight ?? firstTopLeft);
  bottomLeft.children.appendData(
    firstBottomLeft ?? firstTopRight ?? firstTopLeft
  );
  // add second radius if specified
  const [secondTopLeft, secondTopRight, secondBottomRight, secondBottomLeft] =
    secondRadius;
  if (hasSecondRadius) {
    topLeft.children.appendData(secondTopLeft);
    topRight.children.appendData(secondTopRight ?? secondTopLeft);
    bottomRight.children.appendData(secondBottomRight ?? secondTopLeft);
    bottomLeft.children.appendData(
      secondBottomLeft ?? secondTopRight ?? secondTopLeft
    );
  }
  yield ["border-top-left-radius", topLeft] as const;
  yield ["border-top-right-radius", topRight] as const;
  yield ["border-bottom-right-radius", bottomRight] as const;
  yield ["border-bottom-left-radius", bottomLeft] as const;
};

/**
 *
 * border-image =
 *   <'border-image-source'>
 *   || <'border-image-slice'> [ / <'border-image-width'> | / <'border-image-width'>? / <'border-image-outset'> ]?
 *   || <'border-image-repeat'>
 * <border-image-source> = none | <image>
 * <border-image-slice> = [ <number [0,∞]> | <percentage [0,∞]> ]{1,4} && fill?
 * <border-image-width> = [ <length-percentage [0,∞]> | <number [0,∞]> | auto ]{1,4}
 * <border-image-outset> = [ <length [0,∞]> | <number [0,∞]> ]{1,4}
 * <border-image-repeat> = [ stretch | repeat | round | space ]{1,2}
 *
 */
const expandBorderImage = function* (value: CssNode) {
  const [source, config, repeat] = parseUnordered(
    [
      "<'border-image-source'>",
      "<'border-image-slice'> [ / <'border-image-width'> | / <'border-image-width'>? / <'border-image-outset'> ]?",
      "<'border-image-repeat'>",
    ],
    value
  );
  let slice: undefined | CssNode;
  let width: undefined | CssNode;
  let outset: undefined | CssNode;
  if (config) {
    [slice, width, outset] = splitByOperator(config, "/");
  }
  yield ["border-image-source", source ?? createInitialNode()] as const;
  yield ["border-image-slice", slice ?? createInitialNode()] as const;
  yield ["border-image-width", width ?? createInitialNode()] as const;
  yield ["border-image-outset", outset ?? createInitialNode()] as const;
  yield ["border-image-repeat", repeat ?? createInitialNode()] as const;
};

/**
 *
 * font =
 *   [ <'font-style'> || <font-variant-css2> || <'font-weight'> || <'font-stretch'> ]?
 *   <'font-size'> [ / <'line-height'> ]? <'font-family'>
 *
 */
const expandFont = function* (value: CssNode) {
  const [fontStyle, fontVariant, fontWeight, fontWidth, config] =
    parseUnordered(
      [
        "<'font-style'>",
        "<font-variant-css2>",
        "<'font-weight'>",
        "<'font-stretch'>",
      ],
      value
    );
  let fontSize: CssNode = createInitialNode();
  let lineHeight: CssNode = createInitialNode();
  let fontFamily: CssNode = createInitialNode();
  if (config) {
    const nodes = getValueList(config);
    // Match the separator structurally: the lexer cannot match a grammar
    // containing var(), even when size, line-height, and family are unambiguous.
    if (nodes[1]?.type === "Operator" && nodes[1].value === "/") {
      const [fontSizeNode, _slashNode, lineHeightNode, ...fontFamilyNodes] =
        nodes;
      fontSize = fontSizeNode;
      lineHeight = lineHeightNode;
      fontFamily = createValueNode(fontFamilyNodes);
    } else {
      const [fontSizeNode, ...fontFamilyNodes] = nodes;
      fontSize = fontSizeNode;
      fontFamily = createValueNode(fontFamilyNodes);
    }
  }
  yield ["font-style", fontStyle ?? createInitialNode()] as const;
  yield ["font-variant-caps", fontVariant ?? createInitialNode()] as const;
  yield ["font-weight", fontWeight ?? createInitialNode()] as const;
  yield ["font-stretch", fontWidth ?? createInitialNode()] as const;
  yield ["font-size", fontSize] as const;
  yield ["line-height", lineHeight] as const;
  yield ["font-family", fontFamily] as const;
};

/**
 *
 * font-synthesis = none | [ weight || style || small-caps || position ]
 *
 */
const expandFontSynthesis = function* (value: CssNode) {
  const {
    assigned: [weight, style, smallCaps, position],
    unresolved,
  } = assignUnorderedNodes(
    ["weight", "style", "small-caps", "position"],
    value
  );
  const auto = createIdentifier("auto");
  const none = createIdentifier("none");
  yield [
    "font-synthesis-weight",
    weight ? auto : (unresolved ?? none),
  ] as const;
  yield ["font-synthesis-style", style ? auto : (unresolved ?? none)] as const;
  yield [
    "font-synthesis-small-caps",
    smallCaps ? auto : (unresolved ?? none),
  ] as const;
  yield [
    "font-synthesis-position",
    position ? auto : (unresolved ?? none),
  ] as const;
};

/**
 *
 * font-variant =
 *   normal |
 *   none |
 *   [
 *     [ <common-lig-values> || <discretionary-lig-values> || <historical-lig-values> || <contextual-alt-values> ] ||
 *     [ small-caps | all-small-caps | petite-caps | all-petite-caps | unicase | titling-caps ] ||
 *     [ <numeric-figure-values> || <numeric-spacing-values> || <numeric-fraction-values> || ordinal || slashed-zero ] ||
 *     [ <east-asian-variant-values> || <east-asian-width-values> || ruby ] ||
 *     [ sub | super ] ||
 *     [ text | emoji | unicode ]
 *   ]
 *
 */
const expandFontVariant = function* (value: CssNode) {
  const {
    assigned: [
      ligatures,
      caps,
      alternates,
      numeric,
      eastAsian,
      position,
      emoji,
    ],
    unresolved,
  } = assignUnorderedNodes(
    [
      "[ normal | none | <common-lig-values> || <discretionary-lig-values> || <historical-lig-values> || <contextual-alt-values> ]",
      "[ small-caps | all-small-caps | petite-caps | all-petite-caps | unicase | titling-caps ]",
      "[ stylistic( <feature-value-name> ) || historical-forms || styleset( <feature-value-name># ) || character-variant( <feature-value-name># ) || swash( <feature-value-name> ) || ornaments( <feature-value-name> ) || annotation( <feature-value-name> ) ]",
      "[ <numeric-figure-values> || <numeric-spacing-values> || <numeric-fraction-values> || ordinal || slashed-zero ]",
      "[ <east-asian-variant-values> || <east-asian-width-values> || ruby ]",
      "[ sub | super ]",
      "[ text | emoji | unicode ]",
    ],
    value
  );
  const normal = createIdentifier("normal");
  yield ["font-variant-ligatures", ligatures ?? unresolved ?? normal] as const;
  yield ["font-variant-caps", caps ?? unresolved ?? normal] as const;
  yield [
    "font-variant-alternates",
    alternates ?? unresolved ?? normal,
  ] as const;
  yield ["font-variant-numeric", numeric ?? unresolved ?? normal] as const;
  yield ["font-variant-east-asian", eastAsian ?? unresolved ?? normal] as const;
  yield ["font-variant-position", position ?? unresolved ?? normal] as const;
  yield ["font-variant-emoji", emoji ?? unresolved ?? normal] as const;
};

const expandFlex = function* (value: CssNode) {
  const zero = createNumber("0");
  const one = createNumber("1");
  const auto = createIdentifier("auto");
  let grow: undefined | Value;
  let shrink: undefined | Value;
  let basis: undefined | Value;
  let unresolved: undefined | Value;
  if (lexer.match("initial", value).matched) {
    [grow, shrink, basis] = [zero, one, auto];
  } else if (lexer.match("auto", value).matched) {
    [grow, shrink, basis] = [one, one, auto];
  } else if (lexer.match("none", value).matched) {
    [grow, shrink, basis] = [zero, zero, auto];
  } else {
    [grow, shrink, basis, unresolved] = parseUnordered(
      ["<'flex-grow'>", "<'flex-shrink'>", "<'flex-basis'>"],
      value
    );
    const nodes = getValueList(value);
    const functionBasis = unresolved?.children
      .toArray()
      .find((node) => node.type === "Function");
    const factors = nodes.filter((node) => node !== functionBasis);
    if (
      basis === undefined &&
      functionBasis !== undefined &&
      (nodes[0] === functionBasis || nodes.at(-1) === functionBasis) &&
      (factors.length === 0 ||
        lexer.match("<'flex-grow'> <'flex-shrink'>?", createValueNode(factors))
          .matched)
    ) {
      [grow, shrink] = parseUnordered(
        ["<'flex-grow'>", "<'flex-shrink'>"],
        createValueNode(factors)
      );
      basis = createValueNode([functionBasis]);
    }
  }
  yield ["flex-grow", grow ?? one] as const;
  yield ["flex-shrink", shrink ?? one] as const;
  yield ["flex-basis", basis ?? zero] as const;
};

/**
 *
 * animation = <single-animation>#
 *
 * <single-animation> =
 *   <time [0s,∞]> ||
 *   <easing-function> ||
 *   <time> ||
 *   <single-animation-iteration-count> ||
 *   <single-animation-direction> ||
 *   <single-animation-fill-mode> ||
 *   <single-animation-play-state> ||
 *   [ none | <keyframes-name> ]
 *
 */
const expandAnimation = function* (value: CssNode) {
  const [
    duration,
    timingFunction,
    delay,
    iterationCount,
    direction,
    fillMode,
    playState,
    name,
  ] = parseRepeated(value, (single) => {
    const [
      duration,
      easing,
      delay,
      iterationCount,
      direction,
      fillMode,
      playState,
      name,
    ] = parseUnordered(
      [
        "<time [0s,∞]>",
        "<easing-function>",
        "<time>",
        "<single-animation-iteration-count>",
        "<single-animation-direction>",
        "<single-animation-fill-mode>",
        "<single-animation-play-state>",
        "[ none | <keyframes-name> ]",
      ],
      single
    );
    return [
      duration ?? createDimension("0", "s"),
      easing ?? createIdentifier("ease"),
      delay ?? createDimension("0", "s"),
      iterationCount ?? createNumber("1"),
      direction ?? createIdentifier("normal"),
      fillMode ?? createIdentifier("none"),
      playState ?? createIdentifier("running"),
      name ?? createIdentifier("none"),
    ];
  });
  yield ["animation-duration", duration] as const;
  yield ["animation-timing-function", timingFunction] as const;
  yield ["animation-delay", delay] as const;
  yield ["animation-iteration-count", iterationCount] as const;
  yield ["animation-direction", direction] as const;
  yield ["animation-fill-mode", fillMode] as const;
  yield ["animation-play-state", playState] as const;
  yield ["animation-name", name] as const;
  // reset with animation shorthand but cannot be set with it
  yield ["animation-timeline", createIdentifier("auto")] as const;
  yield ["animation-range-start", createIdentifier("normal")] as const;
  yield ["animation-range-end", createIdentifier("normal")] as const;
};

/**
 *
 * animation-range = [ <'animation-range-start'> <'animation-range-end'>? ]#
 *
 * <animation-range-start> =
 *   [ normal | <length-percentage> | <timeline-range-name> <length-percentage>? ]#
 *
 * <animation-range-end> =
 *   [ normal | <length-percentage> | <timeline-range-name> <length-percentage>? ]#
 *
 */
const expandAnimationRange = function* (value: CssNode) {
  const [start, end] = parseRepeated(value, (single) => {
    const [start, end] = parseUnordered(
      [
        `normal | <length-percentage> | <ident> <length-percentage>?`,
        `normal | <length-percentage> | <ident> <length-percentage>?`,
      ],
      single
    );
    return [
      start ?? createIdentifier("normal"),
      end ?? createIdentifier("normal"),
    ];
  });
  yield ["animation-range-start", start] as const;
  yield ["animation-range-end", end] as const;
};

/**
 *
 * transition = <single-transition>#
 *
 * <single-transition> =
 *   [ none | <single-transition-property> ] ||
 *   <time> ||
 *   <easing-function> ||
 *   <time>
 *
 */
const expandTransition = function* (value: CssNode) {
  const [property, duration, timingFunction, delay, behavior] = parseRepeated(
    value,
    (single) => {
      const [property, duration, easing, delay, behavior] = parseUnordered(
        [
          "[ none | <single-transition-property> ]",
          "<time>",
          "<easing-function>",
          "<time>",
          "<transition-behavior-value>",
        ],
        single
      );
      return [
        property ?? createIdentifier("all"),
        duration ?? createDimension("0", "s"),
        easing ?? createIdentifier("ease"),
        delay ?? createDimension("0", "s"),
        behavior ?? createIdentifier("normal"),
      ];
    }
  );
  yield ["transition-property", property] as const;
  yield ["transition-duration", duration] as const;
  yield ["transition-timing-function", timingFunction] as const;
  yield ["transition-delay", delay] as const;
  yield ["transition-behavior", behavior] as const;
};

/**
 *
 * mask = <mask-layer>#
 *
 * <mask-layer> =
 *   <mask-reference> ||
 *   <position> [ / <bg-size> ]? ||
 *   <repeat-style> ||
 *   <geometry-box> ||
 *   [ <geometry-box> | no-clip ] ||
 *   <compositing-operator> ||
 *   <masking-mode>
 *
 * should also reset mask-border but would bloat
 * resulting data for very rare usecase
 *
 */
const expandMask = function* (value: CssNode) {
  const [image, position, size, repeat, origin, clip, composite, mode] =
    parseRepeated(value, (single) => {
      const [
        reference,
        positionAndSize,
        repeatStyle,
        origin,
        clip,
        compositingOperator,
        mode,
      ] = parseUnordered(
        [
          "<mask-reference>",
          "<position> [ / <bg-size> ]?",
          "<repeat-style>",
          "<geometry-box>",
          "[ <geometry-box> | no-clip ]",
          "<compositing-operator>",
          "<masking-mode>",
        ],
        single
      );
      let position: undefined | Value;
      let bgSize: undefined | Value;
      if (positionAndSize) {
        [position, bgSize] = splitByOperator(positionAndSize, "/");
      }
      return [
        reference ?? createIdentifier("none"),
        position ??
          createValueNode([
            { type: "Dimension", value: "0", unit: "%", loc: null },
            { type: "Dimension", value: "0", unit: "%", loc: null },
          ]),
        bgSize ?? createIdentifier("auto"),
        repeatStyle ?? createIdentifier("repeat"),
        origin ?? createIdentifier("border-box"),
        clip ?? origin ?? createIdentifier("border-box"),
        compositingOperator ?? createIdentifier("add"),
        mode ?? createIdentifier("match-source"),
      ];
    });
  yield ["mask-image", image] as const;
  yield ["mask-position", position] as const;
  yield ["mask-size", size] as const;
  yield ["mask-repeat", repeat] as const;
  yield ["mask-origin", origin] as const;
  yield ["mask-clip", clip] as const;
  yield ["mask-composite", composite] as const;
  yield ["mask-mode", mode] as const;
};

/**
 *
 * mask-border =
 *   <'mask-border-source'> ||
 *   <'mask-border-slice'> [ / <'mask-border-width'>? [ / <'mask-border-outset'> ]? ]? ||
 *   <'mask-border-repeat'> ||
 *   <'mask-border-mode'>
 *
 */
const expandMaskBorder = function* (value: CssNode) {
  const [source, config, repeat, mode] = parseUnordered(
    [
      "<'mask-border-source'>",
      "<'mask-border-slice'> [ / <'mask-border-width'>? [ / <'mask-border-outset'> ]? ]?",
      "<'mask-border-repeat'>",
      "<'mask-border-mode'>",
    ],
    value
  );
  let slice: undefined | CssNode;
  let width: undefined | CssNode;
  let outset: undefined | CssNode;
  if (config) {
    [slice, width, outset] = splitByOperator(config, "/");
  }
  yield ["mask-border-source", source ?? createInitialNode()] as const;
  yield ["mask-border-slice", slice ?? createInitialNode()] as const;
  yield ["mask-border-width", width ?? createInitialNode()] as const;
  yield ["mask-border-outset", outset ?? createInitialNode()] as const;
  yield ["mask-border-repeat", repeat ?? createInitialNode()] as const;
  yield ["mask-border-mode", mode ?? createInitialNode()] as const;
};

/**
 *
 * offset = [
 *   <'offset-position'>?
 *   [ <'offset-path'> [ <'offset-distance'> || <'offset-rotate'> ]? ]?
 * ]!
 * [ / <'offset-anchor'> ]?
 *
 */
const expandOffset = function* (value: CssNode) {
  const [config, anchor] = splitByOperator(value, "/");
  const [position, config2] = parseUnordered(
    [
      `<'offset-position'>`,
      `[ <'offset-path'> [ <'offset-distance'> || <'offset-rotate'> ]? ]`,
    ],
    config ?? createIdentifier("none")
  );
  let path;
  let distance;
  let rotate;
  if (config2) {
    [path, distance, rotate] = parseUnordered(
      [`<'offset-path'>`, `<'offset-distance'>`, `<'offset-rotate'>`],
      config2
    );
  }
  yield ["offset-position", position ?? createIdentifier("normal")] as const;
  yield ["offset-path", path ?? createIdentifier("none")] as const;
  yield ["offset-distance", distance ?? createNumber("0")] as const;
  yield ["offset-rotate", rotate ?? createIdentifier("auto")] as const;
  yield ["offset-anchor", anchor ?? createIdentifier("auto")] as const;
};

/**
 *
 * scroll-timeline = [ <'scroll-timeline-name'> <'scroll-timeline-axis'>? ]#
 *
 */
const expandScrollTimeline = function* (value: CssNode) {
  const [name, axis] = parseRepeated(value, (single) => {
    const [name, axis] = parseUnordered(
      [`none | <custom-ident>`, `block | inline | x | y`],
      single
    );
    return [
      name ?? createIdentifier("none"),
      axis ?? createIdentifier("block"),
    ];
  });
  yield ["scroll-timeline-name", name] as const;
  yield ["scroll-timeline-axis", axis] as const;
};

/**
 *
 * view-timeline =
 *   [ <'view-timeline-name'> [ <'view-timeline-axis'> || <'view-timeline-inset'> ]? ]#
 *
 * <view-timeline-name> = [ none | <dashed-ident> ]#
 *
 * <view-timeline-axis> = [ block | inline | x | y ]#
 *
 * <view-timeline-inset> = [ [ auto | <length-percentage> ]{1,2} ]#
 *
 */
const expandViewTimeline = function* (value: CssNode) {
  const [name, axis, inset] = parseRepeated(value, (single) => {
    const [name, axis, inset] = parseUnordered(
      [
        `none | <custom-ident>`,
        `block | inline | x | y`,
        `[ auto | <length-percentage> ]{1,2}`,
      ],
      single
    );
    return [
      name ?? createIdentifier("none"),
      axis ?? createIdentifier("block"),
      inset ?? createIdentifier("auto"),
    ];
  });
  yield ["view-timeline-name", name] as const;
  yield ["view-timeline-axis", axis] as const;
  yield ["view-timeline-inset", inset] as const;
};

/**
 *
 * grid-template =
 *   none |
 *   [ <'grid-template-rows'> / <'grid-template-columns'> ] |
 *   [ <line-names>? <string> <track-size>? <line-names>? ]+ [ / <explicit-track-list> ]?
 *
 */
const expandGridTemplate = function* (value: CssNode) {
  let rows = createIdentifier("none");
  let columns = createIdentifier("none");
  let areas = createIdentifier("none");
  [rows = createIdentifier("none"), columns = createIdentifier("none")] =
    splitByOperator(value, "/");
  const rowsNodes: CssNode[] = [];
  const areasNodes: CssNode[] = [];
  for (const node of getValueList(rows)) {
    if (node.type === "String") {
      areasNodes.push(node);
    } else {
      rowsNodes.push(node);
    }
  }
  if (areasNodes.length > 0) {
    areas = createValueNode(areasNodes);
    rows = createValueNode(rowsNodes);
  }
  yield ["grid-template-areas", areas] as const;
  yield ["grid-template-rows", rows] as const;
  yield ["grid-template-columns", columns] as const;
};

/**
 *
 * grid =
 *   <'grid-template'> |
 *   <'grid-template-rows'> / [ auto-flow && dense? ] <'grid-auto-columns'>? |
 *   [ auto-flow && dense? ] <'grid-auto-rows'>? / <'grid-template-columns'>
 *
 */
const expandGrid = function* (value: CssNode) {
  const areas = createIdentifier("none");
  let templateRows = createIdentifier("none");
  let templateColumns = createIdentifier("none");
  let autoFlow = createIdentifier("row");
  let autoRows = createIdentifier("auto");
  let autoColumns = createIdentifier("auto");
  const [rows = createIdentifier("none"), columns = createIdentifier("none")] =
    splitByOperator(value, "/");
  if (lexer.match(`<'grid-template'>`, value).matched) {
    yield* expandGridTemplate(value);
    yield ["grid-auto-flow.", autoFlow] as const;
    yield ["grid-auto-rows", autoRows] as const;
    yield ["grid-auto-columns", autoColumns] as const;
    return;
  }
  if (
    lexer.match(`[ auto-flow && dense? ] <'grid-auto-rows'>?`, rows).matched
  ) {
    const [autoFlowKeyword, denseKeyword, config] = parseUnordered(
      ["auto-flow", "dense", `<'grid-auto-rows'>?`],
      rows
    );
    if (autoFlowKeyword) {
      autoFlow = createIdentifier("row");
      if (denseKeyword) {
        denseKeyword.children.forEach((item) => {
          autoFlow.children.appendData(item);
        });
      }
    }
    autoRows = config ?? createIdentifier("auto");
    templateColumns = columns;
  }
  if (
    lexer.match(`[ auto-flow && dense? ] <'grid-auto-columns'>?`, columns)
      .matched
  ) {
    const [autoFlowKeyword, denseKeyword, config] = parseUnordered(
      ["auto-flow", "dense", `<'grid-auto-columns'>?`],
      columns
    );
    if (autoFlowKeyword) {
      autoFlow = createIdentifier("column");
      if (denseKeyword) {
        denseKeyword.children.forEach((item) => {
          autoFlow.children.appendData(item);
        });
      }
    }
    autoColumns = config ?? createIdentifier("auto");
    templateRows = rows;
  }
  yield ["grid-template-areas", areas] as const;
  yield ["grid-template-rows", templateRows] as const;
  yield ["grid-template-columns", templateColumns] as const;
  yield ["grid-auto-flow.", autoFlow] as const;
  yield ["grid-auto-rows", autoRows] as const;
  yield ["grid-auto-columns", autoColumns] as const;
};

const expandWhiteSpace = function* (value: CssNode) {
  const collapseKeyword = createIdentifier("collapse");
  const preserveKeyword = createIdentifier("preserve");
  const wrapKeyword = createIdentifier("wrap");
  const nowrapKeyword = createIdentifier("nowrap");
  if (lexer.match("normal", value).matched) {
    yield ["white-space-collapse", collapseKeyword] as const;
    yield ["text-wrap-mode", wrapKeyword] as const;
    return;
  }
  if (lexer.match("pre", value).matched) {
    yield ["white-space-collapse", preserveKeyword] as const;
    yield ["text-wrap-mode", nowrapKeyword] as const;
    return;
  }
  if (lexer.match("pre-wrap", value).matched) {
    yield ["white-space-collapse", preserveKeyword] as const;
    yield ["text-wrap-mode", wrapKeyword] as const;
    return;
  }
  if (lexer.match("pre-line", value).matched) {
    yield [
      "white-space-collapse",
      createIdentifier("preserve-breaks"),
    ] as const;
    yield ["text-wrap-mode", wrapKeyword] as const;
    return;
  }
  const {
    assigned: [collapse, wrapMode],
    unresolved,
  } = assignUnorderedNodes(
    ["<'white-space-collapse'>", "<'text-wrap-mode'>"],
    value
  );
  yield [
    "white-space-collapse",
    collapse ?? unresolved ?? collapseKeyword,
  ] as const;
  yield ["text-wrap-mode", wrapMode ?? unresolved ?? wrapKeyword] as const;
};

/**
 *
 * background-position = <bg-position>#
 * <bg-position> =
 *   [ left | center | right | top | bottom | <length-percentage> ] |
 *   [ left | center | right | <length-percentage> ] [ top | center | bottom | <length-percentage> ] |
 *   [ center | [ left | right ] <length-percentage>? ] && [ center | [ top | bottom ] <length-percentage>? ]
 *
 */
const expandBackgroundPosition = function* (value: CssNode) {
  const center = createIdentifier("center");
  const [x, y] = parseRepeated(value, (single) => {
    const list = getValueList(single);
    if (list.length === 1) {
      const [first] = list;
      if (lexer.match(`center | <length-percentage>`, first).matched) {
        return [createValueNode([first]), center];
      }
      if (lexer.match(`left | right`, first).matched) {
        return [createValueNode([first]), center];
      }
      if (lexer.match(`top | bottom`, first).matched) {
        return [center, createValueNode([first])];
      }
      return [single, single];
    }
    if (list.length === 2) {
      const [first, second] = list;
      if (
        lexer.match(`top | bottom`, first).matched ||
        lexer.match(`left | right`, second).matched
      ) {
        return [createValueNode([second]), createValueNode([first])];
      }
      return [createValueNode([first]), createValueNode([second])];
    }
    const [_center, x, y] = parseUnordered(
      [
        `center`,
        `[ left | right ] <length-percentage>?`,
        `[ top | bottom ] <length-percentage>?`,
      ],
      single
    );
    return [x ?? center, y ?? center];
  });
  yield ["background-position-x", x] as const;
  yield ["background-position-y", y] as const;
};

/**
 *
 * background = <bg-layer>#? , <final-bg-layer>
 *
 * <bg-layer> =
 *   <bg-image> ||
 *   <bg-position> [ / <bg-size> ]? ||
 *   <repeat-style> ||
 *   <attachment> ||
 *   <visual-box> ||j
 *   <visual-box>
 *
 * <final-bg-layer> =
 *   <bg-image> ||
 *   <bg-position> [ / <bg-size> ]? ||
 *   <repeat-style> ||
 *   <attachment> ||
 *   <visual-box> ||
 *   <visual-box> ||
 *   <'background-color'>
 *
 */
const expandBackground = function* (value: CssNode) {
  let backgroundColor: Value = createIdentifier("transparent");
  const [image, position, size, repeat, attachment, origin, clip] =
    parseRepeated(value, (single) => {
      const [
        image,
        positionAndSize,
        repeatStyle,
        attachment,
        origin,
        clip,
        color,
      ] = parseUnordered(
        [
          `<bg-image>`,
          `<bg-position> [ / <bg-size> ]?`,
          `<repeat-style>`,
          `<attachment>`,
          `<visual-box>`,
          `<visual-box>`,
          `<'background-color'>`,
        ],
        single
      );
      let position: undefined | Value;
      let size: undefined | Value;
      if (positionAndSize) {
        [position, size] = splitByOperator(positionAndSize, "/");
      }
      if (color) {
        backgroundColor = color;
      }
      return [
        image ?? createIdentifier("none"),
        position ??
          createValueNode([
            { type: "Dimension", value: "0", unit: "%", loc: null },
            { type: "Dimension", value: "0", unit: "%", loc: null },
          ]),
        size ??
          createValueNode([
            { type: "Identifier", name: "auto", loc: null },
            { type: "Identifier", name: "auto", loc: null },
          ]),
        repeatStyle ?? createIdentifier("repeat"),
        attachment ?? createIdentifier("scroll"),
        origin ?? createIdentifier("padding-box"),
        clip ?? origin ?? createIdentifier("border-box"),
      ];
    });
  yield ["background-image", image] as const;
  yield* expandBackgroundPosition(position);
  yield ["background-size", size] as const;
  yield ["background-repeat", repeat] as const;
  yield ["background-attachment", attachment] as const;
  yield ["background-origin", origin] as const;
  yield ["background-clip", clip] as const;
  yield ["background-color", backgroundColor] as const;
};

type SyntaxMatch = {
  syntax?: { type: string; name?: string } | null;
  match?: SyntaxMatch[];
  node?: CssNode;
};

const markNodeTree = (node: CssNode, seen: Set<CssNode>) => {
  seen.add(node);
  const children = "children" in node ? node.children : undefined;
  if (children != null) {
    for (const child of children) {
      markNodeTree(child, seen);
    }
  }
};

const getMatchedNodes = (
  match: SyntaxMatch,
  nodes: CssNode[] = [],
  seen = new Set<CssNode>()
) => {
  if (match.node !== undefined && seen.has(match.node) === false) {
    markNodeTree(match.node, seen);
    nodes.push(match.node);
    return nodes;
  }
  for (const child of match.match ?? []) {
    getMatchedNodes(child, nodes, seen);
  }
  return nodes;
};

const expandSyntaxShorthand = (property: string, value: CssNode) => {
  if (Object.hasOwn(shorthandExpansions, property) === false) {
    return;
  }

  const expansion = shorthandExpansions[
    property as keyof typeof shorthandExpansions
  ] as Record<string, string>;
  const longhands = new Set(Object.keys(expansion));

  const result = lexer.matchProperty(property, value);
  if (result.matched === null) {
    return Object.keys(expansion).map((longhand) => [longhand, value] as const);
  }

  const matches = new Map<string, Value>();
  let hasRepeatedMatch = false;
  const visit = (match: SyntaxMatch) => {
    const matchedProperty = match.syntax?.name;
    if (
      match.syntax?.type === "Property" &&
      matchedProperty !== undefined &&
      longhands.has(matchedProperty)
    ) {
      if (matches.has(matchedProperty)) {
        hasRepeatedMatch = true;
        return;
      }
      matches.set(matchedProperty, createValueNode(getMatchedNodes(match)));
      return;
    }
    for (const child of match.match ?? []) {
      visit(child);
    }
  };
  visit(result.matched as SyntaxMatch);

  if (hasRepeatedMatch) {
    return;
  }

  return Object.entries(expansion).map(([longhand, initial]) => {
    const matched = matches.get(longhand);
    return [longhand, matched ?? parse(initial, { context: "value" })] as const;
  });
};

const expandShorthand = function* (property: string, value: CssNode) {
  switch (property) {
    // ignore "all" to avoid bloating styles with huge amount of longhand properties
    case "all":
      break;

    case "font":
      yield* expandFont(value);
      break;

    case "font-synthesis":
      yield* expandFontSynthesis(value);
      break;

    case "font-variant":
      yield* expandFontVariant(value);
      break;

    case "text-decoration": {
      const [line, style, color] = parseUnordered(
        [
          "<'text-decoration-line'>",
          "<'text-decoration-style'>",
          "<'text-decoration-color'>",
        ],
        value
      );
      yield ["text-decoration-line", line ?? createIdentifier("none")] as const;
      yield [
        "text-decoration-style",
        style ?? createIdentifier("solid"),
      ] as const;
      yield [
        "text-decoration-color",
        color ?? createIdentifier("currentcolor"),
      ] as const;
      break;
    }

    case "text-emphasis": {
      const [style, color] = parseUnordered(
        ["<'text-emphasis-style'>", "<'text-emphasis-color'>"],
        value
      );
      yield ["text-emphasis-style", style ?? createInitialNode()] as const;
      yield ["text-emphasis-color", color ?? createInitialNode()] as const;
      break;
    }

    case "border-width":
    case "border-style":
    case "border-color": {
      const type = property.split("-").pop() ?? ""; // width, style or color
      yield* expandBox((edge) => `border-${edge}-${type}`, value);
      break;
    }

    case "border-inline-width":
    case "border-inline-style":
    case "border-inline-color": {
      const type = property.split("-").pop() ?? ""; // width, style or color
      yield* expandLogical((edge) => `border-inline-${edge}-${type}`, value);
      break;
    }

    case "border-block-width":
    case "border-block-style":
    case "border-block-color": {
      const type = property.split("-").pop() ?? ""; // width, style or color
      yield* expandLogical((edge) => `border-block-${edge}-${type}`, value);
      break;
    }

    case "border-radius":
      yield* expandBorderRadius(value);
      break;

    case "border-image":
      yield* expandBorderImage(value);
      break;

    case "outline":
      yield* expandLineShorthand(
        property,
        [`<'outline-width'>`, `<'outline-style'>`, `<'outline-color'>`],
        value
      );
      break;

    case "mask":
      yield* expandMask(value);
      break;

    case "mask-border":
      yield* expandMaskBorder(value);
      break;

    case "margin":
    case "padding":
      yield* expandBox((edge) => `${property}-${edge}`, value);
      break;

    case "margin-inline":
    case "margin-block":
    case "padding-inline":
    case "padding-block":
      yield* expandLogical((edge) => `${property}-${edge}`, value);
      break;

    case "inset":
      yield* expandBox((edge) => edge, value);
      break;

    case "inset-inline":
    case "inset-block":
      yield* expandLogical((edge) => `${property}-${edge}`, value);
      break;

    case "gap":
    case "grid-gap": {
      const [rowGap, columnGap] = getValueList(value);
      yield ["row-gap", rowGap] as const;
      yield ["column-gap", columnGap ?? rowGap] as const;
      break;
    }

    case "grid-row-gap":
      yield ["row-gap", value] as const;
      break;

    case "grid-column-gap":
      yield ["column-gap", value] as const;
      break;

    case "grid-area": {
      const [rowStart, columnStart, rowEnd, columnEnd] = splitByOperator(
        value,
        "/"
      );
      const auto = createIdentifier("auto");
      const resolvedRowStart = rowStart ?? auto;
      const resolvedColumnStart =
        columnStart ?? (isGridLineCustomIdentifier(rowStart) ? rowStart : auto);
      const resolvedRowEnd =
        rowEnd ?? (isGridLineCustomIdentifier(rowStart) ? rowStart : auto);
      const resolvedColumnEnd =
        columnEnd ??
        (isGridLineCustomIdentifier(resolvedColumnStart)
          ? resolvedColumnStart
          : auto);
      yield ["grid-row-start", resolvedRowStart] as const;
      yield ["grid-column-start", resolvedColumnStart] as const;
      yield ["grid-row-end", resolvedRowEnd] as const;
      yield ["grid-column-end", resolvedColumnEnd] as const;
      break;
    }

    case "grid-row": {
      const [start, end] = splitByOperator(value, "/");
      yield ["grid-row-start", start ?? createIdentifier("auto")] as const;
      yield ["grid-row-end", end ?? createIdentifier("auto")] as const;
      break;
    }

    case "grid-column": {
      const [start, end] = splitByOperator(value, "/");
      yield ["grid-column-start", start ?? createIdentifier("auto")] as const;
      yield ["grid-column-end", end ?? createIdentifier("auto")] as const;
      break;
    }

    case "grid-template":
      yield* expandGridTemplate(value);
      break;

    case "grid":
      yield* expandGrid(value);
      break;

    case "flex":
      yield* expandFlex(value);
      break;

    case "flex-flow": {
      const [direction, wrap] = parseUnordered(
        ["<'flex-direction'>", "<'flex-wrap'>"],
        value
      );
      yield ["flex-direction", direction ?? createInitialNode()] as const;
      yield ["flex-wrap", wrap ?? createInitialNode()] as const;
      break;
    }

    case "place-content": {
      const [align, justify] = getValueList(value);
      yield ["align-content", align] as const;
      yield ["justify-content", justify ?? align] as const;
      break;
    }

    case "place-items": {
      const [align, justify] = getValueList(value);
      yield ["align-items", align] as const;
      yield ["justify-items", justify ?? align] as const;
      break;
    }

    case "place-self": {
      const [align, justify] = getValueList(value);
      yield ["align-self", align] as const;
      yield ["justify-self", justify ?? align] as const;
      break;
    }

    case "columns": {
      const [width, count] = parseUnordered(
        ["<'column-width'>", "<'column-count'>"],
        value
      );
      yield ["column-width", width ?? createInitialNode()] as const;
      yield ["column-count", count ?? createInitialNode()] as const;
      break;
    }

    case "list-style": {
      const [position, image, type] = parseUnordered(
        [
          "<'list-style-position'>",
          "<'list-style-image'>",
          "<'list-style-type'>",
        ],
        value
      );
      // Using a value of none in the shorthand is potentially ambiguous,
      // as none is a valid value for both list-style-image and list-style-type.
      // To resolve this ambiguity, a value of none in the shorthand must be applied
      // to whichever of the two properties aren’t otherwise set by the shorthand.
      let imageValue = image ? generate(image) : undefined;
      let typeValue = type ? generate(type) : undefined;
      if (
        (imageValue ?? typeValue) === "none" &&
        (typeValue ?? imageValue) === "none"
      ) {
        imageValue = imageValue ?? typeValue;
        typeValue = imageValue ?? typeValue;
      }
      yield [
        "list-style-position",
        position ?? createIdentifier("outside"),
      ] as const;
      yield [
        "list-style-image",
        image ?? createIdentifier(imageValue ?? "none"),
      ] as const;
      yield [
        "list-style-type",
        type ?? createIdentifier(typeValue ?? "disc"),
      ] as const;
      break;
    }

    case "animation":
      yield* expandAnimation(value);
      break;

    case "animation-range":
      yield* expandAnimationRange(value);
      break;

    case "transition":
      yield* expandTransition(value);
      break;

    case "offset":
      yield* expandOffset(value);
      break;

    case "scroll-timeline":
      yield* expandScrollTimeline(value);
      break;

    case "view-timeline":
      yield* expandViewTimeline(value);
      break;

    case "scroll-margin":
    case "scroll-padding":
      yield* expandBox((edge) => `${property}-${edge}`, value);
      break;

    case "scroll-margin-inline":
    case "scroll-margin-block":
    case "scroll-padding-inline":
    case "scroll-padding-block":
      yield* expandLogical((edge) => `${property}-${edge}`, value);
      break;

    case "overflow": {
      const [x, y] = getValueList(value);
      yield ["overflow-x", x] as const;
      yield ["overflow-y", y ?? x] as const;
      break;
    }

    case "contain-intrinsic-size": {
      const [width, height] = parseUnordered(
        [`<'contain-intrinsic-width'>`, `<'contain-intrinsic-height'>`],
        value
      );
      yield [
        "contain-intrinsic-width",
        width ?? createIdentifier("none"),
      ] as const;
      yield [
        "contain-intrinsic-height",
        height ?? width ?? createIdentifier("none"),
      ] as const;
      break;
    }

    case "white-space":
      yield* expandWhiteSpace(value);
      break;

    case "text-wrap": {
      const {
        assigned: [mode, style],
        unresolved,
      } = assignUnorderedNodes(
        ["<'text-wrap-mode'>", "<'text-wrap-style'>"],
        value
      );
      yield [
        "text-wrap-mode",
        mode ?? unresolved ?? createIdentifier("wrap"),
      ] as const;
      yield [
        "text-wrap-style",
        style ?? unresolved ?? createIdentifier("auto"),
      ] as const;
      break;
    }

    case "caret": {
      const [color, shape] = parseUnordered(
        [`<'caret-color'>`, `<'caret-shape'>`],
        value
      );
      yield ["caret-color", color ?? createIdentifier("auto")] as const;
      yield ["caret-shape", shape ?? createIdentifier("auto")] as const;
      break;
    }

    case "background-position":
      yield* expandBackgroundPosition(value);
      break;

    case "background":
      yield* expandBackground(value);
      break;

    case "overscroll-behavior": {
      const [x, y] = getValueList(value);
      yield ["overscroll-behavior-x", x] as const;
      yield ["overscroll-behavior-y", y ?? x] as const;
      break;
    }

    // -webkit-text-stroke = <line-width> || <color>
    // Sets width/color together with standard shorthand reset semantics.
    case "-webkit-text-stroke": {
      const [width, color] = parseUnordered(
        [`<'-webkit-text-stroke-width'>`, `<'-webkit-text-stroke-color'>`],
        value
      );
      yield ["-webkit-text-stroke-width", width ?? createNumber("0")] as const;
      yield [
        "-webkit-text-stroke-color",
        color ?? createIdentifier("currentcolor"),
      ] as const;
      break;
    }

    // marker = none | <url>
    // Shorthand for marker-start, marker-mid, and marker-end.
    // All three longhands receive the same value.
    case "marker": {
      yield ["marker-start", value] as const;
      yield ["marker-mid", value] as const;
      yield ["marker-end", value] as const;
      break;
    }

    default:
      yield* (
        expandSyntaxShorthand(property, value) ?? [[property, value] as const]
      );
  }
};

const parseValue = function* (property: string, value: string) {
  try {
    const ast = parse(value, { context: "value" });
    if (
      // custom properties can be empty
      !property.startsWith("--") &&
      ast.type === "Value" &&
      ast.children.isEmpty
    ) {
      ast.children.appendData({ type: "Identifier", name: "unset", loc: null });
    }
    yield [property, ast] as const;
  } catch {
    // empty block
  }
};

export const expandShorthands = (
  shorthands: [property: string, value: string][]
): [property: CssProperty, value: string][] => {
  const longhands: [property: string, value: string][] = [];
  for (const [property, value] of shorthands) {
    const generator = parseValue(property, value);

    for (const [property, value] of generator) {
      // set all longhand properties to the same css-wide keyword
      // specified in shorthand
      let cssWideKeyword: undefined | CssNode;
      if (lexer.match(cssWideKeywordsSyntax, value).matched) {
        cssWideKeyword = value;
      }

      const generator = expandBorder(property, value);

      for (const [property, value] of generator) {
        const generator = expandShorthand(property, value);

        for (const [property, value] of generator) {
          try {
            longhands.push([property, generate(cssWideKeyword ?? value)]);
          } catch {
            warnOnce(
              true,
              `Failed to generate longhands for shorthand ${shorthands.map((shorthand) => shorthand.join("=")).join(", ")}`
            );
          }
        }
      }
    }
  }
  return longhands as [property: CssProperty, value: string][];
};
