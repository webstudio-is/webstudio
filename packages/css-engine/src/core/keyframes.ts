import { cssWideKeywords } from "../css";
import type { KeyframesProperty } from "../schema";

export const KEYFRAMES_PROPERTY_PREFIX = "@keyframes ";
export const LOCAL_KEYFRAMES_PREFIX = "ws-kf-";
const LOCAL_KEYFRAMES_ID_LENGTH = 8;

export const isKeyframesProperty = (
  property: string
): property is KeyframesProperty =>
  property.startsWith(KEYFRAMES_PROPERTY_PREFIX);

export const toKeyframesProperty = (name: string): KeyframesProperty =>
  `${KEYFRAMES_PROPERTY_PREFIX}${name}`;

export const getKeyframesName = (property: KeyframesProperty): string =>
  property.slice(KEYFRAMES_PROPERTY_PREFIX.length);

export const isLocalKeyframesName = (name: string): boolean =>
  name.startsWith(LOCAL_KEYFRAMES_PREFIX);

export const createLocalKeyframesName = (id: string, name?: string): string => {
  const safeId = id
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, LOCAL_KEYFRAMES_ID_LENGTH);
  if (name !== undefined && isValidKeyframesName(name)) {
    const paddedId = (safeId || "anim").padEnd(LOCAL_KEYFRAMES_ID_LENGTH, "0");
    return `${LOCAL_KEYFRAMES_PREFIX}${name}-${paddedId}`;
  }
  return `${LOCAL_KEYFRAMES_PREFIX}${safeId || "anim"}`;
};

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
  name: string,
  allowGlobalNames: boolean
): boolean =>
  isValidKeyframesName(name) &&
  (allowGlobalNames || isLocalKeyframesName(name));

export const getLocalKeyframesCustomName = (
  name: string
): string | undefined => {
  if (isLocalKeyframesName(name) === false) {
    return;
  }
  const idSeparator = name.length - LOCAL_KEYFRAMES_ID_LENGTH - 1;
  if (
    idSeparator <= LOCAL_KEYFRAMES_PREFIX.length ||
    name[idSeparator] !== "-"
  ) {
    return;
  }
  return name.slice(LOCAL_KEYFRAMES_PREFIX.length, idSeparator);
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
