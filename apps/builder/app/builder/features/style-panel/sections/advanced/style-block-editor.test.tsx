import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { userEvent } from "@vitest/browser/context";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { CompletionContext } from "@codemirror/autocomplete";
import { getSearchQuery } from "@codemirror/search";
import { TooltipProvider } from "@webstudio-is/design-system";
import { $availableVariables } from "../../shared/model";
import { parseStyleInput } from "~/builder/shared/css-editor/parse-style-input";
import type { ApplyChanges } from "~/builder/shared/css-editor/style-block-parse";
import type { ApplyKeyframesChanges } from "./keyframes-css";
import type { KeyframesValue } from "@webstudio-is/css-engine";
import type { ComputedStyleDecl } from "~/shared/style-object-model";
import {
  formatStyleSources,
  getProtectedStyleSourceRanges,
  getStyleSourceGroups,
  parseKeyframesStyleGroup,
  parseLocalStyleGroup,
} from "./style-block-sources";
import { StyleBlockEditor } from "./style-block-editor";
import {
  parseBlock,
  cssBlockLanguage,
  blockCompletionSource,
} from "~/builder/shared/css-editor/style-block-parse";
import { createColorSwatches } from "~/builder/shared/css-editor/style-block-colors";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let colorView: EditorView | undefined;

afterEach(() => {
  colorView?.destroy();
  colorView = undefined;
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

test("shows swatches only for color values and mounts one picker on demand", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const doc = [
    "font-family: red;",
    "animation-name: blue;",
    "color: red;",
    "background: linear-gradient(red, blue);",
    "box-shadow: 0 0 #000;",
    "--brand: #fff;",
  ].join("\n");
  act(() => {
    colorView = new EditorView({
      parent: container,
      state: EditorState.create({
        doc,
        extensions: [cssBlockLanguage, createColorSwatches(() => {})],
      }),
    });
  });
  await vi.waitFor(() => {
    expect(container.querySelectorAll("button[aria-label]")).toHaveLength(5);
  });
  const lines = container.querySelectorAll(".cm-line");
  expect(lines[0].querySelector("button")).toBeNull();
  expect(lines[1].querySelector("button")).toBeNull();
  expect(lines[2].querySelector("button")).not.toBeNull();
  expect(container.querySelectorAll("color-input")).toHaveLength(0);

  await act(async () => {
    await userEvent.click(container.querySelectorAll("button[aria-label]")[0]);
  });
  await vi.waitFor(() => {
    expect(container.querySelectorAll("color-input")).toHaveLength(1);
  });

  act(() => {
    container.querySelector("color-input")?.dispatchEvent(new Event("close"));
  });
  await vi.waitFor(() => {
    expect(container.querySelectorAll("color-input")).toHaveLength(0);
  });
  await act(async () => {
    await userEvent.click(container.querySelectorAll("button[aria-label]")[1]);
  });
  await vi.waitFor(() => {
    expect(container.querySelectorAll("color-input")).toHaveLength(1);
  });
});

test("the picker replaces only its color token", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const onComplete = vi.fn();
  act(() => {
    colorView = new EditorView({
      parent: container,
      state: EditorState.create({
        doc: "box-shadow: 0 0 red; color: blue;",
        extensions: [cssBlockLanguage, createColorSwatches(onComplete)],
      }),
    });
  });
  await vi.waitFor(() => {
    expect(container.querySelectorAll("button[aria-label]")).toHaveLength(2);
  });
  await act(async () => {
    await userEvent.click(container.querySelector("button[aria-label]")!);
  });
  const picker = await vi.waitFor(() => {
    const element = container.querySelector("color-input");
    expect(element).not.toBeNull();
    return element!;
  });
  act(() => {
    picker.dispatchEvent(new Event("open"));
    picker.dispatchEvent(
      new CustomEvent("change", {
        detail: { value: "#00ff00", colorspace: "hex" },
      })
    );
    document.dispatchEvent(new Event("pointerup"));
    picker.dispatchEvent(new Event("close"));
  });
  expect(colorView?.state.doc.toString()).toBe(
    "box-shadow: 0 0 #00ff00; color: blue;"
  );
  expect(container.querySelectorAll("color-input")).toHaveLength(0);
  expect(onComplete).toHaveBeenCalledOnce();
});

test("read-only blocks show color thumbs without opening a picker", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  act(() => {
    colorView = new EditorView({
      parent: container,
      state: EditorState.create({
        doc: "color: red;",
        extensions: [
          cssBlockLanguage,
          EditorState.readOnly.of(true),
          createColorSwatches(() => {}),
        ],
      }),
    });
  });
  await vi.waitFor(() => {
    expect(container.querySelectorAll("span[aria-label]")).toHaveLength(1);
  });
  expect(
    container.querySelectorAll("button[aria-label], color-input")
  ).toHaveLength(0);
});

test("keeps hidden and uploaded image layers when editing a gradient", async () => {
  const background = parseStyleInput(
    "background-image: url(example.png), linear-gradient(red, blue)",
    new Map()
  ).styleMap.get("background-image");
  if (background?.type !== "layers") {
    throw new Error("Expected layered background");
  }
  const uploaded = {
    type: "image" as const,
    value: { type: "asset" as const, value: "uploaded-image" },
  };
  const hidden = {
    type: "image" as const,
    value: { type: "asset" as const, value: "hidden-image" },
    hidden: true,
  };
  const stored = {
    ...background,
    value: [uploaded, background.value[1], hidden],
  };
  let changes: ApplyChanges | undefined;
  const container = render(
    <StyleBlockEditor
      inline
      declarations={[{ property: "background-image", value: stored }]}
      sourceDeclarations={[]}
      readonly={false}
      onApplyDocument={({ styles }) => {
        changes = styles;
        return { appliedStyles: styles.newStyles };
      }}
    />
  );
  const view = EditorView.findFromDOM(container.querySelector(".cm-content")!);
  expect(view).not.toBeNull();
  const before = view!.state.doc.toString();
  const from = before.indexOf("red");
  expect(from).toBeGreaterThan(-1);
  act(() => {
    view!.dispatch({ changes: { from, to: from + 3, insert: "green" } });
    view!.contentDOM.focus();
    view!.contentDOM.blur();
  });
  expect(changes?.newStyles.get("background-image")).toEqual({
    ...stored,
    value: [
      uploaded,
      expect.objectContaining({ value: expect.stringContaining("green") }),
      hidden,
    ],
  });
});

const declarations = Array.from(
  parseStyleInput("margin: 0; border: 1px solid red", new Map()).styleMap,
  ([property, value]) => ({ property, value })
);
const sourceDeclarations = [
  {
    property: "background-color" as const,
    source: { name: "remote" as const },
    cascadedValue: { type: "keyword" as const, value: "blue" },
    computedValue: { type: "keyword" as const, value: "blue" },
    usedValue: { type: "keyword" as const, value: "blue" },
  },
];

const render = (content: React.ReactNode) => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(<TooltipProvider>{content}</TooltipProvider>));
  return container;
};

test("inline Advanced editor renders stored longhands as editable shorthands", async () => {
  const container = render(
    <StyleBlockEditor
      inline
      declarations={declarations}
      sourceDeclarations={[]}
      readonly={false}
      onApplyDocument={() => {}}
    />
  );
  await vi.waitFor(() => {
    const content = container.querySelector(".cm-content")?.textContent;
    expect(content).toContain("margin:");
    expect(content).toContain("border:");
    expect(content).not.toContain("margin-top:");
  });
});

test("centered Local editor renders stored longhands as editable shorthands", async () => {
  render(
    <StyleBlockEditor
      declarations={declarations}
      sourceDeclarations={[]}
      readonly={false}
      open
      onOpenChange={() => {}}
      onApplyDocument={() => {}}
    />
  );
  await vi.waitFor(() => {
    const content = document.querySelector(".cm-content")?.textContent;
    expect(content).toContain("margin:");
    expect(content).toContain("border:");
  });
});

test.each(["inline", "centered"])(
  "%s editor explains protected source headings without changing them",
  async (mode) => {
    const props = {
      declarations,
      sourceDeclarations,
      readonly: false,
      onApplyDocument: () => {},
    };
    const container = render(
      mode === "inline" ? (
        <StyleBlockEditor {...props} inline />
      ) : (
        <StyleBlockEditor {...props} open onOpenChange={() => {}} />
      )
    );
    const editor = await vi.waitFor(() => {
      const element = (
        mode === "inline" ? container : document
      ).querySelector<HTMLElement>(".cm-content");
      expect(element).not.toBeNull();
      return element!;
    });
    const view = EditorView.findFromDOM(editor)!;
    const before = view.state.doc.toString();
    act(() => {
      view.dispatch({ changes: { from: 0, to: 1 } });
    });
    expect(view.state.doc.toString()).toBe(before);
    await vi.waitFor(() => {
      expect(
        document.querySelector(".cm-style-block-blocked-tooltip")?.textContent
      ).toContain("This heading marks a style source and cannot be changed.");
      expect(document.querySelector("[aria-live]")?.textContent).toContain(
        "This heading marks a style source and cannot be changed."
      );
    });
    const remoteHeading = before.indexOf("/* Cascaded or inherited */");
    act(() => {
      view.dispatch({
        changes: { from: remoteHeading, to: remoteHeading + 1 },
      });
    });
    expect(view.state.doc.toString()).toBe(before);
    expect(
      document.querySelector(".cm-style-block-blocked-tooltip")?.textContent
    ).toContain("This heading marks a style source and cannot be changed.");
    const remoteDeclaration = before.indexOf("background-color:");
    act(() => {
      view.dispatch({
        changes: { from: remoteDeclaration, to: remoteDeclaration + 1 },
      });
    });
    expect(view.state.doc.toString()).toBe(before);
    expect(
      document.querySelector(".cm-style-block-blocked-tooltip")?.textContent
    ).toContain("This declaration comes from another source.");
  }
);

test("centered search finds every source and keeps Local editable", async () => {
  render(
    <StyleBlockEditor
      declarations={Array.from(
        parseStyleInput("color: red", new Map()).styleMap,
        ([property, value]) => ({ property, value })
      )}
      sourceDeclarations={sourceDeclarations}
      readonly={false}
      open
      onOpenChange={() => {}}
      onApplyDocument={() => {}}
    />
  );
  const trigger = document.querySelector<HTMLButtonElement>(
    '[data-floating-panel] button[aria-label="Search styles"]'
  );
  expect(trigger).not.toBeNull();
  expect(
    document.querySelector("[data-floating-panel] input[type=text]")
  ).toBeNull();
  await act(async () => {
    await userEvent.click(trigger!);
  });
  const input = document.querySelector<HTMLInputElement>("input[type=text]");
  expect(input).not.toBeNull();
  expect(document.activeElement).toBe(input);
  await act(async () => {
    await userEvent.type(input!, "color");
  });
  const editor = document.querySelector<HTMLElement>(".cm-content")!;
  const view = EditorView.findFromDOM(editor)!;
  expect(getSearchQuery(view.state).search).toBe("color");
  expect(document.querySelectorAll(".cm-style-searchMatch")).toHaveLength(2);
  const firstMatch = view.state.selection.main.from;
  const next = document.querySelector<HTMLButtonElement>(
    'button[aria-label="Next match"]'
  );
  expect(next?.disabled).toBe(false);
  await act(async () => {
    await userEvent.click(next!);
  });
  expect(view.state.selection.main.from).toBeGreaterThan(firstMatch);
  const previous = document.querySelector<HTMLButtonElement>(
    'button[aria-label="Previous match"]'
  );
  await act(async () => {
    await userEvent.click(previous!);
  });
  expect(view.state.selection.main.from).toBe(firstMatch);
  const localValue = view.state.doc.toString().indexOf("red");
  act(() => {
    view.dispatch({
      changes: { from: localValue, to: localValue + 3, insert: "green" },
    });
  });
  expect(view.state.doc.toString()).toContain("green");
});

test("centered search starts empty each time the dialog opens", async () => {
  const dialog = (open: boolean) => (
    <TooltipProvider>
      <StyleBlockEditor
        declarations={declarations}
        sourceDeclarations={sourceDeclarations}
        readonly={false}
        open={open}
        onOpenChange={() => {}}
        onApplyDocument={() => {}}
      />
    </TooltipProvider>
  );
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(dialog(true)));
  const trigger = document.querySelector<HTMLButtonElement>(
    '[data-floating-panel] button[aria-label="Search styles"]'
  )!;
  await act(async () => {
    await userEvent.click(trigger);
  });
  const input = document.querySelector<HTMLInputElement>("input[type=text]")!;
  await act(async () => {
    await userEvent.type(input, "color");
  });
  expect(input.value).toBe("color");
  act(() => root?.render(dialog(false)));
  act(() => root?.render(dialog(true)));
  await act(async () => {
    await userEvent.click(
      document.querySelector<HTMLButtonElement>(
        '[data-floating-panel] button[aria-label="Search styles"]'
      )!
    );
  });
  const reopenedInput =
    document.querySelector<HTMLInputElement>("input[type=text]")!;
  expect(reopenedInput.value).toBe("");
  const view = EditorView.findFromDOM(
    document.querySelector<HTMLElement>(".cm-content")!
  )!;
  expect(getSearchQuery(view.state).search).toBe("");
});

test.each(["metaKey", "ctrlKey"] as const)(
  "%s+F opens the centered editor search",
  (modifier) => {
    render(
      <StyleBlockEditor
        declarations={declarations}
        sourceDeclarations={sourceDeclarations}
        readonly={false}
        open
        onOpenChange={() => {}}
        onApplyDocument={() => {}}
      />
    );
    const editor = document.querySelector<HTMLElement>(".cm-content")!;
    const event = new KeyboardEvent("keydown", {
      key: "f",
      [modifier]: true,
      bubbles: true,
      cancelable: true,
    });
    act(() => editor.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true);
    expect(
      document.querySelector<HTMLInputElement>("input[type=text]")
    ).not.toBeNull();
  }
);

test("Cmd+F opens search from the centered dialog header", () => {
  render(
    <StyleBlockEditor
      declarations={declarations}
      sourceDeclarations={sourceDeclarations}
      readonly={false}
      open
      onOpenChange={() => {}}
      onApplyDocument={() => {}}
    />
  );
  const headerButton = document.querySelector<HTMLButtonElement>(
    '[data-floating-panel] button[aria-label="Expand"]'
  )!;
  const event = new KeyboardEvent("keydown", {
    key: "f",
    metaKey: true,
    bubbles: true,
    cancelable: true,
  });
  act(() => headerButton.dispatchEvent(event));
  expect(event.defaultPrevented).toBe(true);
  expect(
    document.querySelector<HTMLInputElement>("input[type=text]")
  ).not.toBeNull();
});

test("closing the centered search clears its query", async () => {
  render(
    <StyleBlockEditor
      declarations={declarations}
      sourceDeclarations={sourceDeclarations}
      readonly={false}
      open
      onOpenChange={() => {}}
      onApplyDocument={() => {}}
    />
  );
  const trigger = document.querySelector<HTMLButtonElement>(
    '[data-floating-panel] button[aria-label="Search styles"]'
  )!;
  await act(async () => {
    await userEvent.click(trigger);
  });
  const input = document.querySelector<HTMLInputElement>("input[type=text]")!;
  await act(async () => {
    await userEvent.type(input, "color");
  });
  const view = EditorView.findFromDOM(
    document.querySelector<HTMLElement>(".cm-content")!
  )!;
  expect(getSearchQuery(view.state).search).toBe("color");
  await act(async () => {
    await userEvent.click(trigger);
  });
  expect(getSearchQuery(view.state).search).toBe("");
  await act(async () => {
    await userEvent.click(trigger);
  });
  expect(
    document.querySelector<HTMLInputElement>("input[type=text]")?.value
  ).toBe("");
});

test("Cmd+F focuses the inline editor search", () => {
  const container = render(
    <StyleBlockEditor
      inline
      declarations={declarations}
      sourceDeclarations={sourceDeclarations}
      readonly={false}
      onApplyDocument={() => {}}
    />
  );
  const editor = container.querySelector<HTMLElement>(".cm-content")!;
  const input = container.querySelector<HTMLInputElement>("input[type=text]")!;
  const event = new KeyboardEvent("keydown", {
    key: "f",
    metaKey: true,
    bubbles: true,
    cancelable: true,
  });
  act(() => editor.dispatchEvent(event));
  expect(event.defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(input);
});

test("keeps an unknown declaration as a custom property", () => {
  const parsed = parseBlock("bla: 123");
  expect(parsed.styleMap.get("--bla")).toEqual({
    type: "unit",
    unit: "number",
    value: 123,
  });
  expect(parsed.diagnostics).toEqual([]);
});

test("reports a missing separator at the next declaration", () => {
  for (const separator of [" ", "\n"]) {
    const parsed = parseBlock(`color: red${separator}background: blue`);
    expect(parsed.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          message: "Add a semicolon after the previous declaration.",
        }),
      ])
    );
  }
  expect(parseBlock("color: red;\nbackground: blue").diagnostics).toEqual([]);
});

test("reports malformed pasted CSS without saving the broken declaration", () => {
  const parsed = parseBlock("color: red }");
  expect(parsed.diagnostics.length).toBeGreaterThan(0);
  expect(parsed.styleMap.has("color")).toBe(false);
});

test("Enter adds a separator before a new declaration line", async () => {
  render(
    <StyleBlockEditor
      declarations={[]}
      sourceDeclarations={[]}
      readonly={false}
      open
      onOpenChange={() => {}}
      onApplyDocument={() => {}}
    />
  );
  const editor = document.querySelector<HTMLElement>(".cm-content");
  expect(editor).not.toBeNull();
  await act(async () => {
    await userEvent.type(editor!, "color: red{Enter}background: blue");
  });
  expect(editor?.textContent).toContain("color: red;");
  expect(editor?.textContent).toContain("background: blue");
  expect(parseBlock(editor?.textContent ?? "").diagnostics).toEqual([]);
});

test.each([
  ["opacity: --", "var(--active-opacity)"],
  ["opacity: var(--", "--active-opacity"],
])("replaces the variable prefix in %s", async (value, label) => {
  vi.spyOn($availableVariables, "get").mockReturnValue([
    { type: "var", value: "active-opacity", fallback: undefined },
  ]);
  const state = EditorState.create({
    doc: value,
    extensions: [cssBlockLanguage],
  });
  const result = await blockCompletionSource(
    $availableVariables.get(),
    new Map()
  )(new CompletionContext(state, value.length, true));
  expect(result?.from).toBe(value.length - 2);
  expect(result?.options.some((option) => option.label === label)).toBe(true);
  vi.restoreAllMocks();
});

const sampleKeyframesValue: KeyframesValue = {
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
};

test("allows editing global keyframe names freely", async () => {
  const globalContainer = render(
    <StyleBlockEditor
      inline
      declarations={[]}
      keyframes={[
        {
          property: "@keyframes fade-in-a1b2c3d4",
          value: sampleKeyframesValue,
        },
      ]}
      sourceDeclarations={[]}
      readonly={false}
      onApplyDocument={({ styles, keyframes }) => ({
        appliedStyles: styles.newStyles,
        appliedKeyframes: keyframes?.newKeyframes,
      })}
    />
  );
  const globalEditor = await vi.waitFor(() => {
    const element = globalContainer.querySelector<HTMLElement>(".cm-content");
    expect(element).not.toBeNull();
    return element!;
  });
  const globalView = EditorView.findFromDOM(globalEditor)!;
  const globalBefore = globalView.state.doc.toString();
  const globalNameFrom = globalBefore.indexOf("fade-in-a1b2c3d4");
  act(() => {
    globalView.dispatch({
      changes: {
        from: globalNameFrom,
        to: globalNameFrom + "fade-in-a1b2c3d4".length,
        insert: "renamed-global",
      },
    });
  });
  expect(globalView.state.doc.toString()).toContain(
    "@keyframes renamed-global"
  );
});

test("edits keyframes owned by the selected style source", async () => {
  const previewedKeyframes: Array<Map<string, KeyframesValue> | undefined> = [];
  let appliedKeyframes: ApplyKeyframesChanges | undefined;
  let appliedStyles: ApplyChanges | undefined;

  const container = render(
    <StyleBlockEditor
      inline
      declarations={[
        { property: "color", value: { type: "keyword", value: "red" } },
      ]}
      keyframes={[
        { property: "@keyframes fadeIn", value: sampleKeyframesValue },
      ]}
      sourceDeclarations={[
        {
          property: "@keyframes otherSourcePulse",
          source: { name: "remote", styleSourceId: "token-a" },
          cascadedValue: sampleKeyframesValue,
          computedValue: sampleKeyframesValue,
          usedValue: sampleKeyframesValue,
        },
      ]}
      readonly={false}
      onApplyDocument={({ styles, keyframes }) => {
        appliedStyles = styles;
        appliedKeyframes = keyframes;
        return {
          appliedStyles: styles.newStyles,
          appliedKeyframes: keyframes?.newKeyframes,
        };
      }}
      onPreviewDocument={(preview) => {
        previewedKeyframes.push(preview?.keyframes);
      }}
    />
  );

  const editor = await vi.waitFor(() => {
    const element = container.querySelector<HTMLElement>(".cm-content");
    expect(element).not.toBeNull();
    return element!;
  });
  const view = EditorView.findFromDOM(editor)!;
  const initialDoc = view.state.doc.toString();

  expect(initialDoc).toContain("/* Keyframes */");
  expect(initialDoc).toContain("@keyframes fadeIn {");
  expect(initialDoc).not.toContain("@keyframes otherSourcePulse");

  // Editing the owned keyframes block previews and applies cleanly without changing local styles.
  const ownedOpacityOffset = initialDoc.indexOf("opacity: 0;");
  act(() => {
    view.dispatch({
      changes: {
        from: ownedOpacityOffset,
        to: ownedOpacityOffset + "opacity: 0;".length,
        insert: "opacity: 0.25;",
      },
    });
  });
  expect(
    previewedKeyframes.at(-1)?.get("@keyframes fadeIn")?.value[0].styles.opacity
  ).toEqual({
    type: "unit",
    unit: "number",
    value: 0.25,
  });

  act(() => {
    view.contentDOM.focus();
    view.contentDOM.blur();
  });

  expect(appliedKeyframes?.canDelete).toBe(true);
  expect(
    appliedKeyframes?.newKeyframes.get("@keyframes fadeIn")?.value[0].styles
      .opacity
  ).toEqual({
    type: "unit",
    unit: "number",
    value: 0.25,
  });
  expect(appliedStyles?.newStyles.get("color")).toEqual({
    type: "keyword",
    value: "red",
  });
  expect(previewedKeyframes.at(-1)).toBeUndefined();
});

test("preserves uploaded keyframe images in preview and on commit until the declaration is removed", () => {
  const image = {
    type: "layers",
    value: [
      { type: "image", value: { type: "asset", value: "logo" } },
      { type: "image", value: { type: "url", url: "background.png" } },
    ],
  } as const;
  const property = "@keyframes fadeIn";
  let preview: KeyframesValue | undefined;
  let committed: KeyframesValue | undefined;
  const container = render(
    <StyleBlockEditor
      inline
      declarations={[]}
      keyframes={[
        {
          property,
          value: {
            type: "keyframes",
            value: [
              { offset: 1, styles: { backgroundImage: image.value[0] } },
              {
                offset: 0,
                styles: {
                  backgroundImage: { ...image, value: [...image.value] },
                  opacity: { type: "unit", unit: "number", value: 0 },
                },
              },
            ],
          },
        },
      ]}
      sourceDeclarations={[]}
      readonly={false}
      onApplyDocument={({ keyframes }) => {
        committed = keyframes?.newKeyframes.get(property);
        return { appliedKeyframes: keyframes?.newKeyframes };
      }}
      onPreviewDocument={(doc) => {
        preview = doc?.keyframes?.get(property);
      }}
    />
  );
  const view = EditorView.findFromDOM(
    container.querySelector<HTMLElement>(".cm-content")!
  )!;
  const replace = (text: string, insert: string) => {
    const from = view.state.doc.toString().indexOf(text);
    expect(from).toBeGreaterThanOrEqual(0);
    act(() =>
      view.dispatch({ changes: { from, to: from + text.length, insert } })
    );
  };
  const commit = () =>
    act(() => {
      view.contentDOM.focus();
      view.contentDOM.blur();
    });
  replace("opacity: 0;", "opacity: 0.5;");
  expect.soft(preview?.value[0].styles["background-image"]).toEqual(image);
  commit();
  expect.soft(committed?.value[0].styles["background-image"]).toEqual(image);
  expect(committed?.value[1].styles["background-image"]).toEqual(
    image.value[0]
  );
  replace('background-image: none, url("background.png");', "");
  expect(preview?.value[0].styles).toEqual({
    opacity: { type: "unit", unit: "number", value: 0.5 },
  });
  commit();
  expect(committed?.value[0].styles).toEqual({
    opacity: { type: "unit", unit: "number", value: 0.5 },
  });
});

test("malformed keyframes edit sets canDelete false without dropping existing definitions", async () => {
  let appliedKeyframes: ApplyKeyframesChanges | undefined;
  const container = render(
    <StyleBlockEditor
      inline
      declarations={[]}
      keyframes={[
        { property: "@keyframes fadeIn", value: sampleKeyframesValue },
      ]}
      sourceDeclarations={[]}
      readonly={false}
      onApplyDocument={({ styles, keyframes }) => {
        appliedKeyframes = keyframes;
        return {
          appliedStyles: styles.newStyles,
          appliedKeyframes: keyframes?.oldKeyframes,
        };
      }}
    />
  );

  const view = EditorView.findFromDOM(
    container.querySelector<HTMLElement>(".cm-content")!
  )!;
  const before = view.state.doc.toString();
  const closingBrace = before.lastIndexOf("}");
  act(() => {
    view.dispatch({
      changes: { from: closingBrace, to: closingBrace + 1, insert: "" },
    });
    view.contentDOM.focus();
    view.contentDOM.blur();
  });

  expect(appliedKeyframes?.canDelete).toBe(false);
  expect(appliedKeyframes?.newKeyframes.size).toBe(0);
});

test("shows only keyframes owned by the selected style source", () => {
  const code = formatStyleSources(
    new Map([["color", { type: "keyword", value: "red" }]]),
    [
      {
        property: "@keyframes fadeIn",
        source: { name: "remote", styleSourceId: "root-local" },
        cascadedValue: sampleKeyframesValue,
        computedValue: sampleKeyframesValue,
        usedValue: sampleKeyframesValue,
      },
      {
        property: "@keyframes otherSourceAnim",
        source: { name: "remote", styleSourceId: "token-a" },
        cascadedValue: sampleKeyframesValue,
        computedValue: sampleKeyframesValue,
        usedValue: sampleKeyframesValue,
      },
    ],
    new Map(),
    {
      localKeyframes: new Map([["@keyframes fadeIn", sampleKeyframesValue]]),
    }
  );

  const groups = getStyleSourceGroups(code);
  expect(groups.map((group) => group.source)).toEqual(["local", "keyframes"]);

  const protectedRanges = getProtectedStyleSourceRanges(groups);
  expect(protectedRanges[0].inclusive).toBe(false);
  expect(protectedRanges[1].inclusive).toBe(false);

  expect(parseLocalStyleGroup(code).styleMap.has("color")).toBe(true);
  expect(Array.from(parseKeyframesStyleGroup(code).keyframes.keys())).toEqual([
    "@keyframes fadeIn",
  ]);
  expect(code).not.toContain("@keyframes otherSourceAnim");
});

test("formats global keyframes as a distinct read-only group without duplicating owned keyframes", () => {
  const globalHiddenValue: KeyframesValue = {
    ...sampleKeyframesValue,
    hidden: true,
  };
  const code = formatStyleSources(new Map(), [], new Map(), {
    localKeyframes: new Map([["@keyframes fadeIn", sampleKeyframesValue]]),
    globalKeyframes: new Map([
      ["@keyframes fadeIn", sampleKeyframesValue],
      ["@keyframes slideUp", sampleKeyframesValue],
      ["@keyframes hiddenAnim", globalHiddenValue],
    ]),
  });

  const groups = getStyleSourceGroups(code);
  expect(groups.map((group) => group.source)).toEqual([
    "local",
    "keyframes",
    "globalKeyframes",
  ]);

  const protectedRanges = getProtectedStyleSourceRanges(groups);
  expect(protectedRanges[1].inclusive).toBe(false);
  expect(protectedRanges[2].inclusive).toBe(true);

  expect(Array.from(parseKeyframesStyleGroup(code).keyframes.keys())).toEqual([
    "@keyframes fadeIn",
  ]);
  expect(code).toContain("/* Keyframes */\n@keyframes fadeIn {");
  expect(code).toContain("/* Global keyframes */\n@keyframes slideUp {");
  expect(code).not.toContain("@keyframes hiddenAnim");
});

test("omits the empty keyframes section from the Advanced styles source", () => {
  const code = formatStyleSources(new Map(), [], new Map(), {
    localKeyframes: new Map(),
  });

  expect(code).not.toContain("/* Keyframes */");
  expect(getStyleSourceGroups(code).map((group) => group.source)).toEqual([
    "local",
  ]);
});

test("centered modal editor applies keyframes on close and resets preview", async () => {
  let appliedKeyframes: ApplyKeyframesChanges | undefined;
  const previews: Array<Map<string, KeyframesValue> | undefined> = [];
  const onOpenChange = vi.fn();

  render(
    <StyleBlockEditor
      declarations={[]}
      keyframes={[
        { property: "@keyframes fadeIn", value: sampleKeyframesValue },
      ]}
      sourceDeclarations={[]}
      readonly={false}
      open
      onOpenChange={onOpenChange}
      onApplyDocument={({ styles, keyframes }) => {
        appliedKeyframes = keyframes;
        return {
          appliedStyles: styles.newStyles,
          appliedKeyframes: keyframes?.newKeyframes,
        };
      }}
      onPreviewDocument={(preview) => {
        previews.push(preview?.keyframes);
      }}
    />
  );

  const editor = await vi.waitFor(() => {
    const element = document.querySelector<HTMLElement>(".cm-content");
    expect(element).not.toBeNull();
    return element!;
  });
  const view = EditorView.findFromDOM(editor)!;
  const before = view.state.doc.toString();
  const offset = before.indexOf("opacity: 0;");
  act(() => {
    view.dispatch({
      changes: {
        from: offset,
        to: offset + "opacity: 0;".length,
        insert: "opacity: 0.4;",
      },
    });
  });

  expect(
    previews.at(-1)?.get("@keyframes fadeIn")?.value[0].styles.opacity
  ).toEqual({
    type: "unit",
    unit: "number",
    value: 0.4,
  });

  const closeButton = document.querySelector<HTMLButtonElement>(
    '[data-floating-panel] button[aria-label="Close"]'
  );
  expect(closeButton).not.toBeNull();
  act(() => {
    closeButton!.click();
  });

  await vi.waitFor(() => {
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
  expect(
    appliedKeyframes?.newKeyframes.get("@keyframes fadeIn")?.value[0].styles
      .opacity
  ).toEqual({
    type: "unit",
    unit: "number",
    value: 0.4,
  });
  expect(previews.at(-1)).toBeUndefined();
});

test("hovering an owned @keyframes header offers Reset and deletes the rule", async () => {
  let appliedKeyframes: ApplyKeyframesChanges | undefined;
  const container = render(
    <StyleBlockEditor
      inline
      declarations={[]}
      keyframes={[
        { property: "@keyframes fadeIn", value: sampleKeyframesValue },
      ]}
      sourceDeclarations={[
        {
          property: "@keyframes fadeIn",
          source: { name: "local", styleSourceId: "root-local" },
          cascadedValue: sampleKeyframesValue,
          computedValue: sampleKeyframesValue,
          usedValue: sampleKeyframesValue,
        },
      ]}
      readonly={false}
      onApplyDocument={({ styles, keyframes }) => {
        appliedKeyframes = keyframes;
        return {
          appliedStyles: styles.newStyles,
          appliedKeyframes: keyframes?.newKeyframes,
        };
      }}
    />
  );

  const headerMark = await vi.waitFor(() => {
    const element = container.querySelector<HTMLElement>(
      ".cm-style-block-local"
    );
    expect(element).not.toBeNull();
    return element!;
  });
  await act(async () => {
    await userEvent.hover(headerMark);
  });

  const resetButton = await vi.waitFor(() => {
    const button = Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        ".cm-style-block-property-tooltip button"
      )
    ).find((element) => element.textContent?.includes("Reset"));
    expect(button).toBeDefined();
    return button!;
  });

  act(() => {
    resetButton.click();
  });

  const view = EditorView.findFromDOM(
    container.querySelector<HTMLElement>(".cm-content")!
  )!;
  expect(appliedKeyframes?.canDelete).toBe(true);
  expect(appliedKeyframes?.newKeyframes.size).toBe(0);
  expect(view.state.doc.toString()).not.toContain("@keyframes fadeIn");
});

test("allows inserting a newline above a keyframe rule", () => {
  const container = render(
    <StyleBlockEditor
      inline
      declarations={[]}
      keyframes={[
        { property: "@keyframes fadeIn", value: sampleKeyframesValue },
      ]}
      sourceDeclarations={[]}
      readonly={false}
      onApplyDocument={({ styles, keyframes }) => ({
        appliedStyles: styles.newStyles,
        appliedKeyframes: keyframes?.newKeyframes,
      })}
    />
  );

  const view = EditorView.findFromDOM(
    container.querySelector<HTMLElement>(".cm-content")!
  )!;
  const doc = view.state.doc.toString();
  const ruleStart = doc.indexOf("@keyframes fadeIn");
  expect(ruleStart).toBeGreaterThan(-1);

  act(() => {
    view.dispatch({
      changes: { from: ruleStart, to: ruleStart, insert: "\n" },
    });
  });

  expect(view.state.doc.toString()).toContain(
    "/* Keyframes */\n\n@keyframes fadeIn"
  );

  // Typing `@` on the blank line above the rule must not be blocked.
  const blankLinePos = view.state.doc.toString().indexOf("\n\n@keyframes ") + 1;
  act(() => {
    view.dispatch({
      changes: { from: blankLinePos, to: blankLinePos, insert: "@" },
    });
  });
  expect(view.state.doc.toString()).toContain(
    "/* Keyframes */\n@\n@keyframes fadeIn"
  );
  act(() => {
    view.dispatch({
      changes: { from: blankLinePos, to: blankLinePos + 1, insert: "" },
    });
  });

  const updatedDoc = view.state.doc.toString();
  const nameFrom = updatedDoc.indexOf("fadeIn");
  act(() => {
    view.dispatch({
      changes: {
        from: nameFrom,
        to: nameFrom + "fadeIn".length,
        insert: "renamed",
      },
    });
  });
  expect(view.state.doc.toString()).toContain("@keyframes renamed");
});

test("uses globalKeyframes source status for editable /* Keyframes */ headers instead of stale sourceDeclarations", () => {
  const localKeyframeDecl: ComputedStyleDecl = {
    property: "@keyframes fadeIn",
    cascadedValue: sampleKeyframesValue,
    computedValue: sampleKeyframesValue,
    usedValue: sampleKeyframesValue,
    source: {
      name: "local",
      breakpointId: "base",
      styleSourceId: "root-local",
    },
    listed: false,
  };
  const staleOverwrittenDecl: ComputedStyleDecl = {
    ...localKeyframeDecl,
    source: {
      name: "overwritten",
      breakpointId: "base",
      styleSourceId: "stale-token",
    },
  };
  const container = render(
    <StyleBlockEditor
      inline
      declarations={[]}
      keyframes={[
        { property: "@keyframes fadeIn", value: sampleKeyframesValue },
      ]}
      globalKeyframes={[
        {
          property: "@keyframes fadeIn",
          value: sampleKeyframesValue,
          declaration: localKeyframeDecl,
        },
      ]}
      sourceDeclarations={[staleOverwrittenDecl]}
      readonly={false}
      onApplyDocument={({ styles, keyframes }) => ({
        appliedStyles: styles.newStyles,
        appliedKeyframes: keyframes?.newKeyframes,
      })}
    />
  );

  expect(container.querySelector(".cm-style-block-overwritten")).toBeNull();
  expect(container.querySelector(".cm-style-block-local")).not.toBeNull();
});

test("hovering a read-only global @keyframes header uses normalized data without Reset and updates when globalKeyframes changes", async () => {
  const updatedKeyframesValue: KeyframesValue = {
    type: "keyframes",
    value: [
      {
        offset: 0,
        styles: { opacity: { type: "unit", unit: "number", value: 0.5 } },
      },
      {
        offset: 1,
        styles: { opacity: { type: "unit", unit: "number", value: 1 } },
      },
    ],
  };
  const renderGlobalEditor = (kfValue: KeyframesValue) => (
    <TooltipProvider>
      <StyleBlockEditor
        inline
        allowGlobalKeyframes={false}
        declarations={[]}
        globalKeyframes={[
          {
            property: "@keyframes slideUp",
            value: kfValue,
          },
        ]}
        sourceDeclarations={[]}
        readonly={false}
        onApplyDocument={() => {}}
      />
    </TooltipProvider>
  );

  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(renderGlobalEditor(sampleKeyframesValue)));

  const headerMark = await vi.waitFor(() => {
    const element = container.querySelector<HTMLElement>(
      ".cm-style-block-remote"
    );
    expect(element).not.toBeNull();
    return element!;
  });
  await act(async () => {
    await userEvent.hover(headerMark);
  });

  const tooltip = await vi.waitFor(() => {
    const element = document.querySelector<HTMLElement>(
      ".cm-style-block-property-tooltip"
    );
    expect(element?.textContent).toContain("@keyframes slideUp");
    return element!;
  });
  expect(tooltip.textContent).toContain("opacity: 0;");
  expect(tooltip.textContent).toContain(
    "Global @keyframes are read-only here. Edit them on Global Root."
  );
  expect(
    Array.from(tooltip.querySelectorAll("button")).some((button) =>
      button.textContent?.includes("Reset")
    )
  ).toBe(false);

  // Move pointer away, update globalKeyframes prop, and verify hover reflects the new data
  await act(async () => {
    await userEvent.unhover(headerMark);
  });
  act(() => root?.render(renderGlobalEditor(updatedKeyframesValue)));

  const updatedHeaderMark = await vi.waitFor(() => {
    const content = container.querySelector(".cm-content")?.textContent;
    expect(content).toContain("opacity: 0.5;");
    const element = container.querySelector<HTMLElement>(
      ".cm-style-block-remote"
    );
    expect(element).not.toBeNull();
    return element!;
  });
  await act(async () => {
    await userEvent.hover(updatedHeaderMark);
  });
  await vi.waitFor(() => {
    const updatedTooltip = document.querySelector<HTMLElement>(
      ".cm-style-block-property-tooltip"
    );
    expect(updatedTooltip?.textContent).toContain("opacity: 0.5;");
  });
});

test("hovering an invalid duplicate @keyframes rule does not show the earlier valid rule value", async () => {
  const container = render(
    <StyleBlockEditor
      inline
      declarations={[]}
      keyframes={[
        { property: "@keyframes fadeIn", value: sampleKeyframesValue },
      ]}
      sourceDeclarations={[]}
      readonly={false}
      onApplyDocument={({ styles, keyframes }) => ({
        appliedStyles: styles.newStyles,
        appliedKeyframes: keyframes?.newKeyframes,
      })}
    />
  );

  const view = EditorView.findFromDOM(
    container.querySelector<HTMLElement>(".cm-content")!
  )!;
  const doc = view.state.doc.toString();
  const groupStart =
    doc.indexOf("/* Keyframes */\n") + "/* Keyframes */\n".length;
  act(() => {
    view.dispatch({
      changes: {
        from: groupStart,
        to: doc.length,
        insert: [
          "@keyframes dup {",
          "  0% { opacity: 0.25; }",
          "}",
          "@keyframes dup {",
          "  0% { opacity: invalid; }",
          "}",
        ].join("\n"),
      },
    });
  });

  const headerMarks = await vi.waitFor(() => {
    const marks = Array.from(
      container.querySelectorAll<HTMLElement>(".cm-style-block-local")
    );
    expect(marks).toHaveLength(2);
    return marks;
  });

  // Hovering the earlier valid rule shows its tooltip
  await act(async () => {
    await userEvent.hover(headerMarks[0]);
  });
  await vi.waitFor(() => {
    const tooltip = document.querySelector<HTMLElement>(
      ".cm-style-block-property-tooltip"
    );
    expect(tooltip?.textContent).toContain("@keyframes dup");
    expect(tooltip?.textContent).toContain("opacity: 0.25;");
  });

  // Unhover, then hover the later invalid duplicate rule
  await act(async () => {
    await userEvent.unhover(headerMarks[0]);
  });
  await vi.waitFor(() => {
    expect(
      document.querySelector(".cm-style-block-property-tooltip")
    ).toBeNull();
  });

  await act(async () => {
    await userEvent.hover(headerMarks[1]);
    await new Promise((resolve) => setTimeout(resolve, 450));
  });
  expect(document.querySelector(".cm-style-block-property-tooltip")).toBeNull();
});

test("hover Reset deletes the last local declaration when multiple declarations abut a following Keyframes heading", async () => {
  let appliedStyles: Map<string, unknown> | undefined;
  const container = render(
    <StyleBlockEditor
      inline
      declarations={[
        { property: "color", value: { type: "keyword", value: "red" } },
        {
          property: "margin-top",
          value: { type: "unit", value: 0, unit: "px" },
        },
      ]}
      keyframes={[
        { property: "@keyframes fadeIn", value: sampleKeyframesValue },
      ]}
      sourceDeclarations={[
        {
          property: "color",
          source: { name: "local", styleSourceId: "root-local" },
          cascadedValue: { type: "keyword", value: "red" },
          computedValue: { type: "keyword", value: "red" },
          usedValue: { type: "keyword", value: "red" },
        },
        {
          property: "margin-top",
          source: { name: "local", styleSourceId: "root-local" },
          cascadedValue: { type: "unit", value: 0, unit: "px" },
          computedValue: { type: "unit", value: 0, unit: "px" },
          usedValue: { type: "unit", value: 0, unit: "px" },
        },
      ]}
      readonly={false}
      onApplyDocument={({ styles, keyframes }) => {
        appliedStyles = styles.newStyles;
        return {
          appliedStyles: styles.newStyles,
          appliedKeyframes: keyframes?.newKeyframes,
        };
      }}
    />
  );

  const view = EditorView.findFromDOM(
    container.querySelector<HTMLElement>(".cm-content")!
  )!;
  const currentDoc = view.state.doc.toString();
  const blankLineIndex = currentDoc.indexOf("\n\n/* Keyframes */");
  expect(blankLineIndex).toBeGreaterThan(-1);
  act(() => {
    view.dispatch({
      changes: { from: blankLineIndex, to: blankLineIndex + 1 },
    });
  });

  const propMarks = await vi.waitFor(() => {
    const marks = Array.from(
      container.querySelectorAll<HTMLElement>(".cm-style-block-local")
    ).filter((el) => el.textContent === "margin-top");
    expect(marks).toHaveLength(1);
    return marks;
  });

  await act(async () => {
    await userEvent.hover(propMarks[0]);
  });

  const resetButton = await vi.waitFor(() => {
    const button = Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        ".cm-style-block-property-tooltip button"
      )
    ).find((element) => element.textContent?.includes("Reset"));
    expect(button).toBeDefined();
    return button!;
  });

  act(() => {
    resetButton.click();
  });

  expect(appliedStyles?.has("color")).toBe(true);
  expect(appliedStyles?.has("margin-top")).toBe(false);
  expect(view.state.doc.toString()).toContain("/* Keyframes */");
});

test("autocomplete replaces leading dash for dash-prefixed keyframes and handles uppercase animation-name", async () => {
  const { blockCompletionSource, cssBlockLanguage } =
    await import("~/builder/shared/css-editor/style-block-parse");
  const { EditorState } = await import("@codemirror/state");
  const { CompletionContext } = await import("@codemirror/autocomplete");

  const source = blockCompletionSource([], new Map(), [
    "-custom-slide",
    "fadeIn",
  ]);

  const dashDoc = "animation-name: -";
  const dashState = EditorState.create({
    doc: dashDoc,
    extensions: [cssBlockLanguage],
  });
  const dashResult = await source(
    new CompletionContext(dashState, dashDoc.length, true)
  );
  expect(dashResult?.from).toBe(dashDoc.length - 1);
  expect(dashResult?.to).toBe(dashDoc.length);
  expect(dashResult?.options.map((option) => option.label)).toContain(
    "-custom-slide"
  );

  const upperDoc = "ANIMATION-NAME: fad";
  const upperState = EditorState.create({
    doc: upperDoc,
    extensions: [cssBlockLanguage],
  });
  const upperResult = await source(
    new CompletionContext(upperState, upperDoc.length, true)
  );
  expect(upperResult?.options.map((option) => option.label)).toContain(
    "fadeIn"
  );
});

test("autocomplete ignores inherited Object.prototype property names without throwing", async () => {
  const { blockCompletionSource, cssBlockLanguage } =
    await import("~/builder/shared/css-editor/style-block-parse");
  const { EditorState } = await import("@codemirror/state");
  const { CompletionContext } = await import("@codemirror/autocomplete");

  const source = blockCompletionSource([], new Map(), []);

  for (const doc of ["constructor: ", "toString: "]) {
    const state = EditorState.create({
      doc,
      extensions: [cssBlockLanguage],
    });
    const result = await source(new CompletionContext(state, doc.length, true));
    expect(result?.options).toEqual([]);
  }

  const displayDoc = "display: ";
  const displayState = EditorState.create({
    doc: displayDoc,
    extensions: [cssBlockLanguage],
  });
  const displayResult = await source(
    new CompletionContext(displayState, displayDoc.length, true)
  );
  expect(displayResult?.options.map((option) => option.label)).toContain(
    "grid"
  );
});

test("property-name autocomplete resolves hyphenated descriptions and ignores Object.prototype keys", async () => {
  const { blockCompletionSource, cssBlockLanguage } =
    await import("~/builder/shared/css-editor/style-block-parse");
  const { EditorState } = await import("@codemirror/state");
  const { CompletionContext } = await import("@codemirror/autocomplete");

  const source = blockCompletionSource([], new Map(), []);

  const flexFlowDoc = "flex-flow";
  const flexFlowState = EditorState.create({
    doc: flexFlowDoc,
    extensions: [cssBlockLanguage],
  });
  const flexFlowResult = await source(
    new CompletionContext(flexFlowState, flexFlowDoc.length, true)
  );
  const flexFlowOption = flexFlowResult?.options.find(
    (option) => option.label === "flex-flow"
  );
  expect(flexFlowOption).toBeDefined();
  expect(typeof flexFlowOption?.info).toBe("function");

  const constructorDoc = "constructor";
  const constructorState = EditorState.create({
    doc: constructorDoc,
    extensions: [cssBlockLanguage],
  });
  const constructorResult = await source(
    new CompletionContext(constructorState, constructorDoc.length, true)
  );
  expect(constructorResult?.options).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        info: undefined,
      }),
    ])
  );
});
