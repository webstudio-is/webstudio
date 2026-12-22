import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Asset } from "@webstudio-is/sdk";
import { $assets } from "./sync/data-stores";
import {
  RootStyleConflictDialog,
  showRootStyleConflictDialog,
  type RootStyleConflictDialogConflict,
} from "./root-style-conflict-dialog";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    }
  );
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  $assets.set(new Map());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const renderDialog = () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(createElement(RootStyleConflictDialog)));
};

const conflict = {
  existingStyle: {
    styleSourceId: "existing-local",
    breakpointId: "base",
    property: "backgroundColor",
    value: { type: "keyword", value: "blue" },
  },
  incomingStyle: {
    styleSourceId: "incoming-local",
    breakpointId: "base",
    property: "backgroundColor",
    value: { type: "keyword", value: "red" },
  },
  breakpointLabel: "Base",
} as const;

test("keeps existing global styles by default", async () => {
  const result = showRootStyleConflictDialog([conflict]);
  renderDialog();

  expect(document.body.textContent).toContain(
    "background-color (Base): blue → red"
  );
  const continueButton = Array.from(document.querySelectorAll("button")).find(
    (button) => button.textContent === "Continue"
  );
  if (continueButton === undefined) {
    throw new Error("Expected global style conflict continue button");
  }
  act(() => {
    continueButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });

  await expect(result).resolves.toBe("ours");
});

test("uses incoming global styles when selected", async () => {
  const result = showRootStyleConflictDialog([conflict]);
  renderDialog();

  const incomingRadio = Array.from(
    document.querySelectorAll('[role="radio"]')
  ).find((radio) => radio.parentElement?.textContent?.includes("Use incoming"));
  if (incomingRadio === undefined) {
    throw new Error("Expected use incoming resolution option");
  }
  expect(incomingRadio.parentElement?.textContent).toContain(
    "Replace conflicting global style values with incoming values."
  );
  act(() => {
    incomingRadio.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  const continueButton = Array.from(document.querySelectorAll("button")).find(
    (button) => button.textContent === "Continue"
  );
  if (continueButton === undefined) {
    throw new Error("Expected global style conflict continue button");
  }
  act(() => {
    continueButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });

  await expect(result).resolves.toBe("theirs");
});

test("cancels global style conflict resolution", async () => {
  const result = showRootStyleConflictDialog([conflict]);
  renderDialog();

  const cancelButton = Array.from(document.querySelectorAll("button")).find(
    (button) => button.textContent === "Cancel"
  );
  if (cancelButton === undefined) {
    throw new Error("Expected global style conflict cancel button");
  }
  act(() => {
    cancelButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });

  await expect(result).resolves.toBe("cancel");
});

test("uses component-specific copy and supports Keep both for single and multiple keyframe conflicts", async () => {
  const fadeInConflict: RootStyleConflictDialogConflict = {
    existingStyle: {
      styleSourceId: "existing-local",
      breakpointId: "base",
      property: "@keyframes fade-in",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0.2 } },
          },
          {
            offset: 1,
            styles: { opacity: { type: "unit", unit: "number", value: 1 } },
          },
        ],
      },
    },
    incomingStyle: {
      styleSourceId: "incoming-local",
      breakpointId: "base",
      property: "@keyframes fade-in",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0 } },
          },
          {
            offset: 1,
            styles: { opacity: { type: "unit", unit: "number", value: 1 } },
          },
        ],
      },
    },
    breakpointLabel: "Base",
  };
  const fadeOutConflict: RootStyleConflictDialogConflict = {
    ...fadeInConflict,
    existingStyle: {
      ...fadeInConflict.existingStyle,
      property: "@keyframes fade-out",
    },
    incomingStyle: {
      ...fadeInConflict.incomingStyle,
      property: "@keyframes fade-out",
    },
  };

  const singleResult = showRootStyleConflictDialog([fadeInConflict], {
    allowKeepBoth: true,
    source: "component",
  });
  renderDialog();

  expect(document.body.textContent).toContain(
    "An inserted component’s global style conflicts with an existing value. Global styles affect every page."
  );
  const keepBothRadio = Array.from(
    document.querySelectorAll('[role="radio"]')
  ).find((radio) => radio.parentElement?.textContent?.includes("Keep both"));
  if (keepBothRadio === undefined) {
    throw new Error("Expected Keep both resolution option");
  }
  act(() => {
    keepBothRadio.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  const continueButton = Array.from(document.querySelectorAll("button")).find(
    (button) => button.textContent === "Continue"
  );
  if (continueButton === undefined) {
    throw new Error("Expected global style conflict continue button");
  }
  act(() => {
    continueButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await expect(singleResult).resolves.toBe("keepBoth");

  const multiResult = showRootStyleConflictDialog(
    [fadeInConflict, fadeOutConflict],
    {
      allowKeepBoth: true,
      source: "component",
    }
  );
  act(() => root?.render(createElement(RootStyleConflictDialog)));
  expect(document.body.textContent).toContain(
    "2 global styles from the inserted component conflict with existing values. Global styles affect every page."
  );
  const cancelButton = Array.from(document.querySelectorAll("button")).find(
    (button) => button.textContent === "Cancel"
  );
  if (cancelButton === undefined) {
    throw new Error("Expected global style conflict cancel button");
  }
  act(() => {
    cancelButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await expect(multiResult).resolves.toBe("cancel");
});

test("resolves immediately to ours when called with an empty conflicts array", async () => {
  const result = await Promise.race([
    showRootStyleConflictDialog([]),
    new Promise<string>((resolve) => setTimeout(() => resolve("timeout"), 50)),
  ]);
  expect(result).toBe("ours");
});

test("displays both breakpoint labels for cross-breakpoint keyframe conflicts and asset names for image assets", async () => {
  const result = showRootStyleConflictDialog([
    {
      existingStyle: {
        styleSourceId: "existing-local",
        breakpointId: "base",
        property: "@keyframes fadeIn",
        value: {
          type: "keyframes",
          value: [
            {
              offset: 0,
              styles: { opacity: { type: "unit", unit: "number", value: 0 } },
            },
            {
              offset: 1,
              styles: { opacity: { type: "unit", unit: "number", value: 1 } },
            },
          ],
        },
      },
      incomingStyle: {
        styleSourceId: "incoming-local",
        breakpointId: "mobile",
        property: "@keyframes fadeIn",
        value: {
          type: "keyframes",
          value: [
            {
              offset: 0,
              styles: { opacity: { type: "unit", unit: "number", value: 0 } },
            },
            {
              offset: 1,
              styles: { opacity: { type: "unit", unit: "number", value: 1 } },
            },
          ],
        },
      },
      breakpointLabel: "Base",
      incomingBreakpointLabel: "Mobile",
    },
    {
      existingStyle: {
        styleSourceId: "existing-local",
        breakpointId: "base",
        property: "backgroundImage",
        value: {
          type: "image",
          value: { type: "asset", value: "asset-existing" },
        },
      },
      incomingStyle: {
        styleSourceId: "incoming-local",
        breakpointId: "base",
        property: "backgroundImage",
        value: {
          type: "image",
          value: { type: "asset", value: "asset-incoming" },
        },
      },
      breakpointLabel: "Base",
      incomingAssetNames: new Map([["asset-incoming", "hero-new.png"]]),
    },
  ]);
  renderDialog();

  expect(document.body.textContent).toContain(
    "@keyframes fadeIn (Base → Mobile):"
  );
  expect(document.body.textContent).toContain(
    "background-image (Base): asset(asset-existing) → asset(hero-new.png)"
  );

  const cancelButton = Array.from(document.querySelectorAll("button")).find(
    (button) => button.textContent === "Cancel"
  );
  act(() => {
    cancelButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await expect(result).resolves.toBe("cancel");
});

test("falls back from incoming asset names to existing project assets for incoming styles", async () => {
  const createImageAsset = (id: string, name: string): Asset => ({
    id,
    projectId: "project-1",
    name,
    type: "image",
    size: 128,
    format: "png",
    createdAt: "2026-01-01T00:00:00.000Z",
    description: null,
    meta: { width: 800, height: 600 },
  });
  $assets.set(
    new Map([
      ["asset-existing", createImageAsset("asset-existing", "existing-bg.png")],
      ["asset-project", createImageAsset("asset-project", "shared-bg.png")],
    ])
  );

  const result = showRootStyleConflictDialog([
    {
      existingStyle: {
        styleSourceId: "existing-local",
        breakpointId: "base",
        property: "backgroundImage",
        value: {
          type: "image",
          value: { type: "asset", value: "asset-existing" },
        },
      },
      incomingStyle: {
        styleSourceId: "incoming-local",
        breakpointId: "base",
        property: "backgroundImage",
        value: {
          type: "image",
          value: { type: "asset", value: "asset-project" },
        },
      },
      breakpointLabel: "Base",
      // Non-empty incoming map that does not contain "asset-project" must fall
      // back to existing project $assets instead of showing raw asset ID.
      incomingAssetNames: new Map([["asset-other", "other.png"]]),
    },
  ]);
  renderDialog();

  expect(document.body.textContent).toContain(
    "background-image (Base): asset(existing-bg.png) → asset(shared-bg.png)"
  );

  const cancelButton = Array.from(document.querySelectorAll("button")).find(
    (button) => button.textContent === "Cancel"
  );
  act(() => {
    cancelButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await expect(result).resolves.toBe("cancel");
});
