import { describe, test, expect } from "vitest";
import { CompletionContext } from "@codemirror/autocomplete";
import { EditorSelection, EditorState } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { javascript } from "@codemirror/lang-javascript";
import {
  allowedArrayMethods,
  allowedStringMethods,
} from "@webstudio-is/expression";
import {
  completionPath,
  formatValue,
  generateCompletionOptions,
  getCompletionTarget,
  getCompletionReplacement,
  getExpressionPathInsertion,
} from "./expression-editor";

type CompletionReplacement = ReturnType<typeof getCompletionReplacement>;

const applyReplacement = (
  value: string,
  { text, from, to }: CompletionReplacement
) => {
  return `${value.slice(0, from)}${text}${value.slice(to)}`;
};

const expectMethodOptions = ({
  options,
  methods,
  detail,
}: {
  options: ReturnType<typeof generateCompletionOptions>;
  methods: ReadonlySet<string>;
  detail: string;
}) => {
  for (const method of methods) {
    expect(options).toContainEqual({
      label: method,
      displayLabel: `${method}()`,
      detail,
      type: "method",
      insertText: `${method}()`,
    });
  }
};

const expectMethodsInsertAsCalls = ({
  methods,
  objectName,
}: {
  methods: ReadonlySet<string>;
  objectName: string;
}) => {
  const memberPrefix = `${objectName}.`;

  for (const method of methods) {
    const value = `${memberPrefix}${method.slice(0, 3)}`;
    const result = applyReplacement(
      value,
      getCompletionReplacement({
        label: method,
        insertText: `${method}()`,
        type: "method",
        pathLength: 1,
        from: memberPrefix.length,
        to: value.length,
      })
    );

    expect(result).toEqual(`${memberPrefix}${method}()`);
    expect(result).not.toContain(`["${method}()"]`);
  }
};

const getCompletionPath = (value: string) => {
  const state = EditorState.create({
    doc: value,
    extensions: [javascript({})],
  });
  return completionPath(new CompletionContext(state, value.length, true));
};

describe("formatValue", () => {
  test("formats missing preview values as an empty editor string", () => {
    expect(formatValue(undefined)).toEqual("");
    expect(typeof formatValue(undefined)).toEqual("string");
  });

  test("always returns a string for editor values", () => {
    expect(formatValue(() => {})).toEqual("");
    expect(formatValue("text")).toEqual('"text"');
    expect(formatValue(0)).toEqual("0");
  });
});

describe("generateCompletionOptions", () => {
  describe("object properties", () => {
    test("returns object properties with preview values", () => {
      const target = { name: "John", age: 30, email: "john@example.com" };
      const options = generateCompletionOptions({
        target,
        pathName: "",
        pathLength: 1,
      });

      expect(options).toEqual([
        { label: "name", detail: `"John"` },
        { label: "age", detail: "30" },
        { label: "email", detail: `"john@example.com"` },
      ]);
    });

    test("returns all properties regardless of pathName (filtering happens in CodeMirror layer)", () => {
      const target = { name: "John", age: 30, email: "john@example.com" };
      const options = generateCompletionOptions({
        target,
        pathName: "na",
        pathLength: 1,
      });

      // generateCompletionOptions doesn't filter - that's done by matchSorter in scopeCompletionSource
      expect(options).toEqual([
        { label: "name", detail: `"John"` },
        { label: "age", detail: "30" },
        { label: "email", detail: `"john@example.com"` },
      ]);
    });

    test("handles properties with special characters", () => {
      const target = { "prop with spaces": "value", "123": "numeric key" };
      const options = generateCompletionOptions({
        target,
        pathName: "",
        pathLength: 1,
      });

      // Object.entries order for number-like keys may vary
      const labels = options.map((o) => o.label);
      expect(labels).toContain("prop with spaces");
      expect(labels).toContain("123");
    });
  });

  describe("array properties and methods", () => {
    test("returns array indices, length property, and methods", () => {
      const target = ["apple", "banana", "cherry"];
      const options = generateCompletionOptions({
        target,
        pathName: "",
        pathLength: 1,
      });

      // Should include indices, length, and all array methods
      const labels = options.map((o) => o.label);
      expect(labels).toContain("0");
      expect(labels).toContain("1");
      expect(labels).toContain("2");
      expect(labels).toContain("length");
      expectMethodOptions({
        options,
        methods: allowedArrayMethods,
        detail: "array method",
      });

      // Check specific values
      const lengthOption = options.find((o) => o.label === "length");
      expect(lengthOption).toEqual({
        label: "length",
        detail: "3",
        type: "property",
      });
    });

    test("filters length property by pathName", () => {
      const target = [1, 2, 3, 4, 5];
      const options = generateCompletionOptions({
        target,
        pathName: "len",
        pathLength: 1,
      });

      expect(options).toContainEqual({
        label: "length",
        detail: "5",
        type: "property",
      });
    });

    test("returns array methods after string method calls returning arrays", () => {
      const path = getCompletionPath("Test.split(2).");
      expect(path).toEqual({
        path: [],
        name: "",
        expression: "Test.split(2)",
      });

      const target = getCompletionTarget({
        ...path!,
        scope: { Test: "Test" },
      });
      const options = generateCompletionOptions({
        target,
        pathName: "",
        pathLength: 1,
      });

      expectMethodOptions({
        options,
        methods: allowedArrayMethods,
        detail: "array method",
      });
    });

    test("filters array methods after string method calls returning arrays", () => {
      const path = getCompletionPath("Test.split(2).toS");
      expect(path).toEqual({
        path: [],
        name: "toS",
        expression: "Test.split(2)",
      });

      const target = getCompletionTarget({
        ...path!,
        scope: { Test: "Test" },
      });
      const labels = generateCompletionOptions({
        target,
        pathName: path!.name,
        pathLength: 1,
      }).map((option) => option.label);

      expect(labels).toEqual(["toString"]);
    });
  });

  describe("string methods", () => {
    test("returns string methods when target is a string", () => {
      const target = "hello world";
      const options = generateCompletionOptions({
        target,
        pathName: "",
        pathLength: 1,
      });

      expectMethodOptions({
        options,
        methods: allowedStringMethods,
        detail: "string method",
      });
    });

    test("filters string methods by pathName", () => {
      const target = "test string";
      const options = generateCompletionOptions({
        target,
        pathName: "upper",
        pathLength: 1,
      });

      // Should include both toUpperCase and toLocaleUpperCase
      const labels = options.map((o) => o.label);
      expect(labels).toContain("toUpperCase");
      expect(labels).toContain("toLocaleUpperCase");
    });

    test("returns string methods after array method calls returning strings", () => {
      const path = getCompletionPath("items.join().");
      expect(path).toEqual({
        path: [],
        name: "",
        expression: "items.join()",
      });

      const target = getCompletionTarget({
        ...path!,
        scope: { items: ["T", "e", "s", "t"] },
      });
      const options = generateCompletionOptions({
        target,
        pathName: "",
        pathLength: 1,
      });

      expectMethodOptions({
        options,
        methods: allowedStringMethods,
        detail: "string method",
      });
    });

    test("returns string methods after string-only calls on unknown receivers", () => {
      const path = getCompletionPath(`Test.replace("e", "a").`);
      expect(path).toEqual({
        path: [],
        name: "",
        expression: `Test.replace("e", "a")`,
      });

      const target = getCompletionTarget({
        ...path!,
        scope: {},
      });
      const options = generateCompletionOptions({
        target,
        pathName: "",
        pathLength: 1,
      });

      expectMethodOptions({
        options,
        methods: allowedStringMethods,
        detail: "string method",
      });
    });

    test("does not infer conflicting return kinds for unknown receivers", () => {
      const path = getCompletionPath("value.slice().");
      expect(path).toEqual({
        path: [],
        name: "",
        expression: "value.slice()",
      });

      expect(
        getCompletionTarget({
          ...path!,
          scope: {},
        })
      ).toEqual(undefined);
    });

    test("does not return string methods for non-string targets", () => {
      const target = { name: "test" };
      const options = generateCompletionOptions({
        target,
        pathName: "upper",
        pathLength: 1,
      });

      // Should only return object properties, no string methods
      const methodOptions = options.filter((o) => o.type === "method");
      expect(methodOptions).toEqual([]);
    });
  });

  describe("method completion insertion", () => {
    test("inserts all supported string methods as method calls", () => {
      expectMethodsInsertAsCalls({
        methods: allowedStringMethods,
        objectName: "Test",
      });
    });

    test("inserts all supported array methods as method calls", () => {
      expectMethodsInsertAsCalls({
        methods: allowedArrayMethods,
        objectName: "items",
      });
    });

    test("keeps non-identifier properties as computed members", () => {
      const value = "Test.";

      expect(
        applyReplacement(
          value,
          getCompletionReplacement({
            label: "prop with spaces",
            pathLength: 1,
            from: value.length,
            to: value.length,
          })
        )
      ).toEqual(`Test["prop with spaces"]`);
    });

    test("keeps numeric properties as computed members", () => {
      const value = "items.";

      expect(
        applyReplacement(
          value,
          getCompletionReplacement({
            label: "0",
            pathLength: 1,
            from: value.length,
            to: value.length,
          })
        )
      ).toEqual("items[0]");
    });
  });

  describe("completion replacement ranges", () => {
    test("replaces only the typed identifier for identifier properties", () => {
      const value = "Test.na";

      expect(
        applyReplacement(
          value,
          getCompletionReplacement({
            label: "name",
            pathLength: 1,
            from: "Test.".length,
            to: value.length,
          })
        )
      ).toEqual("Test.name");
    });

    test("does not rewrite top-level non-identifier variables as computed members", () => {
      expect(
        getCompletionReplacement({
          label: "$ws$dataSource$example",
          pathLength: 0,
          from: 0,
          to: 0,
        })
      ).toEqual({
        text: "$ws$dataSource$example",
        from: 0,
        to: 0,
      });
    });
  });

  describe("pathLength === 0 (top-level variables)", () => {
    test("does not include methods for top-level variables", () => {
      const target = "hello";
      const options = generateCompletionOptions({
        target,
        pathName: "",
        pathLength: 0,
      });

      expect(options).toEqual([]);
    });

    test("returns array indices for top-level arrays (but no methods)", () => {
      const target = [1, 2, 3];
      const options = generateCompletionOptions({
        target,
        pathName: "",
        pathLength: 0,
      });

      // At pathLength === 0, we get array indices but no length/methods
      expect(options).toEqual([
        { label: "0", detail: "1" },
        { label: "1", detail: "2" },
        { label: "2", detail: "3" },
      ]);
    });
  });

  describe("non-object targets", () => {
    test("returns empty array for null", () => {
      const options = generateCompletionOptions({
        target: null,
        pathName: "",
        pathLength: 1,
      });

      expect(options).toEqual([]);
    });

    test("returns empty array for undefined", () => {
      const options = generateCompletionOptions({
        target: undefined,
        pathName: "",
        pathLength: 1,
      });

      expect(options).toEqual([]);
    });

    test("returns empty array for primitive numbers", () => {
      const options = generateCompletionOptions({
        target: 42,
        pathName: "",
        pathLength: 1,
      });

      expect(options).toEqual([]);
    });
  });

  describe("edge cases", () => {
    test("handles empty object", () => {
      const options = generateCompletionOptions({
        target: {},
        pathName: "",
        pathLength: 1,
      });

      expect(options).toEqual([]);
    });

    test("handles empty array", () => {
      const options = generateCompletionOptions({
        target: [],
        pathName: "",
        pathLength: 1,
      });

      // Empty array has length and all array methods
      const labels = options.map((o) => o.label);
      expect(labels).toContain("length");
      for (const method of allowedArrayMethods) {
        expect(labels).toContain(method);
      }

      const lengthOption = options.find((o) => o.label === "length");
      expect(lengthOption).toEqual({
        label: "length",
        detail: "0",
        type: "property",
      });
    });

    test("handles nested values in preview", () => {
      const target = {
        nested: { inner: "value" },
        arr: [1, 2, 3],
      };
      const options = generateCompletionOptions({
        target,
        pathName: "",
        pathLength: 1,
      });

      // formatValuePreview returns "JSON" for complex objects
      expect(options).toEqual([
        { label: "nested", detail: "JSON" },
        { label: "arr", detail: "JSON" },
      ]);
    });
  });
});

describe("getExpressionPathInsertion", () => {
  const applyPathInsertion = (
    doc: string,
    path: string,
    anchor: number,
    head = anchor
  ) => {
    const state = EditorState.create({
      doc,
      selection: { anchor, head },
      extensions: [javascript({})],
    });
    const insertion = getExpressionPathInsertion(state, path);
    const transactionSpec =
      typeof insertion === "string"
        ? state.replaceSelection(insertion)
        : {
            changes: insertion,
            selection: { anchor: insertion.from + insertion.insert.length },
          };
    return state.update(transactionSpec).state.doc.toString();
  };

  test("inserts directly in empty editor or after operators", () => {
    expect(applyPathInsertion("", "sanity_url", 0)).toBe("sanity_url");
    expect(
      applyPathInsertion(
        "sanity_url + ",
        "company$32$name",
        "sanity_url + ".length
      )
    ).toBe("sanity_url + company$32$name");
  });

  test("separates from immediately preceding identifier with +", () => {
    expect(
      applyPathInsertion("sanity_url", "company$32$name", "sanity_url".length)
    ).toBe("sanity_url + company$32$name");
    expect(
      applyPathInsertion(
        "collection.data",
        "company$32$name",
        "collection.data".length
      )
    ).toBe("collection.data + company$32$name");
  });

  test("replaces selected sub-expressions without adding extra operators", () => {
    expect(
      applyPathInsertion(
        "first.title + suffix",
        "collection.data",
        0,
        "first.title".length
      )
    ).toBe("collection.data + suffix");
  });

  describe("template literal insertion", () => {
    test("wraps inserted path in ${...} inside template-literal text", () => {
      expect(applyPathInsertion("`hello  world`", "user.name", 7)).toBe(
        "`hello ${user.name} world`"
      );
      expect(applyPathInsertion("`hello`", "user.name", 1)).toBe(
        "`${user.name}hello`"
      );
      expect(applyPathInsertion("`hello`", "user.name", 6)).toBe(
        "`hello${user.name}`"
      );
      expect(applyPathInsertion("``", "user.name", 1)).toBe("`${user.name}`");
    });

    test("inserts bare path outside template delimiters", () => {
      expect(applyPathInsertion("`hello`", "user.name", 0)).toBe(
        "user.name`hello`"
      );
      expect(applyPathInsertion("`hello`", "user.name", 7)).toBe(
        "`hello`user.name"
      );
    });

    test("handles unclosed template literals", () => {
      expect(applyPathInsertion("`hello ", "user.name", 7)).toBe(
        "`hello ${user.name}"
      );
      expect(applyPathInsertion("`hello \\`", "user.name", 9)).toBe(
        "`hello \\`${user.name}"
      );
    });

    test("inserts bare path inside ${...} and ${path} outside ${...}", () => {
      expect(applyPathInsertion("`hello ${} world`", "user.name", 9)).toBe(
        "`hello ${user.name} world`"
      );
      expect(applyPathInsertion("`hello ${a + } world`", "user.name", 13)).toBe(
        "`hello ${a + user.name} world`"
      );
      expect(
        applyPathInsertion("`hello ${a} world`", "user.name", "`hello ".length)
      ).toBe("`hello ${user.name}${a} world`");
      expect(
        applyPathInsertion(
          "`hello ${a} world`",
          "user.name",
          "`hello ${a}".length
        )
      ).toBe("`hello ${a}${user.name} world`");
      expect(
        applyPathInsertion("`hello ${a}`", "user.name", "`hello ${a}".length)
      ).toBe("`hello ${a}${user.name}`");
    });

    test("preserves adjacency separator inside ${...}", () => {
      expect(
        applyPathInsertion("`hello ${a}`", "user.name", "`hello ${a".length)
      ).toBe("`hello ${a + user.name}`");
    });

    test("handles escaped \\${ and escaped backticks", () => {
      expect(applyPathInsertion("`hello \\${a} `", "user.name", 13)).toBe(
        "`hello \\${a} ${user.name}`"
      );
      expect(applyPathInsertion("`hello \\` `", "user.name", 10)).toBe(
        "`hello \\` ${user.name}`"
      );
      // Before `\${a}`, inserted path becomes a real interpolation.
      expect(applyPathInsertion("`\\${a}`", "user.name", 1)).toBe(
        "`${user.name}\\${a}`"
      );
      // Even preceding backslashes (`\\` before `${a}`): inserted path is a real interpolation.
      expect(applyPathInsertion("`\\\\${a}`", "user.name", 3)).toBe(
        "`\\\\${user.name}${a}`"
      );
      expect(applyPathInsertion("`hello \\\\`", "user.name", 9)).toBe(
        "`hello \\\\${user.name}`"
      );
      // Strictly inside an Escape token within template text: replaces the Escape
      // with `${path}` followed by the original escape sequence so `${path}` is
      // an active interpolation and the escape sequence is preserved.
      const escapedDollarResult = applyPathInsertion(
        "`\\${a}`",
        "user.name",
        2
      );
      expect(escapedDollarResult).toBe("`${user.name}\\${a}`");
      expect(applyPathInsertion("`\\\\\\${a}`", "user.name", 4)).toBe(
        "`\\\\${user.name}\\${a}`"
      );
      expect(applyPathInsertion("`hello \\`", "user.name", 8)).toBe(
        "`hello ${user.name}\\`"
      );
      const escapedNewlineResult = applyPathInsertion(
        "`hello \\n\\t`",
        "user.name",
        8
      );
      expect(escapedNewlineResult).toBe("`hello ${user.name}\\n\\t`");

      const parseNodes = (doc: string) => {
        const state = EditorState.create({
          doc,
          extensions: [javascript({})],
        });
        const nodes: Array<{ name: string; text: string; isError: boolean }> =
          [];
        ensureSyntaxTree(state, doc.length, 1000)?.iterate({
          enter(node) {
            nodes.push({
              name: node.name,
              text: doc.slice(node.from, node.to),
              isError: node.type.isError,
            });
          },
        });
        return nodes;
      };

      const dollarNodes = parseNodes(escapedDollarResult);
      expect(dollarNodes.some((node) => node.isError)).toBe(false);
      expect(dollarNodes).toContainEqual({
        name: "Interpolation",
        text: "${user.name}",
        isError: false,
      });

      const newlineNodes = parseNodes(escapedNewlineResult);
      expect(newlineNodes.some((node) => node.isError)).toBe(false);
      expect(newlineNodes).toContainEqual({
        name: "Interpolation",
        text: "${user.name}",
        isError: false,
      });
    });

    test("handles malformed/incomplete template nodes with a real closing backtick", () => {
      expect(applyPathInsertion("`hello ${a + }`", "user.name", 13)).toBe(
        "`hello ${a + user.name}`"
      );
      expect(applyPathInsertion("`hello ${a + }`", "user.name", 14)).toBe(
        "`hello ${a + }${user.name}`"
      );
      expect(applyPathInsertion("`hello ${a + } `", "user.name", 15)).toBe(
        "`hello ${a + } ${user.name}`"
      );
      expect(applyPathInsertion("`hello ${a + }`", "user.name", 15)).toBe(
        "`hello ${a + }`user.name"
      );
      expect(applyPathInsertion("`hello ${`", "user.name", 10)).toBe(
        "`hello ${`${user.name}"
      );
    });

    test("handles nested template literals", () => {
      const nested = "`outer ${`inner ${x}`}`";
      expect(
        applyPathInsertion(nested, "user.name", "`outer ${`inner ".length)
      ).toBe("`outer ${`inner ${user.name}${x}`}`");
      expect(
        applyPathInsertion(nested, "user.name", "`outer ${`inner ${".length)
      ).toBe("`outer ${`inner ${user.namex}`}`");
      expect(
        applyPathInsertion(nested, "user.name", "`outer ${`inner ${x}`}".length)
      ).toBe("`outer ${`inner ${x}`}${user.name}`");
    });

    test("handles selections inside and across template literals", () => {
      expect(
        applyPathInsertion(
          "`hello world`",
          "user.name",
          "`hello ".length,
          "`hello world".length
        )
      ).toBe("`hello ${user.name}`");
      expect(
        applyPathInsertion("`hello`", "user.name", 0, "`hello`".length)
      ).toBe("user.name");
      expect(
        applyPathInsertion(
          "`hello ${a}`",
          "user.name",
          "`hello ".length,
          "`hello ${a}".length
        )
      ).toBe("`hello user.name`");
    });

    test("does not wrap in ${...} inside ordinary strings or comments", () => {
      expect(applyPathInsertion('"hello "', "user.name", 7)).toBe(
        '"hello user.name"'
      );
      expect(applyPathInsertion("'hello '", "user.name", 7)).toBe(
        "'hello user.name'"
      );
      expect(applyPathInsertion("// `hello` ", "user.name", 11)).toBe(
        "// `hello` user.name"
      );
      expect(applyPathInsertion("/* `hello` */", "user.name", 10)).toBe(
        "/* `hello`user.name */"
      );
    });

    test("falls back safely on partial ${ delimiter", () => {
      expect(applyPathInsertion("`hello ${a}`", "user.name", 8)).toBe(
        "`hello $user.name{a}`"
      );
    });
  });

  describe("static data path replacement", () => {
    test("replaces full static dot path when caret is strictly inside", () => {
      expect(applyPathInsertion("system.search", "other.path", 3)).toBe(
        "other.path"
      );
      expect(applyPathInsertion("system.search", "other.path", 6)).toBe(
        "other.path"
      );
      expect(applyPathInsertion("system.search", "other.path", 7)).toBe(
        "other.path"
      );
      expect(applyPathInsertion("system.search", "other.path", 10)).toBe(
        "other.path"
      );
      expect(applyPathInsertion("a.b.c", "other.path", 3)).toBe("other.path");
    });

    test("replaces root variable and encoded variable names when strictly inside", () => {
      expect(applyPathInsertion("system", "other.path", 3)).toBe("other.path");
      expect(applyPathInsertion("company$32$name", "other.path", 7)).toBe(
        "other.path"
      );
    });

    test("replaces static numeric and string bracket paths when strictly inside", () => {
      expect(applyPathInsertion("items[0]", "other.path", 6)).toBe(
        "other.path"
      );
      expect(applyPathInsertion('system["search"]', "other.path", 10)).toBe(
        "other.path"
      );
      expect(applyPathInsertion("system['search']", "other.path", 10)).toBe(
        "other.path"
      );
      expect(applyPathInsertion('a.b[0]["cd"]', "other.path", 9)).toBe(
        "other.path"
      );
    });

    test("preserves normal insertion at path endpoints", () => {
      expect(applyPathInsertion("system.search", "other.path", 0)).toBe(
        "other.pathsystem.search"
      );
      expect(
        applyPathInsertion(
          "system.search",
          "other.path",
          "system.search".length
        )
      ).toBe("system.search + other.path");
      expect(applyPathInsertion("system", "other.path", 0)).toBe(
        "other.pathsystem"
      );
      expect(applyPathInsertion("system", "other.path", "system".length)).toBe(
        "system + other.path"
      );
    });

    test("preserves normal selection replacement when selection is non-empty", () => {
      expect(applyPathInsertion("system.search", "other.path", 3, 10)).toBe(
        "sysother.pathrch"
      );
    });

    test("replaces static path inside ${...}, operators, parentheses, and call args", () => {
      expect(
        applyPathInsertion("`hello ${system.search}`", "other.path", 17)
      ).toBe("`hello ${other.path}`");
      expect(
        applyPathInsertion("system.search + fallback", "other.path", 9)
      ).toBe("other.path + fallback");
      expect(applyPathInsertion("(system.search)", "other.path", 9)).toBe(
        "(other.path)"
      );
      expect(applyPathInsertion("fn(system.search)", "other.path", 11)).toBe(
        "fn(other.path)"
      );
    });

    test("falls back safely for dynamic computed access, calls, optional chaining, and incomplete syntax", () => {
      expect(applyPathInsertion("system[idx]", "other.path", 8)).toBe(
        "system[other.path]"
      );
      expect(applyPathInsertion("system[idx]", "other.path", 3)).toBe(
        "sysother.pathtem[idx]"
      );
      expect(applyPathInsertion("system.search()", "other.path", 9)).toBe(
        "system.seother.patharch()"
      );
      expect(applyPathInsertion("items.slice(0)", "other.path", 8)).toBe(
        "items.slother.pathice(0)"
      );
      expect(applyPathInsertion("(system.search)()", "other.path", 10)).toBe(
        "(system.seother.patharch)()"
      );
      expect(applyPathInsertion("((system.search))()", "other.path", 11)).toBe(
        "((system.seother.patharch))()"
      );
      expect(applyPathInsertion("new system.Search()", "other.path", 13)).toBe(
        "new system.Seother.patharch()"
      );
      expect(
        applyPathInsertion("new (system.Search)()", "other.path", 14)
      ).toBe("new (system.Seother.patharch)()");
      expect(applyPathInsertion("system.tag`hello`", "other.path", 9)).toBe(
        "system.taother.pathg`hello`"
      );
      expect(applyPathInsertion("(system.tag)`hello`", "other.path", 10)).toBe(
        "(system.taother.pathg)`hello`"
      );
      expect(
        applyPathInsertion("new Fn(system.search)", "other.path", 16)
      ).toBe("new Fn(other.path)");
      expect(applyPathInsertion("fn((system.search))", "other.path", 13)).toBe(
        "fn((other.path))"
      );
      expect(
        applyPathInsertion("tag`${system.search}`", "other.path", 15)
      ).toBe("tag`${other.path}`");
      expect(applyPathInsertion("system?.search", "other.path", 10)).toBe(
        "system?.seother.patharch"
      );
      expect(applyPathInsertion("system.", "other.path", 3)).toBe(
        "sysother.pathtem."
      );
      expect(applyPathInsertion('system["search', "other.path", 10)).toBe(
        'system["seother.patharch'
      );
    });

    test("does not treat strings or comments as static data paths", () => {
      expect(applyPathInsertion('"system.search"', "other.path", 9)).toBe(
        '"system.sother.pathearch"'
      );
      expect(applyPathInsertion("// system.search", "other.path", 11)).toBe(
        "// system.sother.pathearch"
      );
    });

    test("falls back safely for multiple cursors/selections", () => {
      const doc = "system.search + system.search";
      const state = EditorState.create({
        doc,
        selection: EditorSelection.create([
          EditorSelection.cursor(3),
          EditorSelection.cursor(19),
        ]),
        extensions: [
          javascript({}),
          EditorState.allowMultipleSelections.of(true),
        ],
      });
      const insertion = getExpressionPathInsertion(state, "other.path");
      const transactionSpec =
        typeof insertion === "string"
          ? state.replaceSelection(insertion)
          : {
              changes: insertion,
              selection: { anchor: insertion.from + insertion.insert.length },
            };
      expect(state.update(transactionSpec).state.doc.toString()).toBe(
        "sysother.pathtem.search + sysother.pathtem.search"
      );
    });
  });
});
