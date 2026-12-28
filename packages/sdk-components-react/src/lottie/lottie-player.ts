import { colorRange, numberRange } from "../player-range";
import type { PlayerProperty } from "../player-progress";
import { getLottieInputs } from "./lottie-options";
import { DotLottie } from "@lottiefiles/dotlottie-web";
import { extend } from "colord";
import namesPlugin from "colord/plugins/names";

// Register CSS names only when the full player loads.
extend([namesPlugin]);

// Keep the WASM in this lazy chunk so Vite can drop it on sites without Lottie.
DotLottie.setWasmUrl(
  new URL(
    "@lottiefiles/dotlottie-web/dotlottie-player.wasm?inline",
    import.meta.url
  ).href
);

const changed = (
  previous: Map<string, unknown>,
  name: string,
  value: unknown
) => {
  if (previous.get(name) === value) {
    return false;
  }
  if (value === undefined) {
    previous.delete(name);
  } else {
    previous.set(name, value);
  }
  return true;
};

export class FullPlayer extends DotLottie {
  private inputTypes = new Map<string, string>();
  private previousInputs = new Map<string, unknown>();
  private previousSlots = new Map<string, unknown>();

  constructor(canvas: HTMLCanvasElement) {
    super({
      canvas,
      autoplay: false,
      volume: 0,
      stateMachineConfig: { openUrlPolicy: { whitelist: [] } },
    });
  }

  startMachine(id: string) {
    if (!this.stateMachineLoad(id) || !this.stateMachineStart()) {
      return false;
    }
    this.inputTypes = getLottieInputs(this, id);
    this.previousInputs.clear();
    return true;
  }

  updateInputs(inputs: Record<string, unknown>, animated: Set<string>) {
    if (!this.isStateMachineRunning) {
      return;
    }
    for (const [name, type] of this.inputTypes) {
      const value = Object.hasOwn(inputs, name) ? inputs[name] : undefined;
      if (animated.has(name) || !changed(this.previousInputs, name, value)) {
        continue;
      }
      if (type === "Event") {
        if (value === true) {
          this.stateMachineFireEvent(name);
        }
      } else if (type === "Boolean" && typeof value === "boolean") {
        this.stateMachineSetBooleanInput(name, value);
      } else if (
        type === "Numeric" &&
        typeof value === "number" &&
        Number.isFinite(value)
      ) {
        this.stateMachineSetNumericInput(name, value);
      } else if (type === "String" && typeof value === "string") {
        this.stateMachineSetStringInput(name, value);
      } else {
        this.stateMachineResetInput(name);
      }
    }
  }

  updateSlots(slots: Record<string, unknown>, animated: Set<string>) {
    for (const name of new Set([
      ...this.previousSlots.keys(),
      ...Object.keys(slots),
    ])) {
      const value = Object.hasOwn(slots, name) ? slots[name] : undefined;
      if (animated.has(name) || !changed(this.previousSlots, name, value)) {
        continue;
      }
      const type = this.getSlotType(name);
      if (
        type === "scalar" &&
        typeof value === "number" &&
        Number.isFinite(value)
      ) {
        this.setScalarSlot(name, value);
        continue;
      }
      if (type === "color") {
        const update = this.colorSlotRange(name, value, value);
        if (update) {
          update(0);
          continue;
        }
      }
      if (type === "text" && typeof value === "string") {
        this.setTextSlot(name, { t: value });
        continue;
      }
      this.resetSlot(name);
    }
  }

  private colorSlotRange(name: string, start: unknown, end: unknown) {
    return colorRange(start, end, (r, g, b, a) => {
      this.setColorSlot(name, [r / 255, g / 255, b / 255, a]);
      this.previousSlots.set(name, start === end ? start : [r, g, b, a]);
    });
  }

  propertyRange(
    namespace: "inputs" | "slots",
    { name, start, end }: PlayerProperty
  ) {
    if (!name) {
      return;
    }
    if (namespace === "inputs") {
      if (
        this.isStateMachineRunning &&
        this.inputTypes.get(name) === "Numeric"
      ) {
        return numberRange(start, end, (value) => {
          if (changed(this.previousInputs, name, value)) {
            this.stateMachineSetNumericInput(name, value);
          }
        });
      }
      return;
    }
    const type = this.getSlotType(name);
    if (type === "color") {
      return this.colorSlotRange(name, start, end);
    }
    if (type === "scalar") {
      return numberRange(start, end, (value) => {
        if (changed(this.previousSlots, name, value)) {
          this.setScalarSlot(name, value);
        }
      });
    }
  }
}
