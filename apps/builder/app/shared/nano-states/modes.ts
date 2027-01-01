import { atom, computed } from "nanostores";
import {
  canonicalizeModeIds,
  deriveModeAttributeName,
  parseStyleManagerSettings,
  type StyleManagerMode,
  type StyleManagerSettings,
} from "@webstudio-is/sdk";
import { $projectSettings } from "../sync/data-stores";

export const $styleManagerSettings = computed(
  $projectSettings,
  (projectSettings): StyleManagerSettings =>
    parseStyleManagerSettings(projectSettings?.styleManager)
);

export const $styleManagerModes = computed(
  $styleManagerSettings,
  (settings): StyleManagerMode[] => settings.modes
);

/**
 * Client-side editing context for active global modes (shared across Topbar,
 * Canvas preview, Style Panel, and Style Manager). Changing this does NOT
 * mutate persisted `projectSettings.styleManager.siteModeIds`.
 */
export const $selectedModeIds = atom<string[]>([]);

/**
 * Sanitized active editing mode IDs: filters out deleted modes and guarantees
 * at most one active mode per derived `data-*` attribute name.
 */
export const $validSelectedModeIds = computed(
  [$selectedModeIds, $styleManagerModes],
  (selectedModeIds, modes): string[] => {
    if (selectedModeIds.length === 0 || modes.length === 0) {
      return [];
    }
    const modeById = new Map(modes.map((mode) => [mode.id, mode]));
    const seenAttributes = new Set<string>();
    const valid: string[] = [];
    for (const modeId of selectedModeIds) {
      const mode = modeById.get(modeId);
      if (mode === undefined) {
        continue;
      }
      const attribute = deriveModeAttributeName(mode.name);
      if (attribute === undefined || seenAttributes.has(attribute)) {
        continue;
      }
      seenAttributes.add(attribute);
      valid.push(mode.id);
    }
    return canonicalizeModeIds(valid);
  }
);

export const toggleSelectedMode = (modeId: string) => {
  const modes = $styleManagerModes.get();
  const target = modes.find((mode) => mode.id === modeId);
  if (target === undefined) {
    return;
  }
  const targetAttribute = deriveModeAttributeName(target.name);
  if (targetAttribute === undefined) {
    return;
  }
  const current = $validSelectedModeIds.get();
  if (current.includes(modeId)) {
    $selectedModeIds.set(current.filter((id) => id !== modeId));
    return;
  }
  // Replace any other active mode sharing the same attribute; keep independent modes active
  const modeById = new Map(modes.map((mode) => [mode.id, mode]));
  const next = current.filter((id) => {
    const mode = modeById.get(id);
    return (
      mode !== undefined &&
      deriveModeAttributeName(mode.name) !== targetAttribute
    );
  });
  next.push(modeId);
  $selectedModeIds.set(canonicalizeModeIds(next));
};

export const clearSelectedModes = () => {
  $selectedModeIds.set([]);
};

export const $isStyleManagerOpen = atom(false);
