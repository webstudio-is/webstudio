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
  getKeyframesName,
  type KeyframesProperty,
} from "@webstudio-is/css-engine";
import {
  getStyleDeclKey,
  type Breakpoint,
  type Instance,
  type StyleDecl,
  type StyleSource,
} from "@webstudio-is/sdk";
import {
  BuilderRuntimeError,
  collectGlobalKeyframeUsage,
  collectInstanceIdsByStyleSourceId,
  hasFallbackGlobalKeyframeDefinition,
  isKeyframesDecl,
} from "@webstudio-is/project-build/runtime";
import { $ephemeralStyles } from "~/canvas/stores";
import { executeRuntimeMutation } from "~/shared/instance-utils/data";
import { $propsIndex, $registeredComponentMetas } from "~/shared/nano-states";
import {
  $breakpoints,
  $instances,
  $props,
  $styleSourceSelections,
  $styleSources,
  $styles,
} from "~/shared/sync/data-stores";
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

const getInstanceIdsByStyleSourceId = (): Map<string, Set<Instance["id"]>> =>
  collectInstanceIdsByStyleSourceId({
    instances: $instances.get(),
    props: $props.get(),
    styleSources: $styleSources.get(),
    styleSourceSelections: $styleSourceSelections.get(),
    metas: $registeredComponentMetas.get(),
    htmlTagsByInstanceId: $propsIndex.get().htmlTagsByInstanceId,
  });

const getKeyframeReferences = (
  styles: ReadonlyMap<string, StyleDecl>,
  styleSources: ReadonlyMap<string, StyleSource>,
  breakpoints: ReadonlyMap<string, Breakpoint>,
  name: string,
  instanceIdsByStyleSourceId: ReadonlyMap<string, ReadonlySet<Instance["id"]>>
): KeyframeReferences => {
  const { count, instanceIds } = collectGlobalKeyframeUsage({
    name,
    styles: styles.values(),
    styleSources,
    breakpoints,
    instanceIdsByStyleSourceId,
  });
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
    if (
      hasFallbackGlobalKeyframeDefinition({
        property,
        breakpoint: selectedBreakpointId,
        excludedKeys: new Set([excludedKey]),
        styles: styles.values(),
        rootLocalStyleSourceIds,
        breakpoints,
      })
    ) {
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
  if (oldName === newName) {
    return false;
  }
  try {
    const mutation = executeRuntimeMutation({
      id: "keyframes.rename",
      input: { oldName, newName },
    });
    if (mutation === undefined) {
      return false;
    }
    $ephemeralStyles.set([]);
    return true;
  } catch (error) {
    if (error instanceof BuilderRuntimeError && error.code === "NOT_FOUND") {
      return false;
    }
    if (error instanceof Error) {
      toast.error(error.message);
    }
    return false;
  }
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
  const hasUsageInstances =
    pendingRemoval?.references.some(
      (reference) => reference.instanceIds.size > 0
    ) === true;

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
            disabled={hasUsageInstances === false}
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
