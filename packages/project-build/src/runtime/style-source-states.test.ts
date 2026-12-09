import { expect, test } from "vitest";
import { styleSource } from "@webstudio-is/sdk";
import { createRuntimeMutationAccumulator } from "./mutation";
import {
  defineStyleSourceState,
  duplicateStyleSource,
  convertLocalStyleSourceToToken,
} from "./styles";
import { findTokenWithMatchingStyles } from "./style-copy";
import type { BuilderState } from "../state/builder-state";

const initial = (): BuilderState => ({
  instances: new Map([
    ["box", { type: "instance", id: "box", component: "Box", children: [] }],
  ]),
  styleSources: new Map([
    ["token", { type: "token", id: "token", name: "Token" }],
  ]),
  styleSourceSelections: new Map([
    ["box", { instanceId: "box", values: ["token"] }],
  ]),
  styles: new Map(),
});
const context = { createId: () => "new" };
const input = {
  instanceId: "box",
  styleSourceId: "token",
  selector: '[a="123"]',
  label: "Example",
};
const apply = (
  state: BuilderState,
  mutation: ReturnType<typeof defineStyleSourceState>
) => {
  const accumulator = createRuntimeMutationAccumulator(state);
  accumulator.stage(mutation);
  return accumulator.state;
};

test("legacy sources remain valid and metadata survives serialization", () => {
  const old = { type: "token", id: "token", name: "Token" };
  expect(styleSource.parse(old)).toEqual(old);
  const authored = {
    ...old,
    states: [{ selector: input.selector, label: "Example" }],
  };
  expect(styleSource.parse(JSON.parse(JSON.stringify(authored)))).toEqual(
    authored
  );
});

test("authoring and label updates persist without declarations or duplicate entries", () => {
  const state = initial();
  const next = apply(state, defineStyleSourceState(state, input, context));
  expect(state.styleSources?.get("token")?.states).toBeUndefined();
  expect(next.styles?.size).toBe(0);
  expect(next.styleSources?.get("token")?.states).toEqual([
    { selector: input.selector, label: "Example" },
  ]);
  const cleared = apply(
    next,
    defineStyleSourceState(next, { ...input, label: "" }, context)
  );
  expect(cleared.styleSources?.get("token")?.states).toEqual([
    { selector: input.selector },
  ]);
});

test("authoring on placeholder Local creates and attaches a persistent source", () => {
  const state = initial();
  const next = apply(
    state,
    defineStyleSourceState(
      state,
      { ...input, styleSourceId: undefined },
      context
    )
  );
  expect(state.styleSourceSelections?.get("box")?.values).toEqual(["token"]);
  expect(next.styleSourceSelections?.get("box")?.values).toEqual([
    "token",
    "new",
  ]);
  expect(next.styleSources?.get("new")?.states).toEqual([
    { selector: input.selector, label: "Example" },
  ]);
  const converted = apply(
    next,
    convertLocalStyleSourceToToken(
      next,
      { instanceId: "box", styleSourceId: "new" },
      context
    )
  );
  expect(converted.styleSources?.get("new")?.states).toEqual(
    next.styleSources?.get("new")?.states
  );
});

test("duplicate preserves state metadata", () => {
  const state = initial();
  const next = apply(state, defineStyleSourceState(state, input, context));
  const duplicated = apply(
    next,
    duplicateStyleSource(
      next,
      { instanceId: "box", styleSourceId: "token" },
      context
    )
  );
  expect(duplicated.styleSources?.get("new")?.states).toEqual(
    next.styleSources?.get("token")?.states
  );
});

test("locked and unattached sources cannot be authored", () => {
  const state = initial();
  state.styleSources?.set("token", {
    type: "token",
    id: "token",
    name: "Token",
    locked: true,
  });
  expect(() => defineStyleSourceState(state, input, context)).toThrow("locked");
  expect(() =>
    defineStyleSourceState(
      initial(),
      { ...input, styleSourceId: "missing" },
      context
    )
  ).toThrow("not found");
});

test("pasting does not silently reuse a token with different state metadata", () => {
  const result = findTokenWithMatchingStyles({
    tokenName: "Token",
    tokenStates: [{ selector: input.selector, label: "Example" }],
    tokenStyles: [],
    existingTokens: [{ type: "token", id: "token", name: "Token" }],
    existingStyles: [],
    breakpoints: new Map(),
    mergedBreakpointIds: new Map(),
  });
  expect(result.hasConflict).toBe(true);
});
