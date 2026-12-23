export * from "./resource-loader";
export {
  loadResourceWithEmail,
  loadResourcesWithEmail,
} from "./email-resource-delivery";
export type {
  EmailResourceLoadOptions,
  EmailResourceGraphLoadOptions,
} from "./email-resource-delivery";
export * from "./system-search";
export * from "./email-addresses";
export * from "./email-resource";
export * from "./to-string";
export * from "./form-fields";
export * from "./managed-form-submission";
export * from "./managed-form-handler";
export * from "./managed-form-email";
export * from "./form-submission";
export * from "./json-ld";

export const tagProperty = "data-ws-tag";

export const getTagFromProps = (
  props: Record<string, unknown>
): string | undefined => {
  const tag = props[tagProperty];
  return typeof tag === "string" && tag.length > 0 ? tag : undefined;
};

export const indexProperty = "data-ws-index";

export const getIndexWithinAncestorFromProps = (
  props: Record<string, unknown>
) => {
  return props[indexProperty] as string | undefined;
};

export const animationCanPlayOnCanvasProperty =
  "data-ws-animation-can-play-on-canvas";

/**
 * Given an array of [breakpointId, value] tuples and an ordered list of breakpoint IDs,
 * returns the value associated with the last matching breakpoint found.
 * If none of the breakpoint IDs are present, returns undefined.
 */
export const matchMediaBreakpoints =
  (matchingBreakpointIds: readonly string[]) =>
  <Value>(
    values:
      | ReadonlyArray<readonly [breakpointId: string, value: Value]>
      | undefined
  ): Value | undefined => {
    if (values === undefined) {
      return undefined;
    }

    const valuesMap = new Map<string, Value>(values);
    let lastValue: Value | undefined = undefined;

    for (const matchingBreakpointId of matchingBreakpointIds) {
      if (valuesMap.has(matchingBreakpointId)) {
        lastValue = valuesMap.get(matchingBreakpointId);
      }
    }

    return lastValue;
  };
