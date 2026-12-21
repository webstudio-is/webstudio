import { useRef } from "react";
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Flex,
  PanelContent,
  Text,
  toast,
} from "@webstudio-is/design-system";
import {
  collectAnimationNamesInStyleValue,
  getAnimationRewritableProperty,
  renameAnimationNamesInStyleValue,
} from "@webstudio-is/css-data";
import {
  getKeyframesName,
  isStatelessKeyframesState,
  toKeyframesProperty,
  type KeyframesProperty,
  type StyleValue,
} from "@webstudio-is/css-engine";
import {
  getHtmlTagFromInstance,
  getStyleDeclKey,
  ROOT_INSTANCE_ID,
  type Breakpoint,
  type Instance,
  type StyleDecl,
  type StyleSource,
} from "@webstudio-is/sdk";
import {
  getRootLocalStyleSourceIds,
  isKeyframesDecl,
  isStyleSourceLocked,
} from "@webstudio-is/project-build/runtime";
import { $ephemeralStyles } from "~/canvas/stores";
import {
  executeRuntimeMutationSequence,
  type RuntimeMutationOperation,
} from "~/shared/instance-utils/data";
import { $propsIndex, $registeredComponentMetas } from "~/shared/nano-states";
import {
  $breakpoints,
  $instances,
  $props,
  $styleSourceSelections,
  $styleSources,
  $styles,
} from "~/shared/sync/data-stores";
import { doesBreakpointApplyTo } from "../../shared/model";
import {
  InstanceList,
  showInstance,
} from "../../../command-panel/shared/instance-list";
import {
  $commandContent,
  $commandContentKey,
  $commandSearch,
  closeCommandPanel,
  openCommandPanel,
} from "../../../command-panel/command-state";

export type KeyframeReferences = {
  name: string;
  count: number;
  instanceIds: Set<Instance["id"]>;
};

export type PendingKeyframeRemoval = {
  action: "delete" | "reset";
  properties: KeyframesProperty[];
  references: KeyframeReferences[];
};

const getInstanceIdsByStyleSourceId = (): Map<string, Set<Instance["id"]>> => {
  const instances = $instances.get();
  const props = $props.get();
  const propsIndex = $propsIndex.get();
  const metas = $registeredComponentMetas.get();
  const styleSourceSelections = $styleSourceSelections.get();
  const styleSources = $styleSources.get();
  const instanceIdsByStyleSourceId = new Map<string, Set<Instance["id"]>>();
  const addStyleSourceInstance = (
    styleSourceId: string,
    instanceId: Instance["id"]
  ) => {
    const instanceIds =
      instanceIdsByStyleSourceId.get(styleSourceId) ?? new Set();
    instanceIds.add(instanceId);
    instanceIdsByStyleSourceId.set(styleSourceId, instanceIds);
  };
  for (const selection of styleSourceSelections.values()) {
    if (instances.has(selection.instanceId) === false) {
      continue;
    }
    for (const styleSourceId of selection.values) {
      addStyleSourceInstance(styleSourceId, selection.instanceId);
    }
  }
  const tagStyleIdByTag = new Map<string, string>();
  for (const styleSource of styleSources.values()) {
    if (styleSource.type === "tag") {
      tagStyleIdByTag.set(styleSource.tag, styleSource.id);
    }
  }
  if (tagStyleIdByTag.size > 0) {
    for (const instance of instances.values()) {
      const tag = getHtmlTagFromInstance({
        instance,
        metas,
        props,
        htmlTagsByInstanceId: propsIndex.htmlTagsByInstanceId,
      });
      const tagStyleId =
        tag === undefined ? undefined : tagStyleIdByTag.get(tag);
      if (tagStyleId !== undefined) {
        addStyleSourceInstance(tagStyleId, instance.id);
      }
    }
  }
  return instanceIdsByStyleSourceId;
};

const getKeyframeReferences = (
  styles: ReadonlyMap<string, StyleDecl>,
  styleSources: ReadonlyMap<string, StyleSource>,
  breakpoints: ReadonlyMap<string, Breakpoint>,
  name: string,
  instanceIdsByStyleSourceId: ReadonlyMap<string, ReadonlySet<Instance["id"]>>
): KeyframeReferences => {
  let count = 0;
  const instanceIds = new Set<Instance["id"]>();
  for (const styleDecl of styles.values()) {
    if (
      breakpoints.has(styleDecl.breakpointId) === false ||
      styleSources.has(styleDecl.styleSourceId) === false ||
      getAnimationRewritableProperty(styleDecl.property) === undefined ||
      collectAnimationNamesInStyleValue(
        styleDecl.property,
        styleDecl.value
      ).has(name) === false
    ) {
      continue;
    }
    count += 1;
    for (const instanceId of instanceIdsByStyleSourceId.get(
      styleDecl.styleSourceId
    ) ?? []) {
      instanceIds.add(instanceId);
    }
  }
  return { name, count, instanceIds };
};

export const getAllRootKeyframeNames = (
  styles: ReadonlyMap<string, StyleDecl>,
  rootLocalStyleSourceIds: ReadonlySet<string>,
  breakpoints: ReadonlyMap<string, Breakpoint>
): Set<string> => {
  const names = new Set<string>();
  for (const styleDecl of styles.values()) {
    if (
      rootLocalStyleSourceIds.has(styleDecl.styleSourceId) &&
      breakpoints.has(styleDecl.breakpointId) &&
      isKeyframesDecl(styleDecl)
    ) {
      names.add(getKeyframesName(styleDecl.property));
    }
  }
  return names;
};

export const partitionKeyframeRemovalReferences = ({
  properties,
  styles,
  styleSources,
  rootLocalStyleSourceIds,
  breakpoints,
  styleSourceId,
  selectedBreakpointId,
}: {
  properties: readonly KeyframesProperty[];
  styles: ReadonlyMap<string, StyleDecl>;
  styleSources: ReadonlyMap<string, StyleSource>;
  rootLocalStyleSourceIds: ReadonlySet<string>;
  breakpoints: ReadonlyMap<string, Breakpoint>;
  styleSourceId: StyleSource["id"];
  selectedBreakpointId: Breakpoint["id"];
}): {
  referencedProperties: KeyframesProperty[];
  unreferencedProperties: KeyframesProperty[];
  references: KeyframeReferences[];
} => {
  const hasOtherApplicableDefinition = (
    property: KeyframesProperty,
    excludedKey: string
  ): boolean => {
    for (const [key, styleDecl] of styles) {
      if (
        key !== excludedKey &&
        rootLocalStyleSourceIds.has(styleDecl.styleSourceId) &&
        isKeyframesDecl(styleDecl) &&
        styleDecl.property === property &&
        styleDecl.value.hidden !== true &&
        doesBreakpointApplyTo(
          styleDecl.breakpointId,
          selectedBreakpointId,
          breakpoints
        )
      ) {
        return true;
      }
    }
    return false;
  };
  let instanceIdsByStyleSourceId: Map<string, Set<Instance["id"]>> | undefined;
  const referencedProperties: KeyframesProperty[] = [];
  const unreferencedProperties: KeyframesProperty[] = [];
  const references: KeyframeReferences[] = [];
  for (const property of properties) {
    const excludedKey = getStyleDeclKey({
      styleSourceId,
      breakpointId: selectedBreakpointId,
      state: undefined,
      property,
    });
    if (hasOtherApplicableDefinition(property, excludedKey)) {
      unreferencedProperties.push(property);
      continue;
    }
    instanceIdsByStyleSourceId ??= getInstanceIdsByStyleSourceId();
    const keyframeRefs = getKeyframeReferences(
      styles,
      styleSources,
      breakpoints,
      getKeyframesName(property),
      instanceIdsByStyleSourceId
    );
    if (keyframeRefs.count > 0) {
      referencedProperties.push(property);
      references.push(keyframeRefs);
    } else {
      unreferencedProperties.push(property);
    }
  }
  return { referencedProperties, unreferencedProperties, references };
};

export const renameGlobalKeyframeAcrossProject = (
  oldName: string,
  newName: string
): boolean => {
  const breakpoints = $breakpoints.get();
  const styles = $styles.get();
  const styleSources = $styleSources.get();
  const styleSourceSelections = $styleSourceSelections.get();
  const instances = $instances.get();
  const rootLocalStyleSourceIds = new Set(
    getRootLocalStyleSourceIds({ styleSources, styleSourceSelections })
  );
  const oldProperty = toKeyframesProperty(oldName);
  const newProperty = toKeyframesProperty(newName);

  const rootDeclarationsToRename: StyleDecl[] = [];

  for (const styleDecl of styles.values()) {
    if (
      rootLocalStyleSourceIds.has(styleDecl.styleSourceId) &&
      breakpoints.has(styleDecl.breakpointId) &&
      isKeyframesDecl(styleDecl) &&
      styleDecl.property === oldProperty
    ) {
      const styleSource = styleSources.get(styleDecl.styleSourceId);
      if (styleSource === undefined) {
        continue;
      }
      if (isStyleSourceLocked(styleSource)) {
        toast.error(
          "Cannot rename keyframes defined in a locked style source."
        );
        return false;
      }
      rootDeclarationsToRename.push(styleDecl);
    }
  }

  if (rootDeclarationsToRename.length === 0) {
    return false;
  }

  const renameMap = new Map([[oldName, newName]]);
  const referenceUpdates: Array<{
    styleDecl: StyleDecl;
    nextValue: StyleValue;
  }> = [];

  for (const styleDecl of styles.values()) {
    if (
      breakpoints.has(styleDecl.breakpointId) === false ||
      getAnimationRewritableProperty(styleDecl.property) === undefined
    ) {
      continue;
    }
    const styleSource = styleSources.get(styleDecl.styleSourceId);
    if (styleSource === undefined) {
      continue;
    }
    const nextValue = renameAnimationNamesInStyleValue(
      styleDecl.property,
      styleDecl.value,
      renameMap
    );
    if (nextValue === styleDecl.value) {
      continue;
    }
    if (isStyleSourceLocked(styleSource)) {
      toast.error(
        "Cannot rename keyframes referenced by a locked style source."
      );
      return false;
    }
    referenceUpdates.push({ styleDecl, nextValue });
  }

  const instanceIdByStyleSourceId = new Map<string, string>();
  for (const selection of styleSourceSelections.values()) {
    if (
      selection.instanceId !== ROOT_INSTANCE_ID &&
      instances.has(selection.instanceId) === false
    ) {
      continue;
    }
    for (const styleSourceId of selection.values) {
      if (instanceIdByStyleSourceId.has(styleSourceId) === false) {
        instanceIdByStyleSourceId.set(styleSourceId, selection.instanceId);
      }
    }
  }

  const selectedDeletions: Array<{
    instanceId: string;
    styleSourceId: string;
    breakpoint: string;
    state?: string;
    property: string;
  }> = rootDeclarationsToRename.map((styleDecl) => ({
    instanceId: ROOT_INSTANCE_ID,
    styleSourceId: styleDecl.styleSourceId,
    breakpoint: styleDecl.breakpointId,
    property: oldProperty,
  }));

  const selectedUpdates: Array<{
    instanceId: string;
    styleSourceId: string;
    breakpoint: string;
    state?: string;
    property: string;
    value: StyleValue;
    listed?: boolean;
  }> = rootDeclarationsToRename.map((styleDecl) => ({
    instanceId: ROOT_INSTANCE_ID,
    styleSourceId: styleDecl.styleSourceId,
    breakpoint: styleDecl.breakpointId,
    property: newProperty,
    value: styleDecl.value,
  }));

  const unattachedTokenUpdates = new Map<
    string,
    Array<{
      breakpoint: string;
      state?: string;
      property: string;
      value: StyleValue;
    }>
  >();
  const unattachedTokenDeletions = new Map<
    string,
    Array<{
      breakpoint: string;
      state?: string;
      property: string;
    }>
  >();

  for (const { styleDecl, nextValue } of referenceUpdates) {
    const styleSource = styleSources.get(styleDecl.styleSourceId);
    if (styleSource === undefined) {
      continue;
    }
    const state = isStatelessKeyframesState(styleDecl.state)
      ? undefined
      : styleDecl.state;
    const isAnimationShorthand =
      getAnimationRewritableProperty(styleDecl.property) === "animation";
    const instanceId =
      styleSource.type === "tag"
        ? ROOT_INSTANCE_ID
        : instanceIdByStyleSourceId.get(styleDecl.styleSourceId);
    if (instanceId !== undefined) {
      selectedUpdates.push({
        instanceId,
        styleSourceId: styleDecl.styleSourceId,
        breakpoint: styleDecl.breakpointId,
        ...(state !== undefined ? { state } : {}),
        property: styleDecl.property,
        value: nextValue,
        ...(styleDecl.listed !== undefined ? { listed: styleDecl.listed } : {}),
      });
      if (isAnimationShorthand) {
        selectedDeletions.push({
          instanceId,
          styleSourceId: styleDecl.styleSourceId,
          breakpoint: styleDecl.breakpointId,
          ...(state !== undefined ? { state } : {}),
          property: styleDecl.property,
        });
      }
      continue;
    }
    if (styleSource.type === "token") {
      let tokenUpdates = unattachedTokenUpdates.get(styleDecl.styleSourceId);
      if (tokenUpdates === undefined) {
        tokenUpdates = [];
        unattachedTokenUpdates.set(styleDecl.styleSourceId, tokenUpdates);
      }
      tokenUpdates.push({
        breakpoint: styleDecl.breakpointId,
        ...(state !== undefined ? { state } : {}),
        property: styleDecl.property,
        value: nextValue,
      });
      if (isAnimationShorthand) {
        let tokenDeletions = unattachedTokenDeletions.get(
          styleDecl.styleSourceId
        );
        if (tokenDeletions === undefined) {
          tokenDeletions = [];
          unattachedTokenDeletions.set(styleDecl.styleSourceId, tokenDeletions);
        }
        tokenDeletions.push({
          breakpoint: styleDecl.breakpointId,
          ...(state !== undefined ? { state } : {}),
          property: styleDecl.property,
        });
      }
    }
  }

  $ephemeralStyles.set([]);
  // Run deletions before updates inside the atomic sequence so shorthands that
  // stay unexpanded (e.g. due to var()) are rewritten rather than deleted after
  // update, while expanded shorthands leave no stale `animation` declaration.
  const operations: RuntimeMutationOperation[] = [
    ...(selectedDeletions.length > 0
      ? [
          {
            id: "styles.deleteSelectedDeclarations" as const,
            input: { deletions: selectedDeletions },
          },
        ]
      : []),
    ...Array.from(
      unattachedTokenDeletions,
      ([designTokenId, deletions]): RuntimeMutationOperation => ({
        id: "designTokens.deleteStyles",
        input: { designTokenId, deletions },
      })
    ),
    {
      id: "styles.updateSelectedDeclarations",
      input: { updates: selectedUpdates },
    },
    ...Array.from(
      unattachedTokenUpdates,
      ([designTokenId, updates]): RuntimeMutationOperation => ({
        id: "designTokens.updateStyles",
        input: { designTokenId, updates },
      })
    ),
  ];

  return executeRuntimeMutationSequence(operations) !== undefined;
};

const showKeyframeUsages = (references: KeyframeReferences[]) => {
  const instanceIds = new Set<Instance["id"]>();
  const keyframeNamesByInstanceId = new Map<Instance["id"], string[]>();
  const keyframeNames: string[] = [];
  const fallbackKeyframeNames: string[] = [];
  for (const reference of references) {
    if (fallbackKeyframeNames.includes(reference.name) === false) {
      fallbackKeyframeNames.push(reference.name);
    }
    if (
      reference.instanceIds.size > 0 &&
      keyframeNames.includes(reference.name) === false
    ) {
      keyframeNames.push(reference.name);
    }
    for (const instanceId of reference.instanceIds) {
      instanceIds.add(instanceId);
      const names = keyframeNamesByInstanceId.get(instanceId) ?? [];
      names.push(reference.name);
      keyframeNamesByInstanceId.set(instanceId, names);
    }
  }
  const query = (
    keyframeNames.length > 0 ? keyframeNames : fallbackKeyframeNames
  ).join(", ");
  $commandSearch.set(query);
  $commandContentKey.set($commandContentKey.get() + 1);
  $commandContent.set(
    <InstanceList
      instanceIds={instanceIds}
      useCommandSearch
      defaultSearch={query}
      searchTermsByInstanceId={keyframeNamesByInstanceId}
      onSelect={(instanceId) => {
        showInstance(instanceId, "style");
        closeCommandPanel();
      }}
    />
  );
  openCommandPanel();
};

export const findGlobalKeyframeUsages = (name: string) => {
  const reference = getKeyframeReferences(
    $styles.get(),
    $styleSources.get(),
    $breakpoints.get(),
    name,
    getInstanceIdsByStyleSourceId()
  );
  showKeyframeUsages([reference]);
};

export const KeyframeRemovalDialog = ({
  pendingRemoval,
  onCancel,
  onConfirm,
}: {
  pendingRemoval: PendingKeyframeRemoval | undefined;
  onCancel: () => void;
  onConfirm: () => void;
}) => {
  const openingUsagesRef = useRef(false);
  const usageInstanceIds = new Set<Instance["id"]>();
  for (const reference of pendingRemoval?.references ?? []) {
    for (const instanceId of reference.instanceIds) {
      usageInstanceIds.add(instanceId);
    }
  }

  return (
    <Dialog
      open={pendingRemoval !== undefined}
      onOpenChange={(open) => {
        if (open === false) {
          onCancel();
        }
      }}
    >
      <DialogContent
        onCloseAutoFocus={(event) => {
          if (openingUsagesRef.current) {
            openingUsagesRef.current = false;
            event.preventDefault();
          }
        }}
        onKeyDown={(event) => {
          event.stopPropagation();
        }}
      >
        <DialogTitle>
          {pendingRemoval?.action === "reset"
            ? "Reset keyframes?"
            : "Delete confirmation"}
        </DialogTitle>
        <PanelContent as={Flex} gap="3" direction="column">
          {pendingRemoval === undefined ? null : pendingRemoval.action ===
              "delete" && pendingRemoval.references.length === 1 ? (
            <Text>
              "{pendingRemoval.references[0]?.name}" is referenced by{" "}
              {pendingRemoval.references[0]?.count} animation{" "}
              {pendingRemoval.references[0]?.count === 1 ? "style" : "styles"}.
              Deleting it will stop those animations from playing.
            </Text>
          ) : (
            <>
              <Flex direction="column" gap="2">
                {pendingRemoval.references.map((reference) => (
                  <Text key={reference.name}>
                    {reference.name} is referenced by {reference.count}{" "}
                    animation {reference.count === 1 ? "style" : "styles"}.
                  </Text>
                ))}
              </Flex>
              <Text>
                {pendingRemoval.action === "reset"
                  ? "Resetting these keyframes will stop the listed animations from playing."
                  : "Deleting these keyframes will stop the listed animations from playing."}
              </Text>
            </>
          )}
        </PanelContent>
        <DialogActions>
          <Button autoFocus color="destructive" onClick={onConfirm}>
            {pendingRemoval?.action === "reset" ? "Reset" : "Delete"}
          </Button>
          <Button
            color="ghost"
            disabled={usageInstanceIds.size === 0}
            onClick={() => {
              openingUsagesRef.current = true;
              const references = pendingRemoval?.references ?? [];
              onCancel();
              showKeyframeUsages(references);
            }}
          >
            Find usages
          </Button>
        </DialogActions>
      </DialogContent>
    </Dialog>
  );
};
