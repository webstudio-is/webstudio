import type { Patch } from "immer";
import {
  migrateCodeTextContentMutable,
  migrateResourceFormInstancesMutable,
} from "@webstudio-is/project-migrations";
import {
  hasHistoricalFormComponentIdentityVersion,
  migratePages,
} from "@webstudio-is/project-migrations/pages";
import {
  type Asset,
  type Breakpoints,
  breakpoints,
  type Breakpoint,
  type DataSources,
  dataSources,
  type DataSource,
  type Instances,
  instances,
  type Instance,
  type Pages,
  pages,
  type Props,
  props,
  type Prop,
  type Resources,
  resources,
  type Resource,
  type StyleSourceSelections,
  styleSourceSelections,
  type StyleSources,
  styleSources,
  type StyleSource,
  type Styles,
  type StyleDecl,
  type StyleManagerData,
  styleManagerData,
  parseStyleManagerData,
  getHomePage,
} from "@webstudio-is/sdk";
import {
  type MarketplaceProduct,
  type ProjectSettings,
  marketplaceProduct,
} from "@webstudio-is/project-build";
import {
  findCycles,
  getFragmentExclusiveRootLocalStyleSourceIds,
  getFragmentKeyframesValidationIssues,
  getPropAssetError,
} from "@webstudio-is/project-build/runtime";
import { writableStyles } from "@webstudio-is/project-build/persistence";
import {
  parsePages,
  serializePages,
  parseStyleSourceSelections,
  serializeStyleSourceSelections,
  parseStyles,
  serializeStyles,
  parseData,
  parseConfig,
  parseInstanceData,
  serializeConfig,
  serializeData,
} from "@webstudio-is/project-build/persistence";
import type {
  BuilderPatch,
  BuilderPatchTransaction,
} from "@webstudio-is/project-build/contracts";
import { applyBuilderNamespacePatches } from "@webstudio-is/project-build/state";
import type { Database } from "@webstudio-is/postgrest/index.server";

export const buildPatchNamespaceColumns = {
  pages: ["pages", "instances", "props"],
  projectSettings: ["projectSettings"],
  breakpoints: ["breakpoints"],
  instances: ["pages", "instances", "props"],
  props: ["props", "instances"],
  assets: ["props", "instances"],
  styleSourceSelections: ["styleSourceSelections", "styleSources", "styles"],
  styleSources: ["styleSources", "styleSourceSelections", "styles"],
  styles: ["styles", "styleSources", "styleSourceSelections"],
  styleManager: ["styleManager"],
  dataSources: ["dataSources"],
  resources: ["resources"],
  marketplaceProduct: ["marketplaceProduct"],
} as const;

type TouchedKeys = {
  keys: Set<string>;
  wholeMap: boolean;
};

const createTouchedKeys = (): TouchedKeys => ({
  keys: new Set(),
  wholeMap: false,
});

const addTouchedPatchKeys = (touched: TouchedKeys, patches: Patch[]) => {
  for (const patch of patches) {
    const key = patch.path[0];
    if (key === undefined) {
      touched.wholeMap = true;
      continue;
    }
    touched.keys.add(`${key}`);
  }
};

const applyBuildNamespacePatches = <State>(
  namespace: string,
  state: State,
  patches: Parameters<typeof applyBuilderNamespacePatches>[1]
) => {
  try {
    return applyBuilderNamespacePatches(state, patches);
  } catch (error) {
    throw new Error(
      `Cannot apply "${namespace}" patches: ${
        error instanceof Error ? error.message : String(error)
      }. Patches: ${JSON.stringify(patches)}`,
      { cause: error }
    );
  }
};

const getTouchedMap = <Value>(
  map: Map<string, Value>,
  touched: TouchedKeys
) => {
  if (touched.wholeMap) {
    return map;
  }
  const touchedMap = new Map<string, Value>();
  for (const key of touched.keys) {
    if (map.has(key) === false) {
      continue;
    }
    const value = map.get(key) as Value;
    touchedMap.set(key, value);
  }
  return touchedMap;
};

const validateTouchedMap = <Value>(
  schema: { parse: (value: Map<string, Value>) => unknown },
  map: Map<string, Value>,
  touched: TouchedKeys
) => {
  schema.parse(getTouchedMap(map, touched));
};

export type BuildPatchChange = {
  namespace: string;
  patches: BuilderPatch[];
};

export type BuildPatchTransaction = Omit<BuilderPatchTransaction, "payload"> & {
  payload: BuildPatchChange[];
};

export type BuildPatchUpdateResult =
  | {
      status: "ok";
      update?: Database["public"]["Tables"]["Build"]["Update"];
      nextVersion: number;
      assetPatches: Patch[][];
      assetFolderPatches: Patch[][];
      previewImageAssetId?: string | null;
    }
  | { status: "version_mismatched"; errors: string }
  | { status: "error"; errors: string };

export const singlePlayerVersionMismatchError =
  "You are currently in single-player mode. The project has been edited in a different tab, browser, or by another user. Realtime collaboration, also known as multiplayer, is available on the Team plan and helps avoid this conflict. Please reload the page to get the latest version.";

export const singlePlayerVersionMismatchResult = {
  status: "version_mismatched",
  errors: singlePlayerVersionMismatchError,
} as const satisfies BuildPatchUpdateResult;

export const createBuildPatchUpdate = async ({
  build,
  clientVersion,
  transactions,
  loadAssets,
}: {
  build: Database["public"]["Tables"]["Build"]["Row"];
  clientVersion: number;
  transactions: BuildPatchTransaction[];
  loadAssets: (
    ids: string[],
    patches: Patch[]
  ) => Promise<{
    assets: Asset[];
    changedAssetIds: Set<string>;
  }>;
}): Promise<BuildPatchUpdateResult> => {
  const lastTransactionId = transactions.at(-1)?.id;

  if (lastTransactionId === undefined) {
    return {
      status: "error",
      errors: "Transaction array must not be empty.",
    };
  }

  const serverVersion = build.version;
  if (clientVersion !== serverVersion) {
    if (lastTransactionId === build.lastTransactionId) {
      return {
        status: "ok",
        assetPatches: [],
        assetFolderPatches: [],
        nextVersion: serverVersion,
      };
    }

    return singlePlayerVersionMismatchResult;
  }

  const buildData: {
    pages?: Pages;
    breakpoints?: Breakpoints;
    instances?: Instances;
    props?: Props;
    dataSources?: DataSources;
    resources?: Resources;
    styleSources?: StyleSources;
    styleSourceSelections?: StyleSourceSelections;
    styles?: Styles;
    styleManager?: StyleManagerData;
    marketplaceProduct?: MarketplaceProduct;
    projectSettings?: ProjectSettings;
  } = {};

  let previewImageAssetId: string | null | undefined = undefined;
  const touchedBreakpoints = createTouchedKeys();
  const touchedDataSources = createTouchedKeys();
  const touchedInstances = createTouchedKeys();
  const touchedProps = createTouchedKeys();
  const touchedResources = createTouchedKeys();
  const touchedStyles = createTouchedKeys();
  const touchedStyleSources = createTouchedKeys();
  const touchedStyleSourceSelections = createTouchedKeys();
  const assetPatches: Patch[][] = [];
  const assetFolderPatches: Patch[][] = [];

  // Persist the identity transition in the same Build update as either namespace.
  // A pages-only edit must not erase the historical discriminator while Form
  // instances still depend on it.
  const touchesFormIdentity = transactions.some((transaction) =>
    transaction.payload.some(
      ({ namespace, patches }) =>
        patches.length > 0 &&
        (namespace === "pages" || namespace === "instances")
    )
  );
  if (touchesFormIdentity) {
    const rawPages = parseConfig<unknown>(build.pages);
    const hasModernFormMarker =
      hasHistoricalFormComponentIdentityVersion(rawPages);
    buildData.pages = migratePages(rawPages);
    buildData.instances = parseInstanceData(build.instances);
    const changedInstanceIds = migrateResourceFormInstancesMutable(
      buildData.instances.values(),
      hasModernFormMarker
    );
    for (const instanceId of changedInstanceIds) {
      touchedInstances.keys.add(instanceId);
    }
  }

  // Direct UI patches address the normalized children seen at load time.
  // Remove their legacy code props in the same update, or a later load would
  // restore the old code. Leave unrelated legacy instances and defaults alone.
  const codeTextTargets = createTouchedKeys();
  for (const transaction of transactions) {
    for (const { namespace, patches } of transaction.payload) {
      if (namespace === "instances") {
        addTouchedPatchKeys(codeTextTargets, patches);
      }
    }
  }
  if (
    buildData.instances !== undefined &&
    (codeTextTargets.wholeMap || codeTextTargets.keys.size > 0)
  ) {
    const props = parseData<Prop>(build.props);
    const propCount = props.size;
    migrateCodeTextContentMutable(
      { instances: getTouchedMap(buildData.instances, codeTextTargets), props },
      { codeOnly: true }
    );
    if (props.size !== propCount) {
      buildData.props = props;
    }
  }

  for (const transaction of transactions) {
    for (const change of transaction.payload) {
      const { namespace, patches } = change;
      if (patches.length === 0) {
        continue;
      }

      if (namespace === "pages") {
        const pages = buildData.pages ?? parsePages(build.pages);
        const currentSocialImageAssetId =
          getHomePage(pages).meta.socialImageAssetId;
        buildData.pages = applyBuildNamespacePatches("pages", pages, patches);
        const newSocialImageAssetId = getHomePage(buildData.pages).meta
          .socialImageAssetId;
        if (currentSocialImageAssetId !== newSocialImageAssetId) {
          previewImageAssetId = newSocialImageAssetId || null;
        }
        continue;
      }

      if (namespace === "projectSettings") {
        const projectSettings =
          buildData.projectSettings ??
          parseConfig<ProjectSettings>(build.projectSettings);
        const nextProjectSettings = applyBuildNamespacePatches(
          "projectSettings",
          projectSettings,
          patches
        );
        buildData.projectSettings = nextProjectSettings;
        continue;
      }

      if (namespace === "instances") {
        addTouchedPatchKeys(touchedInstances, patches);
        const instances =
          buildData.instances ?? parseInstanceData(build.instances);

        const patchedInstances = applyBuildNamespacePatches(
          "instances",
          instances,
          patches
        );

        // The stored instances were migrated before applying patches. A stale
        // client may still send Form for a managed form, while an existing
        // WebhookForm must keep its identity if that client replaces it.
        let normalizedInstances: Instances | undefined;
        for (const [instanceId, instance] of patchedInstances) {
          if (instance.component !== "Form") {
            continue;
          }
          const component =
            instances.get(instanceId)?.component === "WebhookForm"
              ? "WebhookForm"
              : "ResourceForm";
          normalizedInstances ??= new Map(patchedInstances);
          normalizedInstances.set(instanceId, { ...instance, component });
        }
        buildData.instances = normalizedInstances ?? patchedInstances;

        const cycles = findCycles(buildData.instances?.values() ?? []);
        if (cycles.length > 0) {
          console.error(
            "Cycles detected in the instance tree after patching",
            cycles
          );

          return {
            status: "error",
            errors: "Cycles detected in the instance tree",
          };
        }

        continue;
      }

      if (namespace === "props") {
        addTouchedPatchKeys(touchedProps, patches);
        const props = buildData.props ?? parseData<Prop>(build.props);
        buildData.props = applyBuildNamespacePatches("props", props, patches);
        continue;
      }

      if (namespace === "assets") {
        assetPatches.push(patches);
        continue;
      }

      if (namespace === "assetFolders") {
        assetFolderPatches.push(patches);
        continue;
      }

      if (namespace === "styleSourceSelections") {
        addTouchedPatchKeys(touchedStyleSourceSelections, patches);
        const styleSourceSelections =
          buildData.styleSourceSelections ??
          parseStyleSourceSelections(build.styleSourceSelections);
        buildData.styleSourceSelections = applyBuildNamespacePatches(
          "styleSourceSelections",
          styleSourceSelections,
          patches
        );
        continue;
      }

      if (namespace === "styleSources") {
        addTouchedPatchKeys(touchedStyleSources, patches);
        const styleSources =
          buildData.styleSources ?? parseData<StyleSource>(build.styleSources);
        buildData.styleSources = applyBuildNamespacePatches(
          "styleSources",
          styleSources,
          patches
        );
        continue;
      }

      if (namespace === "styles") {
        addTouchedPatchKeys(touchedStyles, patches);

        const styles = buildData.styles ?? parseStyles(build.styles);
        buildData.styles = applyBuildNamespacePatches(
          "styles",
          styles,
          patches
        );
        continue;
      }

      if (namespace === "styleManager") {
        const styleManager =
          buildData.styleManager ??
          parseStyleManagerData(
            build.styleManager === undefined || build.styleManager === null
              ? undefined
              : parseConfig<unknown>(build.styleManager)
          );
        buildData.styleManager = applyBuildNamespacePatches(
          "styleManager",
          styleManager,
          patches
        );
        continue;
      }

      if (namespace === "dataSources") {
        addTouchedPatchKeys(touchedDataSources, patches);
        const dataSources =
          buildData.dataSources ?? parseData<DataSource>(build.dataSources);
        buildData.dataSources = applyBuildNamespacePatches(
          "dataSources",
          dataSources,
          patches
        );
        continue;
      }

      if (namespace === "resources") {
        addTouchedPatchKeys(touchedResources, patches);
        const resources =
          buildData.resources ?? parseData<Resource>(build.resources);
        buildData.resources = applyBuildNamespacePatches(
          "resources",
          resources,
          patches
        );
        continue;
      }

      if (namespace === "breakpoints") {
        addTouchedPatchKeys(touchedBreakpoints, patches);
        const breakpoints =
          buildData.breakpoints ?? parseData<Breakpoint>(build.breakpoints);
        buildData.breakpoints = applyBuildNamespacePatches(
          "breakpoints",
          breakpoints,
          patches
        );
        continue;
      }

      if (namespace === "marketplaceProduct") {
        const marketplaceProduct =
          buildData.marketplaceProduct ??
          parseConfig<MarketplaceProduct>(build.marketplaceProduct);

        buildData.marketplaceProduct = applyBuildNamespacePatches(
          "marketplaceProduct",
          marketplaceProduct,
          patches
        );

        continue;
      }

      return { status: "error", errors: `Unknown namespace "${namespace}"` };
    }
  }

  const update: Database["public"]["Tables"]["Build"]["Update"] = {
    version: clientVersion + 1,
    lastTransactionId,
    updatedAt: new Date().toISOString(),
  };

  if (buildData.pages) {
    const pagesData = buildData.pages;
    update.pages = serializePages(pages.parse(pagesData));
  }

  if (buildData.breakpoints) {
    const breakpointsData = buildData.breakpoints;
    validateTouchedMap(breakpoints, breakpointsData, touchedBreakpoints);
    update.breakpoints = serializeData<Breakpoint>(breakpointsData);
  }

  if (buildData.instances) {
    const instancesData = buildData.instances;
    validateTouchedMap(instances, instancesData, touchedInstances);
    update.instances = serializeData<Instance>(instancesData);
  }

  if (buildData.props) {
    const propsData = buildData.props;
    validateTouchedMap(props, propsData, touchedProps);
    update.props = serializeData<Prop>(propsData);
  }

  if (buildData.props || buildData.instances || assetPatches.length > 0) {
    const previousInstances = parseInstanceData(build.instances);
    const nextInstances = buildData.instances ?? previousInstances;
    const nextProps = buildData.props ?? parseData<Prop>(build.props);
    const assetProps = new Map<string, Extract<Prop, { type: "asset" }>>();
    const changedPropIds = new Set<string>();
    for (const [id, prop] of nextProps) {
      if (
        touchedProps.wholeMap ||
        touchedProps.keys.has(id) ||
        nextInstances.get(prop.instanceId)?.component !==
          previousInstances.get(prop.instanceId)?.component
      ) {
        changedPropIds.add(id);
      }
      if (
        prop.type === "asset" &&
        (changedPropIds.has(id) || assetPatches.length > 0)
      ) {
        assetProps.set(id, prop);
      }
    }
    if (assetProps.size > 0) {
      const loaded = await loadAssets(
        [...new Set([...assetProps.values()].map((prop) => prop.value))],
        assetPatches.flat()
      );
      const assets = new Map(loaded.assets.map((asset) => [asset.id, asset]));
      for (const [id, prop] of assetProps) {
        if (
          !changedPropIds.has(id) &&
          !loaded.changedAssetIds.has(prop.value)
        ) {
          continue;
        }
        const instance = nextInstances.get(prop.instanceId);
        if (instance === undefined) {
          continue;
        }
        const error = getPropAssetError({
          instance,
          prop,
          asset: assets.get(prop.value),
        });
        if (error !== undefined) {
          return { status: "error", errors: error };
        }
      }
    }
  }

  if (buildData.dataSources) {
    const dataSourcesData = buildData.dataSources;
    validateTouchedMap(dataSources, dataSourcesData, touchedDataSources);
    update.dataSources = serializeData<DataSource>(dataSourcesData);
  }

  if (buildData.resources) {
    const resourcesData = buildData.resources;
    validateTouchedMap(resources, resourcesData, touchedResources);
    update.resources = serializeData<Resource>(resourcesData);
  }

  if (buildData.styleSources) {
    const styleSourcesData = buildData.styleSources;
    validateTouchedMap(styleSources, styleSourcesData, touchedStyleSources);
    update.styleSources = serializeData<StyleSource>(styleSourcesData);
  }

  if (buildData.styleSourceSelections) {
    const styleSourceSelectionsData = buildData.styleSourceSelections;
    validateTouchedMap(
      styleSourceSelections,
      styleSourceSelectionsData,
      touchedStyleSourceSelections
    );
    update.styleSourceSelections = serializeStyleSourceSelections(
      styleSourceSelectionsData
    );
  }

  if (buildData.styles) {
    const stylesData = buildData.styles;
    validateTouchedMap(writableStyles, stylesData, touchedStyles);
    update.styles = serializeStyles(stylesData);
  }

  if (
    buildData.styles ||
    buildData.styleSources ||
    buildData.styleSourceSelections
  ) {
    const hasStyleSourceChanges =
      buildData.styleSources !== undefined ||
      buildData.styleSourceSelections !== undefined;
    const validateAllStyles =
      touchedStyles.wholeMap ||
      touchedStyleSources.wholeMap ||
      touchedStyleSourceSelections.wholeMap;

    let nextStyleSources: StyleSources | undefined = buildData.styleSources;
    let nextStyleSourceSelections: StyleSourceSelections | undefined =
      buildData.styleSourceSelections;
    const affectedStyleSourceIds = new Set<string>();

    if (hasStyleSourceChanges && validateAllStyles === false) {
      const previousStyleSources = parseData<StyleSource>(build.styleSources);
      const previousStyleSourceSelections = parseStyleSourceSelections(
        build.styleSourceSelections
      );
      nextStyleSources ??= previousStyleSources;
      nextStyleSourceSelections ??= previousStyleSourceSelections;
      const previousExclusiveRootLocalIds =
        getFragmentExclusiveRootLocalStyleSourceIds({
          styleSources: previousStyleSources.values(),
          styleSourceSelections: previousStyleSourceSelections.values(),
        });
      const nextExclusiveRootLocalIds =
        getFragmentExclusiveRootLocalStyleSourceIds({
          styleSources: nextStyleSources.values(),
          styleSourceSelections: nextStyleSourceSelections.values(),
        });
      for (const id of previousExclusiveRootLocalIds) {
        if (nextExclusiveRootLocalIds.has(id) === false) {
          affectedStyleSourceIds.add(id);
        }
      }
      for (const id of touchedStyleSources.keys) {
        affectedStyleSourceIds.add(id);
      }
    }

    const getStylesToValidate = function* (): Iterable<StyleDecl> {
      if (validateAllStyles) {
        yield* (buildData.styles ?? parseStyles(build.styles)).values();
        return;
      }
      if (affectedStyleSourceIds.size > 0) {
        const nextStyles = buildData.styles ?? parseStyles(build.styles);
        for (const [styleKey, style] of nextStyles) {
          if (
            touchedStyles.keys.has(styleKey) ||
            affectedStyleSourceIds.has(style.styleSourceId)
          ) {
            yield style;
          }
        }
        return;
      }
      if (buildData.styles !== undefined) {
        for (const styleKey of touchedStyles.keys) {
          const style = buildData.styles.get(styleKey);
          if (style !== undefined) {
            yield style;
          }
        }
      }
    };

    if (
      validateAllStyles ||
      affectedStyleSourceIds.size > 0 ||
      (buildData.styles !== undefined && touchedStyles.keys.size > 0)
    ) {
      const [keyframesIssue] = getFragmentKeyframesValidationIssues({
        styleSources: () =>
          (nextStyleSources ??= parseData<StyleSource>(
            build.styleSources
          )).values(),
        styleSourceSelections: () =>
          (nextStyleSourceSelections ??= parseStyleSourceSelections(
            build.styleSourceSelections
          )).values(),
        styles: getStylesToValidate(),
      });
      if (keyframesIssue !== undefined) {
        return { status: "error", errors: keyframesIssue.message };
      }
    }
  }
  if (buildData.styleManager) {
    update.styleManager = serializeConfig<StyleManagerData>(
      styleManagerData.parse(buildData.styleManager)
    );
  }

  if (Object.hasOwn(buildData, "marketplaceProduct")) {
    update.marketplaceProduct =
      buildData.marketplaceProduct === undefined
        ? serializeConfig({})
        : serializeConfig<MarketplaceProduct>(
            marketplaceProduct.parse(buildData.marketplaceProduct)
          );
  }

  if (buildData.projectSettings) {
    update.projectSettings = serializeConfig<ProjectSettings>(
      buildData.projectSettings
    );
  }

  return {
    status: "ok",
    assetPatches,
    assetFolderPatches,
    update,
    nextVersion: clientVersion + 1,
    previewImageAssetId,
  };
};
