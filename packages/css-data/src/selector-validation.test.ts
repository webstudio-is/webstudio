import { describe, test, expect } from "vitest";
import { isPseudoElement } from "./index";
import { validateSelector } from "./selector-validation";

describe("validateSelector", () => {
  test("reads the condition from one nested tag", () => {
    expect(validateSelector(' h2[data-state="open"]:hover')).toMatchObject({
      success: true,
      type: "tag",
      tag: "h2",
      condition: '[data-state="open"]:hover',
    });
    expect(validateSelector(" h2[ data-state = open ]:hover")).toMatchObject({
      success: true,
      type: "tag",
      tag: "h2",
      condition: "[ data-state = open ]:hover",
    });
    expect(validateSelector(" h2:before")).toMatchObject({
      success: true,
      type: "pseudo-element",
    });
  });
  test.each([
    ":hover, body",
    "body:hover",
    ".class",
    "#identifier",
    ":hover + .tooltip",
    ":hover ~ .tooltip",
  ])(
    "rejects selector syntax that can escape element scope: %s",
    (selector) => {
      expect(validateSelector(selector)).toMatchObject({ success: false });
    }
  );

  test.each([
    ":hover:focus-visible",
    "[data-state=open]:hover",
    ":not(.disabled, [aria-disabled=true])",
  ])("accepts compound state suffixes: %s", (selector) => {
    expect(validateSelector(selector).success).toBe(true);
  });

  test.each([
    ":hover .button",
    ":focus-within input",
    "[data-state=open] [data-part=content]",
    ":hover > .icon",
    ":not(.disabled) > [aria-hidden=true]",
  ])("accepts states targeting descendants: %s", (selector) => {
    expect(validateSelector(selector).success).toBe(true);
  });

  test.each([
    [":hover .button", ":hover", " .button"],
    [":hover > .icon", ":hover", " > .icon"],
    ["[data-state=open] h2", "[data-state=open]", " h2"],
    [":is(.active, .selected) > .icon", ":is(.active, .selected)", " > .icon"],
  ])(
    "separates the styled element from its descendant: %s",
    (selector, scopedState, descendant) => {
      expect(validateSelector(selector)).toMatchObject({
        success: true,
        scopedState,
        pseudoElement: "",
        descendant,
      });
    }
  );

  test.each([
    ['[data-state="closed"]::before', '[data-state="closed"]', "::before"],
    [":hover::after", ":hover", "::after"],
    ["::before", "", "::before"],
    [":hover:before", ":hover", ":before"],
    [":hover:after", ":hover", ":after"],
    [":hover:first-line", ":hover", ":first-line"],
    [":hover:first-letter", ":hover", ":first-letter"],
    ['[data-state="closed"]:before', '[data-state="closed"]', ":before"],
    [
      '[data-state="closed"]:hover:first-letter',
      '[data-state="closed"]:hover',
      ":first-letter",
    ],
    ["::part(button):hover", "", "::part(button):hover"],
    [":hover::placeholder", ":hover", "::placeholder"],
    [":hover::backdrop", ":hover", "::backdrop"],
    [":hover::selection", ":hover", "::selection"],
    [":hover::part(button)", ":hover", "::part(button)"],
    [":hover::slotted(span)", ":hover", "::slotted(span)"],
  ])(
    "separates element state from pseudo-element suffix: %s",
    (selector, scopedState, pseudoElement) => {
      expect(validateSelector(selector)).toMatchObject({
        success: true,
        type: "pseudo-element",
        scopedState,
        pseudoElement,
        descendant: "",
      });
    }
  );

  test.each([
    "::before .child",
    ":hover::before > .icon",
    ":before .child",
    ":after > .icon",
    ":first-line span",
    ":first-letter > span",
    ":hover:before .child",
    ":hover:after > .icon",
    '[data-state="open"]:first-line span',
    ":hover .child:before .grandchild",
  ])("rejects combinators after pseudo-elements: %s", (selector) => {
    expect(validateSelector(selector)).toMatchObject({ success: false });
  });

  test.each([
    ":hover",
    "[data-state=open]",
    "::before",
    " h2",
    " h2:hover",
    ' h2[a="123"]',
    " h2::before",
  ])(
    "accepts a styled-element condition or one nested tag in Add more: %s",
    (selector) => {
      expect(validateSelector(selector).success).toBe(true);
    }
  );

  test.each([
    " p",
    " button:hover",
    " a[aria-current=page]",
    ' div[a="123"]',
    " div::before",
  ])("accepts one descendant tag and its states: %s", (selector) => {
    expect(validateSelector(selector)).toMatchObject({
      success: true,
      type: "tag",
    });
  });

  test.each([" p strong", " .card", " #card", " p + span"])(
    "rejects unsupported descendant tag selectors: %s",
    (selector) => {
      expect(validateSelector(selector).success).toBe(false);
    }
  );

  test("limits a tag token to states of its own tag", () => {
    expect(
      validateSelector(":hover", { allowDescendants: false }).success
    ).toBe(true);
    expect(validateSelector(" p", { allowDescendants: false }).success).toBe(
      false
    );
    expect(
      validateSelector(":hover p", { allowDescendants: false }).success
    ).toBe(false);
  });

  test.each([
    ":not-a-real-state:hover",
    ":hover:not-a-real-state",
    ":hover::not-a-real-element",
    ":not(:not-a-real-state)",
  ])(
    "rejects invalid selectors anywhere in a compound state: %s",
    (selector) => {
      expect(validateSelector(selector)).toMatchObject({ success: false });
    }
  );
  describe("valid selectors", () => {
    test("simple pseudo-classes", () => {
      const selectors = [
        ":hover",
        ":focus",
        ":active",
        ":visited",
        ":disabled",
        ":checked",
        ":focus-visible",
        ":focus-within",
      ];

      for (const selector of selectors) {
        const result = validateSelector(selector);
        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.type).toBe("pseudo-class");
        }
      }
    });

    test("simple pseudo-elements", () => {
      const selectors = [
        "::before",
        "::after",
        "::placeholder",
        "::first-line",
        "::first-letter",
        "::selection",
        "::marker",
        "::backdrop",
      ];

      for (const selector of selectors) {
        const result = validateSelector(selector);
        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.type).toBe("pseudo-element");
        }
      }
    });

    test("legacy single-colon pseudo-elements", () => {
      const selectors = [":before", ":after", ":first-line", ":first-letter"];

      for (const selector of selectors) {
        const result = validateSelector(selector);
        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.type).toBe("pseudo-element");
        }
      }
    });

    test("functional pseudo-classes with simple selectors", () => {
      const selectors = [":not(div)", ":is(a)", ":where(span)", ":has(p)"];

      for (const selector of selectors) {
        const result = validateSelector(selector);
        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.type).toBe("pseudo-class");
        }
      }
    });

    test("functional pseudo-classes with An+B notation", () => {
      const selectors = [
        ":nth-child(2n)",
        ":nth-last-child(odd)",
        ":nth-of-type(3n+1)",
        ":nth-last-of-type(even)",
      ];

      for (const selector of selectors) {
        const result = validateSelector(selector);
        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.type).toBe("pseudo-class");
        }
      }
    });

    test("functional pseudo-classes with nested selectors", () => {
      const selectors = [
        ":not(.class)",
        ":is(#id)",
        ":where([attr])",
        ":has(> div)",
      ];

      for (const selector of selectors) {
        const result = validateSelector(selector);
        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.type).toBe("pseudo-class");
        }
      }
    });

    test("shadow DOM pseudo-classes", () => {
      const selectors = [":host", ":host(.class)", ":host-context(.class)"];

      for (const selector of selectors) {
        const result = validateSelector(selector);
        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.type).toBe("pseudo-class");
        }
      }
    });

    test("linguistic pseudo-classes", () => {
      const selectors = [":lang(en)", ":dir(rtl)", ":dir(ltr)"];

      for (const selector of selectors) {
        const result = validateSelector(selector);
        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.type).toBe("pseudo-class");
        }
      }
    });

    test("custom state pseudo-class", () => {
      const result = validateSelector(":state(custom)");
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.type).toBe("pseudo-class");
      }
    });

    test("time-dimensional pseudo-classes", () => {
      const selectors = [":current", ":past", ":future"];

      for (const selector of selectors) {
        const result = validateSelector(selector);
        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.type).toBe("pseudo-class");
        }
      }
    });

    test("less common pseudo-elements from generated list", () => {
      const selectors = [
        "::grammar-error",
        "::spelling-error",
        "::target-text",
        "::file-selector-button",
      ];

      for (const selector of selectors) {
        const result = validateSelector(selector);
        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.type).toBe("pseudo-element");
        }
      }
    });

    test("functional pseudo-elements", () => {
      const selectors = ["::part(tab)", "::slotted(span)"];

      for (const selector of selectors) {
        const result = validateSelector(selector);
        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.type).toBe("pseudo-element");
        }
      }
    });
  });

  describe("attribute selectors", () => {
    test("basic attribute selectors", () => {
      const selectors = [
        "[data-state]",
        "[data-state=open]",
        "[data-state=closed]",
        "[aria-expanded=true]",
        "[aria-hidden=false]",
      ];

      for (const selector of selectors) {
        const result = validateSelector(selector);
        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.type).toBe("attribute");
        }
      }
    });

    test("attribute selectors with operators", () => {
      const selectors = [
        "[class~=foo]",
        "[lang|=en]",
        "[href^=https]",
        '[src$=".png"]',
        "[title*=hello]",
      ];

      for (const selector of selectors) {
        const result = validateSelector(selector);
        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.type).toBe("attribute");
        }
      }
    });

    test("attribute selectors with quotes", () => {
      const selectors = [
        '[data-state="open"]',
        "[data-state='closed']",
        '[aria-label="menu button"]',
      ];

      for (const selector of selectors) {
        const result = validateSelector(selector);
        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.type).toBe("attribute");
        }
      }
    });

    test("case-insensitive attribute selectors", () => {
      const selectors = ["[type=text i]", "[href$=PDF i]"];

      for (const selector of selectors) {
        const result = validateSelector(selector);
        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.type).toBe("attribute");
        }
      }
    });
  });

  describe("invalid selectors", () => {
    test("empty selector", () => {
      const result = validateSelector("");
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toBe("Selector cannot be empty");
      }
    });

    test("whitespace-only selector", () => {
      const result = validateSelector("   ");
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toBe("Selector cannot be empty");
      }
    });

    test("selector not starting with colon or bracket", () => {
      const result = validateSelector("hover");
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toBe(
          "Selector must start with a colon (:) for pseudo-classes, double colon (::) for pseudo-elements, or bracket ([) for attribute selectors"
        );
      }
    });

    test("invalid pseudo-class name", () => {
      const result = validateSelector(":not-a-real-pseudo-class");
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toBe("Invalid pseudo-class");
      }
    });

    test("invalid functional pseudo-class name", () => {
      const result = validateSelector(":blablubb(div)");
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toBe("Invalid pseudo-class");
      }
    });

    test("invalid pseudo-element name", () => {
      const result = validateSelector("::not-a-real-pseudo-element");
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toBe("Invalid pseudo-element");
      }
    });

    test("unbalanced parentheses in functional pseudo-class", () => {
      const result = validateSelector(":not(div");
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toBe("Invalid CSS selector syntax");
      }
    });

    test("unbalanced parentheses - too many closing", () => {
      const result = validateSelector(":not(div))");
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toBe("Invalid CSS selector syntax");
      }
    });

    test("invalid syntax inside functional pseudo-class", () => {
      // css-tree is lenient and will parse this
      // The browser will ultimately reject truly invalid selectors
      const result = validateSelector(":has(>>invalid)");
      // This actually parses in css-tree (it's lenient)
      expect(result.success).toBe(true);
    });

    test("unbalanced brackets in attribute selector", () => {
      const result = validateSelector("[data-state");
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toBe("Invalid CSS selector syntax");
      }
    });

    test.each([
      ":placeholder",
      ":backdrop",
      ":selection",
      ":part(button)",
      ":slotted(span)",
      ":before()",
      ":after()",
      ":first-line()",
      ":first-letter()",
      ":hover:placeholder",
      '[data-state="open"]:backdrop',
      ":hover:selection",
      ":hover:part(button)",
      '[data-state="closed"]:slotted(span)',
      ":hover:before()",
      " h2:placeholder",
      " h2:before()",
      ":hover .child:placeholder",
      ":not(:placeholder)",
      ":not(:before())",
    ])(
      "rejects non-legacy or functional single-colon pseudo-elements: %s",
      (selector) => {
        const result = validateSelector(selector);
        expect(result).toEqual({
          success: false,
          error: "Invalid pseudo-class",
        });
      }
    );
  });
});

describe("isPseudoElement", () => {
  test("recognizes double-colon pseudo-elements and the four legacy single-colon names", () => {
    for (const state of [
      "::before",
      "::after",
      "::first-line",
      "::first-letter",
      "::placeholder",
      "::backdrop",
      "::selection",
      ":before",
      ":after",
      ":first-line",
      ":first-letter",
    ]) {
      expect(isPseudoElement(state)).toBe(true);
    }
  });

  test("rejects modern or functional single-colon pseudo-elements", () => {
    for (const state of [
      ":placeholder",
      ":backdrop",
      ":selection",
      ":part(button)",
      ":slotted(span)",
      ":before()",
      ":hover",
      "",
    ]) {
      expect(isPseudoElement(state)).toBe(false);
    }
  });
});
