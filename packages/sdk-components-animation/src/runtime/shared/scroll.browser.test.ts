/// <reference types="@vitest/browser/matchers" />

import { afterEach, expect, test } from "vitest";
import { page } from "@vitest/browser/context";
import { getSubjectElement } from "./scroll";

// Prettier formatting works inside html`` template literals
const html = String.raw;

const htmlString = html`
  <style>
    .view-timeline-main {
      view-timeline-name: --timeline-main;
      --view-timeline-name: --timeline-main;
    }

    .view-timeline-child {
      view-timeline-name: --timeline-child;
      --view-timeline-name: --timeline-child;
    }
  </style>

  <div data-testid="a">
    <div data-testid="b" class="view-timeline-main">
      <div data-testid="c">
        <div data-testid="d" class="view-timeline-child">
          <div data-testid="current">Node</div>
        </div>
      </div>
    </div>
  </div>
`;

afterEach(() => {
  document.body.innerHTML = "";
});

test("should see the nearest subject", async () => {
  document.body.insertAdjacentHTML("beforeend", htmlString);

  const current = page.getByTestId("current");

  const subjectElement = getSubjectElement(
    "--timeline-child",
    current.element()
  );

  expect(subjectElement).toHaveClass("view-timeline-child");
});

test("should see the next subject", async () => {
  document.body.insertAdjacentHTML("beforeend", htmlString);

  const current = page.getByTestId("current");

  const subjectElement = getSubjectElement(
    "--timeline-main",
    current.element()
  );

  expect(subjectElement).toHaveClass("view-timeline-main");
});

test("should return undefined if nothing found", async () => {
  document.body.insertAdjacentHTML("beforeend", htmlString);

  const current = page.getByTestId("current");

  const subjectElement = getSubjectElement("--not-exists", current.element());

  expect(subjectElement).toBeUndefined();
});

const htmlCanvasString = html`
  <style>
    .view-timeline-main {
      view-timeline-name: var(--runtime-canvas-main-variable, --timeline-main);
      --view-timeline-name: var(
        --runtime-canvas-main-variable,
        --timeline-main
      );
    }

    .view-timeline-child {
      view-timeline-name: var(
        --runtime-canvas-child-variable,
        --timeline-child
      );
      --view-timeline-name: var(
        --runtime-canvas-child-variable,
        --timeline-child
      );
    }
  </style>

  <div data-testid="a">
    <div data-testid="b" class="view-timeline-main">
      <div data-testid="c">
        <div data-testid="d" class="view-timeline-child">
          <div data-testid="current">Node</div>
        </div>
      </div>
    </div>
  </div>
`;

test("should see the nearest subject on the canvas", async () => {
  document.body.insertAdjacentHTML("beforeend", htmlCanvasString);

  const current = page.getByTestId("current");

  const subjectElement = getSubjectElement(
    "--timeline-child",
    current.element()
  );

  expect(subjectElement).toHaveClass("view-timeline-child");
});

test("should see the nearest subject on the canvas", async () => {
  document.body.insertAdjacentHTML("beforeend", htmlCanvasString);

  const current = page.getByTestId("current");

  const subjectElement = getSubjectElement(
    "--timeline-main",
    current.element()
  );

  expect(subjectElement).toHaveClass("view-timeline-main");
});

const htmlStringWithProperty = html`
  <style>
    @property --view-timeline-name {
      syntax: "<custom-ident>";
      inherits: false;
      initial-value: none;
    }

    .view-timeline-main {
      view-timeline-name: --timeline-main;
      --view-timeline-name: --timeline-main;
    }

    .view-timeline-child {
      view-timeline-name: --timeline-child;
      --view-timeline-name: --timeline-child;
    }
  </style>

  <div data-testid="a">
    <div data-testid="b" class="view-timeline-main">
      <div data-testid="c">
        <div data-testid="d" class="view-timeline-child">
          <div data-testid="current">Node</div>
        </div>
      </div>
    </div>
  </div>
`;

test("@property should see the nearest subject", async () => {
  document.body.insertAdjacentHTML("beforeend", htmlStringWithProperty);

  const current = page.getByTestId("current");

  const subjectElement = getSubjectElement(
    "--timeline-child",
    current.element()
  );

  expect(subjectElement).toHaveClass("view-timeline-child");
});

test("@property should see the next subject", async () => {
  document.body.insertAdjacentHTML("beforeend", htmlStringWithProperty);

  const current = page.getByTestId("current");

  const subjectElement = getSubjectElement(
    "--timeline-main",
    current.element()
  );

  expect(subjectElement).toHaveClass("view-timeline-main");
});
