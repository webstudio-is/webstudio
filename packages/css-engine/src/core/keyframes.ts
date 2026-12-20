import { cssWideKeywords } from "../css";
import type { KeyframesProperty } from "../schema";

export const KEYFRAMES_PROPERTY_PREFIX = "@keyframes ";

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
  keyframes: ReadonlyArray<{ offset?: number | undefined }>
): number[] => {
  if (keyframes.length === 0) {
    return [];
  }

  const validIndices: number[] = [];
  const validOffsets: Array<number | undefined> = [];
  const result = new Array<number>(keyframes.length);

  for (let index = 0; index < keyframes.length; index += 1) {
    const offset = keyframes[index].offset;
    if (offset === undefined) {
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
