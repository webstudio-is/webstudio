import { useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { afterEach, expect, test, vi } from "vitest";
import "../colors/colors.css";
import { FloatingPanel } from "./floating-panel";

let root: Root | undefined;

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

const flushEffects = async () => {
  await act(async () => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => requestAnimationFrame(resolve));
  });
};

test("does not clamp height to a compact data-floating-panel-container", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  await act(async () => {
    root?.render(
      <div
        data-floating-panel-container
        style={{
          position: "fixed",
          top: 120,
          left: 400,
          width: 240,
          height: 40,
        }}
      >
        <FloatingPanel
          open
          title="Images"
          content={<div style={{ height: 240, flexShrink: 0 }} />}
        >
          <button type="button" style={{ height: 28 }}>
            Choose image
          </button>
        </FloatingPanel>
      </div>
    );
  });
  await flushEffects();

  const panel = document.querySelector<HTMLElement>("[data-floating-panel]")!;
  expect(panel.getBoundingClientRect().height).toBeGreaterThanOrEqual(240);
  expect(panel.scrollHeight).toBeLessThanOrEqual(panel.clientHeight);
});

test("does not clamp height to a compact parent dialog container", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  await act(async () => {
    root?.render(
      <div
        role="dialog"
        style={{
          position: "fixed",
          top: 120,
          left: 400,
          width: 240,
          height: 100,
        }}
      >
        <FloatingPanel
          open
          title="Keyframe"
          content={<div style={{ height: 240, flexShrink: 0 }} />}
        >
          <button type="button" style={{ marginTop: 60, height: 28 }}>
            0%
          </button>
        </FloatingPanel>
      </div>
    );
  });
  await flushEffects();

  const panel = document.querySelector<HTMLElement>("[data-floating-panel]")!;
  expect(panel.getBoundingClientRect().height).toBeGreaterThanOrEqual(240);
  expect(panel.scrollHeight).toBeLessThanOrEqual(panel.clientHeight);
});

test("shifts bottom-clamped panels up to stay within the viewport bottom without adding a scrollbar", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  const triggerTop = window.innerHeight - 80;

  await act(async () => {
    root?.render(
      <div
        data-floating-panel-container
        style={{
          position: "fixed",
          top: 0,
          right: 0,
          width: 240,
          height: window.innerHeight,
        }}
      >
        <FloatingPanel
          open
          title="Settings"
          content={<div style={{ height: 260, flexShrink: 0 }} />}
        >
          <button
            type="button"
            style={{
              position: "absolute",
              top: triggerTop,
              left: 0,
              height: 28,
            }}
          >
            Open
          </button>
        </FloatingPanel>
      </div>
    );
  });
  await flushEffects();

  const panel = document.querySelector<HTMLElement>("[data-floating-panel]")!;
  const rect = panel.getBoundingClientRect();
  expect(rect.top).toBeLessThan(triggerTop);
  expect(rect.bottom).toBeGreaterThanOrEqual(window.innerHeight - 1);
  expect(rect.bottom).toBeLessThanOrEqual(window.innerHeight + 1);
  expect(panel.scrollHeight).toBeLessThanOrEqual(panel.clientHeight);
});

test("clamps panels within data-dialog-boundary and scrolls when taller than the boundary", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  const topOffset = 40;
  const bottomOffset = 40;
  const boundaryBottom = window.innerHeight - bottomOffset;

  // Non-overflowing panel near boundary bottom shifts up to stay within
  // data-dialog-boundary (not window.innerHeight) without adding a scrollbar.
  await act(async () => {
    root?.render(
      <>
        <div
          data-dialog-boundary
          style={{
            position: "fixed",
            top: topOffset,
            left: 0,
            right: 0,
            bottom: bottomOffset,
            pointerEvents: "none",
          }}
        />
        <div
          data-floating-panel-container
          style={{
            position: "fixed",
            top: topOffset,
            right: 0,
            bottom: bottomOffset,
            width: 240,
          }}
        >
          <FloatingPanel
            open
            title="Boundary panel"
            content={<div style={{ height: 220, flexShrink: 0 }} />}
          >
            <button
              type="button"
              style={{
                position: "absolute",
                bottom: 40,
                left: 0,
                height: 28,
              }}
            >
              Open
            </button>
          </FloatingPanel>
        </div>
      </>
    );
  });
  await flushEffects();

  const shortPanel = document.querySelector<HTMLElement>(
    "[data-floating-panel]"
  )!;
  await vi.waitFor(() => {
    const rect = shortPanel.getBoundingClientRect();
    expect(rect.top).toBeGreaterThanOrEqual(topOffset - 1);
    expect(rect.bottom).toBeGreaterThanOrEqual(boundaryBottom - 1);
    expect(rect.bottom).toBeLessThanOrEqual(boundaryBottom + 1);
    expect(shortPanel.scrollHeight).toBeLessThanOrEqual(
      shortPanel.clientHeight
    );
  });

  // Panel taller than the boundary stays within [topOffset, boundaryBottom] and scrolls.
  await act(async () => {
    root?.render(
      <>
        <div
          data-dialog-boundary
          style={{
            position: "fixed",
            top: topOffset,
            left: 0,
            right: 0,
            bottom: bottomOffset,
            pointerEvents: "none",
          }}
        />
        <div
          data-floating-panel-container
          style={{
            position: "fixed",
            top: topOffset,
            right: 0,
            bottom: bottomOffset,
            width: 240,
          }}
        >
          <FloatingPanel
            key="long"
            open
            title="Long panel"
            content={<div style={{ height: 2000, flexShrink: 0 }} />}
          >
            <button
              type="button"
              style={{ position: "absolute", top: 100, left: 0, height: 28 }}
            >
              Open
            </button>
          </FloatingPanel>
        </div>
      </>
    );
  });
  await flushEffects();

  const longPanel = document.querySelector<HTMLElement>(
    "[data-floating-panel]"
  )!;
  await vi.waitFor(() => {
    const rect = longPanel.getBoundingClientRect();
    expect(rect.top).toBeGreaterThanOrEqual(topOffset - 1);
    expect(rect.bottom).toBeLessThanOrEqual(boundaryBottom + 1);
    expect(longPanel.scrollHeight).toBeGreaterThan(longPanel.clientHeight);
  });
});

test("shifts upward to stay within the viewport bottom when content grows after opening", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  let expandContent: (() => void) | undefined;

  const GrowablePanel = () => {
    const [expanded, setExpanded] = useState(false);
    expandContent = () => setExpanded(true);
    return (
      <div
        data-floating-panel-container
        style={{
          position: "fixed",
          top: 0,
          right: 0,
          width: 240,
          height: window.innerHeight,
        }}
      >
        <FloatingPanel
          open
          title="Growable"
          content={
            <div style={{ height: expanded ? 300 : 80, flexShrink: 0 }} />
          }
        >
          <button
            type="button"
            style={{
              position: "absolute",
              top: window.innerHeight - 160,
              left: 0,
              height: 28,
            }}
          >
            Open
          </button>
        </FloatingPanel>
      </div>
    );
  };

  await act(async () => {
    root?.render(<GrowablePanel />);
  });
  await flushEffects();

  const panel = document.querySelector<HTMLElement>("[data-floating-panel]")!;
  const initialTop = panel.getBoundingClientRect().top;

  await act(async () => {
    expandContent?.();
  });
  await flushEffects();

  await vi.waitFor(() => {
    const rect = panel.getBoundingClientRect();
    expect(rect.top).toBeLessThan(initialTop);
    expect(rect.bottom).toBeGreaterThanOrEqual(window.innerHeight - 1);
    expect(rect.bottom).toBeLessThanOrEqual(window.innerHeight + 1);
    expect(panel.scrollHeight).toBeLessThanOrEqual(panel.clientHeight);
  });
});

test("preserves explicit height prop without clamping to automatic maxHeight", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  await act(async () => {
    root?.render(
      <div
        data-floating-panel-container
        style={{
          position: "fixed",
          top: 120,
          left: 400,
          width: 240,
          height: 40,
        }}
      >
        <FloatingPanel
          open
          title="Fixed height"
          height={220}
          content={<div style={{ height: 500, flexShrink: 0 }} />}
        >
          <button type="button" style={{ height: 28 }}>
            Open
          </button>
        </FloatingPanel>
      </div>
    );
  });
  await flushEffects();

  const panel = document.querySelector<HTMLElement>("[data-floating-panel]")!;
  expect(Math.round(panel.getBoundingClientRect().height)).toBe(220);
});
