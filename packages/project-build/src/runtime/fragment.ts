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
  collectAnimationNamesInCssStylesheet,
  collectAnimationNamesInStyleValue,
  parseCssValue,
  renameAnimationNamesInCssStylesheet,
  renameAnimationNamesInStyleValue,
} from "@webstudio-is/css-data";
import {
  getKeyframesName,
  isKeyframesProperty,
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
  collectStyleSourcesFromInstances,
  detectRootStyleConflicts,
  detectTokenConflicts,
  getFragmentKeyframesValidationIssues,
  getFragmentRootLocalStyleSourceIds,
  getRootLocalStyleSourceIds,
  insertLocalStyleSourcesWithNewIds,
  insertPortalLocalStyleSources,
  insertTokenStyleSources,
  isKeyframesDecl,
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

export const assertValidFragmentKeyframes = (
  fragment: Parameters<typeof getFragmentKeyframesValidationIssues>[0]
) => {
  const [firstIssue] = getFragmentKeyframesValidationIssues(fragment);
  if (firstIssue !== undefined) {
    return throwBuilderRuntimeError("BAD_REQUEST", firstIssue.message);
  }
};

const createNanoId = () => createId("nano");

const visitHtmlEmbedStyleElements = (
  code: string,
  onStyleElement: (element: DefaultTreeAdapterMap["element"]) => void,
  options?: { sourceCodeLocationInfo?: boolean }
) => {
  if (code.toLowerCase().includes("<style") === false) {
    return;
  }
  const documentFragment =
    options?.sourceCodeLocationInfo === true
      ? parseFragment(code, { sourceCodeLocationInfo: true })
      : parseFragment(code);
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
        onStyleElement(child);
      } else {
        visit(child);
      }
    }
  };
  visit(documentFragment);
};

const collectAnimationNamesInHtmlEmbedCode = (code: string) => {
  const names = new Set<string>();
  visitHtmlEmbedStyleElements(code, (styleElement) => {
    const css = styleElement.childNodes
      .filter(defaultTreeAdapter.isTextNode)
      .map((text) => text.value)
      .join("");
    for (const name of collectAnimationNamesInCssStylesheet(css)) {
      names.add(name);
    }
  });
  return names;
};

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
    for (const issue of getFragmentKeyframesValidationIssues(fragment)) {
      context.addIssue({
        code: "custom",
        message: issue.message,
        path: issue.path,
      });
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

const mergeStyleSourceSelections = (
  selections: WebstudioFragment["styleSourceSelections"]
): WebstudioFragment["styleSourceSelections"] => {
  const byInstanceId = new Map<Instance["id"], string[]>();
  for (const selection of selections) {
    const existing = byInstanceId.get(selection.instanceId);
    if (existing === undefined) {
      byInstanceId.set(
        selection.instanceId,
        Array.from(new Set(selection.values))
      );
    } else {
      for (const id of selection.values) {
        if (existing.includes(id) === false) {
          existing.push(id);
        }
      }
    }
  }
  return Array.from(byInstanceId, ([instanceId, values]) => ({
    instanceId,
    values,
  }));
};

export const mergeWebstudioFragments = (
  rootInstanceIds: Instance["id"][],
  fragments: WebstudioFragment[]
): WebstudioFragment => ({
  children: rootInstanceIds.map((instanceId) => ({
    type: "id" as const,
    value: instanceId,
  })),
  instances: mergeById(fragments.flatMap((fragment) => fragment.instances)),
  styleSourceSelections: mergeStyleSourceSelections(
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
  options: {
    unsetVariables?: Set<DataSource["id"]>;
    includeRootKeyframes?: boolean;
  } = {}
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

  const fragmentBreakpoints: Breakpoints = new Map();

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

  // Root keyframes live outside an instance subtree. Copy only definitions
  // referenced by the subtree's styles or embedded CSS.
  if (
    options.includeRootKeyframes !== false &&
    fragmentInstanceIds.has(ROOT_INSTANCE_ID) === false
  ) {
    const referencedKeyframeNames = new Set<string>();
    for (const styleDecl of fragmentStyles) {
      for (const name of collectAnimationNamesInStyleValue(
        styleDecl.property,
        styleDecl.value
      )) {
        referencedKeyframeNames.add(name);
      }
    }
    const fragmentHtmlEmbedIds = new Set(
      fragmentInstances
        .filter((instance) => instance.component === "HtmlEmbed")
        .map((instance) => instance.id)
    );
    for (const prop of fragmentProps) {
      if (
        prop.name === "code" &&
        prop.type === "string" &&
        fragmentHtmlEmbedIds.has(prop.instanceId)
      ) {
        for (const name of collectAnimationNamesInHtmlEmbedCode(prop.value)) {
          referencedKeyframeNames.add(name);
        }
      }
    }
    const rootStyleSourceSelection =
      styleSourceSelections.get(ROOT_INSTANCE_ID);
    const rootLocalStyleSourceIds = new Set(
      getRootLocalStyleSourceIds({ styleSources, styleSourceSelections })
    );
    const referencedRootKeyframes = Array.from(styles.values()).filter(
      (styleDecl) =>
        rootLocalStyleSourceIds.has(styleDecl.styleSourceId) &&
        isKeyframesDecl(styleDecl) &&
        referencedKeyframeNames.has(getKeyframesName(styleDecl.property))
    );
    if (referencedRootKeyframes.length > 0) {
      const rootKeyframeStyleSourceIds = new Set(
        referencedRootKeyframes.map(({ styleSourceId }) => styleSourceId)
      );
      const rootSelection = rootStyleSourceSelection!;
      fragmentStyleSourceSelections.push({
        instanceId: ROOT_INSTANCE_ID,
        values: rootSelection.values.filter((id) =>
          rootKeyframeStyleSourceIds.has(id)
        ),
      });
      for (const styleSourceId of rootKeyframeStyleSourceIds) {
        const styleSource = styleSources.get(styleSourceId);
        if (styleSource !== undefined) {
          fragmentStyleSources.set(styleSourceId, styleSource);
        }
      }
      fragmentStyles.push(...referencedRootKeyframes);
    }
  }

  // Collect breakpoints, assets, and fonts after adding the required root
  // keyframes so media-specific and asset-valued stops stay portable too.
  for (const styleDecl of fragmentStyles) {
    if (fragmentBreakpoints.has(styleDecl.breakpointId) === false) {
      const breakpoint = breakpoints.get(styleDecl.breakpointId);
      if (breakpoint) {
        fragmentBreakpoints.set(styleDecl.breakpointId, breakpoint);
      }
    }
    traverseStyleValue(styleDecl.value, (value) => {
      if (value.type === "image" && value.value.type === "asset") {
        fragmentAssetIds.add(value.value.value);
      }
    });
    for (const fontFamily of collectFontFamiliesFromStyleValue(
      styleDecl.value
    )) {
      fragmentFontFamilies.add(fontFamily);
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
  if (contentMode === false) {
    fragmentInstanceIds.add(ROOT_INSTANCE_ID);
    newInstanceIds.set(ROOT_INSTANCE_ID, ROOT_INSTANCE_ID);
  }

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
  if (renameMap.size === 0) {
    return code;
  }
  const replacements: Array<{ start: number; end: number; value: string }> = [];
  visitHtmlEmbedStyleElements(
    code,
    (styleElement) => {
      for (const textChild of styleElement.childNodes) {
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
    },
    { sourceCodeLocationInfo: true }
  );
  return applyTextReplacements(code, replacements);
};

const getMergedRootStyleKey = (
  style: Pick<StyleDecl, "breakpointId" | "state" | "property">,
  mergedBreakpointIds: ReadonlyMap<
    StyleDecl["breakpointId"],
    StyleDecl["breakpointId"]
  >
) =>
  `${mergedBreakpointIds.get(style.breakpointId) ?? style.breakpointId}\0${style.state ?? ""}\0${style.property}`;

export const resolveFragmentRootStyleConflicts = ({
  fragment,
  targetData,
  resolution,
  preserveNonKeyframeRootStyles = false,
  keyframeBaseNames,
  onlyKeyframeNames,
  onKeyframeRename,
}: {
  fragment: WebstudioFragment;
  targetData: WebstudioData;
  resolution: FragmentRootStyleConflictResolution | undefined;
  preserveNonKeyframeRootStyles?: boolean;
  keyframeBaseNames?: ReadonlyMap<string, string>;
  onlyKeyframeNames?: ReadonlySet<string>;
  onKeyframeRename?: (oldName: string, newName: string) => void;
}): WebstudioFragment => {
  if (
    resolution !== "ours" &&
    resolution !== "keepBoth" &&
    preserveNonKeyframeRootStyles === false
  ) {
    return fragment;
  }
  const mergedBreakpointIds = buildFragmentInsertionBreakpointIds({
    fragmentBreakpoints: fragment.breakpoints,
    targetBreakpoints: targetData.breakpoints,
  });
  const allConflicts = detectRootStyleConflicts({
    fragmentStyleSources: fragment.styleSources,
    fragmentStyleSourceSelections: fragment.styleSourceSelections,
    fragmentStyles: fragment.styles,
    existingStyleSources: targetData.styleSources,
    existingStyleSourceSelections: targetData.styleSourceSelections,
    existingStyles: targetData.styles,
    mergedBreakpointIds,
  });
  const conflicts =
    onlyKeyframeNames === undefined
      ? allConflicts
      : allConflicts.filter(
          ({ incomingStyle }) =>
            isKeyframesDecl(incomingStyle) &&
            onlyKeyframeNames.has(getKeyframesName(incomingStyle.property))
        );
  if (conflicts.length === 0) {
    return fragment;
  }
  const incomingRootLocalStyleSourceIds =
    getFragmentRootLocalStyleSourceIds(fragment);
  // Conflict detection retains only the last effective incoming declaration, so
  // match every incoming :root declaration colliding on the merged target key.
  const droppedNonKeyframeKeys = new Set<string>();
  for (const { incomingStyle } of conflicts) {
    if (isKeyframesDecl(incomingStyle) === false) {
      droppedNonKeyframeKeys.add(
        getMergedRootStyleKey(incomingStyle, mergedBreakpointIds)
      );
    }
  }
  const isDroppedNonKeyframeStyle = (style: StyleDecl) =>
    droppedNonKeyframeKeys.size > 0 &&
    incomingRootLocalStyleSourceIds.has(style.styleSourceId) &&
    isKeyframesDecl(style) === false &&
    droppedNonKeyframeKeys.has(
      getMergedRootStyleKey(style, mergedBreakpointIds)
    );
  if (resolution !== "ours" && resolution !== "keepBoth") {
    if (droppedNonKeyframeKeys.size === 0) {
      return fragment;
    }
    return {
      ...fragment,
      styles: fragment.styles.filter(
        (style) => isDroppedNonKeyframeStyle(style) === false
      ),
    };
  }
  if (resolution === "ours") {
    const conflictingKeyframeNames = new Set<string>();
    for (const { incomingStyle } of conflicts) {
      if (isKeyframesDecl(incomingStyle)) {
        conflictingKeyframeNames.add(getKeyframesName(incomingStyle.property));
      }
    }
    return {
      ...fragment,
      styles: fragment.styles.filter(
        (style) =>
          isDroppedNonKeyframeStyle(style) === false &&
          (incomingRootLocalStyleSourceIds.has(style.styleSourceId) === false ||
            isKeyframesDecl(style) === false ||
            conflictingKeyframeNames.has(getKeyframesName(style.property)) ===
              false)
      ),
    };
  }

  // Keep both: rename conflicting incoming :root @keyframes and update
  // references across incoming styles and HtmlEmbed <style> tags; preserve
  // existing non-keyframe root styles on conflict.
  const usedKeyframeNames = new Set<string>();
  const targetRootSourceIds = new Set(
    getRootLocalStyleSourceIds({
      styleSources: targetData.styleSources,
      styleSourceSelections: targetData.styleSourceSelections,
    })
  );
  if (targetRootSourceIds.size > 0) {
    for (const style of targetData.styles.values()) {
      if (
        targetRootSourceIds.has(style.styleSourceId) &&
        isKeyframesDecl(style)
      ) {
        usedKeyframeNames.add(getKeyframesName(style.property));
      }
    }
  }
  for (const style of fragment.styles) {
    if (
      incomingRootLocalStyleSourceIds.has(style.styleSourceId) &&
      isKeyframesDecl(style)
    ) {
      usedKeyframeNames.add(getKeyframesName(style.property));
    }
  }

  const keyframeRenameMap = new Map<string, string>();
  for (const { incomingStyle } of conflicts) {
    if (isKeyframesDecl(incomingStyle)) {
      const oldName = getKeyframesName(incomingStyle.property);
      if (keyframeRenameMap.has(oldName) === false) {
        const newName = getUniqueNameWithSuffix(
          keyframeBaseNames?.get(oldName) ?? oldName,
          usedKeyframeNames
        );
        usedKeyframeNames.add(newName);
        keyframeRenameMap.set(oldName, newName);
        onKeyframeRename?.(oldName, newName);
      }
    }
  }

  const htmlEmbedInstanceIds = new Set(
    fragment.instances
      .filter((instance) => instance.component === "HtmlEmbed")
      .map((instance) => instance.id)
  );

  const nextStyles: StyleDecl[] = [];
  for (const style of fragment.styles) {
    if (isDroppedNonKeyframeStyle(style)) {
      continue;
    }
    if (keyframeRenameMap.size === 0) {
      nextStyles.push(style);
      continue;
    }
    if (isKeyframesProperty(style.property)) {
      if (incomingRootLocalStyleSourceIds.has(style.styleSourceId)) {
        const renamed = keyframeRenameMap.get(getKeyframesName(style.property));
        if (renamed !== undefined) {
          nextStyles.push({
            ...style,
            property: toKeyframesProperty(renamed),
          });
          continue;
        }
      }
      nextStyles.push(style);
      continue;
    }
    const nextValue = renameAnimationNamesInStyleValue(
      style.property,
      style.value,
      keyframeRenameMap
    );
    nextStyles.push(
      nextValue !== style.value ? { ...style, value: nextValue } : style
    );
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
