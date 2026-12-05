import { useSyncExternalStore } from "react";
import { webstudioBrand } from "../brand";
import { css, theme } from "../stitches.config";

export type GlobalProgressSnapshot = {
  value: number;
  activeCount: number;
};

export type GlobalProgressTask = {
  set: (value: number) => void;
  complete: () => void;
  fail: () => void;
};

type TaskEntry = {
  value: number;
  status: "active" | "completed";
};

const completionSettleDelayMs = 200;

const clampProgress = (value: number) => {
  if (Number.isFinite(value) === false) {
    return 0;
  }
  return Math.max(0, Math.min(100, value));
};

const createGlobalProgressStore = () => {
  const listeners = new Set<() => void>();
  const tasks = new Map<symbol, TaskEntry>();
  let highestBatchValue = 0;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  let snapshot: GlobalProgressSnapshot = { value: 0, activeCount: 0 };

  const notify = () => {
    for (const listener of listeners) {
      listener();
    }
  };

  const setSnapshot = (next: GlobalProgressSnapshot) => {
    if (
      snapshot.value === next.value &&
      snapshot.activeCount === next.activeCount
    ) {
      return;
    }
    snapshot = next;
    notify();
  };

  const clearSettleTimer = () => {
    if (settleTimer !== undefined) {
      clearTimeout(settleTimer);
      settleTimer = undefined;
    }
  };

  const getActiveCount = () => {
    let activeCount = 0;
    for (const entry of tasks.values()) {
      if (entry.status === "active") {
        activeCount += 1;
      }
    }
    return activeCount;
  };

  const recomputeFromTasks = (outcome: "update" | "complete" | "fail") => {
    const activeCount = getActiveCount();
    if (activeCount === 0) {
      if (outcome === "complete" && tasks.size > 0) {
        tasks.clear();
        highestBatchValue = 100;
        setSnapshot({ value: 100, activeCount: 0 });
        clearSettleTimer();
        settleTimer = setTimeout(() => {
          settleTimer = undefined;
          if (tasks.size === 0) {
            highestBatchValue = 0;
            setSnapshot({ value: 0, activeCount: 0 });
          }
        }, completionSettleDelayMs);
        return;
      }
      tasks.clear();
      highestBatchValue = 0;
      setSnapshot({ value: 0, activeCount: 0 });
      return;
    }

    let total = 0;
    for (const entry of tasks.values()) {
      total += entry.value;
    }
    const average = Math.round(total / tasks.size);
    highestBatchValue = Math.max(highestBatchValue, average);
    setSnapshot({ value: highestBatchValue, activeCount });
  };

  const start = (initialValue = 10): GlobalProgressTask => {
    clearSettleTimer();
    if (getActiveCount() === 0) {
      tasks.clear();
      highestBatchValue = 0;
    }
    const id = Symbol("global-progress-task");
    tasks.set(id, {
      value: clampProgress(initialValue),
      status: "active",
    });
    recomputeFromTasks("update");

    return {
      set: (value) => {
        const entry = tasks.get(id);
        if (entry === undefined || entry.status !== "active") {
          return;
        }
        entry.value = clampProgress(value);
        recomputeFromTasks("update");
      },
      complete: () => {
        const entry = tasks.get(id);
        if (entry === undefined || entry.status !== "active") {
          return;
        }
        entry.status = "completed";
        entry.value = 100;
        recomputeFromTasks("complete");
      },
      fail: () => {
        const entry = tasks.get(id);
        if (entry === undefined || entry.status !== "active") {
          return;
        }
        tasks.delete(id);
        recomputeFromTasks("fail");
      },
    };
  };

  const track = async <T,>(
    run: (task: GlobalProgressTask) => Promise<T>,
    initialValue?: number
  ): Promise<T> => {
    const task = start(initialValue);
    try {
      const result = await run(task);
      task.complete();
      return result;
    } catch (error) {
      task.fail();
      throw error;
    }
  };

  const set = (value: number) => {
    clearSettleTimer();
    tasks.clear();
    highestBatchValue = 0;
    setSnapshot({ value: clampProgress(value), activeCount: 0 });
  };

  const reset = () => {
    clearSettleTimer();
    tasks.clear();
    highestBatchValue = 0;
    setSnapshot({ value: 0, activeCount: 0 });
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const getSnapshot = () => snapshot;

  return {
    start,
    track,
    set,
    reset,
    subscribe,
    getSnapshot,
  };
};

/** Singleton global progress controller shared across app modules. */
export const globalProgress = createGlobalProgressStore();

const serverSnapshot: GlobalProgressSnapshot = { value: 0, activeCount: 0 };
const getServerSnapshot = () => serverSnapshot;

const stripStyle = css({
  position: "fixed",
  top: 0,
  left: 0,
  right: 0,
  width: "100%",
  height: 2,
  pointerEvents: "none",
  zIndex: theme.zIndices.max,
  '&[data-state="hidden"]': {
    opacity: 0,
    visibility: "hidden",
  },
  '&[data-state="active"]': {
    opacity: 1,
    visibility: "visible",
  },
});

const barStyle = css({
  height: "100%",
  background: webstudioBrand.cascadeGradient,
  boxShadow:
    "0 0 8px rgba(189, 47, 219, 0.45), 0 0 3px rgba(74, 78, 250, 0.35)",
  transitionProperty: "width, opacity",
  transitionDuration: "150ms",
  transitionTimingFunction: "ease-out",
  "@media (prefers-reduced-motion: reduce)": {
    transition: "none",
  },
});

/** Top-of-viewport 2px global progress bar backed by `globalProgress`. */
export const GlobalProgress = ({ value }: { value?: number }) => {
  const snapshot = useSyncExternalStore(
    globalProgress.subscribe,
    globalProgress.getSnapshot,
    getServerSnapshot
  );
  const resolvedValue = clampProgress(value ?? snapshot.value);
  const isVisible = resolvedValue > 0;
  const state = isVisible ? "active" : "hidden";

  return (
    <div
      role="progressbar"
      aria-label="Global progress"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={resolvedValue}
      aria-hidden={isVisible ? undefined : true}
      data-global-progress=""
      data-state={state}
      className={stripStyle()}
    >
      <div
        data-global-progress-bar=""
        data-state={state}
        className={barStyle()}
        style={{ width: `${resolvedValue}%` }}
      />
    </div>
  );
};
