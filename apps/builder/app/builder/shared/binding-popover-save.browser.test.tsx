import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import { EditorView } from "@codemirror/view";
import { expect, test, vi } from "vitest";
import { TooltipProvider } from "@webstudio-is/design-system";
import { $builderMode } from "~/shared/nano-states";
import { BindingPopover } from "./binding-popover";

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
      "collection.data + suffixcollection.data"
    );
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();

    act(() => {
      view.contentDOM.blur();
    });

    expect(onChange).toHaveBeenCalledExactlyOnceWith(
      "collection.data + suffixcollection.data"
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

    // Variable list shows names only without value previews or removed headings.
    expect(dialog!.textContent).not.toContain("Variables");
    expect(dialog!.textContent).not.toContain("Preview");

    // Expand nested system.search object.
    const searchTreeButton = Array.from(
      dialog!.querySelectorAll<HTMLButtonElement>("[data-tree-button]")
    ).find((button) => button.textContent?.startsWith("search"));
    expect(searchTreeButton).toBeDefined();

    const expandSearchButton =
      searchTreeButton!.parentElement?.querySelector<HTMLButtonElement>(
        'button[aria-label="Expand"]'
      );
    expect(expandSearchButton).toBeDefined();

    await act(async () => {
      expandSearchButton!.click();
    });

    // Select child value under system.search.
    const queryTreeButton = Array.from(
      dialog!.querySelectorAll<HTMLButtonElement>("[data-tree-button]")
    ).find((button) => button.textContent?.startsWith("query"));
    expect(queryTreeButton).toBeDefined();

    await act(async () => {
      queryTreeButton!.click();
    });

    expect(view.state.doc.toString()).toBe("system.search.query");

    act(() => {
      view.contentDOM.blur();
    });

    expect(onChange).toHaveBeenCalledExactlyOnceWith("system.search.query");
  } finally {
    await act(async () => root.unmount());
    $builderMode.set(previousMode);
    container.remove();
    vi.unstubAllGlobals();
  }
});
