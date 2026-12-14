import hash from "@emotion/hash";
import { cssWideKeywords } from "../css";
import type { CustomProperty, KeyframesProperty } from "../schema";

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
  if (lower === "none" || cssWideKeywords.has(lower)) {
    return false;
  }
  return validKeyframesNamePattern.test(name);
};

const isPlainKeyframesIdentChar = (char: string): boolean => {
  const code = char.charCodeAt(0);
  return (
    (code >= 48 && code <= 57) || // 0-9
    (code >= 65 && code <= 90) || // A-Z
    (code >= 97 && code <= 122) || // a-z
    code === 45 // -
  );
};

// Prefix-free, strictly injective encoding into [a-zA-Z0-9_-]:
// - [a-zA-Z0-9-] passes through verbatim
// - "_" encodes as "__"
// - any other code point encodes as "_<hex>_" (hex never starts with "_")
const encodeKeyframesIdent = (name: string): string => {
  let encoded = "";
  for (const char of name) {
    if (char.length === 1 && isPlainKeyframesIdentChar(char)) {
      encoded += char;
    } else if (char === "_") {
      encoded += "__";
    } else {
      encoded += `_${(char.codePointAt(0) ?? 0).toString(16)}_`;
    }
  }
  return encoded;
};

export const getKeyframesCssVarName = (name: string): CustomProperty =>
  `--ws-kf-${encodeKeyframesIdent(name)}`;

export const getScopedKeyframesCssName = ({
  styleSourceId,
  breakpointId,
  state,
  name,
}: {
  styleSourceId: string;
  breakpointId: string;
  state?: string;
  name: string;
}): string => {
  const scopeHash = hash(
    `${styleSourceId}:${breakpointId}:${state ?? ""}:${name}`
  );
  const safeName =
    name
      .replace(/[^a-zA-Z0-9_-]/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-+|-+$/g, "") || "anim";
  return `ws-kf-${scopeHash}-${safeName}`;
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
