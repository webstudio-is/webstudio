/// <reference types="@vitest/browser/matchers" />

import { afterEach, expect, test } from "vitest";
import { extractCssProperties } from "./extract-css-properties";

afterEach(() => {
  document.head.innerHTML = "";
});

test("should extract custom properties from a <style> element", () => {
  const styleElement = document.createElement("style");
  styleElement.textContent = `
    :root {
      --start: 20%;
      --end: 95%;
      --easing: linear;
      --37signals: 300px;
      --привет: 100em
    }
    [data-ws-id="example"] {
      --custom: 100px;
    }
  `;
  document.head.appendChild(styleElement);

  const result = extractCssProperties(styleElement);

  expect(result).toMatchInlineSnapshot(`
    Set {
      ":root:::--start:::20%",
      ":root:::--end:::95%",
      ":root:::--easing:::linear",
      ":root:::--37signals:::300px",
      ":root:::--привет:::100em",
      "[data-ws-id="example"]:::--custom:::100px",
    }
  `);
});

test("should handle empty <style> elements gracefully", () => {
  const styleElement = document.createElement("style");
  document.head.appendChild(styleElement);

  const result = extractCssProperties(styleElement);

  expect(result.size).toBe(0);
});

test("should produce the same result for minified and unminified CSS", () => {
  const unminifiedStyle = document.createElement("style");
  unminifiedStyle.textContent = String.raw`
    @media all {
      :root {
        --start: var(--\37 _Xij50lcQqvDMHYtMToT----start,20%);
        --end: var(--\37 _Xij50lcQqvDMHYtMToT----end,95%);
        --easing: var(--\37 _Xij50lcQqvDMHYtMToT----easing,linear);
        --37signals: var(--\37 _Xij50lcQqvDMHYtMToT----37signals,300px);
      }
      [data-ws-id="ShbPV7dRmdL2giY1XE2lF"] {
        height: var(--\38 _W2zZrqVpywGqnEx3cSE--height,100lvh);
        width: var(--\38 _W2zZrqVpywGqnEx3cSE--width,var(--37signals));
        --привет: var(--\38 _W2zZrqVpywGqnEx3cSE----привет,100px);
        ---привет: var(--\38 _W2zZrqVpywGqnEx3cSE-----привет,200px);
      }
    }
  `;
  document.head.appendChild(unminifiedStyle);

  const minifiedStyle = document.createElement("style");
  minifiedStyle.textContent = String.raw`@media all{:root{--start:var(--\37 _Xij50lcQqvDMHYtMToT----start,20%);--end:var(--\37 _Xij50lcQqvDMHYtMToT----end,95%);--easing:var(--\37 _Xij50lcQqvDMHYtMToT----easing,linear);--37signals:var(--\37 _Xij50lcQqvDMHYtMToT----37signals,300px)}[data-ws-id="ShbPV7dRmdL2giY1XE2lF"]{height:var(--\38 _W2zZrqVpywGqnEx3cSE--height,100lvh);width:var(--\38 _W2zZrqVpywGqnEx3cSE--width,var(--37signals));--привет:var(--\38 _W2zZrqVpywGqnEx3cSE----привет,100px);---привет:var(--\38 _W2zZrqVpywGqnEx3cSE-----привет,200px)}}`;
  document.head.appendChild(minifiedStyle);

  const unminifiedResult = extractCssProperties(unminifiedStyle);
  const minifiedResult = extractCssProperties(minifiedStyle);

  expect(unminifiedResult).toEqual(minifiedResult);

  document.head.removeChild(unminifiedStyle);
  document.head.removeChild(minifiedStyle);

  expect(unminifiedResult.size).toBe(6);
});

test("should handle nested media rules correctly", () => {
  const styleElement = document.createElement("style");
  styleElement.textContent = `
    @media screen and (min-width: 600px) {
      :root {
        --primary-color: blue;
      }
      @media (max-width: 1200px) {
        [data-ws-id="nested"] {
          --secondary-color: green;
        }
      }
    }
  `;
  document.head.appendChild(styleElement);

  const result = extractCssProperties(styleElement);

  expect(result).toMatchInlineSnapshot(`
    Set {
      "screen and (min-width: 600px)::::root:::--primary-color:::blue",
      "screen and (min-width: 600px):::(max-width: 1200px):::[data-ws-id="nested"]:::--secondary-color:::green",
    }
  `);
});

test("should handle modern CSS nesting correctly", () => {
  const styleElement = document.createElement("style");
  styleElement.textContent = `
    :root {
      --primary-color: blue;
      & [data-ws-id="nested"] {
        --secondary-color: green;
        &.active {
          --tertiary-color: red;
        }
      }
    }
  `;
  document.head.appendChild(styleElement);

  const result = extractCssProperties(styleElement);

  expect(result).toMatchInlineSnapshot(`
    Set {
      ":root:::--primary-color:::blue",
      ":root:::& [data-ws-id="nested"]:::--secondary-color:::green",
      ":root:::& [data-ws-id="nested"]:::&.active:::--tertiary-color:::red",
    }
  `);
});

test("should handle conteiner rules correctly", () => {
  const styleElement = document.createElement("style");
  styleElement.textContent = `
  @container test (width < 650px) {
    .hello {
      --primary-color: blue;
      & [data-ws-id="nested"] {
        --secondary-color: green;
        &.active {
          --tertiary-color: red;
        }
      }
    }
  }
  `;
  document.head.appendChild(styleElement);

  const result = extractCssProperties(styleElement);

  expect(result).toMatchInlineSnapshot(`
    Set {
      "test (width < 650px):::.hello:::--primary-color:::blue",
      "test (width < 650px):::.hello:::& [data-ws-id="nested"]:::--secondary-color:::green",
      "test (width < 650px):::.hello:::& [data-ws-id="nested"]:::&.active:::--tertiary-color:::red",
    }
  `);
});
