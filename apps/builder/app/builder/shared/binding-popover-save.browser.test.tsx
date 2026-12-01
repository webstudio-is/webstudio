import { composeStories } from "@storybook/react";
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import { userEvent } from "@vitest/browser/context";
import { EditorView } from "@codemirror/view";
import { expect, test, vi } from "vitest";
import { TooltipProvider } from "@webstudio-is/design-system";
import {
  encodeDataSourceVariable,
  SYSTEM_VARIABLE_ID,
} from "@webstudio-is/sdk";
import { $builderMode } from "~/shared/nano-states";
import {
  BindingPopover,
  evaluateExpressionWithinScope,
} from "./binding-popover";
import * as stories from "./binding-popover.stories";

const { Bound: BoundStory } = composeStories(stories);

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

test("saves the latest binding edit when the editor loses focus immediately", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const previousMode = $builderMode.get();
  const onChange = vi.fn();
  $builderMode.set("design");
  try {
    await act(async () => {
      root.render(
        <TooltipProvider>
          <BindingPopover
            scope={{}}
            aliases={new Map()}
            variant="bound"
            value='{"name":"before"}'
            onChange={onChange}
          />
        </TooltipProvider>
      );
    });
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('button[data-variant="bound"]')!
        .click();
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve())
      );
    });
    const editor = document.querySelector<HTMLElement>(
      '[role="dialog"] [role="textbox"]'
    );
    expect(editor).not.toBeNull();
    const view = EditorView.findFromDOM(editor!);
    expect(view).not.toBeNull();

    act(() => {
      view!.focus();
      view!.dispatch({
        changes: {
          from: 0,
          to: view!.state.doc.length,
          insert: '{"name":"after"}',
        },
      });
      view!.contentDOM.blur();
    });

    expect(onChange).toHaveBeenCalledExactlyOnceWith('{"name":"after"}');

    act(() => {
      view!.focus();
      view!.dispatch({
        changes: {
          from: 0,
          to: view!.state.doc.length,
          insert: '{"name":',
        },
      });
      view!.contentDOM.blur();
    });

    expect(onChange).toHaveBeenCalledTimes(1);

    act(() => {
      view!.focus();
      view!.dispatch({
        changes: {
          from: 0,
          to: view!.state.doc.length,
          insert: '{"name":"fixed"}',
        },
      });
      view!.contentDOM.blur();
    });

    expect(onChange).toHaveBeenLastCalledWith('{"name":"fixed"}');
    expect(onChange).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    $builderMode.set(previousMode);
    container.remove();
    vi.unstubAllGlobals();
  }
});

test("previews variables without inserting, then inserts tree paths at the cursor or over selected text", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const previousMode = $builderMode.get();
  const onChange = vi.fn();
  $builderMode.set("design");
  try {
    await act(async () => {
      root.render(
        <TooltipProvider>
          <BindingPopover
            scope={{
              first: { title: "First" },
              collection: { data: { result: { name: "Hello" } } },
            }}
            aliases={
              new Map([
                ["first", "first"],
                ["collection", "collection"],
              ])
            }
            variant="bound"
            value="first.title + suffix"
            onChange={onChange}
          />
        </TooltipProvider>
      );
    });
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('button[data-variant="bound"]')!
        .click();
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve())
      );
    });

    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    const editor = dialog!.querySelector<HTMLElement>('[role="textbox"]')!;
    const view = EditorView.findFromDOM(editor)!;

    // Dialog opens with no text selected.
    expect(view.state.selection.main.empty).toBe(true);

    // Clicking a variable on the left updates preview only, without inserting.
    const collectionVariableButton = Array.from(
      dialog!.querySelectorAll<HTMLElement>('[role="option"], button')
    ).find((element) => element.textContent === "collection");
    expect(collectionVariableButton).toBeDefined();

    await act(async () => {
      collectionVariableButton!.click();
    });

    expect(view.state.doc.toString()).toBe("first.title + suffix");
    expect(dialog!.textContent).toContain("data");

    // Select "first.title" in the editor and insert an object path from the tree.
    act(() => {
      view.focus();
      view.dispatch({
        selection: { anchor: 0, head: "first.title".length },
      });
    });

    const dataTreeButton = Array.from(
      dialog!.querySelectorAll<HTMLButtonElement>("[data-tree-button]")
    ).find((button) => button.textContent?.startsWith("data"));
    expect(dataTreeButton).toBeDefined();

    await act(async () => {
      dataTreeButton!.click();
    });

    expect(view.state.doc.toString()).toBe("collection.data + suffix");
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();

    act(() => {
      view.dispatch({
        selection: { anchor: view.state.doc.length },
      });
    });
    await act(async () => {
      dataTreeButton!.click();
    });

    expect(view.state.doc.toString()).toBe(
      "collection.data + suffix + collection.data"
    );
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();

    act(() => {
      view.contentDOM.blur();
    });

    expect(onChange).toHaveBeenCalledExactlyOnceWith(
      "collection.data + suffix + collection.data"
    );
  } finally {
    await act(async () => root.unmount());
    $builderMode.set(previousMode);
    container.remove();
    vi.unstubAllGlobals();
  }
});

test("expands nested system.search object and selects its child values", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const previousMode = $builderMode.get();
  const onChange = vi.fn();
  $builderMode.set("design");
  try {
    await act(async () => {
      root.render(
        <TooltipProvider>
          <BindingPopover
            scope={{
              system: {
                search: {
                  query: "shoes",
                  page: "2",
                  tag: ["running", "trail"],
                },
                params: { slug: "summer-sale" },
                pathname: "/products/summer-sale",
                origin: "https://example.com",
              },
              title: "Example",
            }}
            aliases={
              new Map([
                ["system", "system"],
                ["title", "title"],
              ])
            }
            variant="default"
            value=""
            onChange={onChange}
          />
        </TooltipProvider>
      );
    });
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('button[data-variant="default"]')!
        .click();
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve())
      );
    });

    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    const editor = dialog!.querySelector<HTMLElement>('[role="textbox"]')!;
    const view = EditorView.findFromDOM(editor)!;

    // Panel headers show Variables and Value explorer, without the old Preview heading.
    expect(dialog!.textContent).toContain("Variables");
    expect(dialog!.textContent).toContain("Value explorer");
    expect(dialog!.textContent).not.toContain("Preview");

    const findTreeButton = (label: string) =>
      Array.from(
        dialog!.querySelectorAll<HTMLButtonElement>("[data-tree-button]")
      ).find((button) => button.textContent?.startsWith(label));

    // Selected variable's root row is omitted; its children start at the first visible level.
    expect(findTreeButton("system")).toBeUndefined();

    // Expand nested system.search object.
    const searchTreeButton = findTreeButton("search");
    expect(searchTreeButton).toBeDefined();
    expect(searchTreeButton!.getAttribute("tabindex")).toBeNull();

    const expandSearchButton =
      searchTreeButton!.parentElement?.querySelector<HTMLButtonElement>(
        'button[aria-label="Expand"]'
      );
    expect(expandSearchButton).toBeDefined();

    // Ensure the 24px expander does not overlap the row label.
    const searchLabel = searchTreeButton!.firstElementChild;
    expect(searchLabel).not.toBeNull();
    expect(searchLabel!.getBoundingClientRect().left).toBeGreaterThanOrEqual(
      expandSearchButton!.getBoundingClientRect().right
    );

    await act(async () => {
      await userEvent.click(expandSearchButton!);
    });

    // Select child value under system.search.
    const queryTreeButton = findTreeButton("query");
    expect(queryTreeButton).toBeDefined();

    await act(async () => {
      await userEvent.click(queryTreeButton!);
    });

    expect(view.state.doc.toString()).toBe("system.search.query");

    // Expand nested array system.search.tag and select an element.
    const tagTreeButton = findTreeButton("tag");
    expect(tagTreeButton).toBeDefined();

    const expandTagButton =
      tagTreeButton!.parentElement?.querySelector<HTMLButtonElement>(
        'button[aria-label="Expand"]'
      );
    expect(expandTagButton).toBeDefined();

    await act(async () => {
      await userEvent.click(expandTagButton!);
    });

    const tagItemButton = findTreeButton("[1]");
    expect(tagItemButton).toBeDefined();

    act(() => {
      view.dispatch({
        changes: {
          from: 0,
          to: view.state.doc.length,
          insert: "",
        },
      });
    });

    await act(async () => {
      await userEvent.click(tagItemButton!);
    });

    expect(view.state.doc.toString()).toBe("system.search.tag[1]");

    act(() => {
      view.contentDOM.blur();
    });

    expect(onChange).toHaveBeenCalledExactlyOnceWith("system.search.tag[1]");
  } finally {
    await act(async () => root.unmount());
    $builderMode.set(previousMode);
    container.remove();
    vi.unstubAllGlobals();
  }
});

test("Bound story expands nested system.search object and tag array", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const previousMode = $builderMode.get();
  try {
    await act(async () => {
      root.render(
        <TooltipProvider>
          <BoundStory />
        </TooltipProvider>
      );
    });

    await vi.waitFor(() => {
      const dialog = document.querySelector('[role="dialog"]');
      expect(dialog).not.toBeNull();
      const labels = Array.from(
        dialog!.querySelectorAll<HTMLButtonElement>("[data-tree-button]")
      ).map((button) => button.textContent);
      expect(labels.some((label) => label?.startsWith("query"))).toBe(true);
      expect(labels.some((label) => label?.startsWith("[1]"))).toBe(true);
    });
  } finally {
    await act(async () => root.unmount());
    $builderMode.set(previousMode);
    container.remove();
    vi.unstubAllGlobals();
  }
});

test("selects and inserts root paths for undefined, scalar, empty object, and empty array variables", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const previousMode = $builderMode.get();
  const onChange = vi.fn();
  $builderMode.set("design");
  try {
    await act(async () => {
      root.render(
        <TooltipProvider>
          <BindingPopover
            scope={{
              unsetVar: undefined,
              title: "Example",
              count: 42,
              isActive: true,
              nullable: null,
              emptyObj: {},
              emptyArr: [],
            }}
            aliases={
              new Map([
                ["unsetVar", "unsetVar"],
                ["title", "title"],
                ["count", "count"],
                ["isActive", "isActive"],
                ["nullable", "nullable"],
                ["emptyObj", "emptyObj"],
                ["emptyArr", "emptyArr"],
              ])
            }
            variant="default"
            value=""
            onChange={onChange}
          />
        </TooltipProvider>
      );
    });
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('button[data-variant="default"]')!
        .click();
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve())
      );
    });

    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    const editor = dialog!.querySelector<HTMLElement>('[role="textbox"]')!;
    const view = EditorView.findFromDOM(editor)!;

    const expectedRootTexts = [
      { variableName: "unsetVar", expectedText: "unsetVarNo value available" },
      { variableName: "title", expectedText: '"Example"' },
      { variableName: "count", expectedText: "42" },
      { variableName: "isActive", expectedText: "true" },
      { variableName: "nullable", expectedText: "null" },
      { variableName: "emptyObj", expectedText: "emptyObjObject" },
      { variableName: "emptyArr", expectedText: "emptyArrArray (0)" },
    ];

    for (const { variableName, expectedText } of expectedRootTexts) {
      const variableButton = Array.from(
        dialog!.querySelectorAll<HTMLElement>('[role="option"], button')
      ).find((element) => element.textContent === variableName);
      expect(variableButton, `missing variable ${variableName}`).toBeDefined();

      await act(async () => {
        variableButton!.click();
      });

      const rootTreeButtons = Array.from(
        dialog!.querySelectorAll<HTMLButtonElement>("[data-tree-button]")
      );
      expect(
        rootTreeButtons.length,
        `expected single root tree row for ${variableName}`
      ).toBe(1);
      const rootTreeButton = rootTreeButtons[0];
      expect(rootTreeButton.textContent).toBe(expectedText);

      act(() => {
        view.dispatch({
          changes: {
            from: 0,
            to: view.state.doc.length,
            insert: "",
          },
        });
      });

      await act(async () => {
        await userEvent.click(rootTreeButton!);
      });

      expect(view.state.doc.toString()).toBe(variableName);
    }

    act(() => {
      view.contentDOM.blur();
    });

    expect(onChange).toHaveBeenCalledExactlyOnceWith("emptyArr");
  } finally {
    await act(async () => root.unmount());
    $builderMode.set(previousMode);
    container.remove();
    vi.unstubAllGlobals();
  }
});

test("aligns tree row highlight with divider, keeps title inside header, and selects bound leaf", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const previousMode = $builderMode.get();
  $builderMode.set("design");
  try {
    await act(async () => {
      root.render(
        <TooltipProvider>
          <BindingPopover
            scope={{
              system: {
                search: {
                  tag: ["alpha", "beta"],
                },
                params: {
                  slug: "summer-sale",
                },
              },
            }}
            aliases={new Map([["system", "system"]])}
            variant="bound"
            value="system.search.tag[1]"
            onChange={() => {}}
          />
        </TooltipProvider>
      );
    });

    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('button[data-variant="bound"]')!
        .click();
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve())
      );
    });

    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog).not.toBeNull();

    // 1. Existing bound expression leaf is expanded and selected in the tree.
    const selectedButton = dialog.querySelector<HTMLButtonElement>(
      '[data-tree-button][aria-selected="true"]'
    );
    expect(selectedButton).not.toBeNull();
    expect(selectedButton!.textContent).toContain("[1]");

    // 2. Right tree row highlight aligns flush with the SplitView end pane (divider)
    // and the expander does not overlap the row label text.
    const treeButton =
      dialog.querySelector<HTMLButtonElement>("[data-tree-button]")!;
    const rowContainer = treeButton.parentElement!;
    const splitPane =
      dialog
        .querySelector<HTMLElement>("[data-tree-button]")!
        .closest('[style*="flex"]') ??
      rowContainer.parentElement!.parentElement!.parentElement!;
    const expandButton = rowContainer.querySelector<HTMLButtonElement>(
      'button[aria-label="Collapse"], button[aria-label="Expand"]'
    )!;
    const labelElement = treeButton.firstElementChild as HTMLElement;

    const rowRect = rowContainer.getBoundingClientRect();
    const paneRect = splitPane.getBoundingClientRect();
    const expandRect = expandButton.getBoundingClientRect();
    const labelRect = labelElement.getBoundingClientRect();

    expect(Math.abs(rowRect.left - paneRect.left)).toBeLessThanOrEqual(1);
    expect(expandRect.right).toBeLessThanOrEqual(labelRect.left + 0.5);

    // 3. Binding title wrapper stays inside the dialog header.
    const titleElement = Array.from(
      dialog.querySelectorAll<HTMLElement>("[draggable]")
    ).find((element) => element.textContent === "Binding")!;
    const headerElement = titleElement.parentElement!;
    const titleRect = titleElement.getBoundingClientRect();
    const headerRect = headerElement.getBoundingClientRect();

    expect(titleRect.top).toBeGreaterThanOrEqual(headerRect.top - 0.5);
    expect(titleRect.bottom).toBeLessThanOrEqual(headerRect.bottom + 0.5);

    // 4. Changing the expression to another branch under the same variable
    // auto-expands the new branch and selects its leaf.
    const editor = dialog.querySelector<HTMLElement>('[role="textbox"]')!;
    const view = EditorView.findFromDOM(editor)!;
    act(() => {
      view.dispatch({
        changes: {
          from: 0,
          to: view.state.doc.length,
          insert: "system.params.slug",
        },
      });
    });

    const updatedSelectedButton = dialog.querySelector<HTMLButtonElement>(
      '[data-tree-button][aria-selected="true"]'
    );
    expect(updatedSelectedButton).not.toBeNull();
    expect(updatedSelectedButton!.textContent).toContain("slug");
  } finally {
    await act(async () => root.unmount());
    $builderMode.set(previousMode);
    container.remove();
    vi.unstubAllGlobals();
  }
});

test("omits root row and handles duplicate system aliases in runtime scope", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const previousMode = $builderMode.get();
  const onChange = vi.fn();
  $builderMode.set("design");
  const globalSystemId = encodeDataSourceVariable(SYSTEM_VARIABLE_ID);
  const pageSystemId = encodeDataSourceVariable("page-system");
  const titleId = encodeDataSourceVariable("title-id");
  const systemValue = {
    search: {
      query: "shoes",
      page: "2",
      tag: ["running", "trail"],
    },
    params: { slug: "summer-sale" },
    pathname: "/products/summer-sale",
    origin: "https://example.com",
  };
  try {
    await act(async () => {
      root.render(
        <TooltipProvider>
          <BindingPopover
            scope={{
              [globalSystemId]: systemValue,
              [pageSystemId]: systemValue,
              [titleId]: "Example",
            }}
            aliases={
              new Map([
                [globalSystemId, "system"],
                [pageSystemId, "system"],
                [titleId, "title"],
              ])
            }
            variant="default"
            value=""
            onChange={onChange}
          />
        </TooltipProvider>
      );
    });

    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('button[data-variant="default"]')!
        .click();
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve())
      );
    });

    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog).not.toBeNull();

    // Left pane lists "system" once even when global system and a data source share the alias.
    const systemOptions = Array.from(
      dialog.querySelectorAll<HTMLElement>('[role="option"], button')
    ).filter((element) => element.textContent === "system");
    expect(systemOptions).toHaveLength(1);

    const findTreeButton = (label: string) =>
      Array.from(
        dialog.querySelectorAll<HTMLButtonElement>("[data-tree-button]")
      ).find((button) => button.textContent?.startsWith(label));

    // Right pane omits the selected "system" root and starts with its children.
    expect(findTreeButton("system")).toBeUndefined();
    expect(findTreeButton("search")).toBeDefined();
    expect(findTreeButton("params")).toBeDefined();
    expect(findTreeButton("pathname")).toBeDefined();
    expect(findTreeButton("origin")).toBeDefined();

    // Expand nested search object and select a child value.
    const searchTreeButton = findTreeButton("search")!;
    const expandSearchButton =
      searchTreeButton.parentElement?.querySelector<HTMLButtonElement>(
        'button[aria-label="Expand"]'
      );
    expect(expandSearchButton).toBeDefined();

    await act(async () => {
      await userEvent.click(expandSearchButton!);
    });

    const queryTreeButton = findTreeButton("query");
    expect(queryTreeButton).toBeDefined();

    await act(async () => {
      await userEvent.click(queryTreeButton!);
    });

    const editor = dialog.querySelector<HTMLElement>('[role="textbox"]')!;
    const view = EditorView.findFromDOM(editor)!;
    expect(view.state.doc.toString()).toBe("system.search.query");
    expect(queryTreeButton!.getAttribute("aria-selected")).toBe("true");

    act(() => {
      view.contentDOM.blur();
    });

    expect(onChange).toHaveBeenCalledExactlyOnceWith(
      `${pageSystemId}.search.query`
    );
  } finally {
    await act(async () => root.unmount());
    $builderMode.set(previousMode);
    container.remove();
    vi.unstubAllGlobals();
  }
});

test("auto-expands pre-bound system path and saves inserted path to effective internal ID with duplicate system aliases", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const previousMode = $builderMode.get();
  const onChange = vi.fn();
  $builderMode.set("design");
  const globalSystemId = encodeDataSourceVariable(SYSTEM_VARIABLE_ID);
  const pageSystemId = encodeDataSourceVariable("page-system");
  const titleId = encodeDataSourceVariable("title-id");
  const systemValue = {
    search: {
      query: "shoes",
      page: "2",
    },
    params: { slug: "summer-sale" },
    pathname: "/products/summer-sale",
    origin: "https://example.com",
  };
  try {
    await act(async () => {
      root.render(
        <TooltipProvider>
          <BindingPopover
            scope={{
              [globalSystemId]: systemValue,
              [pageSystemId]: systemValue,
              [titleId]: "Example",
            }}
            aliases={
              new Map([
                [globalSystemId, "system"],
                [pageSystemId, "system"],
                [titleId, "title"],
              ])
            }
            variant="bound"
            value={`${globalSystemId}.search.query`}
            onChange={onChange}
          />
        </TooltipProvider>
      );
    });

    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('button[data-variant="bound"]')!
        .click();
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve())
      );
    });

    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog).not.toBeNull();

    // Pre-bound expression auto-expands "search" and selects the bound "query" leaf.
    const selectedButton = dialog.querySelector<HTMLButtonElement>(
      '[data-tree-button][aria-selected="true"]'
    );
    expect(selectedButton).not.toBeNull();
    expect(selectedButton!.textContent).toContain("query");

    // Selecting another child replaces the expression and saves using the effective internal ID.
    const editor = dialog.querySelector<HTMLElement>('[role="textbox"]')!;
    const view = EditorView.findFromDOM(editor)!;
    act(() => {
      view.dispatch({
        selection: { anchor: 0, head: view.state.doc.length },
      });
    });

    const pageTreeButton = Array.from(
      dialog.querySelectorAll<HTMLButtonElement>("[data-tree-button]")
    ).find((button) => button.textContent?.startsWith("page"));
    expect(pageTreeButton).toBeDefined();

    await act(async () => {
      await userEvent.click(pageTreeButton!);
    });

    expect(view.state.doc.toString()).toBe("system.search.page");
    expect(pageTreeButton!.getAttribute("aria-selected")).toBe("true");

    act(() => {
      view.contentDOM.blur();
    });

    expect(onChange).toHaveBeenCalledExactlyOnceWith(
      `${pageSystemId}.search.page`
    );
  } finally {
    await act(async () => root.unmount());
    $builderMode.set(previousMode);
    container.remove();
    vi.unstubAllGlobals();
  }
});

test("automatically reveals and selects a pre-bound array path beyond the first 100 items without clicking Show more", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const previousMode = $builderMode.get();
  $builderMode.set("design");
  const listValue = Array.from({ length: 150 }, (_, index) => ({
    title: `Item ${index}`,
  }));
  try {
    await act(async () => {
      root.render(
        <TooltipProvider>
          <BindingPopover
            scope={{ list: listValue }}
            aliases={new Map([["list", "list"]])}
            variant="bound"
            value="list[120].title"
            onChange={vi.fn()}
          />
        </TooltipProvider>
      );
    });

    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('button[data-variant="bound"]')!
        .click();
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve())
      );
    });

    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog).not.toBeNull();

    const item120Button = Array.from(
      dialog.querySelectorAll<HTMLButtonElement>("[data-tree-button]")
    ).find((button) => button.textContent?.startsWith("[120]"));
    expect(item120Button).toBeDefined();

    const selectedButton = dialog.querySelector<HTMLButtonElement>(
      '[data-tree-button][aria-selected="true"]'
    );
    expect(selectedButton).not.toBeNull();
    expect(selectedButton!.textContent).toContain("title");
    expect(selectedButton!.textContent).toContain('"Item 120"');
  } finally {
    await act(async () => root.unmount());
    $builderMode.set(previousMode);
    container.remove();
    vi.unstubAllGlobals();
  }
});

test("clicking a variable row moves DOM focus to the row, updates preview only, and preserves editor selection without saving", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const previousMode = $builderMode.get();
  const onChange = vi.fn();
  $builderMode.set("design");
  try {
    await act(async () => {
      root.render(
        <TooltipProvider>
          <BindingPopover
            scope={{
              first: { title: "First" },
              collection: { data: { result: { name: "Hello" } } },
            }}
            aliases={
              new Map([
                ["first", "first"],
                ["collection", "collection"],
              ])
            }
            variant="bound"
            value="first.title + suffix"
            onChange={onChange}
          />
        </TooltipProvider>
      );
    });
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('button[data-variant="bound"]')!
        .click();
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve())
      );
    });

    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog).not.toBeNull();
    const editor = dialog.querySelector<HTMLElement>('[role="textbox"]')!;
    const view = EditorView.findFromDOM(editor)!;

    // Make an unsaved temporarily-invalid edit and select "first.title" in the editor.
    act(() => {
      view.focus();
      view.dispatch({
        changes: {
          from: view.state.doc.length,
          to: view.state.doc.length,
          insert: " + ",
        },
        selection: { anchor: 0, head: "first.title".length },
      });
    });

    const collectionVariableButton = Array.from(
      dialog.querySelectorAll<HTMLButtonElement>("button[data-list-item]")
    ).find((element) => element.textContent === "collection");
    expect(collectionVariableButton).toBeDefined();

    await act(async () => {
      await userEvent.click(collectionVariableButton!);
    });

    // Clicking the variable row moves DOM keyboard focus to that row,
    // updates the data preview, leaves expression text and selection unchanged,
    // and does not trigger validation error flicker or an accidental save.
    expect(document.activeElement).toBe(collectionVariableButton);
    expect(collectionVariableButton!.getAttribute("data-active")).toBe("true");
    expect(dialog.textContent).toContain("data");
    expect(view.state.doc.toString()).toBe("first.title + suffix + ");
    expect(view.state.selection.main.from).toBe(0);
    expect(view.state.selection.main.to).toBe("first.title".length);
    expect(dialog.querySelector('[data-invalid="true"]')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();

    // Keyboard arrow navigation from the focused row works.
    await act(async () => {
      await userEvent.keyboard("{ArrowUp}");
    });
    const firstVariableButton = Array.from(
      dialog.querySelectorAll<HTMLButtonElement>("button[data-list-item]")
    ).find((element) => element.textContent === "first");
    expect(firstVariableButton).toBeDefined();
    expect(document.activeElement).toBe(firstVariableButton);

    // Fix the trailing operator, then click back on collection and insert a tree path
    // using the preserved selection.
    act(() => {
      view.dispatch({
        changes: {
          from: view.state.doc.length,
          to: view.state.doc.length,
          insert: "extra",
        },
      });
    });
    expect(dialog.querySelector('[data-invalid="true"]')).toBeNull();

    await act(async () => {
      await userEvent.click(collectionVariableButton!);
    });
    expect(onChange).not.toHaveBeenCalled();

    const dataTreeButton = Array.from(
      dialog.querySelectorAll<HTMLButtonElement>("[data-tree-button]")
    ).find((button) => button.textContent?.startsWith("data"));
    expect(dataTreeButton).toBeDefined();

    await act(async () => {
      await userEvent.click(dataTreeButton!);
    });

    expect(view.state.doc.toString()).toBe("collection.data + suffix + extra");
    expect(onChange).not.toHaveBeenCalled();

    // Click a variable row again so focus is in the variable list, then close via the Close button.
    await act(async () => {
      await userEvent.click(collectionVariableButton!);
    });
    expect(document.activeElement).toBe(collectionVariableButton);
    expect(onChange).not.toHaveBeenCalled();

    const closeButton = dialog.querySelector<HTMLButtonElement>(
      'button[aria-label="Close"]'
    );
    expect(closeButton).not.toBeNull();
    await act(async () => {
      await userEvent.click(closeButton!);
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve())
      );
    });

    expect(onChange).toHaveBeenCalledExactlyOnceWith(
      "collection.data + suffix + extra"
    );
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    $builderMode.set(previousMode);
    container.remove();
    vi.unstubAllGlobals();
  }
});

test("preserves two distinct variable references when inserting a root variable immediately after another", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const previousMode = $builderMode.get();
  const onChange = vi.fn();
  const sanityVarId = encodeDataSourceVariable("sanity-url");
  const companyVarId = encodeDataSourceVariable("company-name");
  const scope = {
    [sanityVarId]: "sanity_url",
    [companyVarId]: "company name",
  };
  const aliases = new Map([
    [sanityVarId, "sanity_url"],
    [companyVarId, "company name"],
  ]);
  $builderMode.set("design");
  try {
    await act(async () => {
      root.render(
        <TooltipProvider>
          <BindingPopover
            scope={scope}
            aliases={aliases}
            variant="default"
            value=""
            onChange={onChange}
          />
        </TooltipProvider>
      );
    });
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('button[data-variant="default"]')!
        .click();
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve())
      );
    });

    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog).not.toBeNull();
    const editor = dialog.querySelector<HTMLElement>('[role="textbox"]')!;
    const view = EditorView.findFromDOM(editor)!;

    // Insert the first variable `sanity_url`.
    const sanityVariableButton = Array.from(
      dialog.querySelectorAll<HTMLButtonElement>("button[data-list-item]")
    ).find((element) => element.textContent === "sanity_url");
    expect(sanityVariableButton).toBeDefined();
    await act(async () => {
      await userEvent.click(sanityVariableButton!);
    });
    const sanityRootButton =
      dialog.querySelector<HTMLButtonElement>("[data-tree-button]");
    expect(sanityRootButton).not.toBeNull();
    await act(async () => {
      await userEvent.click(sanityRootButton!);
    });
    expect(view.state.doc.toString()).toBe("sanity_url");

    // Put the caret immediately after `sanity_url`.
    act(() => {
      view.focus();
      view.dispatch({
        selection: { anchor: view.state.doc.length },
      });
    });

    // Select `company name` and choose its root row.
    const companyVariableButton = Array.from(
      dialog.querySelectorAll<HTMLButtonElement>("button[data-list-item]")
    ).find((element) => element.textContent === "company name");
    expect(companyVariableButton).toBeDefined();
    await act(async () => {
      await userEvent.click(companyVariableButton!);
    });
    const companyRootButton =
      dialog.querySelector<HTMLButtonElement>("[data-tree-button]");
    expect(companyRootButton).not.toBeNull();
    await act(async () => {
      await userEvent.click(companyRootButton!);
    });

    expect(view.state.doc.toString()).toBe("sanity_url + company$32$name");

    act(() => {
      view.contentDOM.blur();
    });

    expect(onChange).toHaveBeenCalledExactlyOnceWith(
      `${sanityVarId} + ${companyVarId}`
    );
    const savedExpression = onChange.mock.calls[0][0] as string;
    await expect(
      evaluateExpressionWithinScope(savedExpression, scope)
    ).resolves.toBe("sanity_urlcompany name");
  } finally {
    await act(async () => root.unmount());
    $builderMode.set(previousMode);
    container.remove();
    vi.unstubAllGlobals();
  }
});
