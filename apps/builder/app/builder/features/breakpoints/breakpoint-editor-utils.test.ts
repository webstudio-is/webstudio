import { describe, test, expect } from "vitest";
import {
  isConditionBasedBreakpoint,
  isWidthBasedBreakpoint,
  isValidBreakpoint,
  buildBreakpointFromEditorState,
  hasUnsavedChanges,
} from "./breakpoint-editor-utils";

describe("breakpoint-editor-utils", () => {
  describe("isConditionBasedBreakpoint", () => {
    test("returns true for breakpoint with condition", () => {
      expect(
        isConditionBasedBreakpoint({ condition: "orientation:portrait" })
      ).toBe(true);
    });

    test("returns false for breakpoint with empty condition", () => {
      expect(isConditionBasedBreakpoint({ condition: "" })).toBe(false);
      expect(isConditionBasedBreakpoint({ condition: "  " })).toBe(false);
    });

    test("returns false for breakpoint without condition", () => {
      expect(isConditionBasedBreakpoint({})).toBe(false);
    });
  });

  describe("isWidthBasedBreakpoint", () => {
    test("returns true for breakpoint with minWidth", () => {
      expect(isWidthBasedBreakpoint({ minWidth: 1024 })).toBe(true);
    });

    test("returns true for breakpoint with maxWidth", () => {
      expect(isWidthBasedBreakpoint({ maxWidth: 768 })).toBe(true);
    });

    test("returns false for breakpoint without width", () => {
      expect(isWidthBasedBreakpoint({})).toBe(false);
    });
  });

  describe("isValidBreakpoint", () => {
    test("returns true for condition-based breakpoint", () => {
      expect(isValidBreakpoint({ condition: "orientation:portrait" })).toBe(
        true
      );
    });

    test("returns true for width-based breakpoint", () => {
      expect(isValidBreakpoint({ minWidth: 1024 })).toBe(true);
      expect(isValidBreakpoint({ maxWidth: 768 })).toBe(true);
    });

    test("returns false for breakpoint with neither condition nor width", () => {
      expect(isValidBreakpoint({})).toBe(false);
    });
  });

  describe("buildBreakpointFromEditorState", () => {
    test("builds condition-based breakpoint", () => {
      const result = buildBreakpointFromEditorState(
        { id: "id1", label: "" },
        {
          label: "Portrait",
          condition: "orientation:portrait",
          type: "minWidth",
          width: 0,
        }
      );

      expect(result).toEqual({
        id: "id1",
        label: "Portrait",
        condition: "orientation:portrait",
      });
    });

    test("builds width-based breakpoint with minWidth", () => {
      const result = buildBreakpointFromEditorState(
        { id: "id2", label: "" },
        { label: "Desktop", condition: "", type: "minWidth", width: 1024 }
      );

      expect(result).toEqual({
        id: "id2",
        label: "Desktop",
        minWidth: 1024,
      });
    });

    test("builds width-based breakpoint with maxWidth", () => {
      const result = buildBreakpointFromEditorState(
        { id: "id3", label: "" },
        { label: "Mobile", condition: "", type: "maxWidth", width: 768 }
      );

      expect(result).toEqual({
        id: "id3",
        label: "Mobile",
        maxWidth: 768,
      });
    });

    test("allows zero as valid width (e.g., base breakpoint)", () => {
      const result = buildBreakpointFromEditorState(
        { id: "id4", label: "" },
        { label: "Base", condition: "", type: "minWidth", width: 0 }
      );

      expect(result).toEqual({
        id: "id4",
        label: "Base",
        minWidth: 0,
      });
    });

    test("converts to width-based when condition is cleared", () => {
      const original = {
        id: "id5",
        label: "Portrait",
        condition: "orientation:portrait",
      };

      const result = buildBreakpointFromEditorState(original, {
        label: "Portrait",
        condition: "",
        type: "minWidth",
        width: 0,
      });

      // When condition is cleared with valid width (including 0), convert to width-based
      expect(result).toEqual({
        id: "id5",
        label: "Portrait",
        minWidth: 0,
      });
    });

    test("does not build breakpoint when label is empty", () => {
      const original = {
        id: "id6",
        label: "Original",
        minWidth: 1024,
      };

      const result = buildBreakpointFromEditorState(original, {
        label: "  ",
        condition: "",
        type: "minWidth",
        width: 1024,
      });

      expect(result).toBeUndefined();
    });
  });

  describe("hasUnsavedChanges", () => {
    test("returns true when label changed", () => {
      const original = { id: "1", label: "Old", minWidth: 1024 };
      expect(hasUnsavedChanges(original, "New", "", "minWidth", 1024)).toBe(
        true
      );
    });

    test("returns true when condition changed", () => {
      const original = {
        id: "1",
        label: "Test",
        condition: "orientation:portrait",
      };
      expect(
        hasUnsavedChanges(
          original,
          "Test",
          "orientation:landscape",
          "minWidth",
          0
        )
      ).toBe(true);
    });

    test("returns true when width value changed", () => {
      const original = { id: "1", label: "Test", minWidth: 1024 };
      expect(hasUnsavedChanges(original, "Test", "", "minWidth", 768)).toBe(
        true
      );
    });

    test("returns false when nothing changed", () => {
      const original = { id: "1", label: "Test", minWidth: 1024 };
      expect(hasUnsavedChanges(original, "Test", "", "minWidth", 1024)).toBe(
        false
      );
    });

    test("returns false for condition-based breakpoint with unchanged condition", () => {
      const original = {
        id: "1",
        label: "Test",
        condition: "orientation:portrait",
      };
      expect(
        hasUnsavedChanges(
          original,
          "Test",
          "orientation:portrait",
          "minWidth",
          0
        )
      ).toBe(false);
    });
  });
});

test.each([
  "(min-width: 700px",
  "(width >=)",
  "(>=)",
  "(width =)",
  "(width == 767px)",
  "(width > 400px) or (width <)",
])("rejects new malformed conditions but preserves saved %s", (condition) => {
  const draft = {
    label: "Name",
    condition,
    type: "minWidth",
    width: 0,
  } as const;
  expect(
    buildBreakpointFromEditorState({ id: "id", label: "Old" }, draft)
  ).toBeUndefined();
  expect(
    buildBreakpointFromEditorState({ id: "id", label: "Old", condition }, draft)
  ).toEqual({ id: "id", label: "Name", condition });
});

test.each([
  "width >= 400px",
  "(width = 767px)",
  "(767px = width)",
  "(400px < width <= 900px)",
  "(aspect-ratio >= 3/2)",
  "(width > calc(100px + 1em))",
])("accepts a valid range %s", (condition) => {
  expect(
    buildBreakpointFromEditorState(
      { id: "id", label: "Old" },
      { label: "Name", condition, type: "minWidth", width: 0 }
    )
  ).toEqual({ id: "id", label: "Name", condition });
});
