import { randomUUID } from "node:crypto";
import { expect, type Frame, type Page } from "@playwright/test";
import {
  getCanvasInstance,
  getCanvasInstanceSelector,
  openProjectBuilder,
  waitForCanvasFrame,
} from "../flows/builder";
import { openNavigatorPanel } from "../flows/navigator";
import { waitForSyncComplete } from "../flows/sync-status";
import { createSlotKeyboardProject } from "../fixtures/slot-keyboard-project";
import { test } from "../test";

const wrapper = ["slot-keyboard-wrapper", "slot-keyboard-body"];
const box = "slot-keyboard-div";
const heading = "slot-keyboard-heading";
const getSlotPair = (suffix = "") => {
  const slotA = [`slot-keyboard-slot-a${suffix}`, ...wrapper];
  const slotB = [`slot-keyboard-slot-b${suffix}`, ...wrapper];
  return {
    slotA,
    slotB,
    fragmentA: [`slot-keyboard-fragment${suffix}`, ...slotA],
    fragmentB: [`slot-keyboard-fragment${suffix}`, ...slotB],
  };
};

const { fragmentA, fragmentB } = getSlotPair();

const expectInstanceOrder = async (
  canvas: Frame,
  before: string[],
  after: string[]
) => {
  const ordered = canvas.locator(
    `${getCanvasInstanceSelector(before)}, ${getCanvasInstanceSelector(after)}`
  );
  await expect(ordered).toHaveCount(2);
  await expect(ordered.first()).toHaveAttribute(
    "data-ws-selector",
    before.join(",")
  );
  await expect(ordered.last()).toHaveAttribute(
    "data-ws-selector",
    after.join(",")
  );
};

const expectDetached = async (
  canvas: Frame,
  {
    id,
    suffix = "",
    position,
  }: {
    id: string;
    suffix?: string;
    position: "before" | "after";
  }
) => {
  const { slotA, slotB, fragmentA, fragmentB } = getSlotPair(suffix);
  const movedSelector = [`${id}${suffix}`, ...wrapper];
  for (const fragment of [fragmentA, fragmentB]) {
    await expect(
      getCanvasInstance({
        canvas,
        instanceSelector: [`${id}${suffix}`, ...fragment],
      })
    ).toBeHidden();
  }
  await expect(
    getCanvasInstance({ canvas, instanceSelector: movedSelector })
  ).toBeVisible();
  if (position === "before") {
    await expectInstanceOrder(canvas, movedSelector, slotA);
    return;
  }
  await expectInstanceOrder(canvas, slotA, movedSelector);
  await expectInstanceOrder(canvas, movedSelector, slotB);
};

const assertCanvasShortcutsDoNotMoveSlotChildren = async (
  page: Page,
  canvas: Frame
) => {
  const canvasHeading = getCanvasInstance({
    canvas,
    instanceSelector: [heading, ...fragmentA],
  });

  await canvasHeading.click();
  await page.keyboard.press("Control+A");
  await openNavigatorPanel({ page });
  await expect(
    page.locator("[data-tree-button][aria-selected='true']")
  ).toHaveText([/Drop Div/, /Slot Heading/]);

  // Refocus the canvas and select just the heading; Ctrl+Arrow must not move it.
  await canvasHeading.click();
  for (const key of ["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown"]) {
    await page.keyboard.press(`Control+${key}`);
    for (const fragment of [fragmentA, fragmentB]) {
      const boxSelector = [box, ...fragment];
      const headingSelector = [heading, ...fragment];
      await expect(
        getCanvasInstance({ canvas, instanceSelector: boxSelector })
      ).toBeVisible();
      await expect(
        getCanvasInstance({ canvas, instanceSelector: headingSelector })
      ).toBeVisible();
      await expectInstanceOrder(canvas, boxSelector, headingSelector);
    }
  }
};

const moveNavigatorSlotChildren = async (page: Page, canvas: Frame) => {
  await getCanvasInstance({
    canvas,
    instanceSelector: [heading, ...fragmentA],
  }).click();
  await openNavigatorPanel({ page });

  const navigator = page.locator("[data-navigator-tree]");
  const row = navigator
    .getByRole("button", { name: "Slot Heading", exact: true })
    .and(navigator.locator(`[data-navigator-instance-id="${heading}"]`))
    .first();
  await row.click();
  await page.keyboard.press("Control+ArrowUp");
  for (const fragment of [fragmentA, fragmentB]) {
    const headingSelector = [heading, ...fragment];
    const boxSelector = [box, ...fragment];
    await expect(
      getCanvasInstance({ canvas, instanceSelector: headingSelector })
    ).toBeVisible();
    await expect(
      getCanvasInstance({ canvas, instanceSelector: boxSelector })
    ).toBeVisible();
    await expectInstanceOrder(canvas, headingSelector, boxSelector);
  }
  await expect(row).toBeFocused();

  await page.keyboard.press("Control+ArrowLeft");
  await expectDetached(canvas, { id: heading, position: "before" });
  await expect(row).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(
    navigator.getByRole("button", {
      name: "Slot Keyboard Wrapper",
      exact: true,
    })
  ).toBeFocused();
};

test("Navigator shortcuts move shared Slot children and persist changes while canvas-focused move does nothing", async ({
  page,
  context,
}) => {
  const id = randomUUID();
  const { projectId, builderToken } = await createSlotKeyboardProject({
    context,
    page,
    email: `slot-keyboard-${id}@webstudio.test`,
    builderToken: `slot-keyboard-${id}-builder-token`,
    additionalPairSuffixes: [],
  });
  const canvas = await openProjectBuilder({
    page,
    projectId,
    authToken: builderToken,
  });

  await test.step("Canvas shortcuts select shared siblings and do not move children", async () => {
    await assertCanvasShortcutsDoNotMoveSlotChildren(page, canvas);
  });

  await test.step("Navigator shortcuts reorder and outdent children and keep keyboard focus", async () => {
    await moveNavigatorSlotChildren(page, canvas);
  });

  await waitForSyncComplete({ page, timeout: 30_000 });
  await page.reload();
  const reloadedCanvas = await waitForCanvasFrame({ page });
  await expectDetached(reloadedCanvas, { id: heading, position: "before" });
});
