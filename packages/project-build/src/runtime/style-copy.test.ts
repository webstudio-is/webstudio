import { describe, expect, test } from "vitest";
import type { StyleProperty, StyleValue } from "@webstudio-is/css-engine";
import {
  getStyleDeclKey,
  ROOT_INSTANCE_ID,
  type Breakpoint,
  type StyleDecl,
  type StyleSource,
  type StyleSourceSelection,
  type StyleSourceSelections,
  type StyleSources,
  type Styles,
} from "@webstudio-is/sdk";
import {
  collectStyleSourcesFromInstances,
  detectRootStyleConflicts,
  detectTokenConflicts,
  findTokenWithMatchingStyles,
  getStyleSourceStylesSignature,
  insertLocalStyleSourcesWithNewIds,
  insertPortalLocalStyleSources,
  insertStyleSources,
  insertTokenStyleSources,
} from "./style-copy";

const toMap = <T extends { id: string }>(items: T[]) =>
  new Map(items.map((item) => [item.id, item] as const));

const style = (
  styleSourceId: string,
  breakpointId: string,
  property: StyleProperty,
  value: StyleValue
): StyleDecl => ({
  styleSourceId,
  breakpointId,
  property,
  value,
});

const styleMap = (styles: StyleDecl[]) =>
  new Map(styles.map((item) => [getStyleDeclKey(item), item]));

const token = (id: string, name: string): StyleSource => ({
  type: "token",
  id,
  name,
});

const local = (id: string): StyleSource => ({ type: "local", id });

const baseBreakpoints = toMap<Breakpoint>([{ id: "base", label: "Base" }]);
const red = { type: "keyword", value: "red" } satisfies StyleValue;
const blue = { type: "keyword", value: "blue" } satisfies StyleValue;

describe("root style conflict helpers", () => {
  test("detects different values after breakpoint remapping", () => {
    const conflicts = detectRootStyleConflicts({
      fragmentStyleSources: [local("incoming-local")],
      fragmentStyleSourceSelections: [
        { instanceId: ROOT_INSTANCE_ID, values: ["incoming-local"] },
      ],
      fragmentStyles: [style("incoming-local", "incoming-base", "color", red)],
      existingStyleSources: toMap([local("existing-local")]),
      existingStyleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["existing-local"] },
        ],
      ]),
      existingStyles: styleMap([
        style("existing-local", "existing-base", "color", blue),
      ]),
      mergedBreakpointIds: new Map([["incoming-base", "existing-base"]]),
    });

    expect(conflicts).toEqual([
      {
        existingStyle: style("existing-local", "existing-base", "color", blue),
        incomingStyle: style("incoming-local", "incoming-base", "color", red),
      },
    ]);
  });

  test("ignores identical and non-conflicting root declarations", () => {
    const conflicts = detectRootStyleConflicts({
      fragmentStyleSources: [local("incoming-local")],
      fragmentStyleSourceSelections: [
        { instanceId: ROOT_INSTANCE_ID, values: ["incoming-local"] },
      ],
      fragmentStyles: [
        style("incoming-local", "base", "color", {
          type: "unparsed",
          value: "blue",
        }),
        style("incoming-local", "base", "backgroundColor", red),
      ],
      existingStyleSources: toMap([local("existing-local")]),
      existingStyleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["existing-local"] },
        ],
      ]),
      existingStyles: styleMap([
        style("existing-local", "base", "color", blue),
      ]),
      mergedBreakpointIds: new Map(),
    });

    expect(conflicts).toEqual([]);
  });

  test("resolves incoming non-keyframe :root declarations in cascade order across multiple :root local sources", () => {
    const matchingConflicts = detectRootStyleConflicts({
      fragmentStyleSources: [local("in-root-1"), local("in-root-2")],
      fragmentStyleSourceSelections: [
        {
          instanceId: ROOT_INSTANCE_ID,
          values: ["in-root-1", "in-root-2"],
        },
      ],
      fragmentStyles: [
        style("in-root-1", "base", "--brand" as StyleProperty, red),
        style("in-root-2", "base", "--brand" as StyleProperty, blue),
      ],
      existingStyleSources: toMap([local("existing-root")]),
      existingStyleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["existing-root"] },
        ],
      ]),
      existingStyles: styleMap([
        style("existing-root", "base", "--brand" as StyleProperty, blue),
      ]),
      mergedBreakpointIds: new Map(),
    });
    expect(matchingConflicts).toEqual([]);

    const singleEffectiveConflict = detectRootStyleConflicts({
      fragmentStyleSources: [local("in-root-1"), local("in-root-2")],
      fragmentStyleSourceSelections: [
        {
          instanceId: ROOT_INSTANCE_ID,
          values: ["in-root-1", "in-root-2"],
        },
      ],
      fragmentStyles: [
        style("in-root-1", "base", "--brand" as StyleProperty, red),
        style("in-root-2", "base", "--brand" as StyleProperty, blue),
      ],
      existingStyleSources: toMap([local("existing-root")]),
      existingStyleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["existing-root"] },
        ],
      ]),
      existingStyles: styleMap([
        style("existing-root", "base", "--brand" as StyleProperty, {
          type: "keyword",
          value: "green",
        }),
      ]),
      mergedBreakpointIds: new Map(),
    });
    expect(singleEffectiveConflict).toEqual([
      {
        existingStyle: style(
          "existing-root",
          "base",
          "--brand" as StyleProperty,
          { type: "keyword", value: "green" }
        ),
        incomingStyle: style(
          "in-root-2",
          "base",
          "--brand" as StyleProperty,
          blue
        ),
      },
    ]);
  });
});

describe("token conflict helpers", () => {
  test("keeps asset IDs, hidden declarations and editable animation layers distinct", () => {
    const conflicts = (
      property: StyleProperty,
      incoming: StyleValue,
      existing: StyleValue
    ) =>
      findTokenWithMatchingStyles({
        tokenName: "Primary",
        tokenStyles: [style("incoming", "base", property, incoming)],
        existingTokens: [token("existing", "Primary")],
        existingStyles: [style("existing", "base", property, existing)],
        breakpoints: baseBreakpoints,
        mergedBreakpointIds: new Map(),
      }).hasConflict;
    const image = (id: string): StyleValue => ({
      type: "layers",
      value: [{ type: "image", value: { type: "asset", value: id } }],
    });
    const spin = { type: "unparsed", value: "spin" } as const;
    const visible: StyleValue = { type: "layers", value: [spin] };
    const hidden = { ...spin, hidden: true };
    const animation: StyleValue = { type: "layers", value: [spin, hidden] };
    expect
      .soft(conflicts("backgroundImage", image("a"), image("b")))
      .toBe(true);
    expect
      .soft(conflicts("backgroundImage", image("a"), image("a")))
      .toBe(false);
    expect
      .soft(conflicts("animationName", visible, { ...visible, hidden: true }))
      .toBe(true);
    expect.soft(conflicts("animationName", visible, animation)).toBe(true);
    expect
      .soft(
        conflicts("animationName", animation, {
          type: "layers",
          value: [hidden, spin],
        })
      )
      .toBe(true);
    expect
      .soft(
        conflicts("animationName", animation, {
          type: "layers",
          value: [spin, { ...hidden, value: "fade" }],
        })
      )
      .toBe(true);
    expect(
      conflicts("animationName", animation, structuredClone(animation))
    ).toBe(false);
  });

  test("creates stable style signatures independent of declaration order", () => {
    const first = [
      style("token", "base", "color", red),
      style("token", "base", "backgroundColor", blue),
    ];
    const second = [...first].reverse();

    expect(
      getStyleSourceStylesSignature("token", first, baseBreakpoints, new Map())
    ).toBe(
      getStyleSourceStylesSignature("token", second, baseBreakpoints, new Map())
    );
  });

  test("finds matching tokens and detects conflicting tokens", () => {
    const existingStyles = [style("existing", "base", "color", red)];

    expect(
      findTokenWithMatchingStyles({
        tokenName: "Primary",
        tokenStyles: [style("incoming", "base", "color", red)],
        existingTokens: [token("existing", "Primary")],
        existingStyles,
        breakpoints: baseBreakpoints,
        mergedBreakpointIds: new Map(),
      })
    ).toMatchObject({
      hasConflict: false,
      matchingToken: token("existing", "Primary"),
    });

    expect(
      findTokenWithMatchingStyles({
        tokenName: "Primary",
        tokenStyles: [style("incoming", "base", "color", blue)],
        existingTokens: [token("existing", "Primary")],
        existingStyles,
        breakpoints: baseBreakpoints,
        mergedBreakpointIds: new Map(),
      }).hasConflict
    ).toBe(true);
  });

  test("detects token conflicts by name and different styles", () => {
    expect(
      detectTokenConflicts({
        fragmentStyleSources: [token("incoming", "Primary")],
        fragmentStyles: [style("incoming", "base", "color", blue)],
        existingStyleSources: toMap([token("existing", "Primary")]),
        existingStyles: styleMap([style("existing", "base", "color", red)]),
        breakpoints: baseBreakpoints,
        mergedBreakpointIds: new Map(),
      })
    ).toEqual([
      {
        tokenName: "Primary",
        fragmentTokenId: "incoming",
        fragmentToken: token("incoming", "Primary"),
        existingToken: token("existing", "Primary"),
      },
    ]);
  });

  test("detects conflicting tokens within the incoming fragment", () => {
    expect(
      detectTokenConflicts({
        fragmentStyleSources: [
          token("first", "Primary"),
          token("second", "Primary"),
        ],
        fragmentStyles: [
          style("first", "base", "color", red),
          style("second", "base", "color", blue),
        ],
        existingStyleSources: new Map(),
        existingStyles: new Map(),
        breakpoints: baseBreakpoints,
        mergedBreakpointIds: new Map(),
      })
    ).toMatchObject([{ tokenName: "Primary", fragmentTokenId: "second" }]);
  });
});

describe("style source insertion", () => {
  test("reuses identical tokens planned in the same fragment", () => {
    const inserted = insertStyleSources({
      fragmentStyleSources: [
        token("first", "Primary"),
        token("second", "Primary"),
      ],
      fragmentStyles: [
        style("first", "base", "color", red),
        style("second", "base", "color", red),
      ],
      existingStyleSources: new Map(),
      existingStyles: new Map(),
      breakpoints: baseBreakpoints,
      mergedBreakpointIds: new Map(),
      createId: () => "created",
    });

    expect(inserted.styleSourceIdMap).toEqual(
      new Map([
        ["first", "created"],
        ["second", "created"],
      ])
    );
    expect(inserted.updatedStyleSources.size).toBe(1);
  });

  test("reuses matching tokens and suffixes conflicting incoming tokens", () => {
    const reused = insertStyleSources({
      fragmentStyleSources: [token("incoming", "Primary")],
      fragmentStyles: [style("incoming", "base", "color", red)],
      existingStyleSources: toMap([token("existing", "Primary")]),
      existingStyles: styleMap([style("existing", "base", "color", red)]),
      breakpoints: baseBreakpoints,
      mergedBreakpointIds: new Map(),
    });

    expect(reused.styleSourceIdMap.get("incoming")).toBe("existing");
    expect(reused.styleSourceIds.size).toBe(0);

    const conflicting = insertStyleSources({
      fragmentStyleSources: [token("incoming", "Primary")],
      fragmentStyles: [style("incoming", "base", "color", blue)],
      existingStyleSources: toMap([token("existing", "Primary")]),
      existingStyles: styleMap([style("existing", "base", "color", red)]),
      breakpoints: baseBreakpoints,
      mergedBreakpointIds: new Map(),
    });
    const insertedId = conflicting.styleSourceIdMap.get("incoming");

    expect(insertedId).toBeDefined();
    expect(conflicting.updatedStyleSources.get(insertedId ?? "")).toMatchObject(
      {
        type: "token",
        name: "Primary-1",
      }
    );
  });

  test("inserts token style sources and remaps declarations", () => {
    const styleSources: StyleSources = new Map();
    const styles: Styles = new Map();
    const styleSourceIdMap = insertTokenStyleSources({
      fragmentStyleSources: [token("incoming", "Primary")],
      fragmentStyles: [style("incoming", "old-base", "color", red)],
      styleSources,
      styles,
      breakpoints: baseBreakpoints,
      mergedBreakpointIds: new Map([["old-base", "base"]]),
    });
    const insertedId = styleSourceIdMap.get("incoming");

    expect(styleSources.get(insertedId ?? "")).toMatchObject({
      type: "token",
      name: "Primary",
    });
    expect(Array.from(styles.values())).toEqual([
      {
        ...style("incoming", "old-base", "color", red),
        breakpointId: "base",
        styleSourceId: insertedId,
      },
    ]);
  });

  test("inserts portal local style sources preserving ids", () => {
    const styleSources: StyleSources = new Map();
    const styleSourceSelections: StyleSourceSelections = new Map();
    const styles: Styles = new Map();

    insertPortalLocalStyleSources({
      fragmentStyleSources: [local("local"), token("token", "Primary")],
      fragmentStyleSourceSelections: [
        { instanceId: "portal", values: ["local", "token"] },
      ],
      fragmentStyles: [style("local", "old-base", "color", red)],
      instanceIds: new Set(["portal"]),
      styleSources,
      styleSourceSelections,
      styles,
      styleSourceIdMap: new Map([["token", "mapped-token"]]),
      mergedBreakpointIds: new Map([["old-base", "base"]]),
    });

    expect(styleSources.get("local")).toEqual(local("local"));
    expect(styleSourceSelections.get("portal")).toEqual({
      instanceId: "portal",
      values: ["local", "mapped-token"],
    });
    expect(Array.from(styles.values())).toEqual([
      style("local", "base", "color", red),
    ]);
  });

  test.each([
    { incoming: [], expected: ["first-token", "second-token", "root-local"] },
    {
      incoming: ["incoming-local"],
      expected: ["first-token", "second-token", "root-local"],
    },
    {
      incoming: ["incoming-token"],
      expected: ["first-token", "second-token", "root-local", "mapped-token"],
    },
    {
      incoming: ["incoming-token", "reused-token", "incoming-local"],
      expected: ["first-token", "second-token", "root-local", "mapped-token"],
    },
  ])(
    "preserves root sources when importing $incoming",
    ({ incoming, expected }) => {
      const styleSources = toMap([
        token("first-token", "Spacing"),
        token("second-token", "Colors"),
        token("mapped-token", "Imported"),
        local("root-local"),
      ]);
      const styleSourceSelections: StyleSourceSelections = new Map([
        [
          ROOT_INSTANCE_ID,
          {
            instanceId: ROOT_INSTANCE_ID,
            values: ["first-token", "second-token", "root-local"],
          },
        ],
      ]);
      const originalStyle = style("root-local", "base", "color", blue);
      const styles = styleMap([originalStyle]);
      const incomingStyles = incoming.includes("incoming-local")
        ? [style("incoming-local", "incoming-base", "backgroundColor", red)]
        : [];

      // Repeated page imports must not detach sources or duplicate selections.
      for (let index = 0; index < 2; index += 1) {
        insertLocalStyleSourcesWithNewIds({
          fragmentStyleSources: [
            local("incoming-local"),
            token("incoming-token", "Imported"),
            token("reused-token", "Spacing"),
          ],
          fragmentStyleSourceSelections: [
            { instanceId: ROOT_INSTANCE_ID, values: incoming },
          ],
          fragmentStyles: incomingStyles,
          fragmentInstanceIds: new Set([ROOT_INSTANCE_ID]),
          newInstanceIds: new Map([[ROOT_INSTANCE_ID, ROOT_INSTANCE_ID]]),
          styleSources,
          styleSourceSelections,
          styles,
          styleSourceIdMap: new Map([
            ["incoming-token", "mapped-token"],
            ["reused-token", "first-token"],
          ]),
          mergedBreakpointIds: new Map([["incoming-base", "base"]]),
        });

        expect(styleSourceSelections.get(ROOT_INSTANCE_ID)?.values).toEqual(
          expected
        );
        expect(styles.get(getStyleDeclKey(originalStyle))).toEqual(
          originalStyle
        );
        if (incomingStyles.length > 0) {
          const mergedStyle = style(
            "root-local",
            "base",
            "backgroundColor",
            red
          );
          expect(styles.get(getStyleDeclKey(mergedStyle))).toEqual(mergedStyle);
        }
      }
    }
  );

  test("copies local style sources with new ids and maps selections", () => {
    const styleSources: StyleSources = new Map([
      ["existing-token", token("existing-token", "Primary")],
    ]);
    const styleSourceSelections: StyleSourceSelections = new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["existing-local"] },
      ],
    ]);
    const styles: Styles = new Map();

    insertLocalStyleSourcesWithNewIds({
      fragmentStyleSources: [local("local"), token("old-token", "Primary")],
      fragmentStyleSourceSelections: [
        { instanceId: "old-instance", values: ["local", "old-token"] },
        { instanceId: ROOT_INSTANCE_ID, values: ["local"] },
      ],
      fragmentStyles: [style("local", "old-base", "color", red)],
      fragmentInstanceIds: new Set(["old-instance", ROOT_INSTANCE_ID]),
      newInstanceIds: new Map([["old-instance", "new-instance"]]),
      styleSources,
      styleSourceSelections,
      styles,
      styleSourceIdMap: new Map([["old-token", "existing-token"]]),
      mergedBreakpointIds: new Map([["old-base", "base"]]),
    });

    const newSelection = styleSourceSelections.get("new-instance");
    expect(newSelection?.instanceId).toBe("new-instance");
    expect(newSelection?.values).toContain("existing-token");
    expect(newSelection?.values[0]).not.toBe("local");
    expect(Array.from(styles.values())[0]).toMatchObject({
      breakpointId: "base",
      property: "color",
    });
  });

  test("preserves root local cascade order when root and non-root styles are interleaved", () => {
    const styleSources: StyleSources = toMap([local("existing-root-local")]);
    const styleSourceSelections: StyleSourceSelections = new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["existing-root-local"] },
      ],
    ]);
    const styles: Styles = new Map();

    insertLocalStyleSourcesWithNewIds({
      fragmentStyleSources: [
        local("root-first"),
        local("root-second"),
        local("box-local"),
      ],
      fragmentStyleSourceSelections: [
        { instanceId: ROOT_INSTANCE_ID, values: ["root-first", "root-second"] },
        { instanceId: "old-box", values: ["box-local"] },
      ],
      // Later root source appears before earlier root source with a non-root entry in between
      fragmentStyles: [
        style("root-second", "base", "--brand", blue),
        style("box-local", "base", "color", red),
        style("root-first", "base", "--brand", red),
      ],
      fragmentInstanceIds: new Set([ROOT_INSTANCE_ID, "old-box"]),
      newInstanceIds: new Map([["old-box", "new-box"]]),
      styleSources,
      styleSourceSelections,
      styles,
      styleSourceIdMap: new Map(),
      mergedBreakpointIds: new Map([["base", "base"]]),
    });

    expect(
      styles.get(
        getStyleDeclKey(style("existing-root-local", "base", "--brand", blue))
      )?.value
    ).toEqual(blue);
  });

  test("preserves last-wins root cascade order across multiple :root selection entries consistent with conflict detection", () => {
    const fragmentStyleSources = [
      local("root-first"),
      local("root-second"),
      local("root-third"),
    ];
    const fragmentStyleSourceSelections: StyleSourceSelection[] = [
      { instanceId: ROOT_INSTANCE_ID, values: ["root-first", "root-second"] },
      { instanceId: ROOT_INSTANCE_ID, values: ["root-third"] },
    ];
    const fragmentStyles = [
      style("root-third", "base", "--brand", blue),
      style("root-first", "base", "--brand", red),
      style("root-second", "base", "--brand", {
        type: "keyword",
        value: "green",
      }),
    ];
    const existingStyleSources = toMap([local("existing-root-local")]);
    const existingStyleSourceSelections: StyleSourceSelections = new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["existing-root-local"] },
      ],
    ]);
    const existingStyles = styleMap([
      style("existing-root-local", "base", "--brand", blue),
    ]);

    // Conflict detection sees root-third (blue) as the effective incoming value,
    // matching target (blue) with zero conflicts.
    expect(
      detectRootStyleConflicts({
        fragmentStyleSources,
        fragmentStyleSourceSelections,
        fragmentStyles,
        existingStyleSources,
        existingStyleSourceSelections,
        existingStyles,
        mergedBreakpointIds: new Map(),
      })
    ).toEqual([]);

    // Insertion must agree with conflict detection and apply root-third last,
    // keeping --brand as blue rather than overwriting it with root-first/second.
    insertLocalStyleSourcesWithNewIds({
      fragmentStyleSources,
      fragmentStyleSourceSelections,
      fragmentStyles,
      fragmentInstanceIds: new Set([ROOT_INSTANCE_ID]),
      newInstanceIds: new Map([[ROOT_INSTANCE_ID, ROOT_INSTANCE_ID]]),
      styleSources: existingStyleSources,
      styleSourceSelections: existingStyleSourceSelections,
      styles: existingStyles,
      styleSourceIdMap: new Map(),
      mergedBreakpointIds: new Map([["base", "base"]]),
    });

    expect(
      existingStyles.get(
        getStyleDeclKey(style("existing-root-local", "base", "--brand", blue))
      )?.value
    ).toEqual(blue);
  });
});

test("collects selected style sources and styles from instances", () => {
  const styleSourceSelections: StyleSourceSelections = new Map([
    ["box", { instanceId: "box", values: ["local", "token"] }],
    ["other", { instanceId: "other", values: ["other-local"] }],
  ]);
  const styleSources: StyleSources = toMap([
    local("local"),
    token("token", "Primary"),
    local("other-local"),
  ]);
  const styles = styleMap([
    style("local", "base", "color", red),
    style("token", "base", "backgroundColor", blue),
    style("other-local", "base", "color", blue),
  ]);

  expect(
    collectStyleSourcesFromInstances({
      instanceIds: new Set(["box"]),
      styleSourceSelections,
      styleSources,
      styles,
    })
  ).toEqual({
    styleSourceSelectionsArray: [
      { instanceId: "box", values: ["local", "token"] },
    ] satisfies StyleSourceSelection[],
    styleSourcesMap: toMap([local("local"), token("token", "Primary")]),
    stylesArray: [
      style("local", "base", "color", red),
      style("token", "base", "backgroundColor", blue),
    ],
  });
});

test("compares the resolved media of incoming tokens without mapping destination IDs", () => {
  const breakpoints = toMap<Breakpoint>([
    { id: "phone", label: "Phone", maxWidth: 767 },
    {
      id: "motion",
      label: "Motion",
      condition: "prefers-reduced-motion:reduce",
    },
    { id: "desktop", label: "Desktop", minWidth: 1024 },
  ]);
  const conflict = (
    incoming: string,
    existing: string,
    mergedBreakpointIds = new Map<string, string>()
  ) =>
    findTokenWithMatchingStyles({
      tokenName: "Spin",
      tokenStyles: [
        style("incoming", incoming, "animationName", {
          type: "unparsed",
          value: "spin",
        }),
      ],
      existingTokens: [token("existing", "Spin")],
      existingStyles: [
        style("existing", existing, "animationName", {
          type: "unparsed",
          value: "spin",
        }),
      ],
      breakpoints,
      mergedBreakpointIds,
    }).hasConflict;
  expect.soft(conflict("motion", "phone")).toBe(true);
  expect
    .soft(conflict("phone", "phone", new Map([["phone", "desktop"]])))
    .toBe(true);
  expect(
    conflict(
      "other",
      "phone",
      new Map([
        ["other", "phone"],
        ["phone", "desktop"],
      ])
    )
  ).toBe(false);
});

test("root style conflicts respect the last occurrence in a legacy selection", () => {
  const conflicts = detectRootStyleConflicts({
    fragmentStyleSources: [local("a"), local("b")],
    fragmentStyleSourceSelections: [
      { instanceId: ROOT_INSTANCE_ID, values: ["a", "b", "a"] },
    ],
    fragmentStyles: [
      style("a", "base", "color", red),
      style("b", "base", "color", blue),
    ],
    existingStyleSources: toMap([local("target")]),
    existingStyleSourceSelections: new Map([
      [ROOT_INSTANCE_ID, { instanceId: ROOT_INSTANCE_ID, values: ["target"] }],
    ]),
    existingStyles: styleMap([style("target", "base", "color", red)]),
    mergedBreakpointIds: new Map([["base", "base"]]),
  });
  expect(conflicts).toEqual([]);
});

test("portal token remapping does not attach a source twice", () => {
  const selections: StyleSourceSelections = new Map();
  insertPortalLocalStyleSources({
    fragmentStyleSources: [token("a", "A"), token("b", "B"), token("c", "C")],
    fragmentStyleSourceSelections: [
      { instanceId: "portal", values: ["a", "c", "b"] },
    ],
    fragmentStyles: [],
    instanceIds: new Set(["portal"]),
    styleSources: new Map(),
    styleSourceSelections: selections,
    styles: new Map(),
    styleSourceIdMap: new Map([
      ["a", "shared"],
      ["b", "shared"],
      ["c", "other"],
    ]),
    mergedBreakpointIds: new Map(),
  });
  expect(selections.get("portal")?.values).toEqual(["other", "shared"]);
});

test("copying sources preserves existing root duplicates and does not add mapped duplicates", () => {
  const selections: StyleSourceSelections = new Map([
    [
      ROOT_INSTANCE_ID,
      { instanceId: ROOT_INSTANCE_ID, values: ["a", "b", "a"] },
    ],
  ]);
  insertLocalStyleSourcesWithNewIds({
    fragmentStyleSources: [token("incoming-a", "A"), token("incoming-b", "B")],
    fragmentStyleSourceSelections: [
      { instanceId: ROOT_INSTANCE_ID, values: ["incoming-a", "incoming-b"] },
      { instanceId: "old", values: ["incoming-a", "incoming-b"] },
    ],
    fragmentStyles: [],
    fragmentInstanceIds: new Set([ROOT_INSTANCE_ID, "old"]),
    newInstanceIds: new Map([
      [ROOT_INSTANCE_ID, ROOT_INSTANCE_ID],
      ["old", "new"],
    ]),
    styleSources: toMap([
      token("a", "A"),
      token("b", "B"),
      token("shared", "Shared"),
    ]),
    styleSourceSelections: selections,
    styles: new Map(),
    styleSourceIdMap: new Map([
      ["incoming-a", "shared"],
      ["incoming-b", "shared"],
    ]),
    mergedBreakpointIds: new Map(),
  });
  expect(selections.get(ROOT_INSTANCE_ID)?.values).toEqual([
    "a",
    "b",
    "a",
    "shared",
  ]);
  expect(selections.get("new")?.values).toEqual(["shared"]);
});

test("copying legacy repeated root sources preserves the winning style", () => {
  const styles = styleMap([style("target", "base", "color", red)]);
  insertLocalStyleSourcesWithNewIds({
    fragmentStyleSources: [local("a"), local("b")],
    fragmentStyleSourceSelections: [
      { instanceId: ROOT_INSTANCE_ID, values: ["a", "b", "a"] },
    ],
    fragmentStyles: [
      style("a", "base", "color", red),
      style("b", "base", "color", blue),
    ],
    fragmentInstanceIds: new Set([ROOT_INSTANCE_ID]),
    newInstanceIds: new Map([[ROOT_INSTANCE_ID, ROOT_INSTANCE_ID]]),
    styleSources: toMap([local("target")]),
    styleSourceSelections: new Map([
      [ROOT_INSTANCE_ID, { instanceId: ROOT_INSTANCE_ID, values: ["target"] }],
    ]),
    styles,
    styleSourceIdMap: new Map(),
    mergedBreakpointIds: new Map([["base", "base"]]),
  });
  expect(
    styles.get(getStyleDeclKey(style("target", "base", "color", red)))?.value
  ).toEqual(red);
});
