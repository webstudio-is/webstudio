// Fragment utilities own extracting, copying, and conflict-checking portable
// Webstudio fragments. Put serialization-style instance subtree cloning and
// fragment asset/style/data remapping here, not live tree placement decisions.
import { migrateCodeTextContentMutable } from "@webstudio-is/project-migrations";
import {
  type DefaultTreeAdapterMap,
  defaultTreeAdapter,
  parseFragment,
} from "parse5";
import {
  applyTextReplacements,
  parseCssValue,
  renameAnimationNamesInCssStylesheet,
  renameAnimationNamesInStyleValue,
} from "@webstudio-is/css-data";
import {
  createKeyframesId,
  getKeyframesCssName,
  getKeyframesId,
  isGlobalKeyframesValue,
  isKeyframesProperty,
  isLocalKeyframesValue,
  isStatelessKeyframesState,
  toKeyframesProperty,
  toValue,
} from "@webstudio-is/css-engine";
import { produce } from "immer";
import {
  createId,
  type Asset,
  type Breakpoints,
  type DataSource,
  type DataSources,
  type Instance,
  type Instances,
  type Prop,
  type Resource,
  type StyleDecl,
  type WsComponentMeta,
  type WebstudioData,
  type WebstudioFragment,
  ROOT_INSTANCE_ID,
  findPageByIdOrPath,
  findTreeInstanceIds,
  findTreeInstanceIdsExcludingSlotDescendants,
  getStyleDeclKey,
  getAssetUrl,
  getHomePage,
  isFormSubmission,
  portalComponent,
  webstudioFragment,
} from "@webstudio-is/sdk";

import {
  findAvailableVariables,
  mapResourceExpressionsMutable,
  replaceDataSourcesInExpression,
  restoreExpressionVariables,
  unsetExpressionVariables,
} from "./data";
import { cloneInstanceWithNewIds } from "./instances";
import { clonePropForInstance, listPropExpressions } from "./props";
import {
  addExpressionValidationIssues,
  getExpressionErrorMessages,
} from "./expression-validation";
import { buildMergedBreakpointIds, maxBreakpoints } from "./breakpoints";
import {
  applyKeyframeRename,
  collectStyleSourcesFromInstances,
  detectRootStyleConflicts,
  detectTokenConflicts,
  insertLocalStyleSourcesWithNewIds,
  insertPortalLocalStyleSources,
  insertTokenStyleSources,
  isGlobalKeyframesDecl,
  type ConflictResolution,
  type RootStyleConflictResolution,
} from "./style-copy";
import { unwrap } from "./unwrap";
import {
  collectFontFamiliesFromStyleDecls,
  collectFontFamiliesFromStyleValue,
  getUniqueNameWithSuffix,
  mapCssValueUrls,
  traverseStyleValue,
} from "./style-utils";
import { countDataSourceAssetReferences } from "./assets";
import { throwBuilderRuntimeError } from "./errors";
import {
  ambiguousFormClipboardMessage,
  hasAmbiguousFormInstance,
} from "./fragment-identity";

export const assertNoAmbiguousFormInstance = (
  fragment: Pick<WebstudioFragment, "instances">
) => {
  if (hasAmbiguousFormInstance(fragment)) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      ambiguousFormClipboardMessage
    );
  }
};

const createNanoId = () => createId("nano");

export const remapFragmentAssets = (
  fragment: WebstudioFragment,
  importedAssets: ReadonlyMap<Asset["id"], Asset>
) => {
  const replacementIds = new Map<Asset["id"], Asset["id"]>();
  const replacementUrls = new Map<string, string>();
  const replacementFontFamilies = new Map<string, string>();
  for (const sourceAsset of fragment.assets) {
    const importedAsset = importedAssets.get(sourceAsset.id);
    if (importedAsset === undefined) {
      throw new Error("Imported asset is missing");
    }
    if (
      sourceAsset.id === importedAsset.id &&
      (sourceAsset.type !== "font" ||
        importedAsset.type !== "font" ||
        sourceAsset.meta.family === importedAsset.meta.family)
    ) {
      continue;
    }
    if (sourceAsset.id !== importedAsset.id) {
      if (sourceAsset.type === "image") {
        const importedUrl = getAssetUrl(
          importedAsset,
          "https://webstudio.invalid"
        );
        replacementUrls.set(
          new URL(sourceAsset.id, "https://webstudio.invalid").href,
          importedUrl.pathname + importedUrl.search
        );
      }
      for (const [sourceId, currentId] of replacementIds) {
        if (currentId === sourceAsset.id) {
          replacementIds.set(sourceId, importedAsset.id);
        }
      }
      if (replacementIds.has(sourceAsset.id) === false) {
        replacementIds.set(sourceAsset.id, importedAsset.id);
      }
    }
    if (sourceAsset.type === "font" && importedAsset.type === "font") {
      const from = sourceAsset.meta.family;
      const to = importedAsset.meta.family;
      if (from === to) {
        continue;
      }
      for (const [original, current] of replacementFontFamilies) {
        if (current === from) {
          replacementFontFamilies.set(original, to);
        }
      }
      if (replacementFontFamilies.has(from) === false) {
        replacementFontFamilies.set(from, to);
      }
    }
  }
  const fontVariableStyleKeys = new Set<string>();
  if (replacementFontFamilies.size > 0) {
    collectFontFamiliesFromStyleDecls(fragment.styles, undefined, (style) => {
      fontVariableStyleKeys.add(getStyleDeclKey(style));
    });
  }
  return produce(fragment, (draft) => {
    for (const prop of draft.props) {
      if (prop.type === "asset") {
        prop.value = replacementIds.get(prop.value) ?? prop.value;
      }
    }
    for (const style of draft.styles) {
      const isFontValue =
        replacementFontFamilies.size > 0 &&
        (style.property === "fontFamily" ||
          fontVariableStyleKeys.has(getStyleDeclKey(style)));
      traverseStyleValue(style.value, (item) => {
        if (item.type === "image" && item.value.type === "asset") {
          item.value.value =
            replacementIds.get(item.value.value) ?? item.value.value;
        }
        if (replacementUrls.size > 0 && item.type === "unparsed") {
          item.value = mapCssValueUrls(item.value, (url) => {
            try {
              return replacementUrls.get(
                new URL(url, "https://webstudio.invalid").href
              );
            } catch {
              return;
            }
          });
        }
        if (item.type === "fontFamily") {
          const mapped = item.value.map(
            (family) => replacementFontFamilies.get(family) ?? family
          );
          if (mapped.some((family, index) => family !== item.value[index])) {
            item.value = mapped;
          }
        }
        if (isFontValue && item.type === "unparsed") {
          const parsed = parseCssValue("font-family", item.value);
          let changed = false;
          traverseStyleValue(parsed, (part) => {
            if (part.type === "fontFamily") {
              part.value = part.value.map((family) => {
                const replacement = replacementFontFamilies.get(family);
                changed ||= replacement !== undefined && replacement !== family;
                return replacement ?? family;
              });
            }
          });
          if (changed) {
            item.value = toValue(parsed);
          }
        }
      });
    }
    draft.assets = [];
  });
};

export const importFragmentAssets = async (
  fragments: WebstudioFragment[],
  importAssets: (assets: Asset[]) => Promise<Map<Asset["id"], Asset>>
) => {
  const assets = new Map(
    fragments.flatMap((fragment) =>
      fragment.assets.map((asset) => [asset.id, asset] as const)
    )
  );
  const importedAssets =
    assets.size === 0
      ? new Map<Asset["id"], Asset>()
      : await importAssets([...assets.values()]);
  if (importedAssets.size !== assets.size) {
    throw new Error("Imported asset is missing");
  }
  const assetIds = new Map(
    [...importedAssets].map(([sourceId, asset]) => [sourceId, asset.id])
  );
  return {
    fragments: new Map(
      fragments.map((fragment) => [
        fragment,
        fragment.assets.length === 0
          ? fragment
          : remapFragmentAssets(fragment, importedAssets),
      ])
    ),
    assetIds,
    assets: importedAssets,
  };
};

export type ContentModeCopyableProp = (input: {
  prop: Prop;
  fragment: WebstudioFragment;
  fragmentInstances: Instances;
  styleSources: WebstudioData["styleSources"];
  metas: Map<string, WsComponentMeta>;
}) => boolean;

export type FragmentInsertTarget = {
  parentSelector: Instance["id"][];
  position: number | "end" | "after";
};

export const listFragmentExpressions = (fragment: WebstudioFragment) => [
  ...fragment.instances.flatMap((instance, instanceIndex) =>
    instance.children.flatMap((child, childIndex) =>
      child.type === "expression"
        ? [
            {
              expression: child.value,
              allowAssignment: false,
              variables: [] as string[],
              path: [
                "instances",
                String(instanceIndex),
                "children",
                String(childIndex),
                "value",
              ],
            },
          ]
        : []
    )
  ),
  ...fragment.props.flatMap((prop, propIndex) =>
    listPropExpressions(prop).map((entry) => ({
      ...entry,
      path: ["props", String(propIndex), "value", ...entry.path],
    }))
  ),
];

export const webstudioFragmentMutationInput = webstudioFragment.superRefine(
  (fragment, context) => {
    if (hasAmbiguousFormInstance(fragment)) {
      context.addIssue({
        code: "custom",
        message: ambiguousFormClipboardMessage,
        path: ["instances"],
      });
    }
    for (const entry of listFragmentExpressions(fragment)) {
      const errors = getExpressionErrorMessages({
        expression: entry.expression,
        allowAssignment: entry.allowAssignment,
        availableVariables: new Set(entry.variables),
      });
      addExpressionValidationIssues(context, errors, entry.path);
    }
  }
);

const mergeById = <Item extends { id: string }>(items: Item[]) =>
  Array.from(new Map(items.map((item) => [item.id, item])).values());

const mergeUniqueByJson = <Item>(items: Item[]) =>
  Array.from(
    new Map(items.map((item) => [JSON.stringify(item), item])).values()
  );

export const createWebstudioDataFromFragment = (
  fragment: WebstudioFragment
): Omit<WebstudioData, "pages"> => ({
  instances: new Map(fragment.instances.map((item) => [item.id, item])),
  props: new Map(fragment.props.map((item) => [item.id, item])),
  assets: new Map(fragment.assets.map((item) => [item.id, item])),
  dataSources: new Map(fragment.dataSources.map((item) => [item.id, item])),
  resources: new Map(fragment.resources.map((item) => [item.id, item])),
  breakpoints: new Map(fragment.breakpoints.map((item) => [item.id, item])),
  styleSourceSelections: new Map(
    fragment.styleSourceSelections.map((item) => [item.instanceId, item])
  ),
  styleSources: new Map(fragment.styleSources.map((item) => [item.id, item])),
  styles: new Map(fragment.styles.map((item) => [getStyleDeclKey(item), item])),
});

export const mergeWebstudioFragments = (
  rootInstanceIds: Instance["id"][],
  fragments: WebstudioFragment[]
): WebstudioFragment => ({
  children: rootInstanceIds.map((instanceId) => ({
    type: "id" as const,
    value: instanceId,
  })),
  instances: mergeById(fragments.flatMap((fragment) => fragment.instances)),
  styleSourceSelections: mergeUniqueByJson(
    fragments.flatMap((fragment) => fragment.styleSourceSelections)
  ),
  styleSources: mergeById(
    fragments.flatMap((fragment) => fragment.styleSources)
  ),
  breakpoints: mergeById(fragments.flatMap((fragment) => fragment.breakpoints)),
  styles: mergeUniqueByJson(fragments.flatMap((fragment) => fragment.styles)),
  dataSources: mergeById(fragments.flatMap((fragment) => fragment.dataSources)),
  resources: mergeById(fragments.flatMap((fragment) => fragment.resources)),
  props: mergeById(fragments.flatMap((fragment) => fragment.props)),
  assets: mergeById(fragments.flatMap((fragment) => fragment.assets)),
});

export const getPasteRootInstanceIds = ({
  rootInstanceIds,
  fragment,
}: {
  rootInstanceIds: Instance["id"][];
  fragment: WebstudioFragment;
}) => {
  const instanceIds = new Set(
    fragment.instances.map((instance) => instance.id)
  );
  const fragmentRootIds = new Set<Instance["id"]>();
  for (const child of fragment.children) {
    if (child.type === "id") {
      fragmentRootIds.add(child.value);
    }
  }
  const seen = new Set<Instance["id"]>();
  return rootInstanceIds.filter((instanceId) => {
    if (
      instanceIds.has(instanceId) === false ||
      fragmentRootIds.has(instanceId) === false ||
      seen.has(instanceId)
    ) {
      return false;
    }
    seen.add(instanceId);
    return true;
  });
};

export const getCommonAncestorSelector = (
  instanceSelectors: Instance["id"][][]
): undefined | Instance["id"][] => {
  const [firstSelector] = instanceSelectors;
  if (firstSelector === undefined) {
    return;
  }
  const ancestorSelector: Instance["id"][] = [];
  for (let index = 1; index <= firstSelector.length; index += 1) {
    const ancestorId = firstSelector[firstSelector.length - index];
    if (
      instanceSelectors.every(
        (selector) => selector[selector.length - index] === ancestorId
      )
    ) {
      ancestorSelector.unshift(ancestorId);
      continue;
    }
    break;
  }
  return ancestorSelector.length > 0 ? ancestorSelector : undefined;
};

export const getPortalFragmentSelector = (
  instances: Instances,
  instanceSelector: Instance["id"][]
) => {
  const instance = instances.get(instanceSelector[0]);
  if (
    instance?.component !== portalComponent ||
    instance.children.length === 0 ||
    instance.children[0].type !== "id"
  ) {
    return;
  }
  return [instance.children[0].value, ...instanceSelector];
};

export const findSafeFragmentPasteTarget = ({
  fragment,
  instances,
  insertTarget,
}: {
  fragment: WebstudioFragment;
  instances: Instances;
  insertTarget: FragmentInsertTarget;
}): undefined | FragmentInsertTarget => {
  if (fragment.instances.length === 0) {
    return;
  }

  const fragmentInstances: Instances = new Map(
    fragment.instances.map((instance) => [instance.id, instance])
  );
  const copiedRootInstanceIds = new Set<Instance["id"]>();
  for (const child of fragment.children) {
    if (child.type !== "id") {
      continue;
    }
    for (const instanceId of findTreeInstanceIdsExcludingSlotDescendants(
      fragmentInstances,
      child.value
    )) {
      copiedRootInstanceIds.add(instanceId);
    }
  }

  const preservedChildIds = new Set<Instance["id"]>();
  for (const instance of fragment.instances) {
    for (const child of instance.children) {
      if (
        child.type === "id" &&
        copiedRootInstanceIds.has(child.value) === false
      ) {
        preservedChildIds.add(child.value);
      }
    }
  }

  const dropTargetSelector =
    getPortalFragmentSelector(instances, insertTarget.parentSelector) ??
    insertTarget.parentSelector;
  for (const instanceId of dropTargetSelector) {
    if (preservedChildIds.has(instanceId)) {
      return;
    }
  }

  return insertTarget;
};

const setDifference = <Item>(current: Set<Item>, other: Set<Item>) => {
  const result = new Set<Item>(current);
  for (const item of other) {
    result.delete(item);
  }
  return result;
};

const setUnion = <Item>(current: Set<Item>, other: Set<Item>) => {
  const result = new Set<Item>(current);
  for (const item of other) {
    result.add(item);
  }
  return result;
};

export const extractWebstudioFragment = (
  data: Omit<WebstudioData, "pages">,
  rootInstanceId: string,
  options: { unsetVariables?: Set<DataSource["id"]> } = {}
): WebstudioFragment => {
  const {
    assets,
    instances,
    dataSources,
    resources,
    props,
    styleSourceSelections,
    styleSources,
    breakpoints,
    styles,
  } = data;

  // collect the instance by id and all its descendants including portal instances
  const fragmentInstanceIds = findTreeInstanceIds(instances, rootInstanceId);
  let fragmentInstances: Instance[] = [];

  // Collect style sources and selections from instances
  const {
    styleSourceSelectionsArray: fragmentStyleSourceSelections,
    styleSourcesMap: fragmentStyleSources,
    stylesArray: fragmentStyles,
  } = collectStyleSourcesFromInstances({
    instanceIds: fragmentInstanceIds,
    styleSourceSelections,
    styleSources,
    styles,
  });

  for (const instanceId of fragmentInstanceIds) {
    const instance = instances.get(instanceId);
    if (instance) {
      fragmentInstances.push(instance);
    }
  }

  const fragmentAssetIds = new Set<Asset["id"]>();
  const fragmentFontFamilies = new Set<string>();

  // collect breakpoints and assets from styles
  const fragmentBreakpoints: Breakpoints = new Map();
  for (const styleDecl of fragmentStyles) {
    // collect breakpoints
    if (fragmentBreakpoints.has(styleDecl.breakpointId) === false) {
      const breakpoint = breakpoints.get(styleDecl.breakpointId);
      if (breakpoint) {
        fragmentBreakpoints.set(styleDecl.breakpointId, breakpoint);
      }
    }

    // collect assets
    traverseStyleValue(styleDecl.value, (value) => {
      if (value.type === "image") {
        if (value.value.type === "asset") {
          fragmentAssetIds.add(value.value.value);
        }
      }
    });
    for (const fontFamily of collectFontFamiliesFromStyleValue(
      styleDecl.value
    )) {
      fragmentFontFamilies.add(fontFamily);
    }
  }

  // collect variables scoped to fragment instances
  // and variables outside of scope to unset
  const fragmentDataSources: DataSources = new Map();
  const fragmentResourceIds = new Set<Resource["id"]>();
  const unsetNameById = new Map<DataSource["id"], DataSource["name"]>();
  const unsetVariables = options.unsetVariables ?? new Set();
  for (const dataSource of dataSources.values()) {
    if (
      fragmentInstanceIds.has(dataSource.scopeInstanceId ?? "") &&
      unsetVariables.has(dataSource.id) === false
    ) {
      fragmentDataSources.set(dataSource.id, dataSource);
      if (dataSource.type === "resource") {
        fragmentResourceIds.add(dataSource.resourceId);
      }
      for (const assetId of assets.keys()) {
        if (countDataSourceAssetReferences(dataSource, assetId) > 0) {
          fragmentAssetIds.add(assetId);
        }
      }
    } else {
      unsetNameById.set(dataSource.id, dataSource.name);
    }
  }

  // unset variables outside of scope
  fragmentInstances = fragmentInstances.map((instance) => {
    instance = structuredClone(unwrap(instance));
    for (const child of instance.children) {
      if (child.type === "expression") {
        const expression = child.value;
        child.value = unsetExpressionVariables({ expression, unsetNameById });
      }
    }
    return instance;
  });

  // collect props bound to these instances
  // and unset variables outside of scope
  const fragmentProps: Prop[] = [];
  for (const prop of props.values()) {
    if (fragmentInstanceIds.has(prop.instanceId) === false) {
      continue;
    }

    if (prop.type === "expression") {
      const newProp = structuredClone(unwrap(prop));
      const expression = prop.value;
      newProp.value = unsetExpressionVariables({ expression, unsetNameById });
      fragmentProps.push(newProp);
      continue;
    }

    if (prop.type === "action") {
      const newProp = structuredClone(unwrap(prop));
      for (const value of newProp.value) {
        const expression = value.code;
        value.code = unsetExpressionVariables({ expression, unsetNameById });
      }
      fragmentProps.push(newProp);
      continue;
    }

    fragmentProps.push(prop);

    // collect assets
    if (prop.type === "asset") {
      fragmentAssetIds.add(prop.value);
    }

    // collect resources from props
    if (prop.type === "resource") {
      fragmentResourceIds.add(prop.value);
    }
  }

  // collect resources bound to all fragment data sources
  // and unset variables which are defined outside of scope
  // and used in resource
  const fragmentResources: Resource[] = [];
  for (const resourceId of fragmentResourceIds) {
    const resource = resources.get(resourceId);
    if (resource === undefined) {
      continue;
    }
    const newResource = structuredClone(unwrap(resource));
    mapResourceExpressionsMutable(newResource, (expression) =>
      unsetExpressionVariables({ expression, unsetNameById })
    );
    fragmentResources.push(newResource);
  }

  const fragmentAssets: Asset[] = [];
  for (const asset of assets.values()) {
    if (
      fragmentAssetIds.has(asset.id) ||
      (asset.type === "font" && fragmentFontFamilies.has(asset.meta.family))
    ) {
      fragmentAssets.push(asset);
    }
  }

  return {
    children: [{ type: "id", value: rootInstanceId }],
    instances: fragmentInstances,
    styleSourceSelections: fragmentStyleSourceSelections,
    styleSources: Array.from(fragmentStyleSources.values()),
    breakpoints: Array.from(fragmentBreakpoints.values()),
    styles: fragmentStyles,
    dataSources: Array.from(fragmentDataSources.values()),
    resources: fragmentResources,
    props: fragmentProps,
    assets: fragmentAssets,
  };
};

const getFragmentInstancesData = (fragment: WebstudioFragment) => {
  const fragmentInstances: Instances = new Map();
  const portalContentRootIds = new Set<Instance["id"]>();
  for (const instance of fragment.instances) {
    fragmentInstances.set(instance.id, instance);
    if (instance.component === portalComponent) {
      for (const child of instance.children) {
        if (child.type === "id") {
          portalContentRootIds.add(child.value);
        }
      }
    }
  }
  return { fragmentInstances, portalContentRootIds };
};

const insertFragmentAssetsMutable = ({
  fragment,
  projectId,
  assets,
}: {
  fragment: WebstudioFragment;
  projectId: string;
  assets: WebstudioData["assets"];
}) => {
  for (const asset of fragment.assets) {
    // asset can be already present if pasting to the same project
    if (assets.has(asset.id) === false) {
      // we use the same asset.id so the references are preserved
      // Fragments do not contain asset-folder hierarchy. New assets therefore
      // land at the target project root instead of retaining a dangling source id.
      assets.set(asset.id, { ...asset, projectId, folderId: undefined });
    }
  }
};

const insertFragmentBreakpointsMutable = ({
  fragment,
  breakpoints,
  createId,
  onBreakpointLimitMerge,
}: {
  fragment: Pick<WebstudioFragment, "breakpoints">;
  breakpoints: Breakpoints;
  createId: () => string;
  onBreakpointLimitMerge?: () => void;
}) => {
  let didMergeBreakpointsDueToLimit = false;
  const mergedBreakpointIds = buildMergedBreakpointIds(
    fragment.breakpoints,
    breakpoints,
    {
      maxBreakpointCount: maxBreakpoints,
      onBreakpointMergedDueToLimit: () => {
        didMergeBreakpointsDueToLimit = true;
      },
    }
  );
  if (didMergeBreakpointsDueToLimit) {
    onBreakpointLimitMerge?.();
  }
  for (const newBreakpoint of fragment.breakpoints) {
    if (mergedBreakpointIds.has(newBreakpoint.id) === false) {
      let newBreakpointId = newBreakpoint.id;
      while (breakpoints.has(newBreakpointId)) {
        newBreakpointId = createId();
      }
      breakpoints.set(newBreakpointId, {
        ...newBreakpoint,
        id: newBreakpointId,
      });
      if (newBreakpointId !== newBreakpoint.id) {
        mergedBreakpointIds.set(newBreakpoint.id, newBreakpointId);
      }
    }
  }
  return { mergedBreakpointIds, didMergeBreakpointsDueToLimit };
};

const buildFragmentInsertionBreakpointIds = ({
  fragmentBreakpoints,
  targetBreakpoints,
}: {
  fragmentBreakpoints: WebstudioFragment["breakpoints"];
  targetBreakpoints: Breakpoints;
}) => {
  let generatedIdIndex = 0;
  return insertFragmentBreakpointsMutable({
    fragment: { breakpoints: fragmentBreakpoints },
    breakpoints: new Map(targetBreakpoints),
    createId: () => `conflict-detection-breakpoint-${generatedIdIndex++}`,
  }).mergedBreakpointIds;
};

export const fragmentTesting = {
  getFragmentInstancesData,
  insertFragmentAssetsMutable,
  insertFragmentBreakpointsMutable,
};

export const insertWebstudioFragmentCopy = ({
  data,
  fragment,
  availableVariables,
  projectId,
  conflictResolution = "theirs",
  onBreakpointLimitMerge,
  metas,
  contentModeCopyableProp,
  createId = createNanoId,
  // In content mode, insertion keeps content-editable instance data, creates
  // local styles for inserted instances, and avoids data/resource records.
  contentMode = false,
}: {
  data: Omit<WebstudioData, "pages">;
  fragment: WebstudioFragment;
  availableVariables: DataSource[];
  projectId: string;
  conflictResolution?: ConflictResolution;
  onBreakpointLimitMerge?: () => void;
  metas?: Map<string, WsComponentMeta>;
  contentModeCopyableProp?: ContentModeCopyableProp;
  createId?: () => string;
  contentMode?: boolean;
}) => {
  assertNoAmbiguousFormInstance(fragment);
  const newInstanceIds = new Map<Instance["id"], Instance["id"]>();
  const newDataSourceIds = new Map<DataSource["id"], DataSource["id"]>();
  const newDataIds = {
    newInstanceIds,
    newDataSourceIds,
  };

  const { fragmentInstances, portalContentRootIds } =
    getFragmentInstancesData(fragment);

  const {
    assets,
    instances,
    resources,
    dataSources,
    props,
    breakpoints,
    styleSources,
    styles,
    styleSourceSelections,
  } = data;

  const referencedTokenIds = new Map<string, string>();
  for (const id of fragment.referenceTokenIds ?? []) {
    const source = fragment.styleSources.find(
      (candidate) => candidate.id === id
    );
    if (
      source?.type !== "token" ||
      fragment.styles.some((style) => style.styleSourceId === id)
    ) {
      return throwBuilderRuntimeError("BAD_REQUEST", "Invalid token reference");
    }
    const existing = Array.from(styleSources.values()).find(
      (candidate) =>
        candidate.type === "token" && candidate.name === source.name
    );
    if (existing === undefined) {
      return throwBuilderRuntimeError(
        "NOT_FOUND",
        `Design token "${source.name}" was not found`
      );
    }
    referencedTokenIds.set(id, existing.id);
  }

  /**
   * insert reusables without changing their ids to not bloat data
   * and catch up with user changes
   * - assets
   * - breakpoints
   * - token styles
   * - portals
   *
   * breakpoints behave slightly differently and merged with existing ones
   * and those ids are used instead
   */

  const { mergedBreakpointIds, didMergeBreakpointsDueToLimit } =
    contentMode === false
      ? insertFragmentBreakpointsMutable({
          fragment,
          breakpoints,
          createId,
          onBreakpointLimitMerge,
        })
      : {
          mergedBreakpointIds: new Map<
            StyleDecl["breakpointId"],
            StyleDecl["breakpointId"]
          >(),
          didMergeBreakpointsDueToLimit: false,
        };

  insertFragmentAssetsMutable({ fragment, projectId, assets });

  let styleSourceIdMap = new Map<
    StyleDecl["styleSourceId"],
    StyleDecl["styleSourceId"]
  >();

  if (contentMode === false) {
    // insert tokens with their styles

    styleSourceIdMap = insertTokenStyleSources({
      fragmentStyleSources: fragment.styleSources,
      fragmentStyles: fragment.styles,
      referencedTokenIds,
      styleSources,
      styles,
      breakpoints,
      mergedBreakpointIds,
      conflictResolution,
      createId,
    });
  }

  let portalContentIds = new Set<Instance["id"]>();

  // insert portal contents
  // - instances
  // - data sources
  // - props
  // - local styles
  for (const rootInstanceId of portalContentRootIds) {
    const instanceIds = findTreeInstanceIdsExcludingSlotDescendants(
      fragmentInstances,
      rootInstanceId
    );
    portalContentIds = setUnion(portalContentIds, instanceIds);

    // prevent reinserting portals which could be already changed by user
    if (instances.has(rootInstanceId)) {
      continue;
    }

    if (contentMode === false) {
      const usedResourceIds = new Set<Resource["id"]>();
      for (const dataSource of fragment.dataSources) {
        // insert only data sources within portal content
        if (instanceIds.has(dataSource.scopeInstanceId ?? "")) {
          dataSources.set(dataSource.id, dataSource);
          if (dataSource.type === "resource") {
            usedResourceIds.add(dataSource.resourceId);
          }
        }
      }

      for (const prop of fragment.props) {
        if (instanceIds.has(prop.instanceId)) {
          props.set(prop.id, prop);
          if (prop.type === "resource") {
            usedResourceIds.add(prop.value);
          }
        }
      }

      for (const resource of fragment.resources) {
        if (usedResourceIds.has(resource.id)) {
          resources.set(resource.id, resource);
        }
      }
    }

    for (const instance of fragment.instances) {
      if (instanceIds.has(instance.id)) {
        instances.set(instance.id, instance);
      }
    }

    if (contentMode === false) {
      // insert local style sources with their styles

      insertPortalLocalStyleSources({
        fragmentStyleSources: fragment.styleSources,
        fragmentStyleSourceSelections: fragment.styleSourceSelections,
        fragmentStyles: fragment.styles,
        instanceIds,
        styleSources,
        styleSourceSelections,
        styles,
        styleSourceIdMap,
        mergedBreakpointIds,
      });
    }
  }

  /**
   * inserting unique content is structurally similar to inserting portal content
   * but all ids are regenerated to support duplicating existing content
   * - instances
   * - data sources
   * - props
   * - local styles
   */

  // generate new ids only instances outside of portals
  const fragmentInstanceIds = setDifference(
    new Set(fragmentInstances.keys()),
    portalContentIds
  );
  for (const instanceId of fragmentInstanceIds) {
    newInstanceIds.set(instanceId, createId());
  }
  fragmentInstanceIds.add(ROOT_INSTANCE_ID);
  newInstanceIds.set(ROOT_INSTANCE_ID, ROOT_INSTANCE_ID);

  const maskedIdByName = new Map<DataSource["name"], DataSource["id"]>();
  for (const dataSource of availableVariables) {
    maskedIdByName.set(dataSource.name, dataSource.id);
  }
  const newResourceIds = new Map<Resource["id"], Resource["id"]>();
  const getNewResourceId = (resourceId: Resource["id"]) => {
    let newResourceId = newResourceIds.get(resourceId);
    if (newResourceId === undefined) {
      newResourceId = createId();
      newResourceIds.set(resourceId, newResourceId);
    }
    return newResourceId;
  };
  if (contentMode === false) {
    for (let dataSource of fragment.dataSources) {
      const scopeInstanceId = dataSource.scopeInstanceId ?? "";
      if (scopeInstanceId === ROOT_INSTANCE_ID) {
        // add global variable only if not exist already
        if (
          dataSources.has(dataSource.id) === false &&
          maskedIdByName.has(dataSource.name) === false
        ) {
          dataSources.set(dataSource.id, dataSource);
        }
        continue;
      }
      // insert only data sources within portal content
      if (fragmentInstanceIds.has(scopeInstanceId)) {
        const newDataSourceId = createId();
        newDataSourceIds.set(dataSource.id, newDataSourceId);
        dataSource = structuredClone(unwrap(dataSource));
        dataSource.id = newDataSourceId;
        dataSource.scopeInstanceId =
          newInstanceIds.get(scopeInstanceId) ?? scopeInstanceId;
        if (dataSource.type === "resource") {
          dataSource.resourceId = getNewResourceId(dataSource.resourceId);
        }
        dataSources.set(dataSource.id, dataSource);
      }
    }
  }

  for (let prop of fragment.props) {
    if (fragmentInstanceIds.has(prop.instanceId) === false) {
      continue;
    }
    if (
      contentMode &&
      contentModeCopyableProp !== undefined &&
      contentModeCopyableProp({
        prop,
        fragment,
        fragmentInstances,
        styleSources,
        metas: metas ?? new Map(),
      }) === false
    ) {
      continue;
    }
    const isResourceFormAction =
      prop.name === "action" &&
      fragmentInstances.get(prop.instanceId)?.component === "ResourceForm";
    prop = clonePropForInstance({
      prop: structuredClone(unwrap(prop)),
      propId: createId(),
      instanceId: newInstanceIds.get(prop.instanceId) ?? prop.instanceId,
    });
    if (prop.type === "expression") {
      prop.value = restoreExpressionVariables({
        expression: prop.value,
        maskedIdByName,
      });
      prop.value = replaceDataSourcesInExpression(prop.value, newDataSourceIds);
    }
    if (prop.type === "action") {
      for (const value of prop.value) {
        value.code = restoreExpressionVariables({
          expression: value.code,
          maskedIdByName,
        });
        value.code = replaceDataSourcesInExpression(
          value.code,
          newDataSourceIds
        );
      }
    }
    if (prop.type === "parameter") {
      prop.value = newDataSourceIds.get(prop.value) ?? prop.value;
    }
    if (
      prop.type === "json" &&
      isResourceFormAction &&
      isFormSubmission(prop.value)
    ) {
      prop.value = prop.value.map((action) => ({
        ...action,
        dataSourceId:
          newDataSourceIds.get(action.dataSourceId) ?? action.dataSourceId,
      }));
    }
    if (prop.type === "resource") {
      prop.value = getNewResourceId(prop.value);
    }
    props.set(prop.id, prop);
  }

  if (contentMode === false) {
    for (let resource of fragment.resources) {
      if (newResourceIds.has(resource.id) === false) {
        continue;
      }
      resource = structuredClone(unwrap(resource));
      resource.id = newResourceIds.get(resource.id) ?? resource.id;
      mapResourceExpressionsMutable(resource, (expression) =>
        replaceDataSourcesInExpression(
          restoreExpressionVariables({ expression, maskedIdByName }),
          newDataSourceIds
        )
      );
      resources.set(resource.id, resource);
    }
  }

  for (let instance of fragment.instances) {
    if (fragmentInstanceIds.has(instance.id)) {
      instance = cloneInstanceWithNewIds({
        instance: unwrap(instance),
        newInstanceIds,
      });
      for (const child of instance.children) {
        if (child.type === "expression") {
          child.value = restoreExpressionVariables({
            expression: child.value,
            maskedIdByName,
          });
          child.value = replaceDataSourcesInExpression(
            child.value,
            newDataSourceIds
          );
        }
      }
      instances.set(instance.id, instance);
    }
  }

  const localStyleSourceInput = {
    fragmentStyleSources: fragment.styleSources,
    fragmentStyleSourceSelections: fragment.styleSourceSelections,
    fragmentStyles: fragment.styles,
    fragmentInstanceIds,
    newInstanceIds,
    styleSources,
    styleSourceSelections,
    styles,
  };
  if (contentMode) {
    insertLocalStyleSourcesWithNewIds({
      ...localStyleSourceInput,
      contentMode: true,
      styleSourceIdMap: referencedTokenIds,
      breakpoints,
      createId,
    });
  } else {
    insertLocalStyleSourcesWithNewIds({
      ...localStyleSourceInput,
      contentMode: false,
      styleSourceIdMap,
      mergedBreakpointIds,
      breakpoints,
      createId,
    });
  }

  migrateCodeTextContentMutable({ instances, props });
  return { ...newDataIds, didMergeBreakpointsDueToLimit };
};

export const copyWebstudioFragmentMutable = ({
  data,
  fragment,
  targetInstanceId,
  projectId,
  conflictResolution,
  onBreakpointLimitMerge,
  createId,
}: {
  data: Omit<WebstudioData, "pages">;
  fragment: WebstudioFragment;
  targetInstanceId: Instance["id"];
  projectId: string;
  conflictResolution?: ConflictResolution;
  onBreakpointLimitMerge?: () => void;
  createId?: () => string;
}) =>
  insertWebstudioFragmentCopy({
    data,
    fragment,
    availableVariables: findAvailableVariables({
      ...data,
      startingInstanceId: targetInstanceId,
    }),
    projectId,
    conflictResolution,
    onBreakpointLimitMerge,
    createId,
  });

export const mapFragmentChildrenToCopiedChildren = ({
  children,
  newInstanceIds,
}: {
  children: Instance["children"];
  newInstanceIds: Map<Instance["id"], Instance["id"]>;
}): Instance["children"] =>
  children.reduce<Instance["children"]>((mappedChildren, child) => {
    if (child.type !== "id") {
      mappedChildren.push(child);
      return mappedChildren;
    }
    mappedChildren.push({
      type: "id",
      value: newInstanceIds.get(child.value) ?? child.value,
    });
    return mappedChildren;
  }, []);
export const detectFragmentTokenConflicts = ({
  fragment,
  targetData,
}: {
  fragment: WebstudioFragment;
  targetData: WebstudioData;
}) => {
  const mergedBreakpointIds = buildMergedBreakpointIds(
    fragment.breakpoints,
    targetData.breakpoints,
    { maxBreakpointCount: maxBreakpoints }
  );

  return detectTokenConflicts({
    fragmentStyleSources: fragment.styleSources,
    fragmentStyles: fragment.styles,
    referenceTokenIds: new Set(fragment.referenceTokenIds),
    existingStyleSources: targetData.styleSources,
    existingStyles: targetData.styles,
    breakpoints: targetData.breakpoints,
    mergedBreakpointIds,
  });
};

export const detectFragmentRootStyleConflicts = ({
  fragment,
  targetData,
}: {
  fragment: WebstudioFragment;
  targetData: WebstudioData;
}) => {
  const mergedBreakpointIds = buildFragmentInsertionBreakpointIds({
    fragmentBreakpoints: fragment.breakpoints,
    targetBreakpoints: targetData.breakpoints,
  });

  return detectRootStyleConflicts({
    fragmentStyleSources: fragment.styleSources,
    fragmentStyleSourceSelections: fragment.styleSourceSelections,
    fragmentStyles: fragment.styles,
    existingStyleSources: targetData.styleSources,
    existingStyleSourceSelections: targetData.styleSourceSelections,
    existingStyles: targetData.styles,
    mergedBreakpointIds,
  });
};

export type FragmentRootStyleConflictResolution =
  | RootStyleConflictResolution
  | "keepBoth";

const renameAnimationNamesInHtmlEmbedCode = (
  code: string,
  renameMap: ReadonlyMap<string, string>
): string => {
  if (renameMap.size === 0 || code.toLowerCase().includes("<style") === false) {
    return code;
  }
  const documentFragment = parseFragment(code, {
    sourceCodeLocationInfo: true,
  });
  const replacements: Array<{ start: number; end: number; value: string }> = [];
  const visit = (
    node:
      | DefaultTreeAdapterMap["documentFragment"]
      | DefaultTreeAdapterMap["childNode"]
  ) => {
    if ("childNodes" in node === false) {
      return;
    }
    for (const child of node.childNodes) {
      if (
        defaultTreeAdapter.isElementNode(child) &&
        child.tagName === "style"
      ) {
        for (const textChild of child.childNodes) {
          if (
            defaultTreeAdapter.isTextNode(textChild) &&
            textChild.sourceCodeLocation !== undefined &&
            textChild.sourceCodeLocation !== null
          ) {
            const renamed = renameAnimationNamesInCssStylesheet(
              textChild.value,
              renameMap
            );
            if (renamed !== textChild.value) {
              replacements.push({
                start: textChild.sourceCodeLocation.startOffset,
                end: textChild.sourceCodeLocation.endOffset,
                value: renamed,
              });
            }
          }
        }
      } else {
        visit(child);
      }
    }
  };
  visit(documentFragment);
  return applyTextReplacements(code, replacements);
};

export const resolveFragmentRootStyleConflicts = ({
  fragment,
  targetData,
  resolution,
}: {
  fragment: WebstudioFragment;
  targetData: WebstudioData;
  resolution: FragmentRootStyleConflictResolution | undefined;
}): WebstudioFragment => {
  if (resolution !== "ours" && resolution !== "keepBoth") {
    return fragment;
  }
  const mergedBreakpointIds = buildFragmentInsertionBreakpointIds({
    fragmentBreakpoints: fragment.breakpoints,
    targetBreakpoints: targetData.breakpoints,
  });
  const conflicts = detectRootStyleConflicts({
    fragmentStyleSources: fragment.styleSources,
    fragmentStyleSourceSelections: fragment.styleSourceSelections,
    fragmentStyles: fragment.styles,
    existingStyleSources: targetData.styleSources,
    existingStyleSourceSelections: targetData.styleSourceSelections,
    existingStyles: targetData.styles,
    mergedBreakpointIds,
  });
  if (conflicts.length === 0) {
    return fragment;
  }
  const incomingRootStyleSourceIds = new Set(
    fragment.styleSourceSelections.find(
      (selection) => selection.instanceId === ROOT_INSTANCE_ID
    )?.values ?? []
  );
  if (resolution === "ours") {
    const fragmentStyleSourceById = new Map(
      fragment.styleSources.map((source) => [source.id, source])
    );
    const existingRootTokensByName = new Map<string, string>();
    const targetRootSelection =
      targetData.styleSourceSelections.get(ROOT_INSTANCE_ID);
    if (targetRootSelection !== undefined) {
      for (const sourceId of targetRootSelection.values) {
        const source = targetData.styleSources.get(sourceId);
        if (source?.type === "token") {
          existingRootTokensByName.set(source.name, source.id);
        }
      }
    }
    const conflictingGlobalKeyframes = new Map<string, StyleDecl>();
    const droppedStyles = new Set<StyleDecl>();
    for (const { existingStyle, incomingStyle } of conflicts) {
      if (isGlobalKeyframesDecl(incomingStyle)) {
        const targetBreakpointId =
          mergedBreakpointIds.get(incomingStyle.breakpointId) ??
          incomingStyle.breakpointId;
        conflictingGlobalKeyframes.set(
          `${targetBreakpointId}:${incomingStyle.value.name}`,
          existingStyle
        );
      } else {
        droppedStyles.add(incomingStyle);
      }
    }
    const targetStyleList = Array.from(targetData.styles.values());
    const nextStyles: StyleDecl[] = [];
    for (const style of fragment.styles) {
      if (droppedStyles.has(style)) {
        continue;
      }
      if (
        isGlobalKeyframesDecl(style) &&
        incomingRootStyleSourceIds.has(style.styleSourceId)
      ) {
        const targetBreakpointId =
          mergedBreakpointIds.get(style.breakpointId) ?? style.breakpointId;
        const existingWinnerStyle = conflictingGlobalKeyframes.get(
          `${targetBreakpointId}:${style.value.name}`
        );
        if (existingWinnerStyle !== undefined) {
          const incomingSource = fragmentStyleSourceById.get(
            style.styleSourceId
          );
          const existingTokenId =
            incomingSource?.type === "token"
              ? existingRootTokensByName.get(incomingSource.name)
              : undefined;
          const existingTokenStyle =
            existingTokenId !== undefined
              ? targetStyleList.find(
                  (candidate) =>
                    candidate.styleSourceId === existingTokenId &&
                    candidate.breakpointId === targetBreakpointId &&
                    isGlobalKeyframesDecl(candidate) &&
                    candidate.value.name === style.value.name
                )
              : undefined;
          if (
            existingTokenStyle !== undefined &&
            toValue(existingTokenStyle.value) ===
              toValue(existingWinnerStyle.value)
          ) {
            nextStyles.push({
              ...style,
              property: existingTokenStyle.property,
              value: existingTokenStyle.value,
            });
          }
          continue;
        }
      }
      nextStyles.push(style);
    }
    return {
      ...fragment,
      styles: nextStyles,
    };
  }

  // Keep both: rename conflicting incoming :root @keyframes and update
  // references across incoming styles and HtmlEmbed <style> tags; preserve
  // existing non-keyframe root styles on conflict.

  const usedKeyframeNames = new Set<string>();
  const usedRootKeyframeIds = new Set<string>();
  const targetRootKeyframeIds = new Set<string>();
  const targetRootSelection =
    targetData.styleSourceSelections.get(ROOT_INSTANCE_ID);
  if (targetRootSelection !== undefined) {
    const targetRootSourceIds = new Set(targetRootSelection.values);
    for (const style of targetData.styles.values()) {
      if (
        targetRootSourceIds.has(style.styleSourceId) &&
        isKeyframesProperty(style.property) &&
        style.value.type === "keyframes" &&
        isStatelessKeyframesState(style.state)
      ) {
        const id = getKeyframesId(style.property);
        usedRootKeyframeIds.add(id);
        targetRootKeyframeIds.add(id);
        usedKeyframeNames.add(getKeyframesCssName(style.property, style.value));
      }
    }
  }
  for (const style of fragment.styles) {
    if (
      incomingRootStyleSourceIds.has(style.styleSourceId) &&
      isKeyframesProperty(style.property) &&
      style.value.type === "keyframes" &&
      isStatelessKeyframesState(style.state)
    ) {
      usedRootKeyframeIds.add(getKeyframesId(style.property));
      usedKeyframeNames.add(getKeyframesCssName(style.property, style.value));
    }
  }

  const keyframeRenameMap = new Map<string, string>();
  const collidingGlobalIdRemap = new Map<string, string>();
  const droppedNonKeyframeStyles = new Set<StyleDecl>();
  for (const { incomingStyle } of conflicts) {
    if (
      isKeyframesProperty(incomingStyle.property) &&
      incomingStyle.value.type === "keyframes" &&
      isStatelessKeyframesState(incomingStyle.state)
    ) {
      const incomingId = getKeyframesId(incomingStyle.property);
      if (isLocalKeyframesValue(incomingStyle.value)) {
        if (keyframeRenameMap.has(incomingId) === false) {
          let newId: string;
          do {
            newId = createKeyframesId(createId("nano"));
          } while (
            usedKeyframeNames.has(newId) ||
            usedRootKeyframeIds.has(newId)
          );
          usedKeyframeNames.add(newId);
          usedRootKeyframeIds.add(newId);
          keyframeRenameMap.set(incomingId, newId);
        }
      } else if (isGlobalKeyframesValue(incomingStyle.value)) {
        const oldName = incomingStyle.value.name;
        if (keyframeRenameMap.has(oldName) === false) {
          const newName = getUniqueNameWithSuffix(oldName, usedKeyframeNames);
          usedKeyframeNames.add(newName);
          keyframeRenameMap.set(oldName, newName);
        }
        if (
          targetRootKeyframeIds.has(incomingId) &&
          collidingGlobalIdRemap.has(incomingId) === false
        ) {
          let newId: string;
          do {
            newId = createKeyframesId(createId("nano"));
          } while (
            usedKeyframeNames.has(newId) ||
            usedRootKeyframeIds.has(newId)
          );
          usedRootKeyframeIds.add(newId);
          collidingGlobalIdRemap.set(incomingId, newId);
        }
      }
    } else {
      droppedNonKeyframeStyles.add(incomingStyle);
    }
  }

  const htmlEmbedInstanceIds = new Set(
    fragment.instances
      .filter((instance) => instance.component === "HtmlEmbed")
      .map((instance) => instance.id)
  );

  const nextStyles: StyleDecl[] = [];
  for (const style of fragment.styles) {
    if (droppedNonKeyframeStyles.has(style)) {
      continue;
    }
    if (keyframeRenameMap.size === 0 && collidingGlobalIdRemap.size === 0) {
      nextStyles.push(style);
      continue;
    }
    if (incomingRootStyleSourceIds.has(style.styleSourceId)) {
      const renamed = applyKeyframeRename(style, keyframeRenameMap);
      let nextProperty = renamed.property;
      if (
        isKeyframesProperty(nextProperty) &&
        isGlobalKeyframesValue(renamed.value)
      ) {
        const remappedId = collidingGlobalIdRemap.get(
          getKeyframesId(nextProperty)
        );
        if (remappedId !== undefined) {
          nextProperty = toKeyframesProperty(remappedId);
        }
      }
      nextStyles.push(
        nextProperty !== style.property || renamed.value !== style.value
          ? { ...style, property: nextProperty, value: renamed.value }
          : style
      );
      continue;
    }
    if (isKeyframesProperty(style.property) === false) {
      const nextValue = renameAnimationNamesInStyleValue(
        style.property,
        style.value,
        keyframeRenameMap
      );
      if (nextValue !== style.value) {
        nextStyles.push({
          ...style,
          value: nextValue,
        });
        continue;
      }
    }
    nextStyles.push(style);
  }

  const nextProps =
    keyframeRenameMap.size === 0 || htmlEmbedInstanceIds.size === 0
      ? fragment.props
      : fragment.props.map((prop) => {
          if (
            prop.name !== "code" ||
            prop.type !== "string" ||
            htmlEmbedInstanceIds.has(prop.instanceId) === false
          ) {
            return prop;
          }
          const renamedCode = renameAnimationNamesInHtmlEmbedCode(
            prop.value,
            keyframeRenameMap
          );
          return renamedCode === prop.value
            ? prop
            : { ...prop, value: renamedCode };
        });

  return {
    ...fragment,
    styles: nextStyles,
    props: nextProps,
  };
};

/**
 * Detects token conflicts for a page insertion.
 * Combines fragments from ROOT_INSTANCE and page body for conflict detection.
 *
 * @param sourceData - The source webstudio data containing the page
 * @param pageId - The page ID to check for conflicts
 * @returns Array of token conflicts (empty if no conflicts)
 */
export const detectPageTokenConflicts = ({
  sourceData,
  targetData,
  pageId,
}: {
  sourceData: WebstudioData;
  targetData: WebstudioData;
  pageId: string;
}) => {
  const page = findPageByIdOrPath(pageId, sourceData.pages);
  if (page === undefined) {
    throw new Error("Page not found");
  }
  const targetPage = page ?? getHomePage(sourceData.pages);

  // Extract fragments for both ROOT_INSTANCE and page body
  const rootFragment = extractWebstudioFragment(sourceData, ROOT_INSTANCE_ID);
  const pageFragment = extractWebstudioFragment(
    sourceData,
    targetPage.rootInstanceId
  );

  // Combine style sources and styles from both fragments
  const combinedStyleSources = [
    ...rootFragment.styleSources,
    ...pageFragment.styleSources,
  ];
  const combinedStyles = [...rootFragment.styles, ...pageFragment.styles];
  const combinedBreakpoints = [
    ...rootFragment.breakpoints,
    ...pageFragment.breakpoints,
  ];

  const mergedBreakpointIds = buildMergedBreakpointIds(
    combinedBreakpoints,
    targetData.breakpoints,
    { maxBreakpointCount: maxBreakpoints }
  );

  return detectTokenConflicts({
    fragmentStyleSources: combinedStyleSources,
    fragmentStyles: combinedStyles,
    existingStyleSources: targetData.styleSources,
    existingStyles: targetData.styles,
    breakpoints: targetData.breakpoints,
    mergedBreakpointIds,
  });
};
