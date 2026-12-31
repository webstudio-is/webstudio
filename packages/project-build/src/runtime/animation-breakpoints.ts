import type { Prop } from "@webstudio-is/sdk";
import { produce } from "immer";

export const mapAnimationBreakpoints = (
  prop: Prop,
  mapId: (id: string) => string | undefined
): Prop => {
  if (prop.type !== "animationAction") {
    return prop;
  }
  return produce(prop, (draft) => {
    for (const animation of draft.value.animations) {
      if (!animation.enabled?.some(([id]) => mapId(id) !== id)) {
        continue;
      }
      // As in the runtime matcher, the last override for an ID wins.
      const enabled = new Map<string, boolean>();
      for (const [id, value] of animation.enabled) {
        const next = mapId(id);
        if (next !== undefined) {
          enabled.set(next, value);
        }
      }
      if (enabled.size === 0) {
        delete animation.enabled;
      } else {
        animation.enabled = [...enabled];
      }
    }
  });
};
