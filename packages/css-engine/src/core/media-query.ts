import { decodeCssEscape, isCssWhitespace, readCssString } from "./css-lex";

export type MediaConditionNode =
  | {
      type: "feature";
      name: string;
      value: string | null;
    }
  | {
      type: "not";
      operand: MediaConditionNode;
    }
  | {
      type: "logical";
      operator: "and" | "or";
      operands: MediaConditionNode[];
    }
  | {
      type: "raw";
      text: string;
    };

export type MediaQueryNode = {
  modifier: "not" | "only" | null;
  mediaType: string | null;
  condition: MediaConditionNode | null;
};

export type ParsedMediaCondition = {
  queries: MediaQueryNode[];
  wrappedAsFeature: boolean;
};

type Token =
  | { type: "whitespace"; text: string }
  | { type: "lparen"; text: "(" }
  | { type: "rparen"; text: ")" }
  | { type: "comma"; text: "," }
  | { type: "colon"; text: ":" }
  | { type: "ident"; text: string }
  | { type: "string"; text: string }
  | { type: "other"; text: string };

const STANDARD_MEDIA_TYPES = new Set(["all", "screen", "print", "speech"]);
const RESERVED_MEDIA_TYPES = new Set(["not", "only", "and", "or", "layer"]);

const isIdentStartChar = (char: string): boolean =>
  (char >= "a" && char <= "z") ||
  (char >= "A" && char <= "Z") ||
  char === "_" ||
  char.charCodeAt(0) >= 0x80;

const isIdentChar = (char: string): boolean =>
  isIdentStartChar(char) || (char >= "0" && char <= "9") || char === "-";

const readEscape = (input: string, start: number): number | undefined =>
  decodeCssEscape(input, start)?.nextIndex;

const startsIdent = (input: string, index: number): boolean => {
  const char = input[index];
  if (char === undefined) {
    return false;
  }
  if (isIdentStartChar(char)) {
    return true;
  }
  if (char === "\\") {
    return readEscape(input, index) !== undefined;
  }
  if (char === "-") {
    const next = input[index + 1];
    if (next === undefined) {
      return false;
    }
    return (
      next === "-" ||
      isIdentStartChar(next) ||
      (next === "\\" && readEscape(input, index + 1) !== undefined)
    );
  }
  return false;
};

const tokenize = (input: string): Token[] | undefined => {
  const tokens: Token[] = [];
  // Comments and adjacent whitespace form a single separator. Quoted
  // strings and escaped identifiers keep their original spelling.
  const pushWhitespace = () => {
    if (tokens.at(-1)?.type !== "whitespace") {
      tokens.push({ type: "whitespace", text: " " });
    }
  };
  let index = 0;
  while (index < input.length) {
    const char = input[index];

    // CSS comment /* ... */
    if (char === "/" && input[index + 1] === "*") {
      const end = input.indexOf("*/", index + 2);
      if (end === -1) {
        return undefined;
      }
      pushWhitespace();
      index = end + 2;
      continue;
    }

    if (isCssWhitespace(char)) {
      while (index < input.length && isCssWhitespace(input[index])) {
        index += 1;
      }
      pushWhitespace();
      continue;
    }

    if (char === "(") {
      tokens.push({ type: "lparen", text: "(" });
      index += 1;
      continue;
    }
    if (char === ")") {
      tokens.push({ type: "rparen", text: ")" });
      index += 1;
      continue;
    }
    if (char === ",") {
      tokens.push({ type: "comma", text: "," });
      index += 1;
      continue;
    }
    if (char === ":") {
      tokens.push({ type: "colon", text: ":" });
      index += 1;
      continue;
    }

    // String literal
    if (char === '"' || char === "'") {
      const parsedString = readCssString(input, index);
      if (parsedString === undefined) {
        return undefined;
      }
      tokens.push({
        type: "string",
        text: input.slice(index, parsedString.nextIndex),
      });
      index = parsedString.nextIndex;
      continue;
    }

    // Identifier
    if (startsIdent(input, index)) {
      const start = index;
      while (index < input.length) {
        if (input[index] === "\\") {
          const escapedEnd = readEscape(input, index);
          if (escapedEnd === undefined) {
            return undefined;
          }
          index = escapedEnd;
          continue;
        }
        if (isIdentChar(input[index])) {
          index += 1;
          continue;
        }
        break;
      }
      tokens.push({ type: "ident", text: input.slice(start, index) });
      continue;
    }

    // Other token (numbers, dimensions, range operators, slashes, etc.)
    const start = index;
    index += 1;
    while (
      index < input.length &&
      !isCssWhitespace(input[index]) &&
      input[index] !== "(" &&
      input[index] !== ")" &&
      input[index] !== "," &&
      input[index] !== ":" &&
      input[index] !== '"' &&
      input[index] !== "'" &&
      !(input[index] === "/" && input[index + 1] === "*")
    ) {
      index += 1;
    }
    tokens.push({ type: "other", text: input.slice(start, index) });
  }
  return tokens;
};

const skipWhitespaceTokens = (
  tokens: readonly Token[],
  startIndex: number
): number => {
  let index = startIndex;
  while (index < tokens.length && tokens[index].type === "whitespace") {
    index += 1;
  }
  return index;
};

const trimWhitespaceTokens = (tokens: readonly Token[]): Token[] => {
  const start = skipWhitespaceTokens(tokens, 0);
  let end = tokens.length;
  while (end > start && tokens[end - 1].type === "whitespace") {
    end -= 1;
  }
  return tokens.slice(start, end);
};

const findMatchingParen = (
  tokens: readonly Token[],
  openIndex: number
): number => {
  let depth = 0;
  for (let index = openIndex; index < tokens.length; index += 1) {
    if (tokens[index].type === "lparen") {
      depth += 1;
    } else if (tokens[index].type === "rparen") {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
  }
  return -1;
};

const serializeTokenSlice = (tokens: readonly Token[]): string =>
  tokens
    .map((token) => token.text)
    .join("")
    .trim();

const parseMediaFeatureOrRaw = (
  innerTokens: readonly Token[]
): MediaConditionNode | undefined => {
  const trimmed = trimWhitespaceTokens(innerTokens);
  if (trimmed.length === 0) {
    return undefined;
  }

  // Boolean feature: (<ident>)
  if (trimmed.length === 1 && trimmed[0].type === "ident") {
    return {
      type: "feature",
      name: trimmed[0].text,
      value: null,
    };
  }

  // Validate delimiters at every depth, but classify only top-level tokens.
  let depth = 0;
  let bracketDepth = 0;
  let colonIndex: number | undefined;
  let hasRangeOperator = false;
  for (const [index, token] of trimmed.entries()) {
    if (token.type === "lparen") {
      depth += 1;
    } else if (token.type === "rparen") {
      depth -= 1;
      if (depth < 0) {
        return;
      }
    } else if (token.type === "other") {
      for (const char of token.text) {
        if (char === "[") {
          bracketDepth += 1;
        } else if (char === "]") {
          bracketDepth -= 1;
          if (bracketDepth < 0) {
            return;
          }
        } else if (char === "{" || char === "}" || char === ";") {
          return;
        } else if (
          depth === 0 &&
          (char === "<" || char === ">" || char === "=")
        ) {
          hasRangeOperator = true;
        }
      }
    } else if (depth === 0 && token.type === "comma") {
      return;
    } else if (depth === 0 && token.type === "colon") {
      if (colonIndex !== undefined) {
        return;
      }
      colonIndex = index;
    }
  }
  if (depth !== 0 || bracketDepth !== 0) {
    return;
  }

  if (colonIndex !== undefined) {
    const nameTokens = trimWhitespaceTokens(trimmed.slice(0, colonIndex));
    const valueTokens = trimWhitespaceTokens(trimmed.slice(colonIndex + 1));
    if (
      nameTokens.length === 1 &&
      nameTokens[0].type === "ident" &&
      valueTokens.length > 0
    ) {
      const value = serializeTokenSlice(valueTokens);
      if (value !== "") {
        return {
          type: "feature",
          name: nameTokens[0].text,
          value,
        };
      }
    }
    return undefined;
  }

  // Range feature: (width >= 768px), (400px <= width <= 800px)
  if (hasRangeOperator) {
    return {
      type: "raw",
      text: `(${serializeTokenSlice(trimmed)})`,
    };
  }

  return undefined;
};

const isNotMediaConditionStart = (tokens: readonly Token[]): boolean => {
  if (
    tokens[0]?.type !== "ident" ||
    tokens[0].text.toLowerCase() !== "not" ||
    tokens[1]?.type !== "whitespace"
  ) {
    return false;
  }
  const nextIndex = skipWhitespaceTokens(tokens, 1);
  return tokens[nextIndex]?.type === "lparen";
};

const parseMediaInParens = (
  tokens: readonly Token[],
  startIndex: number
): { node: MediaConditionNode; nextIndex: number } | undefined => {
  if (tokens[startIndex]?.type !== "lparen") {
    return undefined;
  }
  const closeIndex = findMatchingParen(tokens, startIndex);
  if (closeIndex === -1) {
    return undefined;
  }
  const inner = trimWhitespaceTokens(tokens.slice(startIndex + 1, closeIndex));
  if (inner.length === 0) {
    return undefined;
  }

  // Nested <media-condition> starts with `(` or `not <ws> (`
  const isNestedConditionStart =
    inner[0].type === "lparen" || isNotMediaConditionStart(inner);
  if (isNestedConditionStart) {
    const nested = parseMediaConditionTokens(inner, true);
    if (nested !== undefined) {
      return { node: nested, nextIndex: closeIndex + 1 };
    }
  }

  const feature = parseMediaFeatureOrRaw(inner);
  if (feature === undefined) {
    return undefined;
  }
  return { node: feature, nextIndex: closeIndex + 1 };
};

const parseMediaConditionTokens = (
  rawTokens: readonly Token[],
  allowOr: boolean
): MediaConditionNode | undefined => {
  const tokens = trimWhitespaceTokens(rawTokens);
  if (tokens.length === 0) {
    return undefined;
  }

  // `not <media-in-parens>`
  if (tokens[0].type === "ident" && tokens[0].text.toLowerCase() === "not") {
    if (tokens[1]?.type !== "whitespace") {
      return undefined;
    }
    const operandStart = skipWhitespaceTokens(tokens, 1);
    const parsed = parseMediaInParens(tokens, operandStart);
    if (parsed === undefined || parsed.nextIndex !== tokens.length) {
      return undefined;
    }
    return { type: "not", operand: parsed.node };
  }

  // `<media-in-parens> ((and|or) <media-in-parens>)*`
  const first = parseMediaInParens(tokens, 0);
  if (first === undefined) {
    return undefined;
  }
  const operands: MediaConditionNode[] = [first.node];
  let operator: "and" | "or" | undefined;
  let index = first.nextIndex;

  while (index < tokens.length) {
    index = skipWhitespaceTokens(tokens, index);
    if (index >= tokens.length) {
      break;
    }
    const opToken = tokens[index];
    if (opToken.type !== "ident") {
      return undefined;
    }
    const keyword = opToken.text.toLowerCase();
    if (keyword !== "and" && keyword !== "or") {
      return undefined;
    }
    if (keyword === "or" && !allowOr) {
      return undefined;
    }
    if (operator !== undefined && operator !== keyword) {
      return undefined;
    }
    operator = keyword;
    index += 1;

    // CSS requires whitespace between `and`/`or` and `(` (otherwise `and(` is a function token)
    if (tokens[index]?.type !== "whitespace") {
      return undefined;
    }
    index = skipWhitespaceTokens(tokens, index);
    const next = parseMediaInParens(tokens, index);
    if (next === undefined) {
      return undefined;
    }
    operands.push(next.node);
    index = next.nextIndex;
  }

  if (operands.length === 1) {
    return operands[0];
  }
  if (operator === undefined) {
    return undefined;
  }
  return {
    type: "logical",
    operator,
    operands,
  };
};

const parseSingleMediaQuery = (
  rawTokens: readonly Token[]
): MediaQueryNode | undefined => {
  const tokens = trimWhitespaceTokens(rawTokens);
  if (tokens.length === 0) {
    return undefined;
  }

  // `<media-condition>`: starts with `(` or `not <ws> (`
  if (tokens[0].type === "lparen" || isNotMediaConditionStart(tokens)) {
    const condition = parseMediaConditionTokens(tokens, true);
    if (condition === undefined) {
      return undefined;
    }
    return { modifier: null, mediaType: null, condition };
  }

  // `[not | only]? <media-type> [and <media-condition-without-or>]?`
  let index = 0;
  let modifier: "not" | "only" | null = null;
  if (tokens[index]?.type === "ident") {
    const lower = tokens[index].text.toLowerCase();
    if (lower === "not" || lower === "only") {
      modifier = lower;
      index += 1;
      if (tokens[index]?.type !== "whitespace") {
        return undefined;
      }
      index = skipWhitespaceTokens(tokens, index);
    }
  }

  const mediaTypeToken = tokens[index];
  if (mediaTypeToken?.type !== "ident") {
    return undefined;
  }
  if (RESERVED_MEDIA_TYPES.has(mediaTypeToken.text.toLowerCase())) {
    return undefined;
  }
  const mediaType = mediaTypeToken.text;
  index += 1;

  if (index === tokens.length) {
    return { modifier, mediaType, condition: null };
  }

  if (tokens[index]?.type !== "whitespace") {
    return undefined;
  }
  index = skipWhitespaceTokens(tokens, index);
  const andToken = tokens[index];
  if (andToken?.type !== "ident" || andToken.text.toLowerCase() !== "and") {
    return undefined;
  }
  index += 1;
  if (tokens[index]?.type !== "whitespace") {
    return undefined;
  }
  const condition = parseMediaConditionTokens(tokens.slice(index + 1), false);
  if (condition === undefined) {
    return undefined;
  }
  return { modifier, mediaType, condition };
};

const splitTopLevelTokens = (
  tokens: readonly Token[],
  isSeparator: (
    token: Token,
    index: number,
    allTokens: readonly Token[]
  ) => boolean
): Token[][] | undefined => {
  const segments: Token[][] = [];
  let start = 0;
  let depth = 0;
  for (const [index, token] of tokens.entries()) {
    if (token.type === "lparen") {
      depth += 1;
    } else if (token.type === "rparen") {
      depth -= 1;
      if (depth < 0) {
        return;
      }
    } else if (depth === 0 && isSeparator(token, index, tokens)) {
      segments.push(tokens.slice(start, index));
      start = index + 1;
    }
  }
  if (depth !== 0) {
    return;
  }
  segments.push(tokens.slice(start));
  return segments;
};

const tryParseMediaQueryListTokens = (
  tokens: readonly Token[]
): MediaQueryNode[] | undefined => {
  const segments = splitTopLevelTokens(
    tokens,
    (token) => token.type === "comma"
  );
  if (segments === undefined) {
    return undefined;
  }

  const queries: MediaQueryNode[] = [];
  for (const segment of segments) {
    const parsed = parseSingleMediaQuery(segment);
    if (parsed === undefined) {
      return undefined;
    }
    queries.push(parsed);
  }
  return queries;
};

const tryParseBareAndFeaturesTokens = (
  tokens: readonly Token[]
): MediaConditionNode | undefined => {
  const segments = splitTopLevelTokens(
    tokens,
    (token, index, allTokens) =>
      token.type === "ident" &&
      token.text.toLowerCase() === "and" &&
      allTokens[index - 1]?.type === "whitespace" &&
      (allTokens[index + 1] === undefined ||
        allTokens[index + 1].type === "whitespace")
  );
  if (segments === undefined || segments.length < 2) {
    return undefined;
  }

  const operands: MediaConditionNode[] = [];

  for (const rawSegment of segments) {
    const trimmed = trimWhitespaceTokens(rawSegment);
    if (trimmed.length === 0) {
      return undefined;
    }
    if (trimmed[0].type === "lparen") {
      const parsed = parseMediaInParens(trimmed, 0);
      if (parsed === undefined || parsed.nextIndex !== trimmed.length) {
        return undefined;
      }
      operands.push(parsed.node);
      continue;
    }
    const feature = parseMediaFeatureOrRaw(trimmed);
    if (feature === undefined || feature.type !== "feature") {
      return undefined;
    }
    if (
      feature.value === null &&
      RESERVED_MEDIA_TYPES.has(feature.name.toLowerCase())
    ) {
      return undefined;
    }
    operands.push(feature);
  }

  return { type: "logical", operator: "and", operands };
};

export const serializeMediaFeature = (
  name: string,
  value: string | null
): string => (value === null ? `(${name})` : `(${name}:${value})`);

export const parseMediaQueryCondition = (
  condition: string | undefined
): ParsedMediaCondition | undefined => {
  if (condition === undefined) {
    return undefined;
  }
  const normalized = condition.trim();
  if (normalized === "") {
    return undefined;
  }
  const tokens = tokenize(normalized);
  if (tokens === undefined || tokens.length === 0) {
    return undefined;
  }
  const direct = tryParseMediaQueryListTokens(tokens);
  let feature: MediaConditionNode | undefined;
  if (direct !== undefined) {
    // A single unknown media type is a legacy bare boolean feature.
    const [query] = direct;
    if (
      direct.length !== 1 ||
      query.modifier !== null ||
      query.condition !== null ||
      query.mediaType === null ||
      STANDARD_MEDIA_TYPES.has(query.mediaType.toLowerCase())
    ) {
      return { queries: direct, wrappedAsFeature: false };
    }
    feature = { type: "feature", name: query.mediaType, value: null };
  } else {
    feature =
      tryParseBareAndFeaturesTokens(tokens) ?? parseMediaFeatureOrRaw(tokens);
  }
  if (feature !== undefined) {
    return {
      queries: [{ modifier: null, mediaType: null, condition: feature }],
      wrappedAsFeature: true,
    };
  }
};

export const isStandaloneMediaQueryList = (condition: string): boolean => {
  const parsed = parseMediaQueryCondition(condition);
  return parsed !== undefined && parsed.wrappedAsFeature === false;
};

const serializeMediaInParens = (node: MediaConditionNode): string => {
  if (node.type === "feature") {
    return serializeMediaFeature(node.name, node.value);
  }
  if (node.type === "raw") {
    return node.text;
  }
  if (node.type === "not") {
    return `(not ${serializeMediaInParens(node.operand)})`;
  }
  const serialized = node.operands
    .map((operand) => serializeMediaInParens(operand))
    .join(` ${node.operator} `);
  return `(${serialized})`;
};

const serializeMediaConditionAfterAnd = (node: MediaConditionNode): string => {
  if (node.type === "logical" && node.operator === "and") {
    return node.operands
      .map((operand) => serializeMediaInParens(operand))
      .join(" and ");
  }
  return serializeMediaInParens(node);
};

const formatStandaloneQueryWithMediaType = (
  query: MediaQueryNode,
  normalizedTarget: string
): string => {
  if (query.mediaType === null) {
    if (query.condition === null) {
      return normalizedTarget;
    }
    if (query.modifier === "not") {
      return `${normalizedTarget} and (not ${serializeMediaInParens(query.condition)})`;
    }
    return `${normalizedTarget} and ${serializeMediaConditionAfterAnd(query.condition)}`;
  }
  const normalizedQueryType = query.mediaType.toLowerCase();
  if (query.modifier === "not") {
    if (
      normalizedQueryType === "all" ||
      normalizedQueryType === normalizedTarget
    ) {
      // Intersecting `mediaType` with `not all and C` or `not mediaType and C`
      // is only true when `mediaType` matches and `C` does not match.
      return query.condition === null
        ? "not all"
        : `${normalizedTarget} and (not ${serializeMediaInParens(query.condition)})`;
    }
    // `not otherType` is always true for `mediaType` (e.g. `screen` + `not print`).
    return normalizedTarget;
  }
  if (
    normalizedQueryType !== "all" &&
    normalizedQueryType !== normalizedTarget
  ) {
    return "not all";
  }
  const prefix =
    query.modifier === "only" ? `only ${normalizedTarget}` : normalizedTarget;
  if (query.condition === null) {
    return prefix;
  }
  return `${prefix} and ${serializeMediaConditionAfterAnd(query.condition)}`;
};

export const formatMediaRuleQuery = (
  condition: string,
  mediaType = "all"
): string => {
  const normalizedMediaType = mediaType.trim().toLowerCase();
  if (normalizedMediaType === "not all") {
    return "not all";
  }
  const parsed = parseMediaQueryCondition(condition);
  if (parsed !== undefined && !parsed.wrappedAsFeature) {
    if (normalizedMediaType === "all") {
      return condition;
    }
    const normalized = condition.trim();
    if (parsed.queries.length === 1) {
      const [onlyQuery] = parsed.queries;
      if (onlyQuery.mediaType === null) {
        if (
          onlyQuery.modifier === "not" ||
          onlyQuery.condition?.type === "not"
        ) {
          return `${normalizedMediaType} and (${normalized})`;
        }
        if (
          onlyQuery.condition?.type === "feature" ||
          (onlyQuery.condition?.type === "logical" &&
            onlyQuery.condition.operator === "and")
        ) {
          return `${normalizedMediaType} and ${normalized}`;
        }
      } else if (
        onlyQuery.modifier !== "not" &&
        onlyQuery.mediaType.toLowerCase() === normalizedMediaType
      ) {
        return normalized;
      }
    }
    return parsed.queries
      .map((query) =>
        formatStandaloneQueryWithMediaType(query, normalizedMediaType)
      )
      .join(", ");
  }
  const bareCondition =
    parsed?.wrappedAsFeature && parsed.queries.length === 1
      ? parsed.queries[0].condition
      : null;
  if (bareCondition?.type === "logical") {
    const formatted = serializeMediaConditionAfterAnd(bareCondition);
    return normalizedMediaType === "all"
      ? formatted
      : `${normalizedMediaType} and ${formatted}`;
  }
  return `${normalizedMediaType} and (${condition})`;
};
