import { composeStories } from "@storybook/react";
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import { userEvent } from "@vitest/browser/context";
import { EditorView } from "@codemirror/view";
import { language } from "@codemirror/language";
import { expect, test, vi } from "vitest";
import { TooltipProvider } from "@webstudio-is/design-system";
import {
  encodeDataSourceVariable,
  SYSTEM_VARIABLE_ID,
} from "@webstudio-is/sdk";
import { $dataSources } from "~/shared/sync/data-stores";
import { $builderMode } from "~/shared/nano-states";
import { BindingPopover } from "./binding-popover";
import { ExpressionEditor } from "../expression-editor";
import { computeExpressionWithinScope } from "@webstudio-is/project-build/runtime";
import * as stories from "./binding-popover.stories";

const { Bound: BoundStory, ExpressionSyntaxError: ExpressionSyntaxErrorStory } =
  composeStories(stories);

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const getVariablesPane = (dialog: HTMLElement) =>
  dialog.querySelector<HTMLElement>('[data-panel="variables"]')!;

const getExplorerPane = (dialog: HTMLElement) =>
  dialog.querySelector<HTMLElement>('[data-panel="explorer"]')!;

const getExpressionEditor = (dialog: HTMLElement) =>
  dialog.querySelector<HTMLElement>(
    '[data-panel="expression"] [role="textbox"]'
  )!;

const getResultPane = (dialog: HTMLElement) =>
  dialog.querySelector<HTMLElement>('[data-panel="result"]')!;

const clickTreeInsertButton = async (treeButton: HTMLButtonElement) => {
  await act(async () => {
    await userEvent.hover(treeButton);
  });
  const insertButton =
    treeButton.parentElement!.querySelector<HTMLButtonElement>(
      '[data-tree-action] button[aria-label="Insert"]'
    );
  expect(insertButton).not.toBeNull();
  await act(async () => {
    await userEvent.click(insertButton!);
  });
};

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

    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog).not.toBeNull();
    const editor = getExpressionEditor(dialog!);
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

    // Expand `collection` in the left tree and insert `collection.data` via its Insert action.
    const expandCollection =
      collectionVariableButton!.parentElement!.querySelector<HTMLButtonElement>(
        'button[aria-label="Expand"]'
      )!;
    await act(async () => {
      await userEvent.click(expandCollection);
    });
    const dataTreeButton = Array.from(
      getVariablesPane(dialog!).querySelectorAll<HTMLButtonElement>(
        "[data-tree-button]"
      )
    ).find((button) => button.textContent === "data");
    expect(dataTreeButton).toBeDefined();

    await clickTreeInsertButton(dataTreeButton!);

    expect(view.state.doc.toString()).toBe("collection.data + suffix");
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();

    // Clicking the nested left tree row previews `collection.data` as JSON without inserting.
    await act(async () => {
      await userEvent.click(dataTreeButton!);
    });
    expect(view.state.doc.toString()).toBe("collection.data + suffix");
    expect(getExplorerPane(dialog!).textContent).toContain("result");

    act(() => {
      view.dispatch({
        selection: { anchor: view.state.doc.length },
      });
    });
    expect(
      getExplorerPane(dialog!).querySelector('button[aria-label="Insert"]')
    ).toBeNull();
    await clickTreeInsertButton(dataTreeButton!);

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

    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog).not.toBeNull();
    const editor = getExpressionEditor(dialog!);
    const view = EditorView.findFromDOM(editor)!;

    // Left panel has no Variables, Value explorer, or Preview heading.
    expect(dialog!.textContent).not.toContain("Variables");
    expect(dialog!.textContent).not.toContain("Value explorer");
    expect(dialog!.textContent).not.toContain("Preview");

    const findTreeButton = (label: string) =>
      Array.from(
        getVariablesPane(dialog!).querySelectorAll<HTMLButtonElement>(
          "[data-tree-button]"
        )
      ).find((button) => button.textContent === label);

    // Expand `system`, then nested `system.search` object in the left tree.
    const systemTreeButton = findTreeButton("system")!;
    await act(async () => {
      await userEvent.click(
        systemTreeButton.parentElement!.querySelector<HTMLButtonElement>(
          'button[aria-label="Expand"]'
        )!
      );
    });

    const searchTreeButton = findTreeButton("search");
    expect(searchTreeButton).toBeDefined();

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

    // Select child value under system.search via its Insert button.
    const queryTreeButton = findTreeButton("query");
    expect(queryTreeButton).toBeDefined();

    await clickTreeInsertButton(queryTreeButton!);

    expect(view.state.doc.toString()).toBe("system.search.query");

    // Expand nested array system.search.tag and insert an element.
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

    await clickTreeInsertButton(tagItemButton!);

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
      const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
      expect(dialog).not.toBeNull();
      const leftLabels = Array.from(
        getVariablesPane(dialog!).querySelectorAll<HTMLButtonElement>(
          "[data-tree-button]"
        )
      ).map((button) => button.textContent);
      expect(leftLabels).toContain("system");
      expect(leftLabels).toContain("search");
      expect(
        getVariablesPane(dialog!).querySelector<HTMLButtonElement>(
          '[data-tree-button][aria-selected="true"]'
        )?.textContent
      ).toBe("search");

      const explorerPane = getExplorerPane(dialog!);
      expect(explorerPane.querySelectorAll("[data-tree-button]").length).toBe(
        0
      );
      expect(explorerPane.textContent).toContain("shoes");
      expect(explorerPane.textContent).toContain("running");
      expect(explorerPane.textContent).toContain("trail");
      expect(leftLabels).toContain("[1]");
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

    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog).not.toBeNull();
    const editor = getExpressionEditor(dialog!);
    const view = EditorView.findFromDOM(editor)!;

    const expectedRootCases = [
      {
        variableName: "unsetVar",
        expectedPreview: "No value available",
      },
      { variableName: "title", expectedPreview: "Example" },
      { variableName: "count", expectedPreview: "42" },
      { variableName: "isActive", expectedPreview: "true" },
      { variableName: "nullable", expectedPreview: "null" },
      { variableName: "emptyObj", expectedPreview: "{}" },
      { variableName: "emptyArr", expectedPreview: "[]" },
    ];

    const variablesPane = getVariablesPane(dialog!);
    const explorerPane = getExplorerPane(dialog!);

    for (const { variableName, expectedPreview } of expectedRootCases) {
      const variableButton = Array.from(
        variablesPane.querySelectorAll<HTMLButtonElement>("[data-tree-button]")
      ).find((element) => element.textContent === variableName);
      expect(variableButton, `missing variable ${variableName}`).toBeDefined();

      // Clicking the variable row selects it for preview without inserting.
      await act(async () => {
        await userEvent.click(variableButton!);
      });
      expect(view.state.doc.toString()).not.toBe(variableName);

      // Right explorer renders full-area primitive/empty state without repeating the root row.
      expect(explorerPane.querySelectorAll("[data-tree-button]").length).toBe(
        0
      );
      expect(explorerPane.textContent).toContain(expectedPreview);

      act(() => {
        view.dispatch({
          changes: {
            from: 0,
            to: view.state.doc.length,
            insert: "",
          },
        });
      });

      await clickTreeInsertButton(variableButton!);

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

    const explorerPane = getExplorerPane(dialog);
    // 1. Existing bound expression leaf is expanded and selected in the left tree,
    // and its primitive value is shown in the right full-area preview.
    const selectedLeftButton = getVariablesPane(
      dialog
    ).querySelector<HTMLButtonElement>(
      '[data-tree-button][aria-selected="true"]'
    );
    expect(selectedLeftButton).not.toBeNull();
    expect(selectedLeftButton!.textContent).toBe("[1]");
    expect(explorerPane.textContent).toContain('"beta"');

    // 2. Left tree row highlight aligns flush with the SplitView start pane
    // and the expander does not overlap the row label text.
    const treeButton =
      getVariablesPane(dialog).querySelector<HTMLButtonElement>(
        "[data-tree-button]"
      )!;
    const rowContainer = treeButton.parentElement!;
    const splitPane = getVariablesPane(dialog).parentElement!;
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
    // auto-expands the new branch in the left tree and selects its leaf.
    const editor = getExpressionEditor(dialog);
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

    const updatedSelectedButton = getVariablesPane(
      dialog
    ).querySelector<HTMLButtonElement>(
      '[data-tree-button][aria-selected="true"]'
    );
    expect(updatedSelectedButton).not.toBeNull();
    expect(updatedSelectedButton!.textContent).toBe("slug");
    expect(explorerPane.textContent).toContain('"summer-sale"');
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
  const previousSources = $dataSources.get();
  $dataSources.set(
    new Map([
      [
        "page-system",
        {
          id: "page-system",
          type: "parameter",
          name: "system",
          description: "Page URL details",
        },
      ],
    ])
  );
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

    const description = () =>
      getExplorerPane(dialog).querySelector<SVGElement>(
        '[aria-label="Description"]'
      );
    expect(description()).not.toBeNull();
    await act(async () => description()!.focus());
    await vi.waitFor(() => {
      expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(
        "Page URL details"
      );
    });

    // Left pane lists "system" once even when global system and a data source share the alias.
    const systemOptions = Array.from(
      dialog.querySelectorAll<HTMLElement>('[role="option"], button')
    ).filter((element) => element.textContent === "system");
    expect(systemOptions).toHaveLength(1);

    const findTreeButton = (label: string) =>
      Array.from(
        getVariablesPane(dialog).querySelectorAll<HTMLButtonElement>(
          "[data-tree-button]"
        )
      ).find((button) => button.textContent === label);

    // Expand "system" and nested "search" in the left tree and insert a child value.
    const systemTreeButton = findTreeButton("system")!;
    await act(async () => {
      await userEvent.click(
        systemTreeButton.parentElement!.querySelector<HTMLButtonElement>(
          'button[aria-label="Expand"]'
        )!
      );
    });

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

    await act(async () => userEvent.click(findTreeButton("title")!));
    expect(description()).toBeNull();
    await clickTreeInsertButton(queryTreeButton!);

    const editor = getExpressionEditor(dialog);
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
    $dataSources.set(previousSources);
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

    // Pre-bound expression auto-expands "search" in the left tree and selects "query".
    const selectedButton = getVariablesPane(
      dialog
    ).querySelector<HTMLButtonElement>(
      '[data-tree-button][aria-selected="true"]'
    );
    expect(selectedButton).not.toBeNull();
    expect(selectedButton!.textContent).toBe("query");

    // Inserting "page" from the left tree replaces the expression and saves using the effective internal ID.
    const editor = getExpressionEditor(dialog);
    const view = EditorView.findFromDOM(editor)!;
    act(() => {
      view.dispatch({
        selection: { anchor: 0, head: view.state.doc.length },
      });
    });

    const pageTreeButton = Array.from(
      getVariablesPane(dialog).querySelectorAll<HTMLButtonElement>(
        "[data-tree-button]"
      )
    ).find((button) => button.textContent === "page");
    expect(pageTreeButton).toBeDefined();

    await clickTreeInsertButton(pageTreeButton!);

    expect(view.state.doc.toString()).toBe("system.search.page");
    expect(
      getVariablesPane(dialog).querySelector<HTMLButtonElement>(
        '[data-tree-button][aria-selected="true"]'
      )?.textContent
    ).toBe("page");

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
      getVariablesPane(dialog).querySelectorAll<HTMLButtonElement>(
        "[data-tree-button]"
      )
    ).find((button) => button.textContent === "[120]");
    expect(item120Button).toBeDefined();

    const selectedButton = getVariablesPane(
      dialog
    ).querySelector<HTMLButtonElement>(
      '[data-tree-button][aria-selected="true"]'
    );
    expect(selectedButton).not.toBeNull();
    expect(selectedButton!.textContent).toBe("title");
    expect(getExplorerPane(dialog).textContent).toContain("Item 120");
  } finally {
    await act(async () => root.unmount());
    $builderMode.set(previousMode);
    container.remove();
    vi.unstubAllGlobals();
  }
});

test("reveals a bounded window around a pre-bound sparse array at a very high index and allows navigating to preceding pages", async () => {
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
  const sparseList: unknown[] = [];
  sparseList[99999] = { title: "Deep item" };
  try {
    await act(async () => {
      root.render(
        <TooltipProvider>
          <BindingPopover
            scope={{ list: sparseList }}
            aliases={new Map([["list", "list"]])}
            variant="bound"
            value="list[99999].title"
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
    const editor = getExpressionEditor(dialog);
    const view = EditorView.findFromDOM(editor)!;

    const variablesPane = getVariablesPane(dialog);
    const explorerPane = getExplorerPane(dialog);

    // Only a bounded window ([99900]..[99999] + nested title) is rendered in the left tree.
    const initialTreeButtons =
      variablesPane.querySelectorAll<HTMLButtonElement>("[data-tree-button]");
    expect(initialTreeButtons.length).toBe(102);
    expect(initialTreeButtons[0].textContent).toBe("list");
    expect(initialTreeButtons[1].textContent).toBe("[99900]");

    const selectedButton = variablesPane.querySelector<HTMLButtonElement>(
      '[data-tree-button][aria-selected="true"]'
    );
    expect(selectedButton).not.toBeNull();
    expect(selectedButton!.textContent).toBe("title");
    expect(explorerPane.textContent).toContain("Deep item");

    // Preceding page control uses "Show more" and reveals earlier items while keeping the selected path visible and insertable.
    const showMoreButton = Array.from(
      variablesPane.querySelectorAll<HTMLButtonElement>("button")
    ).find((button) => button.textContent === "Show more");
    expect(showMoreButton).toBeDefined();
    await act(async () => {
      await userEvent.click(showMoreButton!);
    });

    const updatedTreeButtons =
      variablesPane.querySelectorAll<HTMLButtonElement>("[data-tree-button]");
    expect(updatedTreeButtons.length).toBe(202);
    expect(updatedTreeButtons[1].textContent).toBe("[99800]");

    act(() => {
      view.dispatch({
        selection: { anchor: 0, head: view.state.doc.length },
      });
    });
    const updatedSelectedButton =
      variablesPane.querySelector<HTMLButtonElement>(
        '[data-tree-button][aria-selected="true"]'
      )!;
    await clickTreeInsertButton(updatedSelectedButton);
    expect(view.state.doc.toString()).toBe("list[99999].title");
  } finally {
    await act(async () => root.unmount());
    $builderMode.set(previousMode);
    container.remove();
    vi.unstubAllGlobals();
  }
});

test("recenters pagination window when editing expression from high-index to low-index and across pages within the same variable", async () => {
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
  const sparseList: unknown[] = [];
  sparseList[2] = { title: "Low item" };
  sparseList[150] = { title: "Mid item" };
  sparseList[99999] = { title: "Deep item" };
  try {
    await act(async () => {
      root.render(
        <TooltipProvider>
          <BindingPopover
            scope={{ list: sparseList }}
            aliases={new Map([["list", "list"]])}
            variant="bound"
            value="list[99999].title"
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
    const editor = getExpressionEditor(dialog);
    const view = EditorView.findFromDOM(editor)!;

    const variablesPane = getVariablesPane(dialog);
    const explorerPane = getExplorerPane(dialog);

    // Starts in high-index window [99900..99999].
    expect(
      variablesPane.querySelector<HTMLButtonElement>(
        '[data-tree-button][aria-selected="true"]'
      )?.textContent
    ).toBe("title");
    expect(explorerPane.textContent).toContain("Deep item");

    // Editing to a low-index path recenters to [0..99] so list[2].title is visible and selected.
    act(() => {
      view.dispatch({
        changes: {
          from: 0,
          to: view.state.doc.length,
          insert: "list[2].title",
        },
      });
    });
    const lowSelected = variablesPane.querySelector<HTMLButtonElement>(
      '[data-tree-button][aria-selected="true"]'
    );
    expect(lowSelected).not.toBeNull();
    expect(lowSelected!.textContent).toBe("title");
    expect(explorerPane.textContent).toContain("Low item");

    // Expanding the lower page via "Show more" keeps list[2].title visible when still in range.
    const showMoreButton = Array.from(
      variablesPane.querySelectorAll<HTMLButtonElement>("button")
    ).find((button) => button.textContent === "Show more")!;
    expect(showMoreButton).toBeDefined();
    await act(async () => {
      await userEvent.click(showMoreButton);
    });
    expect(variablesPane.querySelectorAll("[data-tree-button]").length).toBe(
      202
    );
    expect(explorerPane.textContent).toContain("Low item");

    // Moving from an expanded lower page to a distant pre-bound page recenters to that page.
    act(() => {
      view.dispatch({
        changes: {
          from: 0,
          to: view.state.doc.length,
          insert: "list[99999].title",
        },
      });
    });
    expect(variablesPane.querySelectorAll("[data-tree-button]").length).toBe(
      102
    );
    expect(explorerPane.textContent).toContain("Deep item");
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
    const editor = getExpressionEditor(dialog);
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
      getVariablesPane(dialog).querySelectorAll<HTMLButtonElement>(
        "[data-tree-button]"
      )
    ).find((element) => element.textContent === "collection");
    expect(collectionVariableButton).toBeDefined();

    await act(async () => {
      await userEvent.click(collectionVariableButton!);
    });

    // Clicking the variable row moves DOM keyboard focus to that row,
    // updates the data preview, leaves expression text and selection unchanged,
    // and does not trigger validation error flicker or an accidental save.
    expect(document.activeElement).toBe(collectionVariableButton);
    expect(collectionVariableButton!.getAttribute("aria-selected")).toBe(
      "true"
    );
    expect(dialog.textContent).toContain("data");
    expect(view.state.doc.toString()).toBe("first.title + suffix + ");
    expect(view.state.selection.main.from).toBe(0);
    expect(view.state.selection.main.to).toBe("first.title".length);
    expect(
      dialog.querySelector('[data-panel="expression"] [data-invalid="true"]')
    ).toBeNull();
    expect(onChange).not.toHaveBeenCalled();

    // Keyboard arrow navigation from the focused row works.
    await act(async () => {
      await userEvent.keyboard("{ArrowUp}");
    });
    const firstVariableButton = Array.from(
      getVariablesPane(dialog).querySelectorAll<HTMLButtonElement>(
        "[data-tree-button]"
      )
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

    // Expand `collection` in the left tree and insert `collection.data` using the preserved selection.
    const expandCollection =
      collectionVariableButton!.parentElement!.querySelector<HTMLButtonElement>(
        'button[aria-label="Expand"]'
      )!;
    await act(async () => {
      await userEvent.click(expandCollection);
    });

    const dataTreeButton = Array.from(
      getVariablesPane(dialog).querySelectorAll<HTMLButtonElement>(
        "[data-tree-button]"
      )
    ).find((button) => button.textContent === "data");
    expect(dataTreeButton).toBeDefined();

    await clickTreeInsertButton(dataTreeButton!);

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
    const editor = getExpressionEditor(dialog);
    const view = EditorView.findFromDOM(editor)!;

    // Insert the first variable `sanity_url`.
    const sanityVariableButton = Array.from(
      getVariablesPane(dialog).querySelectorAll<HTMLButtonElement>(
        "[data-tree-button]"
      )
    ).find((element) => element.textContent === "sanity_url");
    expect(sanityVariableButton).toBeDefined();
    await act(async () => {
      await userEvent.click(sanityVariableButton!);
    });
    await clickTreeInsertButton(sanityVariableButton!);
    expect(view.state.doc.toString()).toBe("sanity_url");

    // Put the caret immediately after `sanity_url`.
    act(() => {
      view.focus();
      view.dispatch({
        selection: { anchor: view.state.doc.length },
      });
    });

    // Select `company name` and insert its root row.
    const companyVariableButton = Array.from(
      getVariablesPane(dialog).querySelectorAll<HTMLButtonElement>(
        "[data-tree-button]"
      )
    ).find((element) => element.textContent === "company name");
    expect(companyVariableButton).toBeDefined();
    await act(async () => {
      await userEvent.click(companyVariableButton!);
    });
    await clickTreeInsertButton(companyVariableButton!);

    expect(view.state.doc.toString()).toBe("sanity_url + company$32$name");

    act(() => {
      view.contentDOM.blur();
    });

    expect(onChange).toHaveBeenCalledExactlyOnceWith(
      `${sanityVarId} + ${companyVarId}`
    );
    const savedExpression = onChange.mock.calls[0][0] as string;
    await expect(
      computeExpressionWithinScope(savedExpression, scope)
    ).resolves.toBe("sanity_urlcompany name");
  } finally {
    await act(async () => root.unmount());
    $builderMode.set(previousMode);
    container.remove();
    vi.unstubAllGlobals();
  }
});

test("inserts root path for nonempty object and array via left row Insert action while keeping name clicks preview-only", async () => {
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
  const companyVarId = encodeDataSourceVariable("company-data");
  const itemsVarId = encodeDataSourceVariable("items-list");
  $builderMode.set("design");
  try {
    await act(async () => {
      root.render(
        <TooltipProvider>
          <BindingPopover
            scope={{
              [companyVarId]: { title: "Acme" },
              [itemsVarId]: ["a", "b"],
            }}
            aliases={
              new Map([
                [companyVarId, "company data"],
                [itemsVarId, "items"],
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
    const editor = getExpressionEditor(dialog);
    const view = EditorView.findFromDOM(editor)!;

    const findVariableRow = (name: string) =>
      Array.from(
        getVariablesPane(dialog).querySelectorAll<HTMLButtonElement>(
          "[data-tree-button]"
        )
      ).find((element) => element.textContent === name);

    const itemsRow = findVariableRow("items")!;
    const companyRow = findVariableRow("company data")!;
    expect(itemsRow).toBeDefined();
    expect(companyRow).toBeDefined();

    // Clicking the variable name remains preview-only.
    await act(async () => {
      await userEvent.click(itemsRow);
    });
    expect(itemsRow.getAttribute("aria-selected")).toBe("true");
    expect(getExplorerPane(dialog).textContent).toContain('"a"');
    expect(getExplorerPane(dialog).textContent).toContain('"b"');
    expect(view.state.doc.toString()).toBe("");
    expect(onChange).not.toHaveBeenCalled();

    // Hovering/focusing the left row reveals Insert and inserts the nonempty array root path.
    await act(async () => {
      await userEvent.hover(itemsRow);
    });
    const itemsInsertButton =
      itemsRow.parentElement!.querySelector<HTMLButtonElement>(
        'button[aria-label="Insert"]'
      );
    expect(itemsInsertButton).not.toBeNull();
    expect(itemsInsertButton!.textContent).toBe("");
    expect(getComputedStyle(itemsInsertButton!.parentElement!).display).toBe(
      "flex"
    );

    await act(async () => {
      await userEvent.click(itemsInsertButton!);
    });
    expect(view.state.doc.toString()).toBe("items");
    expect(document.activeElement).toBe(editor);
    expect(onChange).not.toHaveBeenCalled();

    // Keyboard-focusing a collapsed variable row, expanding it with ArrowRight, and pressing ArrowRight
    // twice focuses its Insert button (past Copy path) and inserts the nonempty object's encoded root path.
    await act(async () => {
      await userEvent.click(companyRow);
      await userEvent.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}");
    });
    const companyInsertButton =
      companyRow.parentElement!.querySelector<HTMLButtonElement>(
        'button[aria-label="Insert"]'
      );
    expect(companyInsertButton).not.toBeNull();
    expect(document.activeElement).toBe(companyInsertButton);

    await act(async () => {
      await userEvent.keyboard("{Enter}");
    });
    expect(view.state.doc.toString()).toBe("items + company$32$data");

    act(() => {
      view.contentDOM.blur();
    });
    expect(onChange).toHaveBeenCalledExactlyOnceWith(
      `${itemsVarId} + ${companyVarId}`
    );
  } finally {
    await act(async () => root.unmount());
    $builderMode.set(previousMode);
    container.remove();
    vi.unstubAllGlobals();
  }
});

test("renders variable-row Insert button as an overlay on hover or keyboard focus without reserving row width", async () => {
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
  const longAlias =
    "very long variable alias that uses the full row width without reserving space for insert";
  const varId = encodeDataSourceVariable("long-alias");
  document.documentElement.style.setProperty(
    "--background-floating",
    "rgb(240, 240, 240)"
  );
  document.documentElement.style.setProperty(
    "--background-primary",
    "rgb(255, 255, 255)"
  );
  document.documentElement.style.setProperty(
    "--overlay-interaction-hover",
    "rgba(0, 0, 0, 0.05)"
  );
  document.documentElement.style.setProperty(
    "--background-accent",
    "rgb(0, 100, 255)"
  );
  try {
    await act(async () => {
      root.render(
        <TooltipProvider delayDuration={0}>
          <BindingPopover
            scope={{
              [varId]: { title: "Acme" },
              otherVar: { count: 1 },
            }}
            aliases={
              new Map([
                [varId, longAlias],
                ["otherVar", "otherVar"],
              ])
            }
            variant="default"
            value="otherVar"
            onChange={() => {}}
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
    const separator = dialog.querySelector<HTMLElement>('[role="separator"]')!;
    expect(separator).not.toBeNull();
    // Shrink the left Variables pane to its minimum width (180px).
    await act(async () => {
      separator.focus();
      for (let step = 0; step < 10; step += 1) {
        await userEvent.keyboard("{ArrowLeft}");
      }
    });

    const variableRow = Array.from(
      getVariablesPane(dialog).querySelectorAll<HTMLButtonElement>(
        "[data-tree-button]"
      )
    ).find((element) => element.textContent === longAlias)!;
    expect(variableRow).toBeDefined();

    const actionWrapper =
      variableRow.parentElement!.querySelector<HTMLElement>(
        "[data-tree-action]"
      )!;
    const insertButton = actionWrapper.querySelector<HTMLButtonElement>(
      'button[aria-label="Insert"]'
    )!;
    const labelElement = variableRow.firstElementChild as HTMLElement;
    expect(insertButton).not.toBeNull();
    expect(insertButton.textContent).toBe("");
    expect(labelElement).not.toBeNull();

    // Ensure pointer is not left over a tree row from a previous test.
    await act(async () => {
      await userEvent.unhover(variableRow);
    });

    // Hovering reveals Insert as an overlay without shrinking the label width.
    expect(variableRow.getAttribute("aria-selected")).toBe("false");
    expect(getComputedStyle(actionWrapper).opacity).toBe("0");
    expect(getComputedStyle(actionWrapper).pointerEvents).toBe("none");
    const restLabelRect = labelElement.getBoundingClientRect();

    // Hovering reveals Insert as an overlay without shrinking the label width.
    await act(async () => {
      await userEvent.hover(variableRow);
    });
    expect(getComputedStyle(actionWrapper).opacity).toBe("1");
    expect(getComputedStyle(actionWrapper).pointerEvents).toBe("auto");
    expect(getComputedStyle(actionWrapper).backgroundColor).toBe(
      "rgb(240, 240, 240)"
    );
    expect(getComputedStyle(actionWrapper).backgroundImage).toContain(
      "gradient"
    );
    expect(getComputedStyle(insertButton).backgroundColor).toBe(
      "rgb(240, 240, 240)"
    );
    expect(getComputedStyle(insertButton).backgroundImage).toContain(
      "gradient"
    );
    expect(labelElement.getBoundingClientRect().width).toBe(
      restLabelRect.width
    );

    const rowRect = variableRow.getBoundingClientRect();
    const insertRect = insertButton.getBoundingClientRect();
    expect(rowRect.width).toBeLessThanOrEqual(200);
    expect(insertRect.width).toBeGreaterThan(0);
    expect(insertRect.height).toBeLessThanOrEqual(24);
    expect(insertRect.right).toBeLessThanOrEqual(rowRect.right);

    await act(async () => {
      await userEvent.hover(insertButton);
    });
    await expect
      .poll(() => document.querySelector('[role="tooltip"]')?.textContent)
      .toContain("Insert");

    // Unhovering hides it again.
    await act(async () => {
      await userEvent.unhover(insertButton);
      await userEvent.unhover(variableRow);
    });
    expect(getComputedStyle(actionWrapper).opacity).toBe("0");
    expect(getComputedStyle(actionWrapper).pointerEvents).toBe("none");

    // Keyboard focusing the collapsed row, expanding with ArrowRight, and pressing ArrowRight twice focuses Insert with its tooltip.
    await act(async () => {
      variableRow.focus();
      await userEvent.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}");
    });
    expect(document.activeElement).toBe(insertButton);
    expect(getComputedStyle(actionWrapper).opacity).toBe("1");
    expect(getComputedStyle(actionWrapper).pointerEvents).toBe("auto");
    expect(getComputedStyle(actionWrapper).backgroundColor).toBe(
      "rgb(240, 240, 240)"
    );
    expect(getComputedStyle(actionWrapper).backgroundImage).toContain(
      "gradient"
    );
    expect(getComputedStyle(insertButton).backgroundColor).toBe(
      "rgb(240, 240, 240)"
    );
    expect(getComputedStyle(insertButton).backgroundImage).toContain(
      "gradient"
    );
    await expect
      .poll(() => document.querySelector('[role="tooltip"]')?.textContent)
      .toContain("Insert");
  } finally {
    document.documentElement.style.removeProperty("--background-floating");
    document.documentElement.style.removeProperty("--background-primary");
    document.documentElement.style.removeProperty(
      "--overlay-interaction-hover"
    );
    document.documentElement.style.removeProperty("--background-accent");
    await act(async () => root.unmount());
    $builderMode.set(previousMode);
    container.remove();
    vi.unstubAllGlobals();
  }
});

test("matches panel vertical padding around the left-side search field without Variables heading", async () => {
  await withOpenBindingPopover(
    { first: { title: "First" }, second: { title: "Second" } },
    async ({ dialog, searchInput }) => {
      const variablesPane = getVariablesPane(dialog);
      const variablesHeading = Array.from(
        dialog.querySelectorAll<HTMLElement>("*")
      ).find((element) => element.textContent === "Variables");
      const firstRow =
        variablesPane.querySelector<HTMLButtonElement>("[data-tree-button]");
      expect(variablesHeading).toBeUndefined();
      expect(firstRow).not.toBeNull();

      const searchFieldBox = searchInput.closest("div")!;
      const paneRect = variablesPane.getBoundingClientRect();
      const searchRect = searchFieldBox.getBoundingClientRect();
      const firstRowRect = firstRow!.getBoundingClientRect();

      expect(searchRect.height).toBeLessThanOrEqual(24);
      expect(searchRect.top - paneRect.top).toBeGreaterThanOrEqual(7);
      expect(searchRect.top - paneRect.top).toBeLessThanOrEqual(9);
      expect(firstRowRect.top - searchRect.bottom).toBeGreaterThanOrEqual(7);
      expect(firstRowRect.top - searchRect.bottom).toBeLessThanOrEqual(9);
    }
  );
});

test("filters variables by name, nested property, value, and fuzzy match, shows empty result copy, clears search, and preserves preview", async () => {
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
  const cyclicFirst: Record<string, unknown> = { title: "First" };
  cyclicFirst.self = cyclicFirst;
  try {
    await act(async () => {
      root.render(
        <TooltipProvider>
          <BindingPopover
            scope={{
              first: cyclicFirst,
              collection: {
                data: { items: [{ label: "Neon", count: 42 }] },
              },
              userEmail: "ada@example.com",
              unavailableVar: undefined,
            }}
            aliases={
              new Map([
                ["first", "first"],
                ["collection", "collection"],
                ["userEmail", "userEmail"],
                ["unavailableVar", "unavailableVar"],
              ])
            }
            variant="bound"
            value="first.title"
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

    // Preview `collection` before searching.
    const collectionRow = Array.from(
      getVariablesPane(dialog).querySelectorAll<HTMLButtonElement>(
        "[data-tree-button]"
      )
    ).find((element) => element.textContent === "collection")!;
    await act(async () => {
      await userEvent.click(collectionRow);
    });
    expect(dialog.textContent).toContain("data");

    const searchInput = dialog.querySelector<HTMLInputElement>(
      'input[aria-label="Search variables"]'
    )!;
    expect(searchInput).not.toBeNull();

    const getVariableRowNames = () =>
      Array.from(
        getVariablesPane(dialog).querySelectorAll<HTMLButtonElement>(
          "[data-tree-button]"
        )
      ).map((element) => element.textContent);

    // Filter by variable name; preview remains intact and no save occurs.
    await act(async () => {
      await userEvent.click(searchInput);
      await userEvent.type(searchInput, "EMAIL");
    });
    expect(getVariableRowNames()).toEqual(["userEmail"]);
    expect(dialog.textContent).toContain("data");
    expect(onChange).not.toHaveBeenCalled();

    // Filter by nested object property name inside an array.
    await act(async () => {
      await userEvent.clear(searchInput);
      await userEvent.type(searchInput, "label");
    });
    expect(getVariableRowNames()).toEqual(["collection"]);

    // Filter by nested primitive value.
    await act(async () => {
      await userEvent.clear(searchInput);
      await userEvent.type(searchInput, "Neon");
    });
    expect(getVariableRowNames()).toEqual(["collection"]);

    // Filter by array index label (escape `[` for userEvent.type).
    await act(async () => {
      await userEvent.clear(searchInput);
      await userEvent.type(searchInput, "[[0]");
    });
    expect(searchInput.value).toBe("[0]");
    expect(getVariableRowNames()).toEqual(["collection"]);

    // Filter by literal "undefined" for unavailable values.
    await act(async () => {
      await userEvent.clear(searchInput);
      await userEvent.type(searchInput, "undefined");
    });
    expect(getVariableRowNames()).toEqual(["unavailableVar"]);

    // Fuzzy match against variable name.
    await act(async () => {
      await userEvent.clear(searchInput);
      await userEvent.type(searchInput, "usrem");
    });
    expect(getVariableRowNames()).toEqual(["userEmail"]);

    // Filtering with no matches shows the approved empty-result copy.
    await act(async () => {
      await userEvent.clear(searchInput);
      await userEvent.type(searchInput, "nonexistent");
    });
    expect(getVariableRowNames()).toEqual([]);
    expect(dialog.textContent).toContain("No matching variables");
    expect(dialog.textContent).not.toContain("No variables available");

    // Clearing via Reset search button restores all rows and preserves preview selection.
    const resetButton = dialog.querySelector<HTMLButtonElement>(
      'button[aria-label="Reset search"]'
    )!;
    await act(async () => {
      await userEvent.click(resetButton);
    });
    expect(searchInput.value).toBe("");
    expect(getVariableRowNames()).toEqual([
      "first",
      "collection",
      "userEmail",
      "unavailableVar",
    ]);
    const restoredCollectionRow = Array.from(
      getVariablesPane(dialog).querySelectorAll<HTMLButtonElement>(
        "[data-tree-button]"
      )
    ).find((element) => element.textContent === "collection")!;
    expect(restoredCollectionRow.getAttribute("aria-selected")).toBe("true");

    // Escape clears active search without closing the dialog.
    await act(async () => {
      await userEvent.type(searchInput, "first");
      await userEvent.keyboard("{Escape}");
    });
    expect(searchInput.value).toBe("");
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(getVariableRowNames().length).toBe(4);
  } finally {
    await act(async () => root.unmount());
    $builderMode.set(previousMode);
    container.remove();
    vi.unstubAllGlobals();
  }
});

const withOpenBindingPopover = async (
  scope: Record<string, unknown>,
  run: (helpers: {
    dialog: HTMLElement;
    searchInput: HTMLInputElement;
    getVariableRowNames: () => Array<string | null>;
    rerender: (
      nextScope: Record<string, unknown>,
      nextAliases?: Map<string, string>
    ) => Promise<void>;
  }) => Promise<void>
) => {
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
  const renderPopover = (
    currentScope: Record<string, unknown>,
    currentAliases = new Map(Object.keys(currentScope).map((key) => [key, key]))
  ) => (
    <TooltipProvider>
      <BindingPopover
        scope={currentScope}
        aliases={currentAliases}
        variant="bound"
        value="first.title"
        onChange={vi.fn()}
      />
    </TooltipProvider>
  );
  try {
    await act(async () => {
      root.render(renderPopover(scope));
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
    const searchInput = dialog.querySelector<HTMLInputElement>(
      'input[aria-label="Search variables"]'
    )!;
    const getVariableRowNames = () =>
      Array.from(
        getVariablesPane(dialog).querySelectorAll<HTMLButtonElement>(
          "[data-tree-button]"
        )
      ).map((element) => element.textContent);
    const rerender = async (
      nextScope: Record<string, unknown>,
      nextAliases?: Map<string, string>
    ) => {
      await act(async () => {
        root.render(renderPopover(nextScope, nextAliases));
      });
    };
    await run({ dialog, searchInput, getVariableRowNames, rerender });
  } finally {
    await act(async () => root.unmount());
    $builderMode.set(previousMode);
    container.remove();
    vi.unstubAllGlobals();
  }
};

test("defers search indexing until nonempty search and preserves getter safety and depth limit", async () => {
  const deepGetterSpy = vi.fn(() => "hiddenDeepValue");
  const lazyGetterSpy = vi.fn(() => "revealedSecret");
  const nestedWithGetter: Record<string, unknown> = {};
  Object.defineProperty(nestedWithGetter, "deepSecret", {
    enumerable: true,
    get: deepGetterSpy,
  });
  const lazyVar: Record<string, unknown> = {};
  Object.defineProperty(lazyVar, "secret", {
    enumerable: true,
    get: lazyGetterSpy,
  });
  Object.defineProperty(lazyVar, "broken", {
    enumerable: true,
    get() {
      throw new Error("getter failure");
    },
  });
  const deepVar: Record<string, unknown> = {};
  let cursor = deepVar;
  for (let depth = 1; depth < 50; depth += 1) {
    cursor = cursor[`level${depth}`] = {};
  }
  cursor.atLimit = "withinDepthLimit";
  cursor.tooDeepObject = { beyondLimit: "tooDeepToIndex" };

  await withOpenBindingPopover(
    { first: { title: "First", nested: nestedWithGetter }, lazyVar, deepVar },
    async ({ dialog, searchInput, getVariableRowNames }) => {
      expect(deepGetterSpy).not.toHaveBeenCalled();
      expect(lazyGetterSpy).not.toHaveBeenCalled();

      await act(async () => {
        await userEvent.click(searchInput);
        await userEvent.type(searchInput, "   ");
      });
      expect(deepGetterSpy).not.toHaveBeenCalled();
      expect(lazyGetterSpy).not.toHaveBeenCalled();

      await act(async () => {
        await userEvent.clear(searchInput);
        await userEvent.type(searchInput, "revealedSecret");
      });
      await vi.waitFor(() => {
        expect(getVariableRowNames()).toEqual(["lazyVar"]);
      });
      expect(deepGetterSpy).toHaveBeenCalled();
      expect(lazyGetterSpy).toHaveBeenCalled();

      await act(async () => {
        await userEvent.clear(searchInput);
        await userEvent.type(searchInput, "withinDepthLimit");
      });
      expect(getVariableRowNames()).toEqual(["deepVar"]);

      await act(async () => {
        await userEvent.clear(searchInput);
        await userEvent.type(searchInput, "tooDeepToIndex");
      });
      expect(getVariableRowNames()).toEqual([]);
      expect(dialog.textContent).toContain("No matching variables");
    }
  );
});

test("searches sparse arrays via present own enumerable indices without traversing holes", async () => {
  const rawSparse: unknown[] = [];
  rawSparse[555_555] = { marker: "sparseTarget" };
  const accessedIndexKeys: string[] = [];
  const sparseProxy = new Proxy(rawSparse, {
    get(target, prop, receiver) {
      if (typeof prop === "string" && /^\d+$/.test(prop)) {
        accessedIndexKeys.push(prop);
      }
      return Reflect.get(target, prop, receiver);
    },
  });

  await withOpenBindingPopover(
    { first: { title: "First" }, sparseVar: sparseProxy },
    async ({ searchInput, getVariableRowNames }) => {
      expect(accessedIndexKeys).toEqual([]);

      await act(async () => {
        await userEvent.click(searchInput);
        await userEvent.type(searchInput, "sparseTarget");
      });
      await vi.waitFor(() => {
        expect(getVariableRowNames()).toEqual(["sparseVar"]);
      });
      expect(accessedIndexKeys).toEqual(["555555"]);

      await act(async () => {
        await userEvent.clear(searchInput);
        await userEvent.type(searchInput, "[[555555]");
      });
      expect(getVariableRowNames()).toEqual(["sparseVar"]);

      await act(async () => {
        await userEvent.clear(searchInput);
        await userEvent.type(searchInput, "[[2]");
      });
      expect(getVariableRowNames()).toEqual([]);

      await act(async () => {
        await userEvent.clear(searchInput);
        await userEvent.type(searchInput, "undefined");
      });
      expect(getVariableRowNames()).toEqual([]);
    }
  );
});

test("incrementally schedules large collection indexing across tasks without blocking render or showing false no-match", async () => {
  const largeList = Array.from({ length: 2000 }, (_, index) => ({
    label: `item-${index}`,
  }));

  await withOpenBindingPopover(
    { first: { title: "First" }, largeList },
    async ({ dialog, searchInput, getVariableRowNames }) => {
      const setInputValue = (nextValue: string) => {
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value"
        )!.set!.call(searchInput, nextValue);
        searchInput.dispatchEvent(new Event("input", { bubbles: true }));
      };

      act(() => {
        setInputValue("item-1999");
      });
      expect(dialog.textContent).toContain("Loading...");
      expect(dialog.textContent).not.toContain("No matching variables");

      await act(async () => {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      });
      expect(getVariableRowNames()).toEqual([]);
      expect(dialog.textContent).not.toContain("No matching variables");

      await vi.waitFor(() => {
        expect(getVariableRowNames()).toEqual(["largeList"]);
      });

      act(() => {
        setInputValue("nonexistent-xyz");
      });
      expect(getVariableRowNames()).toEqual([]);
      expect(dialog.textContent).toContain("No matching variables");
    }
  );
});

test("supports nested left variable tree without value summaries, read-only JSON and raw primitive preview without Value explorer heading, and ArrowDownIcon Insert actions on both sides", async () => {
  await withOpenBindingPopover(
    {
      first: {
        nested: {
          leaf: "Hello world",
          count: 42,
        },
        items: ["alpha", "beta"],
      },
      second: "Standalone string",
    },
    async ({ dialog }) => {
      const variablesPane = getVariablesPane(dialog);
      const explorerPane = getExplorerPane(dialog);
      const editor = getExpressionEditor(dialog);
      const view = EditorView.findFromDOM(editor)!;

      // No "Value explorer" heading on the right side.
      expect(dialog.textContent).not.toContain("Value explorer");

      // Left tree shows no value summaries at all.
      expect(variablesPane.textContent).not.toContain("Object");
      expect(variablesPane.textContent).not.toContain("Array");
      expect(variablesPane.textContent).not.toContain("Standalone string");

      // Expand `first` in the left tree and click `nested` -> right preview renders read-only JSON (no tree buttons).
      const firstLeftRow = Array.from(
        variablesPane.querySelectorAll<HTMLButtonElement>("[data-tree-button]")
      ).find((button) => button.textContent === "first")!;
      const expandFirst =
        firstLeftRow.parentElement!.querySelector<HTMLButtonElement>(
          'button[aria-label="Expand"]'
        )!;
      await act(async () => {
        await userEvent.click(expandFirst);
      });
      const nestedLeftRow = Array.from(
        variablesPane.querySelectorAll<HTMLButtonElement>("[data-tree-button]")
      ).find((button) => button.textContent === "nested")!;
      expect(nestedLeftRow).toBeDefined();
      await act(async () => {
        await userEvent.click(nestedLeftRow);
      });
      // Row click must not insert.
      expect(view.state.doc.toString()).toBe("first.title");

      expect(explorerPane.querySelectorAll("[data-tree-button]").length).toBe(
        0
      );
      expect(explorerPane.textContent).toContain('"leaf": "Hello world"');
      expect(explorerPane.textContent).toContain('"count": 42');
      // Right value pane uses valid JSON without JS expression parentheses.
      expect(explorerPane.textContent).not.toContain("({");
      expect(explorerPane.querySelector("button")).toBeNull();

      // Left row has Copy path to the left of Insert (ArrowDownIcon).
      const rowActions =
        nestedLeftRow.parentElement!.querySelectorAll<HTMLButtonElement>(
          "[data-tree-action] button"
        );
      expect(rowActions.length).toBe(2);
      expect(rowActions[0].getAttribute("aria-label")).toBe("Copy path");
      expect(rowActions[1].getAttribute("aria-label")).toBe("Insert");
      const leftInsertPath = rowActions[1]
        .querySelector("path")
        ?.getAttribute("d");
      expect(leftInsertPath).toBe("M8 3.333v9.334M12.667 8 8 12.667 3.333 8");

      // Expand `nested` in the left tree and select `leaf` -> right preview shows JSON-quoted string.
      const expandNested =
        nestedLeftRow.parentElement!.querySelector<HTMLButtonElement>(
          'button[aria-label="Expand"]'
        )!;
      await act(async () => {
        await userEvent.click(expandNested);
      });
      const leafLeftRow = Array.from(
        variablesPane.querySelectorAll<HTMLButtonElement>("[data-tree-button]")
      ).find((button) => button.textContent === "leaf")!;
      await act(async () => {
        await userEvent.click(leafLeftRow);
      });
      expect(view.state.doc.toString()).toBe("first.title");
      expect(explorerPane.textContent).toContain('"Hello world"');

      // Left row Insert inserts `first.nested.leaf`.
      act(() => {
        view.focus();
        view.dispatch({
          selection: { anchor: 0, head: view.state.doc.length },
        });
      });
      await clickTreeInsertButton(leafLeftRow);
      expect(view.state.doc.toString()).toBe("first.nested.leaf");

      // Choosing `items` in the left tree switches back to read-only JSON preview, and left Insert inserts `first.items`.
      const itemsLeftRow = Array.from(
        variablesPane.querySelectorAll<HTMLButtonElement>("[data-tree-button]")
      ).find((button) => button.textContent === "items")!;
      await act(async () => {
        await userEvent.click(itemsLeftRow);
      });
      expect(explorerPane.textContent).toContain('"alpha"');
      expect(explorerPane.textContent).toContain('"beta"');

      act(() => {
        view.focus();
        view.dispatch({
          selection: { anchor: 0, head: view.state.doc.length },
        });
      });
      await clickTreeInsertButton(nestedLeftRow);
      expect(view.state.doc.toString()).toBe("first.nested");
    }
  );
});

test("inserts ${path} into template-literal text and replaces full static path when caret is strictly inside it", async () => {
  await withOpenBindingPopover(
    {
      first: { title: "First" },
      second: { label: "Second" },
    },
    async ({ dialog }) => {
      const editor = getExpressionEditor(dialog);
      const view = EditorView.findFromDOM(editor)!;

      // Put an open template literal in the editor with caret inside template text.
      act(() => {
        view.focus();
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: "`Hello `" },
          selection: { anchor: "`Hello ".length },
        });
      });

      const titleNode = Array.from(
        getVariablesPane(dialog).querySelectorAll<HTMLButtonElement>(
          "[data-tree-button]"
        )
      ).find((element) => element.textContent === "title");
      expect(titleNode).toBeDefined();
      await clickTreeInsertButton(titleNode!);
      expect(view.state.doc.toString()).toBe("`Hello ${first.title}`");

      // Place caret strictly inside `first.title` inside `${...}`.
      const innerPos = "`Hello ${fir".length;
      act(() => {
        view.focus();
        view.dispatch({ selection: { anchor: innerPos } });
      });

      const secondVariableButton = Array.from(
        getVariablesPane(dialog).querySelectorAll<HTMLButtonElement>(
          "[data-tree-button]"
        )
      ).find((element) => element.textContent === "second");
      expect(secondVariableButton).toBeDefined();
      await act(async () => {
        await userEvent.click(
          secondVariableButton!.parentElement!.querySelector<HTMLButtonElement>(
            'button[aria-label="Expand"]'
          )!
        );
      });
      const labelNode = Array.from(
        getVariablesPane(dialog).querySelectorAll<HTMLButtonElement>(
          "[data-tree-button]"
        )
      ).find((element) => element.textContent === "label");
      expect(labelNode).toBeDefined();
      await clickTreeInsertButton(labelNode!);
      expect(view.state.doc.toString()).toBe("`Hello ${second.label}`");
    }
  );
});

test("supports tree row shortcuts, JSON preview, and the expression editor docs link", async () => {
  await withOpenBindingPopover(
    {
      first: {
        nested: "Nested value",
      },
      second: "Second value",
    },
    async ({ dialog }) => {
      const variablesPane = getVariablesPane(dialog);
      const explorerPane = getExplorerPane(dialog);
      const editor = getExpressionEditor(dialog);
      const view = EditorView.findFromDOM(editor)!;

      // 1. Explorer has no action row and displays the "Selected value" title with spacing matching "Expression result".
      expect(explorerPane.querySelector("[data-explorer-actions]")).toBeNull();
      const resultPane = getResultPane(dialog);
      const explorerHeading = explorerPane.firstElementChild as HTMLElement;
      expect(explorerHeading?.textContent).toBe("Selected value");
      const explorerStyle = getComputedStyle(explorerPane);
      const resultStyle = getComputedStyle(resultPane);
      expect(explorerStyle.paddingTop).toBe(resultStyle.paddingTop);
      expect(explorerStyle.paddingBottom).toBe(resultStyle.paddingBottom);
      expect(explorerStyle.paddingLeft).toBe(resultStyle.paddingLeft);
      expect(explorerStyle.paddingRight).toBe(resultStyle.paddingRight);
      expect(explorerStyle.rowGap).toBe(resultStyle.rowGap);

      // 2. Cmd+Enter and Ctrl+Enter on a focused tree row insert that row's path.
      const firstRow = Array.from(
        variablesPane.querySelectorAll<HTMLButtonElement>("[data-tree-button]")
      ).find((button) => button.textContent === "first")!;
      await act(async () => {
        await userEvent.click(
          firstRow.parentElement!.querySelector<HTMLButtonElement>(
            'button[aria-label="Expand"]'
          )!
        );
      });
      const nestedRow = Array.from(
        variablesPane.querySelectorAll<HTMLButtonElement>("[data-tree-button]")
      ).find((button) => button.textContent === "nested")!;
      expect(nestedRow).toBeDefined();

      act(() => {
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: "" },
        });
        nestedRow.focus();
      });
      await act(async () => {
        nestedRow.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Enter",
            metaKey: true,
            bubbles: true,
            cancelable: true,
          })
        );
      });
      expect(view.state.doc.toString()).toBe("first.nested");

      act(() => {
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: "" },
        });
        nestedRow.focus();
      });
      await act(async () => {
        nestedRow.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Enter",
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
          })
        );
      });
      expect(view.state.doc.toString()).toBe("first.nested");

      // Must not trigger from the search input or expression editor.
      const searchInput = variablesPane.querySelector<HTMLInputElement>(
        'input[aria-label="Search variables"]'
      )!;
      act(() => {
        searchInput.focus();
      });
      await act(async () => {
        searchInput.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Enter",
            metaKey: true,
            bubbles: true,
            cancelable: true,
          })
        );
      });
      expect(view.state.doc.toString()).toBe("first.nested");

      act(() => {
        view.focus();
      });
      await act(async () => {
        editor.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Enter",
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
          })
        );
      });
      expect(view.state.doc.toString()).toBe("first.nested");

      // 3. Left row Insert tooltip displays platform-appropriate Kbd shortcut while preserving aria-label="Insert".
      const rowInsertButton =
        nestedRow.parentElement!.querySelector<HTMLButtonElement>(
          'button[aria-label="Insert"]'
        )!;
      expect(rowInsertButton.getAttribute("aria-label")).toBe("Insert");
      await act(async () => {
        await userEvent.hover(nestedRow);
        await userEvent.hover(rowInsertButton);
      });
      const expectedShortcut = /mac/i.test(navigator.platform)
        ? "⌘↵"
        : "Ctrl ↵";
      await expect
        .poll(() =>
          Array.from(
            document.querySelectorAll<HTMLElement>('[role="tooltip"] kbd')
          ).find((element) => element.textContent === expectedShortcut)
        )
        .toBeDefined();

      // 4. Expression editor InfoTooltip keeps explanatory sentence as plain text and links top-right IconLink to docs.
      const infoTrigger = dialog.querySelector<HTMLElement>(
        '[aria-label="About the expression editor"]'
      )!;
      expect(infoTrigger).not.toBeNull();
      act(() => {
        infoTrigger.focus();
      });
      await act(async () => {
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => resolve())
        );
      });
      const infoTooltip = Array.from(
        document.querySelectorAll<HTMLElement>('[role="tooltip"]')
      ).find((tooltip) =>
        tooltip.textContent?.includes(
          "Use JavaScript syntax to access variables along with comparison and arithmetic operators."
        )
      );
      expect(infoTooltip).toBeDefined();
      const docsLink = infoTooltip!.querySelector<HTMLAnchorElement>(
        'a[aria-label="About the expression editor"]'
      )!;
      expect(docsLink).not.toBeNull();
      expect(docsLink.textContent).toBe("");
      expect(docsLink.getAttribute("href")).toBe(
        "https://docs.webstudio.is/university/foundations/expression-editor"
      );
      expect(docsLink.getAttribute("target")).toBe("_blank");
      expect(docsLink.getAttribute("rel")).toBe("noreferrer");
      const sentenceElement = Array.from(
        infoTooltip!.querySelectorAll<HTMLElement>("*")
      ).find(
        (element) =>
          element.textContent ===
          "Use JavaScript syntax to access variables along with comparison and arithmetic operators."
      );
      expect(sentenceElement).toBeDefined();
      expect(sentenceElement!.closest("a")).toBeNull();
      expect(docsLink.getBoundingClientRect().left).toBeGreaterThanOrEqual(
        sentenceElement!.getBoundingClientRect().right - 1
      );
    }
  );
});

test("copies row expression path from left Variables tree Copy path action to the left of Insert without breaking Insert", async () => {
  const originalClipboardDescriptor = Object.getOwnPropertyDescriptor(
    navigator,
    "clipboard"
  );
  const writeTextSpy = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: writeTextSpy },
  });
  try {
    await withOpenBindingPopover(
      {
        first: {
          nested: {
            leaf: "Hello",
          },
          items: ["alpha", "beta"],
        },
      },
      async ({ dialog }) => {
        const variablesPane = getVariablesPane(dialog);
        const editor = getExpressionEditor(dialog);
        const view = EditorView.findFromDOM(editor)!;

        // Expand `first` and inspect `nested` row actions.
        const firstRow = Array.from(
          variablesPane.querySelectorAll<HTMLButtonElement>(
            "[data-tree-button]"
          )
        ).find((button) => button.textContent === "first")!;
        await act(async () => {
          await userEvent.click(
            firstRow.parentElement!.querySelector<HTMLButtonElement>(
              'button[aria-label="Expand"]'
            )!
          );
        });
        const nestedRow = Array.from(
          variablesPane.querySelectorAll<HTMLButtonElement>(
            "[data-tree-button]"
          )
        ).find((button) => button.textContent === "nested")!;
        const nestedActions =
          nestedRow.parentElement!.querySelectorAll<HTMLButtonElement>(
            "[data-tree-action] button"
          );
        expect(nestedActions.length).toBe(2);
        const copyButton = nestedActions[0];
        const insertButton = nestedActions[1];
        expect(copyButton.getAttribute("aria-label")).toBe("Copy path");
        expect(insertButton.getAttribute("aria-label")).toBe("Insert");

        // Hovering reveals row actions and Copy path is to the left of Insert.
        await act(async () => {
          await userEvent.hover(nestedRow);
          await userEvent.hover(copyButton);
        });
        expect(copyButton.getBoundingClientRect().right).toBeLessThanOrEqual(
          insertButton.getBoundingClientRect().left
        );
        await expect
          .poll(() =>
            Array.from(document.querySelectorAll('[role="tooltip"]')).some(
              (element) => element.textContent?.includes("Copy path")
            )
          )
          .toBe(true);

        // Keyboard focus on Copy path shows tooltip, and Enter activates without losing focus or hiding overlay.
        const actionWrapper =
          nestedRow.parentElement!.querySelector<HTMLElement>(
            "[data-tree-action]"
          )!;
        await act(async () => {
          await userEvent.unhover(copyButton);
          await userEvent.unhover(nestedRow);
          nestedRow.focus();
          await userEvent.keyboard("{ArrowRight}{ArrowRight}");
        });
        expect(document.activeElement).toBe(copyButton);
        expect(getComputedStyle(actionWrapper).opacity).toBe("1");
        await expect
          .poll(() =>
            Array.from(document.querySelectorAll('[role="tooltip"]')).some(
              (element) => element.textContent?.includes("Copy path")
            )
          )
          .toBe(true);
        await act(async () => {
          await userEvent.keyboard("{Enter}");
        });
        expect(writeTextSpy).toHaveBeenLastCalledWith("first.nested");
        expect(document.activeElement).toBe(copyButton);
        expect(getComputedStyle(actionWrapper).opacity).toBe("1");

        // Cmd/Ctrl+C on a focused tree row copies its expression path, and Cmd/Ctrl+Enter inserts via real keyboard flow.
        writeTextSpy.mockClear();
        await act(async () => {
          nestedRow.focus();
          await userEvent.keyboard("{Control>}c{/Control}");
        });
        expect(writeTextSpy).toHaveBeenCalledExactlyOnceWith("first.nested");
        writeTextSpy.mockClear();
        await act(async () => {
          nestedRow.focus();
          await userEvent.keyboard("{Meta>}c{/Meta}");
        });
        expect(writeTextSpy).toHaveBeenCalledExactlyOnceWith("first.nested");

        act(() => {
          view.dispatch({
            changes: { from: 0, to: view.state.doc.length, insert: "" },
          });
          nestedRow.focus();
        });
        await act(async () => {
          await userEvent.keyboard("{Control>}{Enter}{/Control}");
        });
        expect(view.state.doc.toString()).toBe("first.nested");

        act(() => {
          view.dispatch({
            changes: { from: 0, to: view.state.doc.length, insert: "" },
          });
          nestedRow.focus();
        });
        await act(async () => {
          await userEvent.keyboard("{Meta>}{Enter}{/Meta}");
        });
        expect(view.state.doc.toString()).toBe("first.nested");

        // Expand `items` and verify Copy path copies `first.items[0]` and Insert still inserts it.
        const itemsRow = Array.from(
          variablesPane.querySelectorAll<HTMLButtonElement>(
            "[data-tree-button]"
          )
        ).find((button) => button.textContent === "items")!;
        await act(async () => {
          await userEvent.click(
            itemsRow.parentElement!.querySelector<HTMLButtonElement>(
              'button[aria-label="Expand"]'
            )!
          );
        });
        const itemZeroRow = Array.from(
          variablesPane.querySelectorAll<HTMLButtonElement>(
            "[data-tree-button]"
          )
        ).find((button) => button.textContent === "[0]")!;
        const itemZeroCopyButton =
          itemZeroRow.parentElement!.querySelector<HTMLButtonElement>(
            'button[aria-label="Copy path"]'
          )!;
        await act(async () => {
          await userEvent.hover(itemZeroRow);
          await userEvent.click(itemZeroCopyButton);
        });
        expect(writeTextSpy).toHaveBeenLastCalledWith("first.items[0]");

        act(() => {
          view.focus();
          view.dispatch({
            selection: { anchor: 0, head: view.state.doc.length },
          });
        });
        await clickTreeInsertButton(itemZeroRow);
        expect(view.state.doc.toString()).toBe("first.items[0]");
      }
    );
  } finally {
    if (originalClipboardDescriptor) {
      Object.defineProperty(
        navigator,
        "clipboard",
        originalClipboardDescriptor
      );
    }
  }
});

test("expands and collapses all descendants via Option/Alt-click and Option/Alt+Arrow/Space", async () => {
  await withOpenBindingPopover(
    {
      root: {
        branchA: {
          leafA: {
            deep: 1,
          },
        },
        branchB: {
          leafB: 2,
        },
      },
    },
    async ({ dialog, getVariableRowNames }) => {
      const variablesPane = getVariablesPane(dialog);
      const findRow = (label: string) =>
        Array.from(
          variablesPane.querySelectorAll<HTMLButtonElement>(
            "[data-tree-button]"
          )
        ).find((button) => button.textContent === label);

      const rootRow = findRow("root")!;
      const rootExpand =
        rootRow.parentElement!.querySelector<HTMLButtonElement>(
          'button[aria-label="Expand"]'
        )!;

      // Alt-click expands all descendants.
      await act(async () => {
        await userEvent.click(rootExpand, { modifiers: ["Alt"] });
      });
      expect(getVariableRowNames()).toEqual([
        "root",
        "branchA",
        "leafA",
        "deep",
        "branchB",
        "leafB",
      ]);

      // Alt-click again collapses all descendants.
      await act(async () => {
        await userEvent.click(
          findRow("root")!.parentElement!.querySelector<HTMLButtonElement>(
            'button[aria-label="Collapse"]'
          )!,
          { modifiers: ["Alt"] }
        );
      });
      expect(getVariableRowNames()).toEqual(["root"]);

      // Alt+ArrowRight expands all descendants; Alt+ArrowLeft collapses all descendants.
      await act(async () => {
        findRow("root")!.focus();
        await userEvent.keyboard("{Alt>}{ArrowRight}{/Alt}");
      });
      expect(getVariableRowNames()).toEqual([
        "root",
        "branchA",
        "leafA",
        "deep",
        "branchB",
        "leafB",
      ]);

      await act(async () => {
        findRow("root")!.focus();
        await userEvent.keyboard("{Alt>}{ArrowLeft}{/Alt}");
      });
      expect(getVariableRowNames()).toEqual(["root"]);

      // Alt+Space toggles expanding and collapsing all descendants.
      await act(async () => {
        findRow("root")!.focus();
        await userEvent.keyboard("{Alt>} {/Alt}");
      });
      expect(getVariableRowNames()).toEqual([
        "root",
        "branchA",
        "leafA",
        "deep",
        "branchB",
        "leafB",
      ]);

      await act(async () => {
        findRow("root")!.focus();
        await userEvent.keyboard("{Alt>} {/Alt}");
      });
      expect(getVariableRowNames()).toEqual(["root"]);
    }
  );
});

test("renders selected values in read-only JSON mode with JSON syntax highlighting and string escaping", async () => {
  await withOpenBindingPopover(
    {
      first: {
        title: 'line1\n"quoted"',
      },
      obj: {
        count: 42,
        active: true,
      },
    },
    async ({ dialog }) => {
      const variablesPane = getVariablesPane(dialog);
      const explorerPane = getExplorerPane(dialog);

      // Primitive string renders with JSON quotes and escaping.
      await expect
        .poll(() => explorerPane.querySelector(".cm-content")?.textContent)
        .toBe('"line1\\n\\"quoted\\""');

      // Select object `obj` and verify JSON syntax highlighting tokens (no JS `({})` wrapper).
      const objRow = Array.from(
        variablesPane.querySelectorAll<HTMLButtonElement>("[data-tree-button]")
      ).find((button) => button.textContent === "obj")!;
      await act(async () => {
        await userEvent.click(objRow);
      });
      const previewContent =
        explorerPane.querySelector<HTMLElement>(".cm-content")!;
      expect(previewContent.textContent).toContain('"count": 42');
      expect(previewContent.textContent).not.toContain("({");
      // Wait for dynamically loaded JSON language support to tokenize `.cm-content` and verify JSON facet.
      const previewView = EditorView.findFromDOM(previewContent)!;
      await expect
        .poll(() => previewView.state.facet(language)?.name)
        .toBe("json");
      await expect
        .poll(() => {
          const spans = previewContent.querySelectorAll("span");
          return new Set(Array.from(spans, (span) => span.className)).size;
        })
        .toBeGreaterThan(1);
    }
  );
});

test("preserves manual preview selection and collapsed branches when parent renders fresh scope and aliases", async () => {
  await withOpenBindingPopover(
    {
      first: { title: "hello" },
      second: { detail: "world" },
    },
    async ({ dialog, getVariableRowNames, rerender }) => {
      const variablesPane = getVariablesPane(dialog);
      const explorerPane = getExplorerPane(dialog);
      const findRow = (name: string) =>
        Array.from(
          variablesPane.querySelectorAll<HTMLButtonElement>(
            "[data-tree-button]"
          )
        ).find((button) => button.textContent === name)!;

      expect(getVariableRowNames()).toEqual(["first", "title", "second"]);

      // Manually collapse `first` branch.
      await act(async () => {
        findRow("first").focus();
        await userEvent.keyboard(" ");
      });
      expect(getVariableRowNames()).toEqual(["first", "second"]);

      // Manually select `second` for preview.
      await act(async () => {
        await userEvent.click(findRow("second"));
      });
      await expect
        .poll(() => explorerPane.querySelector(".cm-content")?.textContent)
        .toContain('"detail": "world"');

      // Re-render parent with fresh scope and aliases objects for the same data.
      await rerender({
        first: { title: "hello" },
        second: { detail: "world" },
      });

      expect(getVariableRowNames()).toEqual(["first", "second"]);
      expect(
        findRow("second")
          .closest("[data-selection-state]")
          ?.getAttribute("data-selection-state")
      ).toBe("selected");
      expect(explorerPane.querySelector(".cm-content")?.textContent).toContain(
        '"detail": "world"'
      );
    }
  );
});

test("handles clipboard write rejection and unavailable clipboard in row copy action", async () => {
  await withOpenBindingPopover(
    {
      first: { title: "hello" },
    },
    async ({ dialog }) => {
      const variablesPane = getVariablesPane(dialog);
      const titleRow = Array.from(
        variablesPane.querySelectorAll<HTMLButtonElement>("[data-tree-button]")
      ).find((button) => button.textContent === "title")!;
      const copyButton = titleRow
        .closest("[data-selection-state]")!
        .querySelector<HTMLButtonElement>('button[aria-label="Copy path"]')!;

      const writeTextSpy = vi
        .spyOn(navigator.clipboard, "writeText")
        .mockRejectedValue(new Error("Clipboard permission denied"));

      const unhandledRejections: unknown[] = [];
      const onUnhandledRejection = (event: PromiseRejectionEvent) => {
        unhandledRejections.push(event.reason);
      };
      window.addEventListener("unhandledrejection", onUnhandledRejection);

      try {
        await act(async () => {
          await userEvent.click(copyButton);
          titleRow.focus();
          await userEvent.keyboard(
            navigator.platform.includes("Mac")
              ? "{Meta>}c{/Meta}"
              : "{Control>}c{/Control}"
          );
          await Promise.resolve();
        });
        expect(writeTextSpy).toHaveBeenCalledTimes(2);
        expect(unhandledRejections).toEqual([]);

        writeTextSpy.mockRestore();
        const originalDescriptor = Object.getOwnPropertyDescriptor(
          Navigator.prototype,
          "clipboard"
        );
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: undefined,
        });
        try {
          await act(async () => {
            await userEvent.click(copyButton);
            titleRow.focus();
            await userEvent.keyboard(
              navigator.platform.includes("Mac")
                ? "{Meta>}c{/Meta}"
                : "{Control>}c{/Control}"
            );
          });
        } finally {
          if (originalDescriptor !== undefined) {
            Object.defineProperty(navigator, "clipboard", originalDescriptor);
          } else {
            delete (navigator as { clipboard?: unknown }).clipboard;
          }
        }
      } finally {
        window.removeEventListener("unhandledrejection", onUnhandledRejection);
        writeTextSpy.mockRestore();
      }
    }
  );
});

test("uses a 50% horizontal split with 70/30 vertical proportions and Selected value and Expression result headings above read-only editors", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(
        <TooltipProvider>
          <BoundStory />
        </TooltipProvider>
      );
    });

    const dialog = await vi.waitFor(() => {
      const element = document.querySelector<HTMLElement>('[role="dialog"]');
      expect(element).not.toBeNull();
      return element!;
    });
    await act(async () => {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      );
    });

    const separator = dialog.querySelector<HTMLElement>('[role="separator"]')!;
    expect(separator).not.toBeNull();
    expect(separator.getAttribute("aria-valuenow")).toBe("50");

    const variablesPane = getVariablesPane(dialog);
    const expressionPane = dialog.querySelector<HTMLElement>(
      '[data-panel="expression"]'
    )!;
    const explorerPane = getExplorerPane(dialog);
    const resultPane = getResultPane(dialog);

    const variablesRect = variablesPane.getBoundingClientRect();
    const expressionRect = expressionPane.getBoundingClientRect();
    const explorerRect = explorerPane.getBoundingClientRect();
    const resultRect = resultPane.getBoundingClientRect();

    // Horizontal 50/50 split: left column (variables/expression) and right column (explorer/result).
    expect(
      Math.abs(variablesRect.width - explorerRect.width)
    ).toBeLessThanOrEqual(2);
    expect(
      Math.abs(expressionRect.width - resultRect.width)
    ).toBeLessThanOrEqual(2);
    expect(expressionRect.left).toBeLessThan(resultRect.left);

    // Vertical 70/30 proportions on both sides.
    const leftTotalHeight = variablesRect.height + expressionRect.height;
    const rightTotalHeight = explorerRect.height + resultRect.height;
    expect(expressionRect.height / leftTotalHeight).toBeCloseTo(0.3, 1);
    expect(variablesRect.height / leftTotalHeight).toBeCloseTo(0.7, 1);
    expect(resultRect.height / rightTotalHeight).toBeCloseTo(0.3, 1);
    expect(explorerRect.height / rightTotalHeight).toBeCloseTo(0.7, 1);
    expect(Math.abs(expressionRect.top - resultRect.top)).toBeLessThanOrEqual(
      2
    );

    // Exact "Selected value" heading above a read-only code editor in the top-right pane,
    // with vertical and horizontal spacing matching the "Expression result" section.
    const explorerHeading = explorerPane.querySelector("span, p, div");
    expect(explorerHeading?.textContent).toBe("Selected value");
    const explorerEditor =
      explorerPane.querySelector<HTMLElement>('[role="textbox"]')!;
    expect(explorerEditor).not.toBeNull();
    expect(explorerEditor.getAttribute("aria-label")).toBe("Selected value");
    expect(explorerEditor.getAttribute("contenteditable")).toBe("false");

    const explorerStyle = getComputedStyle(explorerPane);
    const resultStyle = getComputedStyle(resultPane);
    expect(explorerStyle.paddingTop).toBe(resultStyle.paddingTop);
    expect(explorerStyle.paddingBottom).toBe(resultStyle.paddingBottom);
    expect(explorerStyle.paddingLeft).toBe(resultStyle.paddingLeft);
    expect(explorerStyle.paddingRight).toBe(resultStyle.paddingRight);
    expect(explorerStyle.rowGap).toBe(resultStyle.rowGap);

    // Exact "Expression result" heading above a read-only code editor in the bottom-right pane.
    const resultHeading = resultPane.querySelector("span, p, div");
    expect(resultHeading?.textContent).toBe("Expression result");
    const resultEditor =
      resultPane.querySelector<HTMLElement>('[role="textbox"]')!;
    expect(resultEditor).not.toBeNull();
    expect(resultEditor.getAttribute("aria-label")).toBe("Expression result");
    expect(resultEditor.getAttribute("contenteditable")).toBe("false");
    expect(resultEditor.textContent).toContain('"query": "shoes"');
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

test("shows a blurred fake caret at the retained insertion position only in the binding dialog editor", async () => {
  await withOpenBindingPopover(
    {
      first: { title: "Alpha" },
      second: { title: "Beta" },
    },
    async ({ dialog }) => {
      const expressionPane = dialog.querySelector<HTMLElement>(
        '[data-panel="expression"]'
      )!;
      const editor = getExpressionEditor(dialog);
      const view = EditorView.findFromDOM(editor)!;
      const getBlurredCaretLayer = () =>
        expressionPane.querySelector<HTMLElement>(".cm-blurredCaretLayer");
      const getCursorLayer = () =>
        expressionPane.querySelector<HTMLElement>(".cm-cursorLayer");

      // Focused editor hides the fake caret and uses CodeMirror's cursor blink.
      await act(async () => {
        view.focus();
        view.dispatch({ selection: { anchor: 5 } });
      });
      await vi.waitFor(() => {
        expect(view.hasFocus).toBe(true);
        expect(view.dom.classList.contains("cm-focused")).toBe(true);
        expect(expressionPane.querySelector(".cm-blurredCaret")).toBeNull();
      });
      const focusedBlurredLayer = getBlurredCaretLayer()!;
      expect(focusedBlurredLayer).not.toBeNull();
      expect(getComputedStyle(focusedBlurredLayer).display).toBe("none");
      expect(getComputedStyle(focusedBlurredLayer).animationName).toBe("none");
      const focusedCursorLayerStyle = getComputedStyle(getCursorLayer()!);
      const focusedCursorBlink = {
        duration: focusedCursorLayerStyle.animationDuration,
        timingFunction: focusedCursorLayerStyle.animationTimingFunction,
        iterationCount: focusedCursorLayerStyle.animationIterationCount,
      };

      // Blurring by clicking a variable row shows the blinking fake caret at the retained position.
      const secondRow = Array.from(
        getVariablesPane(dialog).querySelectorAll<HTMLButtonElement>(
          "[data-tree-button]"
        )
      ).find((button) => button.textContent === "second")!;
      await act(async () => {
        await userEvent.click(secondRow);
      });
      const caretAt5 = await vi.waitFor(() => {
        expect(view.hasFocus).toBe(false);
        expect(view.dom.classList.contains("cm-focused")).toBe(false);
        const caret =
          expressionPane.querySelector<HTMLElement>(".cm-blurredCaret");
        expect(caret).not.toBeNull();
        return caret!;
      });
      const blurredLayerStyle = getComputedStyle(focusedBlurredLayer);
      expect(blurredLayerStyle.display).not.toBe("none");
      expect(["cm-blink", "cm-blink2"]).toContain(
        blurredLayerStyle.animationName
      );
      expect(blurredLayerStyle.animationDuration).toBe(
        focusedCursorBlink.duration
      );
      expect(blurredLayerStyle.animationTimingFunction).toBe(
        focusedCursorBlink.timingFunction
      );
      expect(blurredLayerStyle.animationIterationCount).toBe(
        focusedCursorBlink.iterationCount
      );
      const rectAt5 = caretAt5.getBoundingClientRect();
      const expectedCoordsAt5 = view.coordsAtPos(5);
      expect(expectedCoordsAt5).not.toBeNull();
      expect(
        Math.abs(rectAt5.left - expectedCoordsAt5!.left)
      ).toBeLessThanOrEqual(2);

      // Moving the retained insertion position moves the fake caret and restarts its blink cycle.
      const blinkNameBeforeMove = focusedBlurredLayer.style.animationName;
      await act(async () => {
        view.dispatch({ selection: { anchor: 0 } });
      });
      const caretAt0 = await vi.waitFor(() => {
        const caret =
          expressionPane.querySelector<HTMLElement>(".cm-blurredCaret");
        expect(caret).not.toBeNull();
        expect(caret!.getBoundingClientRect().left).toBeLessThan(rectAt5.left);
        return caret!;
      });
      expect(caretAt0).not.toBeNull();
      expect(focusedBlurredLayer.style.animationName).not.toBe(
        blinkNameBeforeMove
      );
      expect(["cm-blink", "cm-blink2"]).toContain(
        focusedBlurredLayer.style.animationName
      );

      // Refocusing without dispatching a transaction still hides the fake caret once
      // CodeMirror completes its asynchronous focus update, and insertion at the retained position works.
      await act(async () => {
        view.focus();
      });
      await vi.waitFor(() => {
        expect(view.hasFocus).toBe(true);
        expect(view.dom.classList.contains("cm-focused")).toBe(true);
        expect(expressionPane.querySelector(".cm-blurredCaret")).toBeNull();
        expect(getComputedStyle(focusedBlurredLayer).display).toBe("none");
        expect(getComputedStyle(focusedBlurredLayer).animationName).toBe(
          "none"
        );
      });

      await clickTreeInsertButton(secondRow);
      expect(view.state.doc.toString()).toBe("secondfirst.title");
    }
  );

  // Standalone ExpressionEditor without opt-in prop must not show a blurred caret.
  const standaloneContainer = document.createElement("div");
  document.body.appendChild(standaloneContainer);
  const standaloneRoot = createRoot(standaloneContainer);
  try {
    await act(async () => {
      standaloneRoot.render(
        <ExpressionEditor
          value="plain"
          maximizable={false}
          onChange={() => {}}
          onChangeComplete={() => {}}
        />
      );
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve())
      );
    });
    expect(standaloneContainer.querySelector(".cm-blurredCaret")).toBeNull();
  } finally {
    await act(async () => standaloneRoot.unmount());
    standaloneContainer.remove();
  }
});

test("collapses same-parent root and nested siblings when opening nodes in BindingVariablesTree", async () => {
  await withOpenBindingPopover(
    {
      first: {
        title: "Alpha",
        branchA: { leafA: 1 },
        branchB: { leafB: 2 },
      },
      second: {
        nested: { value: "Beta" },
      },
    },
    async ({ dialog, getVariableRowNames }) => {
      const clickToggleFor = async (
        label: string,
        action: "Expand" | "Collapse"
      ) => {
        const row = Array.from(
          getVariablesPane(dialog).querySelectorAll<HTMLButtonElement>(
            "[data-tree-button]"
          )
        ).find((button) => button.textContent === label)!;
        const toggle = row.parentElement!.querySelector<HTMLButtonElement>(
          `button[aria-label="${action}"]`
        )!;
        expect(toggle).not.toBeNull();
        await act(async () => {
          await userEvent.click(toggle);
        });
      };

      // `first` is initially expanded because initial value is `first.title`.
      expect(getVariableRowNames()).toContain("branchA");
      expect(getVariableRowNames()).toContain("branchB");

      // Expand nested sibling branchA, then branchB -> branchA collapses, first stays open.
      await clickToggleFor("branchA", "Expand");
      expect(getVariableRowNames()).toContain("leafA");

      await clickToggleFor("branchB", "Expand");
      expect(getVariableRowNames()).toContain("leafB");
      expect(getVariableRowNames()).not.toContain("leafA");
      expect(getVariableRowNames()).toContain("branchA");

      // Expand root sibling `second` -> root `first` collapses.
      await clickToggleFor("second", "Expand");
      expect(getVariableRowNames()).toContain("nested");
      expect(getVariableRowNames()).not.toContain("branchA");
      expect(getVariableRowNames()).not.toContain("branchB");
    }
  );
});

test("live-evaluates Result pane for success, syntax/runtime errors, and async promise settlement/rejection without unhandled rejections", async () => {
  let resolveSlow!: (value: unknown) => void;
  let rejectFailing!: (reason?: unknown) => void;
  let resolveAsyncUser!: (value: unknown) => void;
  let rejectAsyncNested!: (reason?: unknown) => void;
  let rejectStaleNested!: (reason?: unknown) => void;
  const slowPromise = new Promise((resolve) => {
    resolveSlow = resolve;
  });
  const failingPromise = new Promise((_resolve, reject) => {
    rejectFailing = reject;
  });
  const asyncUserPromise = new Promise((resolve) => {
    resolveAsyncUser = resolve;
  });
  const asyncNestedFailingPromise = new Promise((_resolve, reject) => {
    rejectAsyncNested = reject;
  });
  const staleNestedFailingPromise = new Promise((_resolve, reject) => {
    rejectStaleNested = reject;
  });

  const unhandledRejections: unknown[] = [];
  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    unhandledRejections.push(event.reason);
  };
  window.addEventListener("unhandledrejection", onUnhandledRejection);

  try {
    await withOpenBindingPopover(
      {
        first: {
          title: "Alpha",
          count: 2,
          get boom() {
            throw new Error("Getter exploded");
          },
        },
        count: 42,
        slow: slowPromise,
        failing: failingPromise,
        asyncUser: asyncUserPromise,
        asyncNestedFailing: asyncNestedFailingPromise,
        staleNestedFailing: staleNestedFailingPromise,
      },
      async ({ dialog }) => {
        const editor = getExpressionEditor(dialog);
        const view = EditorView.findFromDOM(editor)!;
        const resultPane = getResultPane(dialog);
        const getResultText = () =>
          resultPane.querySelector<HTMLElement>('[role="textbox"]')
            ?.textContent ?? "";

        // Initial valid expression live-renders formatted JSON.
        expect(getResultText()).toBe('"Alpha"');
        expect(resultPane.querySelector('[data-invalid="true"]')).toBeNull();

        // Live update on edit without blurring.
        await act(async () => {
          view.dispatch({
            changes: {
              from: 0,
              to: view.state.doc.length,
              insert: "first.count + 40",
            },
          });
        });
        expect(getResultText()).toBe("42");

        // Type-based method error on numeric variable matches ExpressionEditor lint.
        await act(async () => {
          view.dispatch({
            changes: {
              from: 0,
              to: view.state.doc.length,
              insert: "count.toUpperCase()",
            },
          });
        });
        expect(
          resultPane.querySelector('[data-invalid="true"]')
        ).not.toBeNull();
        expect(getResultText()).toBe('"toUpperCase" function is not supported');

        // Syntax error displays in Result pane with invalid state.
        await act(async () => {
          view.dispatch({
            changes: {
              from: 0,
              to: view.state.doc.length,
              insert: "first.count +",
            },
          });
        });
        expect(
          resultPane.querySelector('[data-invalid="true"]')
        ).not.toBeNull();
        expect(getResultText().length).toBeGreaterThan(0);

        // Runtime error displays in Result pane with invalid state.
        await act(async () => {
          view.dispatch({
            changes: {
              from: 0,
              to: view.state.doc.length,
              insert: "first.boom",
            },
          });
        });
        expect(
          resultPane.querySelector('[data-invalid="true"]')
        ).not.toBeNull();
        expect(getResultText()).toBe("Getter exploded");

        // Async promise shows Loading... then displays rejection safely.
        await act(async () => {
          view.dispatch({
            changes: {
              from: 0,
              to: view.state.doc.length,
              insert: "failing",
            },
          });
        });
        expect(getResultText()).toBe("Loading...");

        await act(async () => {
          rejectFailing(new Error("Async boom"));
          await Promise.resolve();
        });
        expect(
          resultPane.querySelector('[data-invalid="true"]')
        ).not.toBeNull();
        expect(getResultText()).toBe("Async boom");

        // Nested async member access resolves PromiseLike before evaluating `.name`.
        await act(async () => {
          view.dispatch({
            changes: {
              from: 0,
              to: view.state.doc.length,
              insert: "asyncUser.name",
            },
          });
        });
        expect(getResultText()).toBe("Loading...");

        await act(async () => {
          resolveAsyncUser({ name: "Ada" });
          await Promise.resolve();
          await Promise.resolve();
        });
        expect(resultPane.querySelector('[data-invalid="true"]')).toBeNull();
        expect(getResultText()).toBe('"Ada"');

        // Nested async rejection displays error in Result pane safely.
        await act(async () => {
          view.dispatch({
            changes: {
              from: 0,
              to: view.state.doc.length,
              insert: "asyncNestedFailing.name",
            },
          });
        });
        expect(getResultText()).toBe("Loading...");

        await act(async () => {
          rejectAsyncNested(new Error("Nested async boom"));
          await Promise.resolve();
          await Promise.resolve();
        });
        expect(
          resultPane.querySelector('[data-invalid="true"]')
        ).not.toBeNull();
        expect(getResultText()).toBe("Nested async boom");

        // Stale async resolution after switching expressions must not overwrite newer result.
        await act(async () => {
          view.dispatch({
            changes: {
              from: 0,
              to: view.state.doc.length,
              insert: "slow",
            },
          });
        });
        expect(getResultText()).toBe("Loading...");

        await act(async () => {
          view.dispatch({
            changes: {
              from: 0,
              to: view.state.doc.length,
              insert: "first.title",
            },
          });
        });
        expect(getResultText()).toBe('"Alpha"');

        await act(async () => {
          resolveSlow("stale-value");
          await Promise.resolve();
          await Promise.resolve();
        });
        expect(getResultText()).toBe('"Alpha"');

        // Stale async rejection after switching expressions must not overwrite newer result or trigger unhandledrejection.
        await act(async () => {
          view.dispatch({
            changes: {
              from: 0,
              to: view.state.doc.length,
              insert: "staleNestedFailing.name",
            },
          });
        });
        expect(getResultText()).toBe("Loading...");

        await act(async () => {
          view.dispatch({
            changes: {
              from: 0,
              to: view.state.doc.length,
              insert: "first.title",
            },
          });
        });
        expect(getResultText()).toBe('"Alpha"');

        await act(async () => {
          rejectStaleNested(new Error("Stale async boom"));
          await Promise.resolve();
          await Promise.resolve();
        });
        expect(resultPane.querySelector('[data-invalid="true"]')).toBeNull();
        expect(getResultText()).toBe('"Alpha"');
      }
    );

    // ExpressionSyntaxError story renders syntax error in Result pane.
    const storyContainer = document.createElement("div");
    document.body.appendChild(storyContainer);
    const storyRoot = createRoot(storyContainer);
    try {
      await act(async () => {
        storyRoot.render(
          <TooltipProvider>
            <ExpressionSyntaxErrorStory />
          </TooltipProvider>
        );
      });
      const storyDialog = await vi.waitFor(() => {
        const element = document.querySelector<HTMLElement>('[role="dialog"]');
        expect(element).not.toBeNull();
        return element!;
      });
      const storyResultPane = getResultPane(storyDialog);
      expect(
        storyResultPane.querySelector('[data-invalid="true"]')
      ).not.toBeNull();
    } finally {
      await act(async () => storyRoot.unmount());
      storyContainer.remove();
    }

    expect(unhandledRejections).toEqual([]);
  } finally {
    window.removeEventListener("unhandledrejection", onUnhandledRejection);
  }
});

test("keeps dialog and binding intact when Reset binding rejects during expression evaluation", async () => {
  const failingId = encodeDataSourceVariable("failing-reset");
  const failingPromise = Promise.reject(new Error("Reset evaluation failed"));
  // Avoid unhandled rejection before BindingPopover attaches its handlers.
  failingPromise.catch(() => {});

  const unhandledRejections: unknown[] = [];
  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    unhandledRejections.push(event.reason);
  };
  window.addEventListener("unhandledrejection", onUnhandledRejection);

  const previousMode = $builderMode.get();
  const onRemove = vi.fn();
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);

  try {
    $builderMode.set("design");
    await act(async () => {
      root.render(
        <TooltipProvider>
          <BindingPopover
            scope={{ [failingId]: failingPromise }}
            aliases={new Map([[failingId, "failing"]])}
            variant="bound"
            value={failingId}
            onChange={() => {}}
            onRemove={onRemove}
          />
        </TooltipProvider>
      );
    });

    const trigger = container.querySelector<HTMLButtonElement>(
      'button[data-variant="bound"]'
    );
    expect(trigger).not.toBeNull();
    await act(async () => {
      trigger!.click();
    });

    const dialog = await vi.waitFor(() => {
      const element = document.querySelector<HTMLElement>('[role="dialog"]');
      expect(element).not.toBeNull();
      return element!;
    });

    const resetButton = dialog.querySelector<HTMLButtonElement>(
      'button[aria-label="Reset binding"]'
    );
    expect(resetButton).not.toBeNull();
    expect(resetButton!.disabled).toBe(false);

    await act(async () => {
      resetButton!.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onRemove).not.toHaveBeenCalled();
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(unhandledRejections).toEqual([]);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    $builderMode.set(previousMode);
    window.removeEventListener("unhandledrejection", onUnhandledRejection);
  }
});

test("exposes accessible read-only, live, busy, and invalid semantics on the Result textbox and settles nested PromiseLike values safely", async () => {
  let resolveNested!: (value: string) => void;
  const nestedPending = new Promise<string>((resolve) => {
    resolveNested = resolve;
  });
  let rejectNested!: (reason?: unknown) => void;
  const nestedFailing = new Promise<string>((_resolve, reject) => {
    rejectNested = reject;
  });

  const unhandledRejections: unknown[] = [];
  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    unhandledRejections.push(event.reason);
  };
  window.addEventListener("unhandledrejection", onUnhandledRejection);

  try {
    await withOpenBindingPopover(
      {
        first: {
          title: "Ready",
        },
        box: {
          label: "Ready",
          pending: nestedPending,
          failing: nestedFailing,
        },
      },
      async ({ dialog }) => {
        const editor = getExpressionEditor(dialog);
        const view = EditorView.findFromDOM(editor)!;
        const resultPane = getResultPane(dialog);
        const getResultTextbox = () => {
          const textbox =
            resultPane.querySelector<HTMLElement>('[role="textbox"]');
          expect(textbox).not.toBeNull();
          return textbox!;
        };
        const getResultText = () =>
          EditorView.findFromDOM(getResultTextbox())!.state.doc.toString();

        // Valid state: read-only, live, not busy, not invalid.
        const textbox = getResultTextbox();
        expect(textbox.getAttribute("aria-label")).toBe("Expression result");
        expect(textbox.getAttribute("aria-readonly")).toBe("true");
        expect(textbox.getAttribute("aria-live")).toBe("polite");
        expect(textbox.getAttribute("aria-atomic")).toBe("true");
        expect(textbox.getAttribute("aria-invalid")).toBeNull();
        expect(textbox.getAttribute("aria-busy")).toBeNull();
        expect(getResultText()).toBe('"Ready"');

        // Nested PromiseLike pending -> busy=true, then resolves cleanly.
        await act(async () => {
          view.dispatch({
            changes: {
              from: 0,
              to: view.state.doc.length,
              insert: "box.pending",
            },
          });
        });
        expect(getResultText()).toBe("Loading...");
        expect(getResultTextbox().getAttribute("aria-busy")).toBe("true");
        expect(getResultTextbox().getAttribute("aria-invalid")).toBeNull();

        await act(async () => {
          resolveNested("Nested OK");
          await Promise.resolve();
          await Promise.resolve();
        });
        expect(getResultText()).toBe('"Nested OK"');
        expect(getResultTextbox().getAttribute("aria-busy")).toBeNull();
        expect(getResultTextbox().getAttribute("aria-invalid")).toBeNull();

        // Nested PromiseLike rejecting with empty string -> invalid=true with non-empty fallback.
        await act(async () => {
          view.dispatch({
            changes: {
              from: 0,
              to: view.state.doc.length,
              insert: "box.failing",
            },
          });
        });
        expect(getResultTextbox().getAttribute("aria-busy")).toBe("true");

        await act(async () => {
          rejectNested("");
          await Promise.resolve();
          await Promise.resolve();
        });
        expect(getResultTextbox().getAttribute("aria-busy")).toBeNull();
        expect(getResultTextbox().getAttribute("aria-invalid")).toBe("true");
        expect(getResultText()).toBe("Expression evaluation failed");

        // Returning to a valid expression clears aria-invalid.
        await act(async () => {
          view.dispatch({
            changes: {
              from: 0,
              to: view.state.doc.length,
              insert: "box.label",
            },
          });
        });
        expect(getResultTextbox().getAttribute("aria-invalid")).toBeNull();
        expect(getResultText()).toBe('"Ready"');
      }
    );

    expect(unhandledRejections).toEqual([]);
  } finally {
    window.removeEventListener("unhandledrejection", onUnhandledRejection);
  }
});
