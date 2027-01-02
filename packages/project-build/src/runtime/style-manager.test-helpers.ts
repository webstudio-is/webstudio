import {
  createEmptyStyleManagerSettings,
  ROOT_INSTANCE_ID,
  type Breakpoint,
  type Instance,
  type StyleSource,
  type StyleSourceSelection,
} from "@webstudio-is/sdk";
import type { BuilderState } from "../state/builder-state";

export const createStyleManagerTestState = (): BuilderState => {
  const baseBp: Breakpoint = { id: "base", label: "Base" };
  const mobileBp: Breakpoint = {
    id: "mobile",
    label: "Mobile",
    maxWidth: 479,
  };
  return {
    breakpoints: new Map([
      [baseBp.id, baseBp],
      [mobileBp.id, mobileBp],
    ]),
    instances: new Map<string, Instance>([
      [
        "section-1",
        {
          type: "instance",
          id: "section-1",
          component: "Box",
          children: [],
        },
      ],
    ]),
    props: new Map(),
    dataSources: new Map(),
    styleSources: new Map<string, StyleSource>([
      ["token-btn", { type: "token", id: "token-btn", name: "button" }],
      ["token-card", { type: "token", id: "token-card", name: "card" }],
      [
        "token-locked",
        {
          type: "token",
          id: "token-locked",
          name: "locked-card",
          locked: true,
        },
      ],
    ]),
    styleSourceSelections: new Map<string, StyleSourceSelection>([
      [ROOT_INSTANCE_ID, { instanceId: ROOT_INSTANCE_ID, values: [] }],
    ]),
    styles: new Map(),
    styleManager: createEmptyStyleManagerSettings(),
    projectSettings: {
      meta: {},
      compiler: {},
    },
  };
};
