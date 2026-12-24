import { enableMapSet } from "immer";
import { afterEach, describe, expect, test, vi } from "vitest";
import { camelCaseProperty, propertiesData } from "@webstudio-is/css-data";
import {
  ANIMATION_LONGHAND_PROPERTIES as animationLongHandProperties,
  type AnimationLonghandProperty,
  type StyleValue,
} from "@webstudio-is/css-engine";
import { toast } from "@webstudio-is/design-system";
import type { Project } from "@webstudio-is/project";
import { createDefaultPages } from "@webstudio-is/project-build";
import { getStyleDeclKey, type StyleDecl } from "@webstudio-is/sdk";
import {
  $selectedBreakpointId,
  $selectedPageId,
  $selectedStyleSources,
  $selectedStyleState,
  selectInstance,
} from "~/shared/nano-states";
import {
  $assets,
  $breakpoints,
  $dataSources,
  $instances,
  $pages,
  $project,
  $props,
  $resources,
  $styles,
  $styleSources,
  $styleSourceSelections,
} from "~/shared/sync/data-stores";
import { registerContainers, serverSyncStore } from "~/shared/sync/sync-stores";
import { getComputedStyleDecl } from "~/shared/style-object-model";
import { $styleObjectModel } from "../../shared/model";
import {
  editAnimationEntries,
  setAnimationLayerItem,
  type AnimationEntryAction,
} from "./animation-layers";

enableMapSet();
registerContainers();

afterEach(() => {
  vi.restoreAllMocks();
});

const styleKey = (property: AnimationLonghandProperty) =>
  getStyleDeclKey({
    styleSourceId: "child-local",
    breakpointId: "base",
    property: camelCaseProperty(property) as StyleDecl["property"],
  });

const setupStyles = (
  entries: Partial<Record<AnimationLonghandProperty, StyleValue>>
) => {
  serverSyncStore.transactionManager.currentStack = [];
  serverSyncStore.transactionManager.undoneStack = [];
  serverSyncStore.popAll();

  const pages = createDefaultPages({ rootInstanceId: "bodyId" });
  $project.set({ id: "projectId" } as Project);
  $pages.set(pages);
  $selectedPageId.set(pages.homePageId);
  $instances.set(
    new Map([
      [
        "bodyId",
        {
          type: "instance",
          id: "bodyId",
          component: "Body",
          children: [{ type: "id", value: "childId" }],
        },
      ],
      [
        "childId",
        {
          type: "instance",
          id: "childId",
          component: "Box",
          children: [],
        },
      ],
    ])
  );
  $props.set(new Map());
  $dataSources.set(new Map());
  $resources.set(new Map());
  $assets.set(new Map());
  $breakpoints.set(
    new Map([
      ["base", { id: "base", label: "Base" }],
      ["mobile", { id: "mobile", label: "Mobile", maxWidth: 767 }],
    ])
  );
  $selectedBreakpointId.set("base");
  $selectedStyleState.set(undefined);
  $styleSources.set(
    new Map([["child-local", { type: "local", id: "child-local" }]])
  );
  $styleSourceSelections.set(
    new Map([["childId", { instanceId: "childId", values: ["child-local"] }]])
  );
  $selectedStyleSources.set(new Map([["childId", "child-local"]]));
  selectInstance(["childId", "bodyId"]);

  const initialStyles = new Map<string, StyleDecl>();
  for (const [property, value] of Object.entries(entries) as Array<
    [AnimationLonghandProperty, StyleValue]
  >) {
    const decl: StyleDecl = {
      styleSourceId: "child-local",
      breakpointId: "base",
      property: camelCaseProperty(property) as StyleDecl["property"],
      value,
    };
    initialStyles.set(getStyleDeclKey(decl), decl);
  }
  $styles.set(initialStyles);
};

const readComputedAnimationStyles = () => {
  const model = $styleObjectModel.get();
  return animationLongHandProperties.map((property) =>
    getComputedStyleDecl({
      model,
      instanceSelector: ["childId", "bodyId"],
      styleSourceId: "child-local",
      state: undefined,
      property,
    })
  );
};

const readStoredAnimationValues = (): Partial<
  Record<AnimationLonghandProperty, StyleValue>
> => {
  const result: Partial<Record<AnimationLonghandProperty, StyleValue>> = {};
  const styles = $styles.get();
  for (const property of animationLongHandProperties) {
    const decl = styles.get(styleKey(property));
    if (decl !== undefined) {
      result[property] = decl.value;
    }
  }
  return result;
};

const ms = (value: number, hidden?: true) =>
  hidden
    ? ({ type: "unit", unit: "ms", value, hidden: true } as const)
    : ({ type: "unit", unit: "ms", value } as const);

const s = (value: number, hidden?: true) =>
  hidden
    ? ({ type: "unit", unit: "s", value, hidden: true } as const)
    : ({ type: "unit", unit: "s", value } as const);

const name = (value: string, hidden?: true) =>
  hidden
    ? ({ type: "unparsed", value, hidden: true } as const)
    : ({ type: "unparsed", value } as const);

const none = (hidden?: true) =>
  hidden
    ? ({ type: "keyword", value: "none", hidden: true } as const)
    : ({ type: "keyword", value: "none" } as const);

const cssVar = (value: string, hidden?: true) =>
  hidden
    ? ({ type: "var", value, hidden: true } as const)
    : ({ type: "var", value } as const);

type ActionCase = {
  title: string;
  initial: Partial<Record<AnimationLonghandProperty, StyleValue>>;
  action: AnimationEntryAction;
  expected: Partial<Record<AnimationLonghandProperty, StyleValue>>;
  expectedTransactions?: number;
  expectedToastError?: string;
};

const actionCases: ActionCase[] = [
  {
    title:
      "add on empty styles writes animation-name none without materializing playback",
    initial: {},
    action: { type: "add" },
    expected: {
      "animation-name": { type: "layers", value: [none()] },
    },
  },
  {
    title: "add with top-level var animation-name notifies and makes no edit",
    initial: {
      "animation-name": cssVar("anim"),
      "animation-duration": ms(400),
    },
    action: { type: "add" },
    expected: {
      "animation-name": cssVar("anim"),
      "animation-duration": ms(400),
    },
    expectedTransactions: 0,
    expectedToastError: "Cannot add styles to css variable",
  },
  {
    title:
      "add with var inside animation-name layers appends none without toast",
    initial: {
      "animation-name": { type: "layers", value: [cssVar("anim")] },
    },
    action: { type: "add" },
    expected: {
      "animation-name": { type: "layers", value: [cssVar("anim"), none()] },
    },
  },
  {
    title:
      "add aligns shorter playback layers and syncs hidden flags out of all-hidden state",
    initial: {
      "animation-name": {
        type: "layers",
        value: [name("fadeIn", true), name("slideUp", true)],
      },
      "animation-duration": ms(400),
      "animation-delay": { type: "layers", value: [] },
    },
    action: { type: "add" },
    expected: {
      "animation-name": {
        type: "layers",
        value: [name("fadeIn", true), name("slideUp", true), none()],
      },
      "animation-duration": {
        type: "layers",
        value: [ms(400, true), ms(400, true), s(0)],
      },
      "animation-delay": { type: "layers", value: [] },
    },
  },
  {
    title:
      "add on local keyword animation-name none without playback creates two none layers",
    initial: {
      "animation-name": none(),
    },
    action: { type: "add" },
    expected: {
      "animation-name": { type: "layers", value: [none(), none()] },
    },
  },
  {
    title:
      "add on local keyword animation-name none with playback preserves none and appends playback",
    initial: {
      "animation-name": none(),
      "animation-duration": ms(500),
    },
    action: { type: "add" },
    expected: {
      "animation-name": none(),
      "animation-duration": { type: "layers", value: [ms(500), s(0)] },
    },
  },
  {
    title:
      "add on hidden playback-only entry preserves hidden layer and does not materialize name",
    initial: {
      "animation-duration": { type: "layers", value: [ms(500, true)] },
    },
    action: { type: "add" },
    expected: {
      "animation-duration": { type: "layers", value: [ms(500, true), s(0)] },
    },
  },
  {
    title: "delete on empty styles is a no-op with zero undo transactions",
    initial: {},
    action: { type: "delete", index: 0 },
    expected: {},
    expectedTransactions: 0,
  },
  {
    title: "delete removes final animation-name and playback declarations",
    initial: {
      "animation-name": { type: "layers", value: [name("fadeIn")] },
      "animation-duration": { type: "layers", value: [ms(400)] },
    },
    action: { type: "delete", index: 0 },
    expected: {},
  },
  {
    title: "delete removes top-level single var animation-name",
    initial: {
      "animation-name": cssVar("anim"),
    },
    action: { type: "delete", index: 0 },
    expected: {},
  },
  {
    title:
      "delete transitions partially hidden layers to all-hidden and deletes empty playback",
    initial: {
      "animation-name": {
        type: "layers",
        value: [name("fadeIn", true), name("slideUp")],
      },
      "animation-duration": {
        type: "layers",
        value: [ms(400, true), ms(600)],
      },
      "animation-delay": { type: "layers", value: [] },
      "animation-timing-function": { type: "unparsed", value: "" },
    },
    action: { type: "delete", index: 1 },
    expected: {
      "animation-name": { type: "layers", value: [name("fadeIn", true)] },
      "animation-duration": { type: "layers", value: [ms(400)] },
    },
  },
  {
    title:
      "delete unwraps remaining single var on name and playback while syncing all-hidden",
    initial: {
      "animation-name": {
        type: "layers",
        value: [cssVar("anim", true), name("slideUp")],
      },
      "animation-duration": {
        type: "layers",
        value: [cssVar("dur", true), ms(600)],
      },
    },
    action: { type: "delete", index: 1 },
    expected: {
      "animation-name": cssVar("anim", true),
      "animation-duration": cssVar("dur"),
    },
  },
  {
    title: "delete unwraps remaining single hidden var in playback-only mode",
    initial: {
      "animation-duration": {
        type: "layers",
        value: [cssVar("dur", true), ms(600)],
      },
    },
    action: { type: "delete", index: 1 },
    expected: {
      "animation-duration": cssVar("dur", true),
    },
  },
  {
    title:
      "delete with local keyword animation-name none deletes none and splices playback",
    initial: {
      "animation-name": none(),
      "animation-duration": { type: "layers", value: [ms(400), ms(600)] },
    },
    action: { type: "delete", index: 0 },
    expected: {
      "animation-duration": { type: "layers", value: [ms(600)] },
    },
  },
  {
    title: "toggle on empty styles is a no-op with zero undo transactions",
    initial: {},
    action: { type: "toggle", index: 0 },
    expected: {},
    expectedTransactions: 0,
  },
  {
    title:
      "toggle hides one layer, syncs playback, and skips empty playback when name layers exist",
    initial: {
      "animation-name": {
        type: "layers",
        value: [name("fadeIn"), name("slideUp")],
      },
      "animation-duration": { type: "layers", value: [ms(400), ms(600)] },
      "animation-delay": { type: "layers", value: [] },
    },
    action: { type: "toggle", index: 0 },
    expected: {
      "animation-name": {
        type: "layers",
        value: [name("fadeIn", true), name("slideUp")],
      },
      "animation-duration": {
        type: "layers",
        value: [ms(400, true), ms(600)],
      },
      "animation-delay": { type: "layers", value: [] },
    },
  },
  {
    title:
      "toggle last visible layer into all-hidden strips hidden from playback layers",
    initial: {
      "animation-name": {
        type: "layers",
        value: [name("fadeIn", true), name("slideUp")],
      },
      "animation-duration": {
        type: "layers",
        value: [ms(400, true), ms(600)],
      },
    },
    action: { type: "toggle", index: 1 },
    expected: {
      "animation-name": {
        type: "layers",
        value: [name("fadeIn", true), name("slideUp", true)],
      },
      "animation-duration": { type: "layers", value: [ms(400), ms(600)] },
    },
  },
  {
    title:
      "toggle one layer visible from all-hidden restores hidden flag on remaining hidden playback",
    initial: {
      "animation-name": {
        type: "layers",
        value: [name("fadeIn", true), name("slideUp", true)],
      },
      "animation-duration": { type: "layers", value: [ms(400), ms(600)] },
    },
    action: { type: "toggle", index: 0 },
    expected: {
      "animation-name": {
        type: "layers",
        value: [name("fadeIn"), name("slideUp", true)],
      },
      "animation-duration": {
        type: "layers",
        value: [ms(400), ms(600, true)],
      },
    },
  },
  {
    title:
      "toggle wraps top-level var animation-name in layers without unwrapping",
    initial: {
      "animation-name": cssVar("anim"),
    },
    action: { type: "toggle", index: 0 },
    expected: {
      "animation-name": { type: "layers", value: [cssVar("anim", true)] },
    },
  },
  {
    title:
      "toggle in playback-only mode aligns shorter and empty playback properties without materializing name",
    initial: {
      "animation-duration": { type: "layers", value: [ms(400), ms(600)] },
      "animation-delay": { type: "unparsed", value: "" },
    },
    action: { type: "toggle", index: 0 },
    expected: {
      "animation-duration": {
        type: "layers",
        value: [ms(400, true), ms(600)],
      },
      "animation-delay": { type: "layers", value: [s(0, true), s(0)] },
    },
  },
  {
    title:
      "toggle in playback-only mode reveals a hidden layer back to visible",
    initial: {
      "animation-duration": {
        type: "layers",
        value: [ms(400, true), ms(600)],
      },
      "animation-delay": {
        type: "layers",
        value: [s(1, true), s(0)],
      },
    },
    action: { type: "toggle", index: 0 },
    expected: {
      "animation-duration": { type: "layers", value: [ms(400), ms(600)] },
      "animation-delay": { type: "layers", value: [s(1), s(0)] },
    },
  },
  {
    title:
      "toggle on local keyword animation-name none with playback aligns and hides both",
    initial: {
      "animation-name": none(),
      "animation-duration": { type: "layers", value: [ms(400), ms(600)] },
    },
    action: { type: "toggle", index: 0 },
    expected: {
      "animation-name": { type: "layers", value: [none(true), none()] },
      "animation-duration": {
        type: "layers",
        value: [ms(400, true), ms(600)],
      },
    },
  },
  {
    title:
      "move with fewer than two entries is a no-op with zero undo transactions",
    initial: {
      "animation-name": { type: "layers", value: [name("fadeIn")] },
      "animation-duration": ms(400),
    },
    action: { type: "move", oldIndex: 0, newIndex: 1 },
    expected: {
      "animation-name": { type: "layers", value: [name("fadeIn")] },
      "animation-duration": ms(400),
    },
    expectedTransactions: 0,
  },
  {
    title:
      "move reorders names, aligns playback and empty playback values, and syncs hidden flags",
    initial: {
      "animation-name": {
        type: "layers",
        value: [name("fadeIn", true), name("slideUp"), name("pulse")],
      },
      "animation-duration": {
        type: "layers",
        value: [ms(100, true), ms(200), ms(300)],
      },
      "animation-delay": { type: "layers", value: [] },
    },
    action: { type: "move", oldIndex: 0, newIndex: 2 },
    expected: {
      "animation-name": {
        type: "layers",
        value: [name("slideUp"), name("pulse"), name("fadeIn", true)],
      },
      "animation-duration": {
        type: "layers",
        value: [ms(200), ms(300), ms(100, true)],
      },
      "animation-delay": {
        type: "layers",
        value: [s(0), s(0), s(0, true)],
      },
    },
  },
  {
    title:
      "move on all-hidden entries keeps playback layers without hidden flags",
    initial: {
      "animation-name": {
        type: "layers",
        value: [name("fadeIn", true), name("slideUp", true)],
      },
      "animation-duration": { type: "layers", value: [ms(400), ms(600)] },
    },
    action: { type: "move", oldIndex: 0, newIndex: 1 },
    expected: {
      "animation-name": {
        type: "layers",
        value: [name("slideUp", true), name("fadeIn", true)],
      },
      "animation-duration": { type: "layers", value: [ms(600), ms(400)] },
    },
  },
  {
    title: "move reorders var-backed animation-name layers with playback",
    initial: {
      "animation-name": {
        type: "layers",
        value: [cssVar("anim"), name("slideUp")],
      },
      "animation-duration": { type: "layers", value: [ms(300), ms(600)] },
    },
    action: { type: "move", oldIndex: 0, newIndex: 1 },
    expected: {
      "animation-name": {
        type: "layers",
        value: [name("slideUp"), cssVar("anim")],
      },
      "animation-duration": { type: "layers", value: [ms(600), ms(300)] },
    },
  },
  {
    title:
      "move with local keyword animation-name none preserves none and reorders playback",
    initial: {
      "animation-name": none(),
      "animation-duration": {
        type: "layers",
        value: [ms(400, true), ms(600)],
      },
    },
    action: { type: "move", oldIndex: 0, newIndex: 1 },
    expected: {
      "animation-name": none(),
      "animation-duration": {
        type: "layers",
        value: [ms(600), ms(400, true)],
      },
    },
  },
];

describe("editAnimationEntries action table", () => {
  test.each(actionCases)(
    "$title",
    ({
      initial,
      action,
      expected,
      expectedTransactions = 1,
      expectedToastError,
    }) => {
      setupStyles(initial);
      const toastErrorSpy = vi
        .spyOn(toast, "error")
        .mockImplementation(() => "");

      editAnimationEntries(readComputedAnimationStyles(), action);

      expect(readStoredAnimationValues()).toEqual(expected);
      expect(serverSyncStore.transactionManager.currentStack).toHaveLength(
        expectedTransactions
      );
      if (expectedToastError !== undefined) {
        expect(toastErrorSpy).toHaveBeenCalledExactlyOnceWith(
          expectedToastError
        );
      } else {
        expect(toastErrorSpy).not.toHaveBeenCalled();
      }

      if (expectedTransactions > 0) {
        serverSyncStore.undo();
        expect(readStoredAnimationValues()).toEqual(initial);
      }
    }
  );

  test("preserves animationLongHandProperties declaration order across multi-property updates", () => {
    setupStyles({
      "animation-composition": {
        type: "layers",
        value: [
          propertiesData["animation-composition"].initial as Extract<
            StyleValue,
            { type: "keyword" }
          >,
          { type: "keyword", value: "add" },
        ],
      },
      "animation-duration": { type: "layers", value: [ms(300), ms(600)] },
      "animation-name": {
        type: "layers",
        value: [name("fadeIn"), name("slideUp")],
      },
    });
    $selectedBreakpointId.set("mobile");

    editAnimationEntries(readComputedAnimationStyles(), {
      type: "move",
      oldIndex: 0,
      newIndex: 1,
    });

    const mobileProperties = Array.from($styles.get().values())
      .filter((decl) => decl.breakpointId === "mobile")
      .map((decl) => decl.property);
    expect(mobileProperties).toEqual([
      "animationName",
      "animationDuration",
      "animationComposition",
    ]);
    expect(
      $styles.get().get(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "mobile",
          property: "animationName",
        })
      )?.value
    ).toEqual({
      type: "layers",
      value: [name("slideUp"), name("fadeIn")],
    });
    expect(
      $styles.get().get(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "mobile",
          property: "animationDuration",
        })
      )?.value
    ).toEqual({
      type: "layers",
      value: [ms(600), ms(300)],
    });
    expect(
      $styles.get().get(
        getStyleDeclKey({
          styleSourceId: "child-local",
          breakpointId: "mobile",
          property: "animationComposition",
        })
      )?.value
    ).toEqual({
      type: "layers",
      value: [
        { type: "keyword", value: "add" },
        propertiesData["animation-composition"].initial,
      ],
    });
  });

  test("enforces AnimationLonghandProperty at compile time on animation-layer helpers", () => {
    setupStyles({});
    const colorDecl = getComputedStyleDecl({
      model: $styleObjectModel.get(),
      instanceSelector: ["childId", "bodyId"],
      styleSourceId: "child-local",
      state: undefined,
      property: "color",
    });
    const verifyRejectsNonAnimationDecl = () => {
      // @ts-expect-error non-animation ComputedStyleDecl is rejected
      editAnimationEntries([colorDecl], { type: "add" });
      // @ts-expect-error non-animation ComputedStyleDecl is rejected
      setAnimationLayerItem(colorDecl, 0, { type: "keyword", value: "none" });
    };
    expect(verifyRejectsNonAnimationDecl).toBeTypeOf("function");
  });
});
