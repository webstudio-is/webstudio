import { parsePlayerColor } from "../shared/player-range";
import type { Rive, StateMachineInput } from "@rive-app/canvas";

export type PropertyState = {
  reset?: () => void;
  applied?: unknown;
  artboards?: Map<string, NonNullable<ReturnType<Rive["getBindableArtboard"]>>>;
};

// Capture the authored value before the first write, including for bound fields.
const remember = <T>(state: PropertyState, target: { value: T }) => {
  if (!state.reset) {
    const original = target.value;
    state.reset = () => {
      target.value = original;
    };
  }
};

export const applyRiveProperty = ({
  player,
  name,
  type,
  value,
  state,
  input,
}: {
  input?: StateMachineInput;
  player: Rive;
  name: string;
  type: string;
  value: unknown;
  state: PropertyState;
}) => {
  const model = player.viewModelInstance;
  if (!model && !input) {
    return;
  }
  if (type === "number") {
    const target = input ?? model?.number(name);
    if (!target) {
      return;
    }
    remember(state, target);
    if (typeof value === "number" && Number.isFinite(value)) {
      target.value = value;
    } else {
      state.reset?.();
    }
    return;
  }
  if (type === "color") {
    const target = model?.color(name);
    const color = parsePlayerColor(value);
    if (!target || !color) {
      state.reset?.();
      return;
    }
    remember(state, target);
    target.rgba(color.r, color.g, color.b, Math.round(color.a * 255));
    return;
  }
  // The Rive Web API can set an artboard but cannot read it. Use the
  // explicit selection when removing the property.
  if (type === "artboard") {
    const target = model?.artboard(name);
    if (!target) {
      return;
    }
    const select = (selection: unknown) => {
      if (typeof selection !== "string" || state.applied === selection) {
        return;
      }
      // Each allocation is retained by the runtime until the file closes.
      const boards = (state.artboards ??= new Map());
      const board =
        boards.get(selection) ?? player.getBindableArtboard(selection);
      if (board) {
        boards.set(selection, board);
        target.value = board;
        state.applied = selection;
      }
    };
    state.reset = () => select(value);
    select(value);
    return;
  }
  const next =
    type === "boolean" && typeof value !== "boolean" ? undefined : value;
  if (state.applied === next) {
    return;
  }
  state.applied = next;
  if (next === undefined) {
    state.reset?.();
    return;
  }
  if (type === "trigger" && next === true) {
    if (input) {
      input.fire();
    } else {
      model?.trigger(name)?.trigger();
    }
  }
  if (type === "boolean" && typeof next === "boolean") {
    const target = input ?? model?.boolean(name);
    if (target) {
      remember(state, target);
      target.value = next;
    }
  }
  if (typeof next === "string" && (type === "string" || type === "enumType")) {
    const target = type === "string" ? model?.string(name) : model?.enum(name);
    if (target && (!("values" in target) || target.values.includes(next))) {
      remember(state, target);
      target.value = next;
    }
  }
};
