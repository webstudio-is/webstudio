import hash from "@emotion/hash";
import { cssWideKeywords } from "../css";
import type { KeyframesProperty, KeyframesValue, StyleValue } from "../schema";

export const KEYFRAMES_PROPERTY_PREFIX = "@keyframes ";

export const isKeyframesProperty = (
  property: string
): property is KeyframesProperty =>
  property.startsWith(KEYFRAMES_PROPERTY_PREFIX);

export const toKeyframesProperty = (id: string): KeyframesProperty =>
  `${KEYFRAMES_PROPERTY_PREFIX}${id}`;

export const getKeyframesId = (property: KeyframesProperty): string =>
  property.slice(KEYFRAMES_PROPERTY_PREFIX.length);

export const isGlobalKeyframesValue = (
  value: StyleValue
): value is KeyframesValue & { name: string } =>
  value.type === "keyframes" && value.name !== undefined;

export const isLocalKeyframesValue = (
  value: StyleValue
): value is KeyframesValue & { name?: undefined } =>
  value.type === "keyframes" && value.name === undefined;

export const getKeyframesCssName = (
  property: KeyframesProperty,
  value: KeyframesValue
): string =>
  isGlobalKeyframesValue(value) ? value.name : getKeyframesId(property);

// "k" makes sure hash always starts with a letter.
export const createKeyframesId = (seed: string): string => `k${hash(seed)}`;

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

export const isAllowedKeyframesScope = (
  id: string,
  value: StyleValue,
  allowGlobalNames: boolean
): boolean => {
  if (value.type !== "keyframes" || isValidKeyframesName(id) === false) {
    return false;
  }
  if (value.name !== undefined) {
    return allowGlobalNames && isValidKeyframesName(value.name);
  }
  return true;
};

const OFFSET_MULTIPLIER = 10000;

export const calcKeyframeOffsets = (
  keyframes: ReadonlyArray<{ offset?: number | undefined }>
): number[] => {
  if (keyframes.length === 0) {
    return [];
  }

  const offsets = keyframes.map((keyframe) =>
    keyframe.offset !== undefined
      ? keyframe.offset * OFFSET_MULTIPLIER
      : undefined
  );

  if (offsets.length === 1 && offsets[0] === undefined) {
    return [1];
  }

  if (offsets[0] === undefined) {
    offsets[0] = 0;
  }

  if (offsets.at(-1) === undefined) {
    offsets[offsets.length - 1] = 1 * OFFSET_MULTIPLIER;
  }

  let prev = 0;

  for (let i = 1; i < offsets.length - 1;) {
    if (offsets[i] !== undefined) {
      prev = i;
      i++;
      continue;
    }

    const next = offsets.findIndex(
      (value, index) => index >= i && value !== undefined
    );
    const step = (offsets[next]! - offsets[prev]!) / (next - prev);

    for (let j = prev + 1; j < next; j++) {
      offsets[j] = offsets[j - 1]! + step;
    }
    prev = next;
    i = next + 1;
  }

  return offsets.map((value) => value! / OFFSET_MULTIPLIER);
};

export const formatKeyframeOffset = (offset: number): string =>
  `${Math.round(offset * 1000) / 10}%`;
