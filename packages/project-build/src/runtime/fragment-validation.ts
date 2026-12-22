import { isKeyframesProperty } from "@webstudio-is/css-engine";
import {
  ROOT_INSTANCE_ID,
  type StyleDecl,
  type StyleSource,
  type StyleSourceSelection,
} from "@webstudio-is/sdk";
import { getFragmentRootLocalStyleSourceIds } from "./style-copy";
import {
  isKeyframesStyleValue,
  parseGeneratedStyleDeclaration,
} from "./style-utils";

export const getFragmentExclusiveRootLocalStyleSourceIds = ({
  styleSources,
  styleSourceSelections,
}: {
  styleSources: Iterable<StyleSource>;
  styleSourceSelections: Iterable<StyleSourceSelection>;
}) => {
  const selections = Array.isArray(styleSourceSelections)
    ? styleSourceSelections
    : Array.from(styleSourceSelections);
  const rootLocalIds = getFragmentRootLocalStyleSourceIds({
    styleSources,
    styleSourceSelections: selections,
  });
  if (rootLocalIds.size === 0) {
    return rootLocalIds;
  }
  for (const selection of selections) {
    if (selection.instanceId !== ROOT_INSTANCE_ID) {
      for (const id of selection.values) {
        rootLocalIds.delete(id);
      }
    }
  }
  return rootLocalIds;
};

export const getFragmentKeyframesValidationIssues = ({
  styleSources,
  styleSourceSelections,
  styles,
}: {
  styleSources: Iterable<StyleSource> | (() => Iterable<StyleSource>);
  styleSourceSelections:
    | Iterable<StyleSourceSelection>
    | (() => Iterable<StyleSourceSelection>);
  styles: Iterable<StyleDecl>;
}): Array<{ message: string; path: Array<string | number> }> => {
  let exclusiveRootLocalIds: Set<StyleSource["id"]> | undefined;
  const issues: Array<{ message: string; path: Array<string | number> }> = [];
  let index = 0;
  for (const style of styles) {
    const isKeyframesProp = isKeyframesProperty(style.property);
    if (isKeyframesProp) {
      exclusiveRootLocalIds ??= getFragmentExclusiveRootLocalStyleSourceIds({
        styleSources:
          typeof styleSources === "function" ? styleSources() : styleSources,
        styleSourceSelections:
          typeof styleSourceSelections === "function"
            ? styleSourceSelections()
            : styleSourceSelections,
      });
      if (exclusiveRootLocalIds.has(style.styleSourceId) === false) {
        issues.push({
          message: "Global keyframes can only be defined on Global Root",
          path: ["styles", index, "styleSourceId"],
        });
        index += 1;
        continue;
      }
    }
    if (isKeyframesProp || isKeyframesStyleValue(style.value)) {
      const parsed = parseGeneratedStyleDeclaration(style);
      for (const message of parsed.errors) {
        issues.push({
          message,
          path: ["styles", index],
        });
      }
    }
    index += 1;
  }
  return issues;
};
