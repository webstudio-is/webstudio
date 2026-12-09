import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  type RefObject,
} from "react";
import { matchSorter } from "match-sorter";
import type { SyntaxNode, Tree } from "@lezer/common";
import {
  type EditorState,
  EditorSelection,
  Facet,
  RangeSetBuilder,
} from "@codemirror/state";
import {
  type DecorationSet,
  type ViewUpdate,
  Decoration,
  RectangleMarker,
  WidgetType,
  ViewPlugin,
  getDrawSelectionConfig,
  keymap,
  layer,
  EditorView,
  tooltips,
} from "@codemirror/view";
import {
  bracketMatching,
  ensureSyntaxTree,
  syntaxTree,
} from "@codemirror/language";
import { linter } from "@codemirror/lint";
import {
  type Completion,
  type CompletionSource,
  autocompletion,
  acceptCompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  CompletionContext,
  insertCompletionText,
  pickedCompletion,
} from "@codemirror/autocomplete";
import { javascript } from "@codemirror/lang-javascript";
import { css, cssVar } from "@webstudio-is/design-system";
import {
  lintExpression,
  allowedStringMethods,
  allowedArrayMethods,
  getExpressionValueKind,
} from "@webstudio-is/expression";
import { decodeDataVariableId } from "@webstudio-is/sdk";
import {
  EditorContent,
  EditorDialog,
  EditorDialogButton,
  EditorDialogControl,
  type EditorApi,
  type EditorReplacement,
  foldGutterExtension,
  getCodeEditorCssVars,
  linterTooltipTheme,
  normalizeEditorValue,
} from "~/shared/code-editor-base";
import {
  decodeDataVariableName,
  encodeDataVariableName,
  restoreExpressionVariables,
  unsetExpressionVariables,
} from "@webstudio-is/project-build/runtime";

export type { EditorApi };

export const formatValue = (value: unknown): string => {
  try {
    if (value === undefined) {
      return "";
    }
    if (Array.isArray(value)) {
      // format arrays as multiline
      return JSON.stringify(value, null, 2);
    }
    if (typeof value === "object" && value !== null) {
      // format objects with parentheses to enforce correct
      // syntax highlighting as expression instead of block
      return `(${JSON.stringify(value, null, 2)})`;
    }
    return JSON.stringify(value) ?? "";
  } catch {
    // show nothing when value is invalid
    return "";
  }
};

export const formatValuePreview = (value: unknown) => {
  if (typeof value === "string") {
    return JSON.stringify(value);
  }
  if (Number.isNaN(value)) {
    return "nan";
  }
  if (typeof value === "number") {
    return value.toString();
  }
  if (typeof value === "boolean") {
    return value.toString();
  }
  if (value === undefined) {
    return "";
  }
  if (value === null) {
    return "null";
  }
  return "JSON";
};

type Scope = Record<string, unknown>;

/** Allows an editor owner to supply examples without changing actual values. */
export const ExpressionCompletionScopeContext = createContext<
  ((scope: Scope) => Scope | undefined) | undefined
>(undefined);

type Aliases = Map<string, string>;

const VariablesData = Facet.define<{
  scope: Scope;
  completionScope: Scope;
  aliases: Aliases;
}>();

// completion based on
// https://github.com/codemirror/lang-javascript/blob/4dcee95aee9386fd2c8ad55f93e587b39d968489/src/complete.ts

const Identifier = /^[\p{L}$][\p{L}\p{N}$]*$/u;

type ExpressionCompletionOption = {
  label: string;
  displayLabel?: string;
  detail: string;
  type?: "method" | "property";
  insertText?: string;
};

type CompletionPath =
  | { path: string[]; name: string; expression?: undefined }
  | { path: []; name: string; expression: string };

const createMethodCompletionOptions = ({
  methods,
  pathName,
  detail,
}: {
  methods: ReadonlySet<string>;
  pathName: string;
  detail: string;
}): Array<ExpressionCompletionOption> => {
  const query = pathName.toLowerCase();
  const options: Array<ExpressionCompletionOption> = [];

  for (const method of methods) {
    if (method.toLowerCase().includes(query)) {
      options.push({
        label: method,
        displayLabel: `${method}()`,
        detail,
        type: "method",
        insertText: `${method}()`,
      });
    }
  }

  return options;
};

const pathFor = (
  read: (node: SyntaxNode) => string,
  member: SyntaxNode,
  name: string
): CompletionPath | undefined => {
  const path: string[] = [];
  // traverse from current node to the root variable
  for (;;) {
    const object = member.firstChild;
    if (object?.name === "VariableName") {
      path.push(read(object));
      return { path: path.reverse(), name };
    }
    if (object?.name === "MemberExpression") {
      // MemberExpression(SyntaxNode PropertyName)
      if (object.lastChild?.name === "PropertyName") {
        path.push(read(object.lastChild!));
        member = object;
        continue;
      }
      // MemberExpression(SyntaxNode [ SyntaxNode ])
      if (object.lastChild?.name === "]") {
        const computed = object.lastChild.prevSibling;
        if (computed?.name === "Number") {
          path.push(read(computed));
          member = object;
          continue;
        }
        if (computed?.name === "String") {
          // trim quotes from string literal
          path.push(read(computed).slice(1, -1));
          member = object;
          continue;
        }
      }
    }
    // unexpected case
    break;
  }
};

/// Helper function for defining JavaScript completion sources. It
/// returns the completable name and object path for a completion
/// context, or undefined if no name/property completion should happen at
/// that position. For example, when completing after `a.b.c` it will
/// return `{path: ["a", "b"], name: "c"}`. When completing after `x`
/// it will return `{path: [], name: "x"}`. When not in a property or
/// name, it will return undefined if `context.explicit` is false, and
/// `{path: [], name: ""}` otherwise.
export const completionPath = (
  context: CompletionContext
): CompletionPath | undefined => {
  const read = (node: SyntaxNode) =>
    context.state.doc.sliceString(node.from, node.to);
  const inner = syntaxTree(context.state).resolveInner(context.pos, -1);
  const pathForMemberExpression = (member: SyntaxNode, name: string) => {
    const path = pathFor(read, member, name);
    if (path) {
      return path;
    }
    const object = member.firstChild;
    if (object) {
      return { path: [] as [], name, expression: read(object) };
    }
  };
  // suggest global variable name when user start completion explicitly
  if (inner.name === "Script") {
    if (context.explicit) {
      return { path: [], name: "" };
    }
    return;
  }
  // complete variable name when start entering
  if (inner.name === "VariableName") {
    return { path: [], name: read(inner) };
  }
  // suggest property name when enter `object.`
  if (inner.name === "." && inner.parent?.name === "MemberExpression") {
    return pathForMemberExpression(inner.parent, "");
  }
  // complete property when enter "object.prope"
  if (
    inner.name === "PropertyName" &&
    inner.parent?.name === "MemberExpression"
  ) {
    return pathForMemberExpression(inner.parent, read(inner));
  }
  return;
};

export const getCompletionTarget = ({
  expression,
  path,
  scope,
}: CompletionPath & {
  scope: Scope;
}) => {
  if (expression) {
    const valueKind = getExpressionValueKind({
      expression,
      variableValues: scope,
    });
    if (valueKind === "array") {
      return [];
    }
    if (valueKind === "string") {
      return "";
    }
    return;
  }

  let target: unknown = scope;
  for (const step of path) {
    target = (target as Record<string, unknown> | undefined)?.[step];
    if (target == null) {
      return;
    }
  }
  return target;
};

/**
 * Generate completion options for object properties and array/string methods.
 * Exported for testing.
 */
export const generateCompletionOptions = ({
  target,
  pathName,
  pathLength,
}: {
  target: unknown;
  pathName: string;
  pathLength: number;
}): Array<ExpressionCompletionOption> => {
  const options: Array<ExpressionCompletionOption> = [];

  // Add object properties
  if (typeof target === "object" && target !== null) {
    for (const [name, value] of Object.entries(target)) {
      options.push({
        label: name,
        detail: formatValuePreview(value),
      });
    }
  }

  // Add string/array methods and properties for nested paths
  if (pathLength > 0) {
    const isString = typeof target === "string";
    const isArray = Array.isArray(target);

    if (isString) {
      options.push(
        ...createMethodCompletionOptions({
          methods: allowedStringMethods,
          pathName,
          detail: "string method",
        })
      );
    }

    if (isArray) {
      // Add length property
      if ("length".toLowerCase().includes(pathName.toLowerCase())) {
        options.push({
          label: "length",
          detail: `${target.length}`,
          type: "property",
        });
      }

      options.push(
        ...createMethodCompletionOptions({
          methods: allowedArrayMethods,
          pathName,
          detail: "array method",
        })
      );
    }
  }

  return options;
};

export const getCompletionReplacement = ({
  label,
  insertText,
  type,
  pathLength,
  from,
  to,
}: {
  label: string;
  insertText?: string;
  type?: ExpressionCompletionOption["type"];
  pathLength: number;
  from: number;
  to: number;
}) => {
  if (type === "method") {
    const textToInsert =
      insertText ?? (label.endsWith("()") ? label : `${label}()`);
    return { text: textToInsert, from, to };
  }

  const textToInsert = insertText ?? label;

  // complete valid js identifier or top level variable without quotes
  if (Identifier.test(textToInsert) || pathLength === 0) {
    return { text: textToInsert, from, to };
  }

  return {
    // `param with spaces` -> ["param with spaces"]
    // `0` -> [0]
    text: `[${/^\d+$/.test(textToInsert) ? textToInsert : JSON.stringify(textToInsert)}]`,
    // remove dot when autocomplete computed member expression
    // variable.
    // variable["name"]
    from: from - 1,
    to,
  };
};

// Defines a completion source that completes from the given scope
// object (for example `globalThis`). Will enter properties
// of the object when completing properties on a directly-named path.
const scopeCompletionSource: CompletionSource = (context) => {
  const [{ completionScope }] = context.state.facet(VariablesData);
  const path = completionPath(context);
  if (path === undefined) {
    return null;
  }
  const target = getCompletionTarget({ ...path, scope: completionScope });
  if (target === undefined) {
    return null;
  }

  // Generate base completion options using exported function
  const baseOptions = generateCompletionOptions({
    target,
    pathName: path.name,
    pathLength: path.expression ? 1 : path.path.length,
  });

  // Convert to CodeMirror Completion format with apply functions
  let options: Completion[] = baseOptions.map((option) => {
    const name = option.label;
    return {
      label: name,
      displayLabel: option.displayLabel ?? decodeDataVariableName(name),
      detail: option.detail,
      type: option.type,
      apply: (view, completion, from, to) => {
        const replacement = getCompletionReplacement({
          label: name,
          insertText: option.insertText,
          type: option.type,
          pathLength: path.expression ? 1 : path.path.length,
          from,
          to,
        });
        view.dispatch({
          ...insertCompletionText(
            view.state,
            replacement.text,
            replacement.from,
            replacement.to
          ),
          annotations: pickedCompletion.of(completion),
        });
      },
    };
  });

  // Sort options if target is an object
  if (typeof target === "object" && target !== null) {
    options = matchSorter(options, path.name, {
      keys: [(option) => option.displayLabel ?? option.label],
      baseSort: (left, right) => {
        const leftName = left.item.label;
        const rightName = right.item.label;
        const leftIndex = Number(leftName);
        const rightIndex = Number(rightName);
        // sort string fields
        if (Number.isNaN(leftIndex) || Number.isNaN(rightIndex)) {
          return leftName.localeCompare(rightName);
        }
        // sort indexes if both numbers
        return leftIndex - rightIndex;
      },
    });
  }

  return {
    from: context.pos - path.name.length,
    filter: false,
    options,
  };
};

/**
 * Highlight variables and replace their $ws$dataSource$name like labels
 * with user names
 *
 * https://codemirror.net/examples/decoration/#atomic-ranges
 */

class VariableWidget extends WidgetType {
  text: string;
  constructor(text: string) {
    super();
    this.text = text;
  }
  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.style.backgroundColor = `color-mix(in oklab, ${cssVar(
      "--foreground-accent"
    )} 20%, transparent)`;
    span.textContent = this.text;
    return span;
  }
}

const getVariableDecorations = (view: EditorView) => {
  const builder = new RangeSetBuilder<Decoration>();
  syntaxTree(view.state).iterate({
    from: 0,
    to: view.state.doc.length,
    enter: (node) => {
      if (node.name === "VariableName") {
        const [{ scope }] = view.state.facet(VariablesData);
        const identifier = view.state.doc.sliceString(node.from, node.to);
        const variableName = decodeDataVariableName(identifier);
        if (identifier in scope) {
          builder.add(
            node.from,
            node.to,
            Decoration.replace({
              widget: new VariableWidget(variableName!),
            })
          );
        }
      }
    },
  });
  return builder.finish();
};

const variablesPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = getVariableDecorations(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged) {
        this.decorations = getVariableDecorations(update.view);
      }
    }
  },
  {
    decorations: (instance) => instance.decorations,
    provide: (plugin) =>
      EditorView.atomicRanges.of((view) => {
        return view.plugin(plugin)?.decorations || Decoration.none;
      }),
  }
);

const emptyScope: Scope = {};
const emptyAliases: Aliases = new Map();

const wrapperStyle = css({
  variants: {
    size: {
      default: {
        // 1 line is 16px; show at most 20 lines.
        ...getCodeEditorCssVars({ minHeight: "auto", maxHeight: "320px" }),
      },
      full: {
        ...getCodeEditorCssVars({ minHeight: "100%", maxHeight: "100%" }),
        height: "100%",
        minHeight: 0,
        overflow: "hidden",
        "& > div, & > div > div, & .cm-editor, & .cm-scroller": {
          height: "100%",
        },
      },
    },
  },
  defaultVariants: { size: "default" },
});

const fullSizeEditorTheme = EditorView.theme({
  ".cm-scroller": {
    minHeight: 0,
    overflow: "auto",
  },
});

const setBlurredCaretBlinkRate = (state: EditorState, dom: HTMLElement) => {
  const blinkRate = getDrawSelectionConfig(state).cursorBlinkRate ?? 1200;
  dom.style.animationDuration = `${blinkRate}ms`;
};

const blurredCaretLayer = layer({
  above: true,
  class: "cm-blurredCaretLayer",
  mount(dom, view) {
    setBlurredCaretBlinkRate(view.state, dom);
  },
  update(update, dom) {
    if (update.view.hasFocus) {
      dom.style.animationName = "";
    } else if (update.selectionSet || update.focusChanged) {
      dom.style.animationName =
        dom.style.animationName === "cm-blink" ? "cm-blink2" : "cm-blink";
    }
    const blinkRateChanged =
      getDrawSelectionConfig(update.startState).cursorBlinkRate !==
      getDrawSelectionConfig(update.state).cursorBlinkRate;
    if (blinkRateChanged) {
      setBlurredCaretBlinkRate(update.state, dom);
    }
    return (
      update.docChanged ||
      update.selectionSet ||
      update.focusChanged ||
      update.geometryChanged ||
      update.viewportChanged ||
      blinkRateChanged
    );
  },
  markers(view) {
    if (view.hasFocus) {
      return [];
    }
    const { head, assoc } = view.state.selection.main;
    return RectangleMarker.forRange(
      view,
      "cm-blurredCaret",
      EditorSelection.cursor(head, assoc)
    );
  },
});

const blurredCaretTheme = EditorView.theme({
  ".cm-blurredCaretLayer": {
    pointerEvents: "none",
  },
  "&:not(.cm-focused) > .cm-scroller > .cm-blurredCaretLayer": {
    animation: "steps(1) cm-blink 1.2s infinite",
  },
  "&.cm-focused > .cm-scroller > .cm-blurredCaretLayer": {
    display: "none",
  },
  "@media (prefers-reduced-motion: reduce)": {
    ".cm-blurredCaretLayer": {
      animation: "none !important",
    },
  },
  ".cm-blurredCaret": {
    borderLeft: "1.2px solid currentColor",
    marginLeft: 0,
    pointerEvents: "none",
  },
});

const blurredCaretExtension = [blurredCaretLayer, blurredCaretTheme];

const expressionLinter = linter((view) => {
  const [{ scope }] = view.state.facet(VariablesData);
  return lintExpression({
    expression: view.state.doc.toString(),
    availableVariables: new Set(Object.keys(scope)),
    variableValues: scope,
  });
});

const PRECEDING_IDENTIFIER_TOKENS = new Set([
  "VariableName",
  "PropertyName",
  "PrivatePropertyName",
]);

const isClosedTemplateString = (state: EditorState, node: SyntaxNode) => {
  if (node.to - node.from < 2) {
    return false;
  }
  if (state.doc.sliceString(node.to - 1, node.to) !== "`") {
    return false;
  }
  const lastChild = node.lastChild;
  if (lastChild && (lastChild.type.isError || lastChild.to === node.to)) {
    return false;
  }
  return true;
};

const isPositionInsideInterpolation = (
  interpolation: SyntaxNode,
  pos: number
) => {
  const start = interpolation.firstChild;
  if (start?.name !== "InterpolationStart") {
    return false;
  }
  const lastChild = interpolation.lastChild;
  const end = lastChild?.name === "InterpolationEnd" ? lastChild : null;
  if (end) {
    return pos > start.from && pos < end.to;
  }
  return pos > start.from && pos <= interpolation.to;
};

const getEnclosingTemplateTextNode = (
  state: EditorState,
  tree: Tree,
  pos: number
): SyntaxNode | undefined => {
  let node: SyntaxNode | null = tree.resolveInner(pos, -1);
  while (node) {
    if (node.name === "Interpolation") {
      if (isPositionInsideInterpolation(node, pos)) {
        return;
      }
      node = node.parent;
      continue;
    }
    if (node.name === "TemplateString") {
      const closed = isClosedTemplateString(state, node);
      if (pos > node.from && (closed ? pos < node.to : pos <= node.to)) {
        return node;
      }
      return;
    }
    node = node.parent;
  }
  return;
};

const isInsideTemplateLiteralText = (
  state: EditorState,
  tree: Tree,
  from: number,
  to: number
): boolean => {
  const startTemplate = getEnclosingTemplateTextNode(state, tree, from);
  if (startTemplate === undefined) {
    return false;
  }
  if (from === to) {
    return true;
  }
  const endTemplate = getEnclosingTemplateTextNode(state, tree, to);
  if (
    endTemplate === undefined ||
    endTemplate.from !== startTemplate.from ||
    endTemplate.to !== startTemplate.to
  ) {
    return false;
  }
  for (
    let child = startTemplate.firstChild;
    child !== null;
    child = child.nextSibling
  ) {
    if (child.name === "Interpolation" && from < child.to && to > child.from) {
      return false;
    }
  }
  return true;
};

const isStaticMemberExpression = (node: SyntaxNode): boolean => {
  if (node.name !== "MemberExpression") {
    return false;
  }
  const object = node.firstChild;
  if (object === null || object.type.isError) {
    return false;
  }
  if (object.name !== "VariableName" && !isStaticMemberExpression(object)) {
    return false;
  }
  const operator = object.nextSibling;
  if (operator === null || operator.type.isError) {
    return false;
  }
  if (operator.name === ".") {
    const property = operator.nextSibling;
    return (
      property !== null &&
      !property.type.isError &&
      property.name === "PropertyName" &&
      property.nextSibling === null
    );
  }
  if (operator.name === "[") {
    const key = operator.nextSibling;
    const closeBracket = key?.nextSibling ?? null;
    if (
      key === null ||
      key.type.isError ||
      closeBracket === null ||
      closeBracket.type.isError ||
      closeBracket.name !== "]" ||
      closeBracket.nextSibling !== null
    ) {
      return false;
    }
    if (key.name === "Number") {
      return true;
    }
    if (key.name === "String") {
      return key.to - key.from >= 2 && key.firstChild === null;
    }
    return false;
  }
  return false;
};

const isSameNode = (left: SyntaxNode | null, right: SyntaxNode) =>
  left !== null &&
  left.from === right.from &&
  left.to === right.to &&
  left.name === right.name;

const getStaticDataPathRange = (
  tree: Tree,
  pos: number
): { from: number; to: number } | undefined => {
  let node: SyntaxNode | null = tree.resolveInner(pos, -1);
  if (node.name !== "VariableName") {
    if (node.parent?.name === "MemberExpression") {
      node = node.parent;
    } else {
      return;
    }
  }
  if (node.name === "MemberExpression" && !isStaticMemberExpression(node)) {
    return;
  }
  while (
    node.parent?.name === "MemberExpression" &&
    isSameNode(node.parent.firstChild, node)
  ) {
    if (!isStaticMemberExpression(node.parent)) {
      return;
    }
    node = node.parent;
  }
  let callee = node;
  while (callee.parent?.name === "ParenthesizedExpression") {
    callee = callee.parent;
  }
  const calleeParent = callee.parent;
  if (
    calleeParent &&
    ((calleeParent.name === "CallExpression" &&
      isSameNode(calleeParent.firstChild, callee)) ||
      (calleeParent.name === "TaggedTemplateExpression" &&
        isSameNode(calleeParent.firstChild, callee)) ||
      (calleeParent.name === "NewExpression" &&
        calleeParent.firstChild?.name === "new" &&
        isSameNode(calleeParent.firstChild.nextSibling, callee)))
  ) {
    return;
  }
  if (node.from < pos && pos < node.to) {
    return { from: node.from, to: node.to };
  }
  return;
};

const getTemplateEscapeNode = (
  tree: Tree,
  pos: number
): SyntaxNode | undefined => {
  const inner = tree.resolveInner(pos, -1);
  if (
    inner.name === "Escape" &&
    inner.from < pos &&
    pos < inner.to &&
    inner.parent?.name === "TemplateString"
  ) {
    return inner;
  }
  return;
};

/**
 * Formats an inserted binding path for template-literal text (`${path}`),
 * replaces a complete static data path when the collapsed caret is strictly
 * inside it, and prevents an inserted path from merging into an immediately
 * preceding identifier token (e.g. `sanity_url` + `company$32$name`).
 */
export const getExpressionPathInsertion = (
  state: EditorState,
  path: string
): EditorReplacement => {
  if (state.selection.ranges.length > 1) {
    return path;
  }
  const { from, to } = state.selection.main;
  const tree =
    ensureSyntaxTree(state, state.doc.length, 100) ?? syntaxTree(state);

  if (from === to) {
    const escapeNode = getTemplateEscapeNode(tree, from);
    if (escapeNode) {
      const escapeText = state.doc.sliceString(escapeNode.from, escapeNode.to);
      return {
        from: escapeNode.from,
        to: escapeNode.to,
        insert: `\${${path}}${escapeText}`,
      };
    }
  }

  if (isInsideTemplateLiteralText(state, tree, from, to)) {
    return `\${${path}}`;
  }

  if (from === to) {
    const staticPathRange = getStaticDataPathRange(tree, from);
    if (staticPathRange) {
      return {
        from: staticPathRange.from,
        to: staticPathRange.to,
        insert: path,
      };
    }
  }

  if (from === 0) {
    return path;
  }
  const tokenBefore = tree.resolveInner(from, -1);
  if (
    PRECEDING_IDENTIFIER_TOKENS.has(tokenBefore.name) &&
    tokenBefore.to === from
  ) {
    return ` + ${path}`;
  }
  return path;
};

export const ExpressionEditor = ({
  "aria-label": ariaLabel,
  editorApiRef,
  scope = emptyScope,
  aliases = emptyAliases,
  color,
  size,
  chromeless = false,
  showLineNumbers = size === "full",
  maximizable = true,
  autoFocus = false,
  readOnly = false,
  showBlurredCaret = false,
  value,
  onChange,
  onChangeComplete,
}: {
  "aria-label"?: string;
  editorApiRef?: RefObject<undefined | EditorApi>;
  /**
   * object with variables and their data to autocomplete
   */
  scope?: Scope;
  /**
   * variable aliases to show instead of $ws$dataSource$id
   */
  aliases?: Aliases;
  color?: "error";
  size?: "default" | "full";
  chromeless?: boolean;
  showLineNumbers?: boolean;
  maximizable?: boolean;
  autoFocus?: boolean;
  readOnly?: boolean;
  showBlurredCaret?: boolean;
  value?: string;
  onChange: (value: string) => void;
  onChangeComplete: (value: string, event?: FocusEvent) => void;
}) => {
  const resolveCompletionScope = useContext(ExpressionCompletionScopeContext);
  const completionScope = useMemo(
    () => resolveCompletionScope?.(scope),
    [resolveCompletionScope, scope]
  );
  const normalizedValue = normalizeEditorValue(value);
  const { nameById, idByName } = useMemo(() => {
    const nameById = new Map();
    const idByName = new Map();
    for (const [identifier, name] of aliases) {
      const id = decodeDataVariableId(identifier);
      if (id) {
        nameById.set(id, name);
        idByName.set(name, id);
      }
    }
    return { nameById, idByName };
  }, [aliases]);
  const expressionWithUnsetVariables = useMemo(() => {
    return unsetExpressionVariables({
      expression: normalizedValue,
      unsetNameById: nameById,
    });
  }, [normalizedValue, nameById]);
  const scopeWithUnsetVariables = useMemo(() => {
    const newScope: typeof scope = {};
    for (const [identifier, value] of Object.entries(scope)) {
      const name = aliases.get(identifier);
      if (name) {
        newScope[encodeDataVariableName(name)] = value;
      }
    }
    return newScope;
  }, [scope, aliases]);
  const completionScopeWithUnsetVariables = useMemo(() => {
    if (completionScope === undefined) {
      return scopeWithUnsetVariables;
    }
    const newScope: Scope = {};
    for (const [identifier, value] of Object.entries(completionScope)) {
      const name = aliases.get(identifier);
      if (name) {
        newScope[encodeDataVariableName(name)] = value;
      }
    }
    return newScope;
  }, [completionScope, scopeWithUnsetVariables, aliases]);
  const aliasesWithUnsetVariables = useMemo(() => {
    const newAliases: typeof aliases = new Map();
    for (const [_identifier, name] of aliases) {
      newAliases.set(encodeDataVariableName(name), name);
    }
    return newAliases;
  }, [aliases]);

  const extensions = useMemo(
    () => [
      bracketMatching(),
      closeBrackets(),
      javascript({}),
      VariablesData.of({
        scope: scopeWithUnsetVariables,
        completionScope: completionScopeWithUnsetVariables,
        aliases: aliasesWithUnsetVariables,
      }),
      // render autocomplete in body
      // to prevent popover scroll overflow
      tooltips({ parent: document.body }),
      autocompletion({
        override: [scopeCompletionSource],
        icons: false,
      }),
      variablesPlugin,
      keymap.of([
        ...closeBracketsKeymap,
        ...completionKeymap,
        { key: "Tab", run: acceptCompletion },
      ]),
      expressionLinter,
      linterTooltipTheme,
      ...(size === "full" ? [fullSizeEditorTheme] : []),
      ...(showBlurredCaret ? blurredCaretExtension : []),
    ],
    [
      scopeWithUnsetVariables,
      completionScopeWithUnsetVariables,
      aliasesWithUnsetVariables,
      size,
      showBlurredCaret,
    ]
  );
  const dialogExtensions = useMemo(
    () => [...extensions, foldGutterExtension],
    [extensions]
  );

  // prevent clicking on autocomplete options propagating to body
  // and closing dialogs and popovers
  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof HTMLElement &&
        event.target.closest(".cm-tooltip-autocomplete")
      ) {
        event.stopPropagation();
      }
    };
    const options = { capture: true };
    document.addEventListener("pointerdown", handlePointerDown, options);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, options);
    };
  }, []);

  const handleChange = (newValue: string) => {
    const expressionWithRestoredVariables = restoreExpressionVariables({
      expression: newValue,
      maskedIdByName: idByName,
    });
    onChange(expressionWithRestoredVariables);
  };
  const handleChangeComplete = (newValue: string, event?: FocusEvent) => {
    const expressionWithRestoredVariables = restoreExpressionVariables({
      expression: newValue,
      maskedIdByName: idByName,
    });
    onChangeComplete(expressionWithRestoredVariables, event);
  };
  const content = (
    <EditorContent
      ariaLabel={ariaLabel}
      editorApiRef={editorApiRef}
      extensions={extensions}
      invalid={color === "error"}
      chromeless={chromeless}
      showLineNumbers={showLineNumbers}
      readOnly={readOnly}
      autoFocus={autoFocus}
      formatReplacement={getExpressionPathInsertion}
      value={expressionWithUnsetVariables}
      onChange={handleChange}
      onChangeComplete={handleChangeComplete}
    />
  );

  if (chromeless || maximizable === false) {
    return <div className={wrapperStyle({ size })}>{content}</div>;
  }

  return (
    <div className={wrapperStyle({ size })}>
      <EditorDialogControl>
        {content}
        <EditorDialog
          title="Expression editor"
          content={
            <EditorContent
              ariaLabel={ariaLabel}
              editorApiRef={editorApiRef}
              extensions={dialogExtensions}
              invalid={color === "error"}
              chromeless
              showLineNumbers
              readOnly={readOnly}
              autoFocus={autoFocus}
              formatReplacement={getExpressionPathInsertion}
              value={expressionWithUnsetVariables}
              onChange={handleChange}
              onChangeComplete={handleChangeComplete}
            />
          }
        >
          <EditorDialogButton />
        </EditorDialog>
      </EditorDialogControl>
    </div>
  );
};
