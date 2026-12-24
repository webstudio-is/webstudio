import { cssWideKeywords } from "../css";
import type {
  CssProperty,
  KeyframeItem,
  KeyframesProperty,
  KeyframesValue,
  StyleValue,
} from "../schema";
import { decodeCssEscape, isCssWhitespace, readCssString } from "./css-lex";
import { hyphenateProperty } from "./to-property";

export const KEYFRAMES_PROPERTY_PREFIX = "@keyframes ";

export const ANIMATION_LONGHAND_PROPERTIES = [
  "animation-name",
  "animation-duration",
  "animation-timing-function",
  "animation-delay",
  "animation-iteration-count",
  "animation-direction",
  "animation-fill-mode",
  "animation-play-state",
  "animation-composition",
] as const satisfies CssProperty[];

export type AnimationLonghandProperty =
  (typeof ANIMATION_LONGHAND_PROPERTIES)[number];

export const ANIMATION_DIRECTIONS = [
  "normal",
  "reverse",
  "alternate",
  "alternate-reverse",
] as const;

export const COMPOSITE_OPERATIONS = ["replace", "add", "accumulate"] as const;

export const KEYFRAME_COMPOSITE_OPERATIONS = [
  ...COMPOSITE_OPERATIONS,
  "auto",
] as const;

export const isKeyframesProperty = (
  property: string
): property is KeyframesProperty =>
  property.startsWith(KEYFRAMES_PROPERTY_PREFIX);

export const toKeyframesProperty = (name: string): KeyframesProperty =>
  `${KEYFRAMES_PROPERTY_PREFIX}${name}`;

export const getKeyframesName = (property: KeyframesProperty): string =>
  property.slice(KEYFRAMES_PROPERTY_PREFIX.length);

const validKeyframesNamePattern = /^(?:--|-?[\p{L}_])[\p{L}\p{N}_-]*$/u;

export const isValidKeyframesName = (name: string): boolean => {
  if (name.length === 0) {
    return false;
  }
  const lower = name.toLowerCase();
  if (lower === "none" || lower === "default" || cssWideKeywords.has(lower)) {
    return false;
  }
  return validKeyframesNamePattern.test(name);
};

export const isStatelessKeyframesState = (state: string | undefined): boolean =>
  state === undefined || state === "";

const OFFSET_MULTIPLIER = 10000;

export const isValidKeyframeOffset = (offset: number): boolean =>
  Number.isFinite(offset) && offset >= 0 && offset <= 1;

export const calcKeyframeOffsets = (
  keyframes: ReadonlyArray<{ offset?: number | undefined | null }>
): number[] => {
  if (keyframes.length === 0) {
    return [];
  }

  const validIndices: number[] = [];
  const validOffsets: Array<number | undefined> = [];
  const result = new Array<number>(keyframes.length);

  for (let index = 0; index < keyframes.length; index += 1) {
    const offset = keyframes[index].offset;
    if (offset == null) {
      validIndices.push(index);
      validOffsets.push(undefined);
    } else if (isValidKeyframeOffset(offset)) {
      validIndices.push(index);
      validOffsets.push(offset * OFFSET_MULTIPLIER);
    } else {
      result[index] = offset;
    }
  }

  if (validOffsets.length === 0) {
    return result;
  }

  if (validOffsets.length === 1 && validOffsets[0] === undefined) {
    result[validIndices[0]] = 1;
    return result;
  }

  if (validOffsets[0] === undefined) {
    validOffsets[0] = 0;
  }

  if (validOffsets.at(-1) === undefined) {
    validOffsets[validOffsets.length - 1] = 1 * OFFSET_MULTIPLIER;
  }

  let prev = 0;

  for (let i = 1; i < validOffsets.length - 1;) {
    if (validOffsets[i] !== undefined) {
      prev = i;
      i++;
      continue;
    }

    const next = validOffsets.findIndex(
      (value, index) => index >= i && value !== undefined
    );
    const step = (validOffsets[next]! - validOffsets[prev]!) / (next - prev);

    for (let j = prev + 1; j < next; j++) {
      validOffsets[j] = validOffsets[j - 1]! + step;
    }
    prev = next;
    i = next + 1;
  }

  for (let i = 0; i < validIndices.length; i += 1) {
    result[validIndices[i]] = validOffsets[i]! / OFFSET_MULTIPLIER;
  }

  return result;
};

export const formatKeyframeOffset = (offset: number): string =>
  `${Number((offset * 100).toPrecision(12))}%`;

export type ResolvedKeyframeStop = {
  offset: number;
  offsetLabel: string;
  declarations: Array<readonly [property: string, value: StyleValue]>;
};

export const getKeyframeStopEntries = (
  styles: Record<string, StyleValue>
): Array<readonly [property: string, value: StyleValue]> =>
  Object.entries(styles)
    .filter(
      ([property, styleVal]) =>
        isKeyframesProperty(property) === false && styleVal.type !== "keyframes"
    )
    .map(
      ([property, styleVal]) => [hyphenateProperty(property), styleVal] as const
    );

export const resolveKeyframeStops = (
  keyframes: ReadonlyArray<KeyframeItem>
): ResolvedKeyframeStop[] => {
  const offsets = calcKeyframeOffsets(keyframes);
  const stops: ResolvedKeyframeStop[] = [];
  for (let index = 0; index < keyframes.length; index += 1) {
    const keyframe = keyframes[index];
    const offset = offsets[index];
    if (isValidKeyframeOffset(offset) === false) {
      continue;
    }
    stops.push({
      offset,
      offsetLabel: formatKeyframeOffset(offset),
      declarations: getKeyframeStopEntries(keyframe.styles),
    });
  }
  return stops;
};

export const serializeKeyframesValue = (
  value: KeyframesValue,
  serializeValue: (styleValue: StyleValue) => string
): string => {
  if (value.hidden === true) {
    return "";
  }
  return resolveKeyframeStops(value.value)
    .map(({ offsetLabel, declarations }) => {
      const serializedDeclarations = declarations
        .sort(([left], [right]) => left.localeCompare(right))
        .map(
          ([property, styleVal]) => `${property}: ${serializeValue(styleVal)}`
        )
        .join("; ");
      return serializedDeclarations === ""
        ? `${offsetLabel} {}`
        : `${offsetLabel} { ${serializedDeclarations} }`;
    })
    .join(" ");
};

const skipCssWhitespaceAndComments = (
  input: string,
  startIndex: number
): number | undefined => {
  let index = startIndex;
  while (index < input.length) {
    if (isCssWhitespace(input[index])) {
      index += 1;
      continue;
    }
    if (input[index] === "/" && input[index + 1] === "*") {
      const end = input.indexOf("*/", index + 2);
      if (end === -1) {
        return undefined;
      }
      index = end + 2;
      continue;
    }
    break;
  }
  return index;
};

/**
 * Parses a raw CSS `animation-name` list into decoded keyframe names (`none`
 * entries are omitted). Supports quoted `<string>` names, CSS escapes, and
 * CSS comments. Returns `undefined` when the syntax is invalid or contains an
 * unrepresentable non-`none` token.
 */
export const parseAnimationNameList = (input: string): string[] | undefined => {
  const names: string[] = [];
  let index = skipCssWhitespaceAndComments(input, 0);
  if (index === undefined) {
    return undefined;
  }
  if (index >= input.length) {
    return names;
  }

  while (index < input.length) {
    const char = input[index];
    if (char === '"' || char === "'") {
      const parsedString = readCssString(input, index);
      if (
        parsedString === undefined ||
        isValidKeyframesName(parsedString.value) === false
      ) {
        return undefined;
      }
      index = parsedString.nextIndex;
      names.push(parsedString.value);
    } else {
      let value = "";
      while (index < input.length) {
        const current = input[index];
        if (
          current === "," ||
          isCssWhitespace(current) ||
          (current === "/" && input[index + 1] === "*")
        ) {
          break;
        }
        if (current === "\\") {
          const decoded = decodeCssEscape(input, index);
          if (decoded === undefined) {
            return undefined;
          }
          value += decoded.char;
          index = decoded.nextIndex;
          continue;
        }
        if (current === '"' || current === "'") {
          return undefined;
        }
        value += current;
        index += 1;
      }
      if (value === "") {
        return undefined;
      }
      if (value.toLowerCase() !== "none") {
        if (isValidKeyframesName(value) === false) {
          return undefined;
        }
        names.push(value);
      }
    }

    const afterToken = skipCssWhitespaceAndComments(input, index);
    if (afterToken === undefined) {
      return undefined;
    }
    index = afterToken;
    if (index >= input.length) {
      break;
    }
    if (input[index] !== ",") {
      return undefined;
    }
    index += 1;
    const afterComma = skipCssWhitespaceAndComments(input, index);
    if (afterComma === undefined || afterComma >= input.length) {
      return undefined;
    }
    index = afterComma;
  }

  return names;
};
