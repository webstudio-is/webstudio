import type { Simplify } from "type-fest";
import { atom, computed, onSet } from "nanostores";
import {
  $workspaceRole,
  $workspaces,
} from "~/dashboard/workspace/workspace-stores";
import type { AuthPermit } from "@webstudio-is/trpc-interface/index.server";
import {
  defaultPlanFeatures,
  type PlanFeatures,
  type Purchase,
} from "@webstudio-is/plans";
import type { Role } from "@webstudio-is/project";
import type { User } from "~/shared/db/user.server";
import { toast, type Placement } from "@webstudio-is/design-system";
import {
  createId,
  getHtmlTagsFromProps,
  getTagFromStyleId,
  type AssetType,
  type Instance,
  type Prop,
  type Props,
  type StyleDecl,
  type StyleSource,
} from "@webstudio-is/sdk";
import type { CssProperty, UnitValue } from "@webstudio-is/css-engine";
import type { TokenPermissions } from "@webstudio-is/authorization-token";
import type { DragStartPayload } from "~/canvas/shared/use-drag-drop";
import { type InstanceSelector } from "@webstudio-is/project-build/runtime";
import type { ChildrenOrientation } from "@webstudio-is/design-system";
import { $selectedInstance, $selectedInstanceSelector } from "./instances";
import { getPermissions } from "../permissions";
import {
  $project,
  $publisherHost,
  $props,
  $styles,
  $styleSources,
  $styleSourceSelections,
} from "../sync/data-stores";

export const $publishedOrigin = computed(
  [$project, $publisherHost],
  (project, publisherHost) => `https://${project?.domain}.${publisherHost}`
);

export const $memoryProps = atom<Map<string, Props>>(new Map());

export const $propsIndex = computed($props, (props) => {
  const propsByInstanceId = new Map<Instance["id"], Prop[]>();
  for (const prop of props.values()) {
    const { instanceId } = prop;
    let instanceProps = propsByInstanceId.get(instanceId);
    if (instanceProps === undefined) {
      instanceProps = [];
      propsByInstanceId.set(instanceId, instanceProps);
    }
    instanceProps.push(prop);
  }
  return {
    propsByInstanceId,
    htmlTagsByInstanceId: getHtmlTagsFromProps(props),
  };
});

export type StyleSourceSelector = {
  styleSourceId: StyleSource["id"];
  state?: string;
};

export const $isStyleManagerOpen = atom(false);
export const $selectedStyleSources = atom(
  new Map<Instance["id"], StyleSource["id"]>()
);
export const $selectedStyleState = atom<StyleDecl["state"]>();
export const $temporaryTagStyleId = atom<string | undefined>(undefined);
// reset style state whenever selected instance change
onSet($selectedInstanceSelector, () => {
  $selectedStyleState.set(undefined);
  $temporaryTagStyleId.set(undefined);
});

/**
 * Indexed styles data is recomputed on every styles update
 * Compumer should use shallow-equal to check all items in the list
 * are the same to avoid unnecessary rerenders
 *
 * Potential optimization can be maintaining the index as separate state
 * though will require to move away from running immer patches on array
 * of styles
 */
export const $stylesIndex = computed(
  [$styles, $styleSourceSelections],
  (styles, styleSourceSelections) => {
    const stylesByStyleSourceId = new Map<StyleSource["id"], StyleDecl[]>();
    for (const styleDecl of styles.values()) {
      const { styleSourceId } = styleDecl;
      let styleSourceStyles = stylesByStyleSourceId.get(styleSourceId);
      if (styleSourceStyles === undefined) {
        styleSourceStyles = [];
        stylesByStyleSourceId.set(styleSourceId, styleSourceStyles);
      }
      styleSourceStyles.push(styleDecl);
    }

    const stylesByInstanceId = new Map<Instance["id"], StyleDecl[]>();
    for (const { instanceId, values } of styleSourceSelections.values()) {
      const instanceStyles: StyleDecl[] = [];
      for (const styleSourceId of values) {
        const styleSourceStyles = stylesByStyleSourceId.get(styleSourceId);
        if (styleSourceStyles) {
          instanceStyles.push(...styleSourceStyles);
        }
      }
      stylesByInstanceId.set(instanceId, instanceStyles);
    }

    return {
      stylesByStyleSourceId,
      stylesByInstanceId,
    };
  }
);

export type UploadingFileData = Simplify<
  {
    // common props
    assetId: string;
    projectId?: string;
    fingerprintId: string;
    uploadName: string;
    type: AssetType;
    objectURL: string;
    folderId?: string;
  } & (
    | {
        source: "file";
        file: File;
        contentHash?: string;
      }
    | {
        source: "url";
        url: string;
      }
  )
>;

export const $uploadingFilesDataStore = atom<UploadingFileData[]>([]);

export const convertibleUnits = ["px", "ch", "vw", "vh", "em", "rem"] as const;

export type ConvertibleUnit = (typeof convertibleUnits)[number];

export type UnitSizes = Record<ConvertibleUnit, number>;

export type PropertySizes = Partial<Record<CssProperty, UnitValue>>;

// Init with some defaults to avoid undefined
export const $selectedInstanceSizes = atom<{
  unitSizes: UnitSizes;
  propertySizes: PropertySizes;
  computedValues: Partial<Record<CssProperty, string>>;
}>({
  unitSizes: {
    ch: 8,
    vw: 3.2,
    vh: 4.8,
    em: 16,
    rem: 16,
    px: 1,
  },
  propertySizes: {},
  computedValues: {},
});

/**
 * pending means: previous selected instance unmounted,
 * and we don't know yet whether a new one will mount
 **/
export const $selectedInstanceRenderState = atom<
  "mounted" | "notMounted" | "pending"
>("notMounted");

export const $selectedInstanceStatesByStyleSourceId = computed(
  [
    $stylesIndex,
    $styleSourceSelections,
    $selectedInstance,
    $temporaryTagStyleId,
  ],
  (
    { stylesByStyleSourceId },
    styleSourceSelections,
    selectedInstance,
    temporaryTagStyleId
  ) => {
    const statesByStyleSourceId = new Map<StyleSource["id"], string[]>();
    if (selectedInstance === undefined) {
      return statesByStyleSourceId;
    }
    const styleSourceIds = new Set(
      styleSourceSelections.get(selectedInstance.id)?.values
    );
    if (temporaryTagStyleId) {
      styleSourceIds.add(temporaryTagStyleId);
    }
    for (const sourceId of styleSourceIds) {
      for (const styleDecl of stylesByStyleSourceId.get(sourceId) ?? []) {
        if (styleDecl.state === undefined) {
          continue;
        }
        let states = statesByStyleSourceId.get(sourceId);
        if (states === undefined) {
          states = [];
          statesByStyleSourceId.set(sourceId, states);
        }
        if (states.includes(styleDecl.state) === false) {
          states.push(styleDecl.state);
        }
      }
    }
    return statesByStyleSourceId;
  }
);

export const $selectedInstanceStyleSources = computed(
  [
    $styleSourceSelections,
    $styleSources,
    $selectedInstance,
    $temporaryTagStyleId,
  ],
  (
    styleSourceSelections,
    styleSources,
    selectedInstance,
    temporaryTagStyleId
  ) => {
    const selectedInstanceStyleSources: StyleSource[] = [];
    if (selectedInstance === undefined) {
      return selectedInstanceStyleSources;
    }
    const tag = temporaryTagStyleId
      ? getTagFromStyleId(temporaryTagStyleId)
      : undefined;
    if (tag && temporaryTagStyleId) {
      selectedInstanceStyleSources.push(
        styleSources.get(temporaryTagStyleId) ?? {
          type: "tag",
          id: temporaryTagStyleId,
          tag,
        }
      );
    }
    const styleSourceIds =
      styleSourceSelections.get(selectedInstance.id)?.values ?? [];
    let hasLocal = false;
    for (const styleSourceId of styleSourceIds) {
      const styleSource = styleSources.get(styleSourceId);
      if (styleSource !== undefined) {
        selectedInstanceStyleSources.push(styleSource);
        if (styleSource.type === "local") {
          hasLocal = true;
        }
      }
    }
    // generate style source when selection has not local style sources
    // it is synchronized whenever styles are updated
    if (hasLocal === false) {
      // always put local style source last
      selectedInstanceStyleSources.push({
        type: "local",
        id: createId("nano"),
      });
    }
    return selectedInstanceStyleSources;
  }
);

export const $selectedOrLastStyleSourceSelector = computed(
  [
    $selectedInstanceStyleSources,
    $selectedStyleSources,
    $selectedInstance,
    $selectedStyleState,
  ],
  (
    styleSources,
    selectedStyleSources,
    selectedInstance,
    selectedStyleState
  ) => {
    if (selectedInstance === undefined) {
      return;
    }
    const styleSourceId = selectedStyleSources.get(selectedInstance.id);
    // always fallback to local (the last one) style source
    const lastStyleSource = styleSources.at(-1);
    const matchedStyleSource = styleSources.find(
      (styleSource) => styleSource.id === styleSourceId
    );
    const styleSource = matchedStyleSource ?? lastStyleSource;
    if (styleSource) {
      return { styleSourceId: styleSource.id, state: selectedStyleState };
    }
  }
);

/**
 * Provide selected style source with fallback
 * to the last style source of selected instance
 */
export const $selectedStyleSource = computed(
  [$selectedInstanceStyleSources, $selectedStyleSources, $selectedInstance],
  (styleSources, selectedStyleSources, selectedInstance) => {
    if (selectedInstance === undefined) {
      return;
    }
    const selectedStyleSourceId = selectedStyleSources.get(selectedInstance.id);
    return (
      styleSources.find((item) => item.id === selectedStyleSourceId) ??
      styleSources.at(-1)
    );
  }
);

/**
 * Store the list of active states inferred from dom element
 * to display style values as remote
 */
export const $selectedInstanceStates = atom(new Set<string>());
export const $selectedInstanceStatesByInstanceId = atom(
  new Map<string, Set<string>>()
);

export const $hoveredInstanceSelector = atom<undefined | InstanceSelector>(
  undefined
);

export const $planFeatures = atom<PlanFeatures>(defaultPlanFeatures);

export { $workspaceRole, $workspaces };
export const $purchases = atom<Array<Purchase>>([]);

export const $user = atom<User | undefined>();

/**
 * Set stores shared between builder and dashboard.
 * Keep in sync with the atoms above.
 */
export const setSharedStores = (data: {
  planFeatures: PlanFeatures;
  purchases: Array<Purchase>;
  role: Role | "own";
}) => {
  $planFeatures.set(data.planFeatures);
  $purchases.set(data.purchases);
  $workspaceRole.set(data.role);
};

const builderModes = ["design", "preview", "content"] as const;
export type BuilderMode = (typeof builderModes)[number];
export const isBuilderMode = (mode: string | null): mode is BuilderMode =>
  builderModes.includes(mode as BuilderMode);
export const $builderMode = atom<BuilderMode>("design");

export const $isPreviewMode = computed(
  $builderMode,
  (mode) => mode === "preview"
);
export const $isContentMode = computed(
  $builderMode,
  (mode) => mode === "content"
);
export const $isDesignMode = computed(
  $builderMode,
  (mode) => mode === "design"
);

export const $authPermit = atom<AuthPermit>("view");

export const $canOpenPageTemplates = computed(
  [$builderMode, $authPermit],
  (builderMode, authPermit) => {
    if (builderMode !== "design") {
      return false;
    }
    return (
      authPermit === "build" || authPermit === "admin" || authPermit === "own"
    );
  }
);

export const $authTokenPermissions = atom<TokenPermissions>({
  canClone: true,
  canCopy: true,
  canPublish: false,
});

export const $authToken = atom<string | undefined>(undefined);

export const $stagingUsername = atom<string | undefined>();
export const $stagingPassword = atom<string | undefined>();

export const $permissions = computed(
  [$planFeatures, $authPermit, $workspaceRole, $workspaces],
  (planFeatures, authPermit, role, workspaces) =>
    getPermissions({
      role,
      planFeatures,
      authPermit,
      workspaces,
    })
);

export const $isContentModeAllowed = computed(
  $permissions,
  (permissions) => permissions.allowContentMode
);

export const $isDesignModeAllowed = computed([$authPermit], (authPermit) => {
  return authPermit !== "edit";
});

let lastEditableBuilderMode: Exclude<BuilderMode, "preview"> | undefined =
  undefined;

const getNextEditableMode = (): "design" | "content" => {
  if (lastEditableBuilderMode === undefined) {
    if ($isDesignModeAllowed.get()) {
      return "design";
    }

    return "content";
  }
  return lastEditableBuilderMode;
};

/**
 * - preview, preview -> 'last known editable mode i.e. design or content' ?? 'default editable mode'
 * - preview, design -> design
 * - preview, content -> content
 *
 * - design, design -> preview
 * - design, preview -> preview
 * - design, content -> content
 *
 * - content, content -> preview
 * - content, preview -> preview
 * - content, design -> design
 */
export const toggleBuilderMode = (mode: BuilderMode) => {
  const currentMode = $builderMode.get();

  if (currentMode === mode) {
    if (mode === "preview") {
      setBuilderMode(getNextEditableMode());
      return;
    }

    setBuilderMode("preview");
    return;
  }

  setBuilderMode(mode);
};

export const setBuilderMode = (mode: BuilderMode | null) => {
  if (mode === "content" && !$isContentModeAllowed.get()) {
    // This is content link from a non pro user, we don't allow content mode for such links
    toast.info(
      "Content mode is not available for this link. The link’s author must have a Pro plan."
    );

    $builderMode.set("preview");
    return;
  }

  if (mode === "design" && !$isDesignModeAllowed.get()) {
    toast.info("Design mode is not available for content edit links.");

    if ($isContentModeAllowed.get()) {
      $builderMode.set("content");
      lastEditableBuilderMode = "content";
    } else {
      $builderMode.set("preview");
    }
    return;
  }

  const defaultMode = $isDesignModeAllowed.get()
    ? "design"
    : $isContentModeAllowed.get()
      ? "content"
      : "preview";

  const nextMode = mode ?? defaultMode;

  $builderMode.set(nextMode);
  if (nextMode !== "preview") {
    lastEditableBuilderMode = nextMode;
  }
};

export const $toastErrors = atom<string[]>([]);

export const $modifierKeys = atom<{ altKey: boolean }>({ altKey: false });

export const subscribeModifierKeys = (options: AddEventListenerOptions) => {
  const handleKeyEvent = (event: MouseEvent | KeyboardEvent) => {
    const altKey = event.altKey;
    if ($modifierKeys.get().altKey !== altKey) {
      $modifierKeys.set({ altKey });
    }
  };

  const eventOptions: AddEventListenerOptions = {
    ...options,
    capture: true,

    passive: true,
  };

  document.addEventListener("keydown", handleKeyEvent, eventOptions);
  document.addEventListener("keyup", handleKeyEvent, eventOptions);
  document.addEventListener("mousemove", handleKeyEvent, eventOptions);
};

export type ItemDropTarget = {
  itemSelector: InstanceSelector;
  indexWithinChildren: number;
  placement: {
    closestChildIndex: number;
    indexAdjustment: number;
    childrenOrientation: ChildrenOrientation;
  };
};

export type DragAndDropState = {
  isDragging: boolean;
  dropTarget?: ItemDropTarget;
  dragPayload?: DragStartPayload;
  placementIndicator?: Placement;
};

export const $dragAndDropState = atom<DragAndDropState>({
  isDragging: false,
});

export const $canvasToolsVisible = atom<boolean>(true);
