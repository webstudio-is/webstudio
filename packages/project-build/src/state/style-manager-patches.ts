import equal from "fast-deep-equal";
import {
  parseStyleManagerSettings,
  type StyleManagerCollection,
  type StyleManagerGroup,
  type StyleManagerSettings,
} from "@webstudio-is/sdk";
import type { BuilderPatch } from "../contracts/patch";
import type { ProjectSettings } from "../shared/project-settings";

type Entry = StyleManagerCollection | StyleManagerGroup;
type Position = { before?: string; after?: string };
type EntryEdit<T extends Entry> =
  | { op: "add"; entry: T; position: Position }
  | { op: "remove"; id: string }
  | { op: "replace"; id: string; fields: Partial<T>; position?: Position };

type SettingsEdit = {
  collections?: EntryEdit<StyleManagerCollection>[];
  groups?: EntryEdit<StyleManagerGroup>[];
  emptyGroupSourceIds?: string[];
  modes?: StyleManagerSettings["modes"];
  siteModeIds?: string[];
};

// A transient queue keeps accumulated operations in the order they were authored.
// It exists only while applying ordinary add patches and never enters saved settings.
export const styleManagerPatchKey = "styleManagerEdits";
type PatchState = ProjectSettings & { [styleManagerPatchKey]?: SettingsEdit[] };
export const toProjectSettingsPatchState = (settings: ProjectSettings) => ({
  ...settings,
  [styleManagerPatchKey]: [] as SettingsEdit[],
});

const entryEdits = <T extends Entry>(
  previous: T[],
  next: T[],
  movedId?: string
) => {
  const prior = new Map(previous.map((entry) => [entry.id, entry]));
  const edits: EntryEdit<T>[] = [];
  const additions: EntryEdit<T>[] = [];
  for (const [index, entry] of next.entries()) {
    const current = prior.get(entry.id);
    const position = {
      before: next[index + 1]?.id,
      after: next[index - 1]?.id,
    };
    if (current === undefined) {
      additions.push({ op: "add", entry, position });
      continue;
    }
    prior.delete(entry.id);
    const fields = Object.fromEntries(
      Object.entries(entry).filter(
        ([key, value]) => !equal(Reflect.get(current, key), value)
      )
    ) as Partial<T>;
    const move = entry.id === movedId && previous[index]?.id !== entry.id;
    if (Object.keys(fields).length || move) {
      edits.push({
        op: "replace",
        id: entry.id,
        fields,
        ...(move && { position }),
      });
    }
  }
  for (const id of prior.keys()) {
    edits.push({ op: "remove", id });
  }
  // Restore the next surviving anchor first when undo adds adjacent records.
  return [...edits, ...additions.reverse()];
};

const createEdit = (
  previous: StyleManagerSettings,
  next: StyleManagerSettings,
  movedId?: string
): SettingsEdit => {
  const collections = entryEdits(previous.collections, next.collections);
  const groups = entryEdits(previous.groups, next.groups, movedId);
  return {
    ...(collections.length && { collections }),
    ...(groups.length && { groups }),
    ...(!equal(previous.emptyGroupSourceIds, next.emptyGroupSourceIds) && {
      emptyGroupSourceIds: next.emptyGroupSourceIds ?? [],
    }),
    ...(!equal(previous.modes, next.modes) && { modes: next.modes }),
    ...(!equal(previous.siteModeIds, next.siteModeIds) && {
      siteModeIds: next.siteModeIds,
    }),
  };
};

const appendEdit = (edit: SettingsEdit): BuilderPatch => ({
  op: "add",
  path: [styleManagerPatchKey, "-"],
  value: edit,
});

export const createStyleManagerPatches = (
  previous: StyleManagerSettings,
  next: StyleManagerSettings,
  movedId?: string
) => {
  const edit = createEdit(previous, next, movedId);
  return Object.keys(edit).length ? [appendEdit(edit)] : [];
};

const applyEntries = <T extends Entry>(
  previous: T[],
  edits: EntryEdit<T>[] | undefined
) => {
  if (!edits?.length) {
    return previous;
  }
  const entries = new Map(previous.map((entry) => [entry.id, entry]));
  const order = [...entries.keys()];
  for (const edit of edits) {
    const id = edit.op === "add" ? edit.entry.id : edit.id;
    if (edit.op === "add") {
      if (entries.has(id)) {
        throw Error(`Cannot add existing record "${id}"`);
      }
      entries.set(id, edit.entry);
    } else {
      const current = entries.get(id);
      if (current === undefined) {
        throw Error(`Cannot change missing record "${id}"`);
      }
      if (edit.op === "remove") {
        order.splice(order.indexOf(id), 1);
        entries.delete(id);
        continue;
      }
      entries.set(id, { ...current, ...edit.fields, id });
    }
    const position = edit.position;
    if (position === undefined) {
      continue;
    }
    if (edit.op === "replace") {
      order.splice(order.indexOf(id), 1);
    }
    const before =
      position.before === undefined ? -1 : order.indexOf(position.before);
    const after =
      position.after === undefined ? -1 : order.indexOf(position.after);
    const index =
      before !== -1 ? before : after !== -1 ? after + 1 : order.length;
    order.splice(index, 0, id);
  }
  return order.map((id) => entries.get(id)!);
};

export const fromProjectSettingsPatchState = (
  state: PatchState,
  reverse?: BuilderPatch[]
): ProjectSettings => {
  const { [styleManagerPatchKey]: edits, ...settings } = state;
  if (!edits?.length) {
    return settings;
  }
  let current = parseStyleManagerSettings(settings.styleManager);
  for (const edit of edits) {
    const emptyGroupSourceIds =
      edit.emptyGroupSourceIds ?? current.emptyGroupSourceIds;
    const next = parseStyleManagerSettings({
      ...(emptyGroupSourceIds?.length && { emptyGroupSourceIds }),
      collections: applyEntries(current.collections, edit.collections),
      groups: applyEntries(current.groups, edit.groups),
      modes: edit.modes ?? current.modes,
      siteModeIds: edit.siteModeIds ?? current.siteModeIds,
    });
    if (reverse) {
      const moved = edit.groups?.find(
        (item) => item.op === "replace" && item.position
      );
      reverse.unshift(
        ...createStyleManagerPatches(
          next,
          current,
          moved?.op === "replace" ? moved.id : undefined
        )
      );
    }
    current = next;
  }
  return { ...settings, styleManager: current };
};
