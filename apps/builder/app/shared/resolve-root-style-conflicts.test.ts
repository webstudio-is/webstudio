import { afterAll, afterEach, describe, expect, test, vi } from "vitest";
import { createDefaultPages } from "@webstudio-is/project-build";
import {
  detectFragmentRootStyleConflicts,
  maxBreakpoints,
} from "@webstudio-is/project-build/runtime";
import {
  getStyleDeclKey,
  ROOT_INSTANCE_ID,
  type Breakpoint,
  type StyleDecl,
  type WebstudioData,
  type WebstudioFragment,
} from "@webstudio-is/sdk";
import { __testing__ as builderApiTesting } from "./builder-api";
import { promptStableRootStyleConflicts } from "./resolve-root-style-conflicts";

const { api: builderApi } = builderApiTesting;
afterAll(builderApiTesting.useLocalApi());

afterEach(() => {
  vi.restoreAllMocks();
});

const createOpacityKeyframes = (
  from: number,
  to: number
): Extract<StyleDecl["value"], { type: "keyframes" }> => ({
  type: "keyframes",
  value: [
    {
      offset: 0,
      styles: { opacity: { type: "unit", unit: "number", value: from } },
    },
    {
      offset: 1,
      styles: { opacity: { type: "unit", unit: "number", value: to } },
    },
  ],
});

const createTargetData = ({
  breakpoints,
  styles,
}: {
  breakpoints: Breakpoint[];
  styles: StyleDecl[];
}): WebstudioData => ({
  pages: createDefaultPages({ rootInstanceId: "body", homePageId: "home" }),
  assets: new Map(),
  dataSources: new Map(),
  resources: new Map(),
  props: new Map(),
  instances: new Map([
    ["body", { type: "instance", id: "body", component: "Body", children: [] }],
  ]),
  breakpoints: new Map(
    breakpoints.map((breakpoint) => [breakpoint.id, breakpoint])
  ),
  styleSources: new Map([
    ["target-root", { type: "local", id: "target-root" }],
  ]),
  styleSourceSelections: new Map([
    [
      ROOT_INSTANCE_ID,
      { instanceId: ROOT_INSTANCE_ID, values: ["target-root"] },
    ],
  ]),
  styles: new Map(styles.map((style) => [getStyleDeclKey(style), style])),
});

const createIncomingFragment = ({
  breakpoints,
  styles,
}: {
  breakpoints: Breakpoint[];
  styles: StyleDecl[];
}): WebstudioFragment => ({
  children: [],
  instances: [],
  props: [],
  dataSources: [],
  resources: [],
  assets: [],
  breakpoints,
  styleSources: [{ type: "local", id: "in-root" }],
  styleSourceSelections: [
    { instanceId: ROOT_INSTANCE_ID, values: ["in-root"] },
  ],
  styles,
});

describe("resolve-root-style-conflicts", () => {
  test("maps colliding incoming breakpoint IDs with different media queries to incoming labels", async () => {
    const targetData = createTargetData({
      breakpoints: [
        { id: "base", label: "Base" },
        { id: "bp-1", label: "Tablet", maxWidth: 991 },
      ],
      styles: [
        {
          styleSourceId: "target-root",
          breakpointId: "bp-1",
          property: "@keyframes fadeIn",
          value: createOpacityKeyframes(0, 1),
        },
      ],
    });
    const fragment = createIncomingFragment({
      breakpoints: [{ id: "bp-1", label: "Mobile", maxWidth: 479 }],
      styles: [
        {
          styleSourceId: "in-root",
          breakpointId: "bp-1",
          property: "@keyframes fadeIn",
          value: createOpacityKeyframes(0.5, 1),
        },
      ],
    });

    const dialogSpy = vi
      .spyOn(builderApi, "showRootStyleConflictDialog")
      .mockResolvedValueOnce("cancel");

    await expect(
      promptStableRootStyleConflicts({
        initialData: targetData,
        getLatestData: () => targetData,
        detectConflicts: (data) => ({
          conflicts: detectFragmentRootStyleConflicts({
            fragment,
            targetData: data,
          }),
          incomingBreakpoints: fragment.breakpoints,
          incomingAssets: fragment.assets,
        }),
        allowKeepBoth: false,
      })
    ).resolves.toEqual({ status: "abort" });

    expect(dialogSpy).toHaveBeenCalledTimes(1);
    expect(dialogSpy.mock.calls[0]).toHaveLength(1);
    expect(dialogSpy.mock.calls[0]?.[0]).toEqual([
      expect.objectContaining({
        breakpointLabel: "Tablet",
        incomingBreakpointLabel: "Mobile",
      }),
    ]);
  });

  test("maps overflow incoming breakpoints using the breakpoint limit matching fragment conflict detection", async () => {
    const extraBreakpoints: Breakpoint[] = Array.from(
      { length: maxBreakpoints },
      (_, index) => ({
        id: `bp-${index}`,
        label: index === 0 ? "Desktop" : `BP ${index}`,
        minWidth: 1280 - index * 100,
      })
    );
    const targetData = createTargetData({
      breakpoints: [{ id: "base", label: "Base" }, ...extraBreakpoints],
      styles: [
        {
          styleSourceId: "target-root",
          breakpointId: "bp-0",
          property: "color",
          value: { type: "keyword", value: "blue" },
        },
        {
          styleSourceId: "target-root",
          breakpointId: "base",
          property: "@keyframes fadeIn",
          value: createOpacityKeyframes(0, 1),
        },
      ],
    });
    const fragment = createIncomingFragment({
      breakpoints: [{ id: "in-1440", label: "Wide 1440", minWidth: 1440 }],
      styles: [
        {
          styleSourceId: "in-root",
          breakpointId: "in-1440",
          property: "color",
          value: { type: "keyword", value: "red" },
        },
        {
          styleSourceId: "in-root",
          breakpointId: "in-1440",
          property: "@keyframes fadeIn",
          value: createOpacityKeyframes(0.5, 1),
        },
      ],
    });

    const dialogSpy = vi
      .spyOn(builderApi, "showRootStyleConflictDialog")
      .mockResolvedValueOnce("cancel");

    await promptStableRootStyleConflicts({
      initialData: targetData,
      getLatestData: () => targetData,
      detectConflicts: (data) => ({
        conflicts: detectFragmentRootStyleConflicts({
          fragment,
          targetData: data,
        }),
        incomingBreakpoints: fragment.breakpoints,
        incomingAssets: fragment.assets,
      }),
      allowKeepBoth: false,
    });

    expect(dialogSpy).toHaveBeenCalledTimes(1);
    const conflicts = dialogSpy.mock.calls[0]?.[0] ?? [];
    expect(conflicts).toHaveLength(2);
    expect(conflicts[0]).toMatchObject({
      breakpointLabel: "Desktop",
    });
    expect(conflicts[0]?.incomingBreakpointLabel).toBeUndefined();
    expect(conflicts[1]).toMatchObject({
      breakpointLabel: "Base",
      incomingBreakpointLabel: "Desktop",
    });
  });

  test("exposes newly added and edited keyframe family variants in repeated prompts", async () => {
    const baseStyle: StyleDecl = {
      styleSourceId: "target-root",
      breakpointId: "base",
      property: "@keyframes fadeIn",
      value: createOpacityKeyframes(0, 1),
    };
    const mobileStyleInitial: StyleDecl = {
      styleSourceId: "target-root",
      breakpointId: "mobile",
      property: "@keyframes fadeIn",
      value: createOpacityKeyframes(0.2, 1),
    };
    const mobileStyleEdited: StyleDecl = {
      styleSourceId: "target-root",
      breakpointId: "mobile",
      property: "@keyframes fadeIn",
      value: createOpacityKeyframes(0.8, 1),
    };

    let currentTargetData = createTargetData({
      breakpoints: [
        { id: "base", label: "Base" },
        { id: "mobile", label: "Mobile", maxWidth: 767 },
      ],
      styles: [baseStyle],
    });
    const fragment = createIncomingFragment({
      breakpoints: [{ id: "in-base", label: "Base" }],
      styles: [
        {
          styleSourceId: "in-root",
          breakpointId: "in-base",
          property: "@keyframes fadeIn",
          value: createOpacityKeyframes(0.5, 1),
        },
      ],
    });

    const dialogSpy = vi
      .spyOn(builderApi, "showRootStyleConflictDialog")
      // 1st prompt: only Base exists; collaborator adds Mobile while open
      .mockImplementationOnce(async () => {
        currentTargetData = createTargetData({
          breakpoints: Array.from(currentTargetData.breakpoints.values()),
          styles: [baseStyle, mobileStyleInitial],
        });
        return "theirs";
      })
      // 2nd prompt: collaborator edits Mobile value while open
      .mockImplementationOnce(async () => {
        currentTargetData = createTargetData({
          breakpoints: Array.from(currentTargetData.breakpoints.values()),
          styles: [baseStyle, mobileStyleEdited],
        });
        return "theirs";
      })
      // 3rd prompt: user sees edited Mobile variant and cancels
      .mockResolvedValueOnce("cancel");

    const result = await promptStableRootStyleConflicts({
      initialData: currentTargetData,
      getLatestData: () => currentTargetData,
      detectConflicts: (targetData) => ({
        conflicts: detectFragmentRootStyleConflicts({ fragment, targetData }),
        incomingBreakpoints: fragment.breakpoints,
        incomingAssets: fragment.assets,
      }),
    });

    expect(result).toEqual({ status: "abort" });
    expect(dialogSpy).toHaveBeenCalledTimes(3);

    expect(dialogSpy.mock.calls[0]?.[0]).toHaveLength(1);
    expect(dialogSpy.mock.calls[0]?.[0]?.[0]).toMatchObject({
      breakpointLabel: "Base",
      existingStyle: baseStyle,
    });

    expect(dialogSpy.mock.calls[1]?.[0]).toHaveLength(2);
    expect(dialogSpy.mock.calls[1]?.[0]?.[1]).toMatchObject({
      breakpointLabel: "Mobile",
      incomingBreakpointLabel: "Base",
      existingStyle: mobileStyleInitial,
    });

    expect(dialogSpy.mock.calls[2]?.[0]).toHaveLength(2);
    expect(dialogSpy.mock.calls[2]?.[0]?.[1]).toMatchObject({
      breakpointLabel: "Mobile",
      incomingBreakpointLabel: "Base",
      existingStyle: mobileStyleEdited,
    });
  });

  test("treats null dialog response as cancellation and coerces keepBoth when allowKeepBoth is false", async () => {
    const targetData = createTargetData({
      breakpoints: [{ id: "base", label: "Base" }],
      styles: [
        {
          styleSourceId: "target-root",
          breakpointId: "base",
          property: "@keyframes fadeIn",
          value: createOpacityKeyframes(0, 1),
        },
      ],
    });
    const fragment = createIncomingFragment({
      breakpoints: [{ id: "in-base", label: "Base" }],
      styles: [
        {
          styleSourceId: "in-root",
          breakpointId: "in-base",
          property: "@keyframes fadeIn",
          value: createOpacityKeyframes(0.5, 1),
        },
      ],
    });

    const dialogSpy = vi
      .spyOn(builderApi, "showRootStyleConflictDialog")
      .mockResolvedValueOnce(null as never)
      .mockResolvedValueOnce("keepBoth" as never);

    await expect(
      promptStableRootStyleConflicts({
        initialData: targetData,
        getLatestData: () => targetData,
        detectConflicts: (data) => ({
          conflicts: detectFragmentRootStyleConflicts({
            fragment,
            targetData: data,
          }),
          incomingBreakpoints: fragment.breakpoints,
          incomingAssets: fragment.assets,
        }),
        allowKeepBoth: false,
      })
    ).resolves.toEqual({ status: "abort" });
    await expect(
      promptStableRootStyleConflicts({
        initialData: targetData,
        getLatestData: () => targetData,
        detectConflicts: (data) => ({
          conflicts: detectFragmentRootStyleConflicts({
            fragment,
            targetData: data,
          }),
          incomingBreakpoints: fragment.breakpoints,
          incomingAssets: fragment.assets,
        }),
        allowKeepBoth: false,
      })
    ).resolves.toMatchObject({ status: "proceed", resolution: "ours" });
    expect(dialogSpy).toHaveBeenCalledTimes(2);
  });
});
