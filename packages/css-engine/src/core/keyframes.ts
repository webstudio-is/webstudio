import { cssWideKeywords } from "../css";
import type { KeyframesProperty } from "../schema";

export const KEYFRAMES_PROPERTY_PREFIX = "@keyframes ";
/** Legacy local-name prefix retained for saved projects and API compatibility. */
export const LOCAL_KEYFRAMES_PREFIX = "ws-kf-";
const LOCAL_KEYFRAMES_HASH_LENGTH = 8;
const localKeyframesHashPattern = /^(?=[0-9a-f]*[0-9])[a-f][0-9a-f]{7}$/;

const fnv1a32 = (input: string): number => {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
};

const hashLocalKeyframesId = (id: string): string => {
  if (localKeyframesHashPattern.test(id)) {
    return id;
  }
  const hash = fnv1a32(id);
  const hexChars = hash
    .toString(16)
    .padStart(LOCAL_KEYFRAMES_HASH_LENGTH, "0")
    .split("");
  // First char must be [a-f] so unnamed `-<hash>` is a valid CSS <custom-ident>.
  if (hexChars[0] < "a" || hexChars[0] > "f") {
    hexChars[0] = "abcdef"[hash % 6]!;
  }
  // Require at least one digit [0-9] so 8-letter words are never misclassified.
  if (hexChars.some((char) => char >= "0" && char <= "9") === false) {
    hexChars[LOCAL_KEYFRAMES_HASH_LENGTH - 1] = String((hash >>> 4) % 10);
  }
  return hexChars.join("");
};

const parseSuffixedLocalKeyframesName = (
  name: string
): { customName: string | undefined; hash: string } | undefined => {
  const separatorIndex = name.length - LOCAL_KEYFRAMES_HASH_LENGTH - 1;
  if (separatorIndex < 0 || name[separatorIndex] !== "-") {
    return undefined;
  }
  const hash = name.slice(separatorIndex + 1);
  if (localKeyframesHashPattern.test(hash) === false) {
    return undefined;
  }
  if (separatorIndex === 0) {
    return { customName: undefined, hash };
  }
  const customName = name.slice(0, separatorIndex);
  if (isValidKeyframesName(customName) === false) {
    return undefined;
  }
  return { customName, hash };
};

export const isKeyframesProperty = (
  property: string
): property is KeyframesProperty =>
  property.startsWith(KEYFRAMES_PROPERTY_PREFIX);

export const toKeyframesProperty = (name: string): KeyframesProperty =>
  `${KEYFRAMES_PROPERTY_PREFIX}${name}`;

export const getKeyframesName = (property: KeyframesProperty): string =>
  property.slice(KEYFRAMES_PROPERTY_PREFIX.length);

const isLegacyLocalKeyframesName = (name: string): boolean =>
  name.startsWith(LOCAL_KEYFRAMES_PREFIX);

export const isLocalKeyframesName = (name: string): boolean =>
  isLegacyLocalKeyframesName(name) ||
  parseSuffixedLocalKeyframesName(name) !== undefined;

export const createLocalKeyframesName = (id: string, name?: string): string => {
  const hash = hashLocalKeyframesId(id);
  if (name !== undefined && isValidKeyframesName(name)) {
    return `${name}-${hash}`;
  }
  return `-${hash}`;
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
  // This exact form is ambiguous: old `ws-kf-<8-char-id>` names overlap a
  // new local keyframe whose custom name is `ws-kf`. Preserve the old fallback.
  if (
    isLegacyLocalKeyframesName(name) &&
    name.length === LOCAL_KEYFRAMES_PREFIX.length + LOCAL_KEYFRAMES_HASH_LENGTH
  ) {
    return;
  }
  const suffixedName = parseSuffixedLocalKeyframesName(name);
  if (suffixedName !== undefined) {
    return suffixedName.customName;
  }
  if (isLegacyLocalKeyframesName(name)) {
    const idSeparator = name.length - LOCAL_KEYFRAMES_HASH_LENGTH - 1;
    if (
      idSeparator <= LOCAL_KEYFRAMES_PREFIX.length ||
      name[idSeparator] !== "-"
    ) {
      return;
    }
    return name.slice(LOCAL_KEYFRAMES_PREFIX.length, idSeparator);
  }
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
