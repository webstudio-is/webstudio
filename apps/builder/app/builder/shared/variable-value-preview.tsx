import { useMemo } from "react";
import { EditorView } from "@codemirror/view";
import { Grid } from "@webstudio-is/design-system";
import {
  EditorContent,
  foldGutterExtension,
  useCodeEditorLanguageSupport,
} from "~/shared/code-editor-base";

const MAX_DEPTH = 10;
const MAX_ITEMS = 100;
const MAX_STRING_LENGTH = 500;
const MAX_BIGINT_MAGNITUDE = 10n ** BigInt(MAX_STRING_LENGTH) - 1n;
const MAX_NODES = 500;
const MAX_OUTPUT_CHARS = 20_000;

const isOmitted = (value: unknown): boolean =>
  value === undefined ||
  typeof value === "function" ||
  typeof value === "symbol";

const truncateText = (text: string): string =>
  text.length > MAX_STRING_LENGTH
    ? `${text.slice(0, MAX_STRING_LENGTH)}…`
    : text;

const formatDateValue = (value: object): string | null | undefined => {
  try {
    const time = Date.prototype.getTime.call(value);
    return Number.isNaN(time) ? null : Date.prototype.toISOString.call(value);
  } catch {
    return undefined;
  }
};

const projectPreviewValue = (
  value: unknown,
  depth: number,
  ancestors: Set<object>,
  budget: { nodes: number; chars: number }
): unknown => {
  budget.nodes += 1;
  if (typeof value === "string") {
    const text = truncateText(value);
    budget.chars += JSON.stringify(text).length;
    return text;
  }
  if (typeof value === "bigint") {
    const absValue = value < 0n ? -value : value;
    const text = absValue > MAX_BIGINT_MAGNITUDE ? "[BigInt]" : `${value}n`;
    budget.chars += text.length + 2;
    return text;
  }
  if (value === null || typeof value !== "object") {
    budget.chars += 8;
    return value;
  }
  const dateValue = formatDateValue(value);
  if (dateValue !== undefined) {
    budget.chars += dateValue === null ? 4 : dateValue.length + 2;
    return dateValue;
  }
  if (ancestors.has(value)) {
    budget.chars += 12;
    return "[Circular]";
  }

  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      if (value.length === 0) {
        return [];
      }
      if (depth >= MAX_DEPTH) {
        return "[…]";
      }
      const limit = Math.min(value.length, MAX_ITEMS);
      const result: unknown[] = [];
      let truncated = value.length > MAX_ITEMS;
      const itemOverhead = (depth + 1) * 2 + 2;
      for (let index = 0; index < limit; index += 1) {
        if (budget.nodes >= MAX_NODES || budget.chars >= MAX_OUTPUT_CHARS) {
          truncated = true;
          break;
        }
        budget.chars += itemOverhead;
        if (index in value === false) {
          budget.nodes += 1;
          budget.chars += 4;
          result.push(undefined);
          continue;
        }
        try {
          result.push(
            projectPreviewValue(value[index], depth + 1, ancestors, budget)
          );
        } catch {
          budget.nodes += 1;
          budget.chars += 9;
          result.push("[Error]");
        }
      }
      if (truncated) {
        result.push("…");
      }
      return result;
    }

    if (depth >= MAX_DEPTH) {
      for (const key in value) {
        if (Object.prototype.hasOwnProperty.call(value, key)) {
          return "{…}";
        }
      }
      return {};
    }

    const result = Object.create(null) as Record<string, unknown>;
    const record = value as Record<string, unknown>;
    let count = 0;
    let inspected = 0;
    let truncated = false;
    const entryIndent = (depth + 1) * 2 + 4;
    for (const key in record) {
      if (Object.prototype.hasOwnProperty.call(record, key) === false) {
        continue;
      }
      if (
        count >= MAX_ITEMS ||
        inspected >= MAX_ITEMS * 2 ||
        budget.nodes >= MAX_NODES ||
        budget.chars >= MAX_OUTPUT_CHARS
      ) {
        truncated = true;
        break;
      }
      inspected += 1;
      const projectedKey = truncateText(key);
      budget.chars += entryIndent + JSON.stringify(projectedKey).length;
      try {
        const propertyValue = record[key];
        if (isOmitted(propertyValue)) {
          continue;
        }
        result[projectedKey] = projectPreviewValue(
          propertyValue,
          depth + 1,
          ancestors,
          budget
        );
        count += 1;
      } catch {
        budget.nodes += 1;
        budget.chars += 9;
        result[projectedKey] = "[Error]";
        count += 1;
      }
    }
    if (truncated) {
      result["…"] = "…";
    }
    return result;
  } catch {
    return "[Error]";
  } finally {
    ancestors.delete(value);
  }
};

export const formatJsonValue = (value: unknown): string => {
  try {
    if (isOmitted(value)) {
      return "";
    }
    const projected = projectPreviewValue(value, 0, new Set(), {
      nodes: 0,
      chars: 0,
    });
    return JSON.stringify(projected, null, 2) ?? "";
  } catch {
    return "";
  }
};

export const ValuePreviewFrame = ({
  value,
  text,
  invalid = false,
  chromeless = true,
  ariaLabel,
  ariaLive,
  ariaBusy = false,
}: {
  value?: unknown;
  text?: string;
  invalid?: boolean;
  chromeless?: boolean;
  ariaLabel?: string;
  ariaLive?: "polite" | "assertive" | "off";
  ariaBusy?: boolean;
}) => {
  const jsonLanguage = useCodeEditorLanguageSupport("json");
  const isPlainText = text !== undefined;

  const formattedValue = useMemo(
    () => (isPlainText ? text : formatJsonValue(value)),
    [isPlainText, text, value]
  );

  const extensions = useMemo(() => {
    const liveExtensions =
      ariaLive !== undefined || ariaBusy
        ? [
            EditorView.contentAttributes.of({
              ...(ariaLive === undefined
                ? {}
                : { "aria-live": ariaLive, "aria-atomic": "true" }),
              ...(ariaBusy ? { "aria-busy": "true" } : {}),
            }),
          ]
        : [];
    if (isPlainText) {
      return liveExtensions;
    }
    return [
      ...(jsonLanguage !== undefined
        ? [jsonLanguage, foldGutterExtension]
        : [foldGutterExtension]),
      ...liveExtensions,
    ];
  }, [isPlainText, jsonLanguage, ariaLive, ariaBusy]);

  return (
    <Grid
      align="stretch"
      css={{
        height: "100%",
        overflow: "hidden",
        boxSizing: "content-box",
        position: "relative",
        gridTemplateRows: "minmax(0, 1fr)",
      }}
    >
      <EditorContent
        ariaLabel={ariaLabel}
        readOnly
        chromeless={chromeless}
        invalid={invalid}
        extensions={extensions}
        value={formattedValue}
        onChange={() => {}}
        onChangeComplete={() => {}}
      />
    </Grid>
  );
};
