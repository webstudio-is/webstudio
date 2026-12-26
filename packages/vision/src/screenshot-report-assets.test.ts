// @vitest-environment jsdom
import { expect, test } from "vitest";
import {
  screenshotReportClient,
  screenshotReportHtml,
} from "./screenshot-report-assets";

test("manual review navigates differences and restores the full overview", () => {
  const report = {
    baselineLabel: "main",
    currentLabel: "branch",
    durationMs: 100,
    errors: [],
    comparisons: [
      {
        id: "a",
        title: "A",
        name: "One",
        status: "changed",
        baselinePath: "a.png",
        currentPath: "b.png",
        diffPath: "diff.png",
      },
      { id: "b", title: "B", name: "Two", status: "unchanged" },
      {
        id: "c",
        title: "C",
        name: "Three",
        status: "added",
        currentPath: "c.png",
      },
    ],
  };
  document.documentElement.innerHTML = screenshotReportHtml.replace(
    "__VISUAL_REPORT_DATA__",
    JSON.stringify(report)
  );
  new Function(screenshotReportClient)();

  const images = () =>
    Array.from(document.images, (image) => image.getAttribute("src"));
  const overview = ["a.png", "b.png", "diff.png", "c.png"];
  expect(images()).toEqual(overview);
  const review = document.querySelector<HTMLButtonElement>("#review")!;
  review.click();
  expect(images()).toEqual(["a.png", "b.png"]);
  const comparisons = document.querySelector("#comparisons")!;
  expect(comparisons.getAttribute("aria-live")).toBe("polite");
  const mode = document.querySelector<HTMLSelectElement>("#mode")!;
  mode.value = "slider";
  mode.dispatchEvent(new Event("change"));
  const slider = document.querySelector<HTMLInputElement>("input[type=range]")!;
  slider.value = "30";
  slider.dispatchEvent(new Event("input"));
  expect(slider.parentElement?.style.getPropertyValue("--split")).toBe("30%");
  expect(slider.getAttribute("aria-valuetext")).toBe(
    "Baseline 30%, Current 70%"
  );
  const next = document.querySelector<HTMLButtonElement>("#next")!;
  next.focus();
  next.click();
  expect(document.activeElement).toBe(document.querySelector("#story"));
  expect(images()).toEqual(["c.png"]);
  expect(next.disabled).toBe(true);
  expect(mode.hidden).toBe(true);
  document.body.dispatchEvent(
    new KeyboardEvent("keydown", { bubbles: true, key: "ArrowLeft" })
  );
  expect(mode.value).toBe("slider");
  review.click();
  expect(comparisons.getAttribute("aria-live")).toBe("off");
  expect(images()).toEqual(overview);
});
