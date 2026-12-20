// Insert utilities own deciding where newly created or pasted instance content
// should be placed. Put insert target resolution and insertion commands here,
// while fragment cloning stays in fragment.ts and existing-instance moves stay
// in mutation.ts.
import equal from "fast-deep-equal";
import invariant from "tiny-invariant";
import { getKeyframesName } from "@webstudio-is/css-engine";
import {
  getStyleDeclKey,
  type Prop,
  type WebstudioFragment,
  elementComponent,
} from "@webstudio-is/sdk";
import {
  builderRuntimeContext,
  BuilderRuntimeError,
  createComponentTemplateFragment,
  detectComponentInsertRootKeyframeConflicts,
  getFragmentContentModelWarnings,
  getRootLocalStyleSourceIds,
  isKeyframesDecl,
  type FragmentContentModelWarning,
  type FragmentRootStyleConflictResolution,
  type ConflictResolution,
  resolveComponentInsertTarget,
  resolveFragmentInsertTarget,
  type InstanceSelector,
  type InsertTarget,
} from "@webstudio-is/project-build/runtime";
import {
  $registeredComponentMetas,
  $registeredTemplates,
  $selectedInstanceSelector,
  $selectedPage,
  selectInstance,
} from "../nano-states";
import { $instances, $project, $props } from "../sync/data-stores";
import { getInstanceLabel } from "~/builder/shared/instance-label";
import { builderApi } from "../builder-api";
import { promptRootStyleConflicts } from "../resolve-root-style-conflicts";
import {
  canCommitWebstudioData,
  executeRuntimeMutation,
  executeRuntimeMutationSequence,
  getWebstudioData,
} from "./data";

const getRootInstanceId = () => $selectedPage.get()?.rootInstanceId;

const onMissingTarget = () => {
  builderApi.toast.error("Cannot insert: the target no longer exists.");
};

const onRootTarget = () => {
  builderApi.toast.error(`Cannot insert into Global root`);
};

const onNoInsertMatch = (fragment: Pick<WebstudioFragment, "instances">) => {
  return (message: string) => {
    const component = fragment.instances[0].component;
    const label = getInstanceLabel({ component });
    builderApi.toast.warn(message || `"${label}" has no place here`);
  };
};

const onNoComponentInsertMatch = (component: string) => {
  return (message: string) => {
    const label = getInstanceLabel({ component });
    builderApi.toast.warn(message || `"${label}" has no place here`);
  };
};

const getFragmentInsertTarget = (
  fragment: WebstudioFragment,
  from?: Insertable,
  options?: { allowContentModelWarnings?: boolean }
) => {
  const rootInstanceId = getRootInstanceId();
  if (rootInstanceId === undefined) {
    return;
  }
  const instances = $instances.get();
  return resolveFragmentInsertTarget({
    fragment,
    instances,
    props: $props.get(),
    metas: $registeredComponentMetas.get(),
    rootInstanceId,
    selectedInstanceSelector: $selectedInstanceSelector.get(),
    from,
    onRootTarget,
    onMissingTarget,
    onNoMatch: onNoInsertMatch(fragment),
    allowFragmentContentModelWarnings: options?.allowContentModelWarnings,
  });
};

export const insertWebstudioElementAt = (insertable?: Insertable) => {
  const target = getComponentInsertTarget(elementComponent, insertable);
  if (target === undefined) {
    return false;
  }
  const result = executeRuntimeMutation({
    id: "instances.insertComponent",
    input: {
      parentInstanceId: target.parentInstanceId,
      component: elementComponent,
      tag: target.tag,
      insertIndex: target.insertIndex,
    },
  });
  const newInstanceId = result?.result.rootInstanceIds[0];
  if (newInstanceId === undefined) {
    return false;
  }
  const parentSelector =
    result?.result.parentInstanceId === undefined ||
    result.result.parentInstanceId === target.parentInstanceId
      ? target.parentSelector
      : [result.result.parentInstanceId, ...target.parentSelector];
  selectInstance([newInstanceId, ...parentSelector]);
  return true;
};

const getComponentInsertTarget = (component: string, from?: Insertable) => {
  const rootInstanceId = getRootInstanceId();
  if (rootInstanceId === undefined) {
    return;
  }
  return resolveComponentInsertTarget({
    component,
    templates: $registeredTemplates.get(),
    context: builderRuntimeContext,
    instances: $instances.get(),
    props: $props.get(),
    metas: $registeredComponentMetas.get(),
    rootInstanceId,
    selectedInstanceSelector: $selectedInstanceSelector.get(),
    from,
    onRootTarget,
    onMissingTarget,
    onNoMatch: onNoComponentInsertMatch(component),
  });
};

const getRootKeyframesSnapshot = (
  data: ReturnType<typeof getWebstudioData>,
  keyframeNames: ReadonlySet<string>
) => {
  const rootLocalIds = new Set(
    getRootLocalStyleSourceIds({
      styleSources: data.styleSources,
      styleSourceSelections: data.styleSourceSelections,
    })
  );
  return Array.from(data.styles.values())
    .filter(
      (style) =>
        rootLocalIds.has(style.styleSourceId) &&
        isKeyframesDecl(style) &&
        keyframeNames.has(getKeyframesName(style.property))
    )
    .map((style) => [getStyleDeclKey(style), style.value] as const)
    .sort(([left], [right]) => left.localeCompare(right));
};

const getConflictKeyframeNames = (
  conflicts: ReturnType<typeof detectComponentInsertRootKeyframeConflicts>
) =>
  new Set(
    conflicts.flatMap(({ incomingStyle }) =>
      isKeyframesDecl(incomingStyle)
        ? [getKeyframesName(incomingStyle.property)]
        : []
    )
  );

const isValidTargetSelectorChain = ({
  selectorInstanceIds,
  parentInstanceId,
  instances,
  selectedPageRootInstanceId,
}: {
  selectorInstanceIds: readonly string[];
  parentInstanceId: string;
  instances: ReturnType<typeof getWebstudioData>["instances"];
  selectedPageRootInstanceId: string | undefined;
}): boolean => {
  if (
    selectedPageRootInstanceId === undefined ||
    selectorInstanceIds.length === 0 ||
    selectorInstanceIds[0] !== parentInstanceId ||
    selectorInstanceIds.at(-1) !== selectedPageRootInstanceId
  ) {
    return false;
  }
  for (let index = 0; index < selectorInstanceIds.length; index += 1) {
    const instanceId = selectorInstanceIds[index];
    const instance = instances.get(instanceId);
    if (instance === undefined) {
      return false;
    }
    if (index > 0) {
      const childId = selectorInstanceIds[index - 1];
      const hasChild = (instance.children ?? []).some(
        (child) => child.type === "id" && child.value === childId
      );
      if (hasChild === false) {
        return false;
      }
    }
  }
  return true;
};

const resolveComponentInsertRootKeyframeConflicts = async ({
  component,
  target,
  initialProjectId,
  initialPageId,
}: {
  component: string;
  target: NonNullable<ReturnType<typeof getComponentInsertTarget>>;
  initialProjectId: string | undefined;
  initialPageId: string | undefined;
}): Promise<
  | {
      status: "proceed";
      resolution: FragmentRootStyleConflictResolution | undefined;
    }
  | { status: "abort" }
> => {
  const initialData = getWebstudioData();
  const initialSelectorInstanceIds = target.parentSelector.filter(
    (instanceId) => initialData.instances.has(instanceId)
  );
  let targetData = initialData;
  let conflicts = detectComponentInsertRootKeyframeConflicts(
    targetData,
    {
      parentInstanceId: target.parentInstanceId,
      component,
      tag: target.tag,
    },
    builderRuntimeContext
  );

  while (conflicts.length > 0) {
    const shownKeyframesSnapshot = getRootKeyframesSnapshot(
      targetData,
      getConflictKeyframeNames(conflicts)
    );
    const dialogResult = await promptRootStyleConflicts({
      conflicts,
      breakpoints: targetData.breakpoints,
      allowKeepBoth: true,
      source: "component",
    });
    if (dialogResult === "cancel" || dialogResult == null) {
      return { status: "abort" };
    }
    if (
      canCommitWebstudioData() === false ||
      $project.get()?.id !== initialProjectId ||
      $selectedPage.get()?.id !== initialPageId
    ) {
      return { status: "abort" };
    }
    const latestData = getWebstudioData();
    if (
      isValidTargetSelectorChain({
        selectorInstanceIds: initialSelectorInstanceIds,
        parentInstanceId: target.parentInstanceId,
        instances: latestData.instances,
        selectedPageRootInstanceId: $selectedPage.get()?.rootInstanceId,
      }) === false
    ) {
      onMissingTarget();
      return { status: "abort" };
    }
    const latestConflicts = detectComponentInsertRootKeyframeConflicts(
      latestData,
      {
        parentInstanceId: target.parentInstanceId,
        component,
        tag: target.tag,
      },
      builderRuntimeContext
    );
    if (latestConflicts.length === 0) {
      return { status: "proceed", resolution: undefined };
    }
    const latestKeyframesSnapshot = getRootKeyframesSnapshot(
      latestData,
      getConflictKeyframeNames(latestConflicts)
    );
    if (
      equal(conflicts, latestConflicts) &&
      equal(shownKeyframesSnapshot, latestKeyframesSnapshot)
    ) {
      return { status: "proceed", resolution: dialogResult };
    }
    targetData = latestData;
    conflicts = latestConflicts;
  }

  return { status: "proceed", resolution: undefined };
};

export const insertWebstudioComponentAt = async (
  component: string,
  insertable?: Insertable
): Promise<boolean> => {
  if (canCommitWebstudioData() === false) {
    return false;
  }
  const target = getComponentInsertTarget(component, insertable);
  if (target === undefined) {
    return false;
  }
  const initialProjectId = $project.get()?.id;
  const initialPageId = $selectedPage.get()?.id;
  let rootStyleConflictResolution:
    | FragmentRootStyleConflictResolution
    | undefined;
  try {
    const resolved = await resolveComponentInsertRootKeyframeConflicts({
      component,
      target,
      initialProjectId,
      initialPageId,
    });
    if (resolved.status === "abort") {
      return false;
    }
    rootStyleConflictResolution = resolved.resolution;
  } catch (error) {
    if (error instanceof BuilderRuntimeError) {
      builderApi.toast.error(error.message);
      return false;
    }
    throw error;
  }
  const currentParent = $instances.get().get(target.parentInstanceId);
  const insertIndex =
    target.insertIndex === undefined || currentParent === undefined
      ? target.insertIndex
      : Math.min(target.insertIndex, (currentParent.children ?? []).length);
  let result: ReturnType<
    typeof executeRuntimeMutation<"instances.insertComponent">
  >;
  try {
    result = executeRuntimeMutation({
      id: "instances.insertComponent",
      input: {
        parentInstanceId: target.parentInstanceId,
        component,
        tag: target.tag,
        insertIndex,
        ...(rootStyleConflictResolution === undefined
          ? {}
          : { rootStyleConflictResolution }),
      },
    });
  } catch (error) {
    if (error instanceof BuilderRuntimeError) {
      builderApi.toast.error(error.message);
      return false;
    }
    throw error;
  }
  const newInstanceId = result?.result.rootInstanceIds[0];
  if (result !== undefined && newInstanceId !== undefined) {
    const parentSelector =
      result.result.parentInstanceId === target.parentInstanceId
        ? target.parentSelector
        : [result.result.parentInstanceId, ...target.parentSelector];
    selectInstance([newInstanceId, ...parentSelector]);
  }
  if (result?.result.didMergeBreakpointsDueToLimit === true) {
    builderApi.toast.info(
      "Some breakpoints were merged because the project reached the breakpoint limit."
    );
  }
  return result !== undefined;
};

export const insertWebstudioFragmentAt = (
  fragment: WebstudioFragment,
  insertable?: Insertable,
  conflictResolution?: ConflictResolution,
  options?: {
    contentMode?: boolean;
    replaceInstanceSelector?: InstanceSelector;
    onBreakpointLimitMerge?: () => void;
    allowContentModelWarnings?: boolean;
    onContentModelWarnings?: (warnings: FragmentContentModelWarning[]) => void;
  }
): boolean => {
  const hasChildren = fragment.children.length > 0;
  const hasTokens = fragment.styleSources.length > 0;
  if (!hasChildren && !hasTokens) {
    return false;
  }
  // Tokens-only fragment: insert tokens/breakpoints/styles without instances
  if (!hasChildren && hasTokens) {
    const projectId = $project.get()?.id;
    if (projectId === undefined) {
      return false;
    }
    const result = executeRuntimeMutation({
      id: "instances.insertFragment",
      input: {
        fragment,
        conflictResolution: conflictResolution ?? "theirs",
        contentMode: options?.contentMode,
      },
    });
    if (result?.result.didMergeBreakpointsDueToLimit === true) {
      options?.onBreakpointLimitMerge?.();
    }
    return result !== undefined;
  }
  const target = getFragmentInsertTarget(fragment, insertable, options);
  if ($project.get() === undefined || target === undefined) {
    return false;
  }
  const insertOperation = {
    id: "instances.insertFragment",
    input: {
      parentInstanceId: target.parentInstanceId,
      fragment,
      conflictResolution: conflictResolution ?? "theirs",
      contentMode: options?.contentMode,
      insertIndex: target.insertIndex,
    },
    context: {
      allowLegacyContentModelWarnings: options?.allowContentModelWarnings,
    },
  } as const;
  const insertionResult =
    options?.replaceInstanceSelector === undefined
      ? executeRuntimeMutation(insertOperation)?.result
      : executeRuntimeMutationSequence([
          insertOperation,
          {
            id: "instances.deleteBySelector",
            input: { instanceSelector: options.replaceInstanceSelector },
          },
        ] as const)?.[0];
  const newInstanceId = insertionResult?.rootInstanceIds[0];
  if (insertionResult !== undefined && newInstanceId !== undefined) {
    const resultParentInstanceId =
      "parentInstanceId" in insertionResult
        ? insertionResult.parentInstanceId
        : undefined;
    const nextParentSelector =
      resultParentInstanceId === undefined ||
      resultParentInstanceId === target.parentInstanceId
        ? target.parentSelector
        : [resultParentInstanceId, ...target.parentSelector];
    selectInstance([newInstanceId, ...nextParentSelector]);
  }
  if (insertionResult?.didMergeBreakpointsDueToLimit === true) {
    options?.onBreakpointLimitMerge?.();
  }
  if (
    insertionResult !== undefined &&
    options?.allowContentModelWarnings === true
  ) {
    const warnings = getFragmentContentModelWarnings({
      fragment,
      metas: $registeredComponentMetas.get(),
    });
    if (warnings.length > 0) {
      options.onContentModelWarnings?.(warnings);
    }
  }
  return insertionResult !== undefined;
};

export const getComponentTemplateData = (
  componentOrTemplate: string
): WebstudioFragment => {
  return createComponentTemplateFragment({
    component: componentOrTemplate,
    templates: $registeredTemplates.get(),
    createId: builderRuntimeContext.createId,
  });
};

export const getImageAssetFragment = (assetId: string): WebstudioFragment => {
  const fragment = getComponentTemplateData("Image");
  const imageInstance = fragment.instances.find(
    (instance) => instance.component === "Image"
  );
  invariant(imageInstance, "Expected the Image template to contain an Image");
  const sourceIndex = fragment.props.findIndex(
    (prop) => prop.instanceId === imageInstance.id && prop.name === "src"
  );
  const source: Prop = {
    ...(sourceIndex === -1
      ? { id: builderRuntimeContext.createId() }
      : fragment.props[sourceIndex]),
    instanceId: imageInstance.id,
    name: "src",
    type: "asset",
    value: assetId,
  };
  const props = [...fragment.props];
  if (sourceIndex === -1) {
    props.push(source);
  } else {
    props[sourceIndex] = source;
  }
  return { ...fragment, props };
};

export const insertImageAssetAt = (assetId: string, insertable?: Insertable) =>
  insertWebstudioFragmentAt(getImageAssetFragment(assetId), insertable);

export type Insertable = InsertTarget;

export const findClosestInsertable = (
  fragment: WebstudioFragment,
  from?: Insertable,
  options?: { allowContentModelWarnings?: boolean }
): undefined | Insertable => {
  const rootInstanceId = getRootInstanceId();
  if (rootInstanceId === undefined) {
    return;
  }
  const target = resolveFragmentInsertTarget({
    fragment,
    instances: $instances.get(),
    props: $props.get(),
    metas: $registeredComponentMetas.get(),
    rootInstanceId,
    selectedInstanceSelector: $selectedInstanceSelector.get(),
    from,
    onRootTarget,
    onMissingTarget,
    onNoMatch: onNoInsertMatch(fragment),
    allowFragmentContentModelWarnings: options?.allowContentModelWarnings,
  });
  if (target === undefined) {
    return;
  }
  return {
    parentSelector: target.parentSelector,
    position: target.insertIndex ?? "end",
  };
};
