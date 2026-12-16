import {
  createLocalKeyframesName,
  isValidKeyframesName,
  toKeyframesProperty,
  type KeyframeItem,
  type StyleValue,
} from "@webstudio-is/css-engine";
import type { TemplateStyleDecl } from "@webstudio-is/template";

export type LocalKeyframesStop = {
  offset: number;
  styles: TemplateStyleDecl[];
};

const MAX_LOCAL_KEYFRAMES_ID_LENGTH = 8;

export const createLocalKeyframes = (
  id: string,
  customName: string,
  stops: ReadonlyArray<LocalKeyframesStop>
): { name: string; declaration: TemplateStyleDecl } => {
  if (id.length === 0 || id.length > MAX_LOCAL_KEYFRAMES_ID_LENGTH) {
    throw new Error(
      `Local keyframes id "${id}" must be 1-${MAX_LOCAL_KEYFRAMES_ID_LENGTH} characters.`
    );
  }
  if (isValidKeyframesName(customName) === false) {
    throw new Error(`Invalid local keyframes custom name "${customName}".`);
  }
  const name = createLocalKeyframesName(id, customName);
  const value: KeyframeItem[] = stops.map(({ offset, styles }) => {
    const stopStyles: Record<string, StyleValue> = {};
    for (const decl of styles) {
      if (decl.value.type === "invalid") {
        throw new Error(
          `Invalid CSS value in keyframe "${name}" at offset ${offset} for property "${decl.property}": ${decl.value.value}`
        );
      }
      if (decl.state !== undefined || decl.breakpoint !== undefined) {
        throw new Error(
          `Keyframe "${name}" stop at offset ${offset} cannot contain state or breakpoint declarations.`
        );
      }
      stopStyles[decl.property] = decl.value;
    }
    if (Object.keys(stopStyles).length === 0) {
      throw new Error(
        `Keyframe "${name}" stop at offset ${offset} must contain at least one valid declaration.`
      );
    }
    return { offset, styles: stopStyles };
  });

  return {
    name,
    declaration: {
      property: toKeyframesProperty(name),
      value: {
        type: "keyframes",
        value,
      },
    },
  };
};
