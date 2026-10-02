/// <reference types="@vitest/browser/matchers" />

import { afterEach, expect, test } from "vitest";
import { wrapTextNodesWithSpans } from "./text-animation-progress";
import { __testing__ } from "../animate-text";

const { split } = __testing__;

// Prettier formatting works inside html`` template literals
const html = String.raw;

afterEach(() => {
  document.body.innerHTML = "";
});

test("should wrap text nodes with spans", () => {
  // Create a container with a text node using html template
  const htmlString = html`<div data-testid="container">Hello</div>`;
  document.body.insertAdjacentHTML("beforeend", htmlString);

  const container = document.querySelector('[data-testid="container"]');
  // Fail test if container is null (TypeScript check)
  if (container === null) {
    throw new Error("Container element not found in the DOM");
  }

  // Wrap text nodes.
  const [spanNodes, dispose] = wrapTextNodesWithSpans(container, split.char);

  // Verify each character is wrapped in a span with the 'data-ws-text-animate' attribute.
  expect(spanNodes.length).toBe("Hello".length);
  for (let i = 0; i < spanNodes.length; i++) {
    const span = spanNodes[i];
    expect(span.getAttribute("data-ws-text-animate")).toBeDefined();
    expect(span.textContent).toBe("Hello"[i]);
  }

  // Dispose and verify the original text node is restored.
  dispose();
  // The container should now contain a text node with "Hello".
  const restoredTextNodes = Array.from(container.childNodes).filter(
    (node) => node.nodeType === Node.TEXT_NODE
  );
  expect(restoredTextNodes.length).toBeGreaterThan(0);
  expect(container.textContent).toBe("Hello");
});

test("keeps the original text node for React updates and removal", () => {
  const container = document.createElement("div");
  const textNode = document.createTextNode("Hello");
  container.append(textNode);
  document.body.append(container);

  const [, dispose] = wrapTextNodesWithSpans(container, split.char);

  expect(textNode.parentNode).toBe(container);
  expect(textNode.nodeValue).toBe("");
  expect(() => container.removeChild(textNode)).not.toThrow();
  expect(() => dispose()).not.toThrow();
  expect(container.textContent).toBe("");
});

test("should ignore empty text nodes", () => {
  // Create a container with an empty text node using html template
  const htmlString = html`<div data-testid="container"><span> d </span></div>`;
  document.body.insertAdjacentHTML("beforeend", htmlString);

  const container = document.querySelector('[data-testid="container"]');
  // Fail test if container is null (TypeScript check)
  if (container === null) {
    throw new Error("Container element not found in the DOM");
  }

  // Call the function; expect no spans to be created.
  const [spanNodes, dispose] = wrapTextNodesWithSpans(container, split.char);
  expect(spanNodes.length).toBe(3);
  expect(container.innerHTML).toEqual(
    '<span><span data-ws-text-animate="0"> </span><span data-ws-text-animate="1">d</span><span data-ws-text-animate="2"> </span></span>'
  );

  dispose();
  // The container's innerHTML remains unchanged.
  expect(container.innerHTML).toContain("<span> d </span>");
});

test("should wrap multiple text nodes with spans", () => {
  // Create a container with multiple text nodes using html template
  const htmlString = html`
    <div data-testid="container">Hello<span>World</span>Testing</div>
  `;
  document.body.insertAdjacentHTML("beforeend", htmlString);

  const container = document.querySelector('[data-testid="container"]');
  // Fail test if container is null (TypeScript check)
  if (container === null) {
    throw new Error("Container element not found in the DOM");
  }

  // Wrap text nodes.
  const [spanNodes, dispose] = wrapTextNodesWithSpans(container, split.char);

  expect(spanNodes.length).toBe(
    "Hello".length + "World".length + "Testing".length
  );

  // Verify the text content is preserved
  expect(container.textContent?.trim()).toBe("HelloWorldTesting");

  // Check that the original spans are still there
  const worldSpan = Array.from(container.childNodes).find(
    (node) =>
      node.nodeType === Node.ELEMENT_NODE && node.textContent === "World"
  );
  expect(worldSpan).toBeDefined();

  // Dispose and verify the original text nodes are restored.
  dispose();

  // Check that we have exactly 3 child nodes again (text, span, text)
  expect(container.childNodes.length).toBe(3);

  // The container's text content should remain unchanged
  expect(container.textContent?.trim()).toBe("HelloWorldTesting");
});

test("should restore adjacent text nodes in their original order", () => {
  const container = document.createElement("div");
  const firstTextNode = document.createTextNode("Hello");
  const secondTextNode = document.createTextNode(" world");
  container.append(firstTextNode, secondTextNode);
  document.body.append(container);

  const [, dispose] = wrapTextNodesWithSpans(container, split.char);

  expect(() => dispose()).not.toThrow();
  expect(container.childNodes).toHaveLength(2);
  expect(container.childNodes[0]).toBe(firstTextNode);
  expect(container.childNodes[1]).toBe(secondTextNode);
  expect(container.textContent).toBe("Hello world");
});

test("should preserve content that replaced animated text before cleanup", () => {
  const container = document.createElement("div");
  container.append("Hello", document.createElement("span"));
  document.body.append(container);

  const [, dispose] = wrapTextNodesWithSpans(container, split.char);
  container.innerHTML = "Updated";

  expect(() => dispose()).not.toThrow();
  expect(container.textContent).toBe("Updated");
});

test("should split with spaces, preserving spaces, do not wrap spaces with data-ws-text-animate", () => {
  // Create a container with an empty text node using html template
  const htmlString = html`<div data-testid="container">
    <span>hello best world</span>
  </div>`;
  document.body.insertAdjacentHTML("beforeend", htmlString);

  const container = document.querySelector('[data-testid="container"]');
  // Fail test if container is null (TypeScript check)
  if (container === null) {
    throw new Error("Container element not found in the DOM");
  }

  // Call the function; expect no spans to be created.
  const [spanNodes, dispose] = wrapTextNodesWithSpans(container, split.space);

  expect(container.innerHTML).toContain(
    '<span><span data-ws-text-animate="0">hello</span><span data-ws-text-non-animate=""> </span><span data-ws-text-animate="1">best</span><span data-ws-text-non-animate=""> </span><span data-ws-text-animate="2">world</span></span>'
  );

  expect(spanNodes.length).toBe(3);

  dispose();
  // The container's innerHTML remains unchanged.
  expect(container.innerHTML).toContain("<span>hello best world</span>");
});

test("should split with #, do not preserving #", () => {
  // Create a container with an empty text node using html template
  const htmlString = html`<div data-testid="container">
    <span>hello#best#world</span>
  </div>`;
  document.body.insertAdjacentHTML("beforeend", htmlString);

  const container = document.querySelector('[data-testid="container"]');
  // Fail test if container is null (TypeScript check)
  if (container === null) {
    throw new Error("Container element not found in the DOM");
  }

  // Call the function; expect no spans to be created.
  const [spanNodes, dispose] = wrapTextNodesWithSpans(
    container,
    split['symbol "#"']
  );

  expect(container.innerHTML).toContain(
    '<span><span data-ws-text-animate="0">hello</span><span data-ws-text-animate="1">best</span><span data-ws-text-animate="2">world</span></span>'
  );

  expect(spanNodes.length).toBe(3);

  dispose();
  // The container's innerHTML remains unchanged.
  expect(container.innerHTML).toContain("<span>hello#best#world</span>");
});
