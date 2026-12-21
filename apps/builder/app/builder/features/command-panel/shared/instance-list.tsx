import { useState } from "react";
import { useStore } from "@nanostores/react";
import { matchSorter } from "match-sorter";
import {
  CommandGroup,
  CommandFooter,
  CommandInput,
  CommandItem,
  CommandList,
  CommandBackButton,
  Flex,
  ScrollArea,
  Text,
  useSelectedAction,
  useCommandState,
} from "@webstudio-is/design-system";
import {
  getPageById,
  ROOT_INSTANCE_ID,
  type Instance,
} from "@webstudio-is/sdk";
import { $instances, $pages } from "~/shared/sync/data-stores";
import { getInstanceLabel } from "~/builder/shared/instance-label";
import { buildInstancePath } from "~/shared/instance-utils/lookup";
import {
  $commandContent,
  $commandSearch,
} from "~/builder/features/command-panel/command-state";
import { findPageAndSelectorByInstanceId } from "@webstudio-is/project-build/runtime";
import { $activeInspectorPanel } from "~/builder/shared/nano-states";
import {
  $selectedPageId,
  $virtualInstances,
  selectInstance,
} from "~/shared/nano-states";
import { useAutoSelectFirstItem } from "./auto-select";
import { InstancePathFooter } from "./instance-path-footer";
import { getPageDisplayName } from "~/builder/features/pages/page-utils";

export type InstanceOption = {
  label: string;
  id: string;
  path: string[];
  pageName: string;
  terms: string[];
};

type InstanceListProps = {
  instanceIds: Set<Instance["id"]>;
  onSelect: (instanceId: Instance["id"]) => void;
  onBack?: () => void;
  useCommandSearch?: boolean;
  defaultSearch?: string;
  searchTermsByInstanceId?: ReadonlyMap<Instance["id"], readonly string[]>;
};

export const InstanceList = ({
  instanceIds,
  onSelect,
  onBack,
  useCommandSearch = false,
  defaultSearch,
  searchTermsByInstanceId,
}: InstanceListProps) => {
  const instances = $instances.get();
  const virtualInstances = $virtualInstances.get();
  const pages = $pages.get();
  const action = useSelectedAction();
  const highlightedValue = useCommandState((state) => state.value);
  const commandSearch = useStore($commandSearch);
  const usedInInstances: InstanceOption[] = [];
  for (const instanceId of instanceIds) {
    const instance =
      instances.get(instanceId) ?? virtualInstances.get(instanceId);
    if (!instance || !pages) {
      continue;
    }
    if (instance.id === ROOT_INSTANCE_ID) {
      const label = getInstanceLabel(instance);
      usedInInstances.push({
        label,
        id: instance.id,
        path: [label],
        pageName: "",
        terms: [...(searchTermsByInstanceId?.get(instance.id) ?? [])],
      });
      continue;
    }
    const path = buildInstancePath(instanceId, pages, instances);
    const awareness = findPageAndSelectorByInstanceId(
      pages,
      instances,
      instanceId
    );
    const page = getPageById(pages, awareness.pageId);
    usedInInstances.push({
      label: getInstanceLabel(instance),
      id: instance.id,
      path,
      pageName: page === undefined ? "" : getPageDisplayName(page),
      terms: [...(searchTermsByInstanceId?.get(instance.id) ?? [])],
    });
  }
  const [localSearch, setLocalSearch] = useState("");
  const search = useCommandSearch ? commandSearch : localSearch;
  const setSearch = useCommandSearch
    ? (value: string) => $commandSearch.set(value)
    : setLocalSearch;

  const listRef = useAutoSelectFirstItem(search);

  const goBack = () => {
    if (onBack) {
      onBack();
    } else {
      if (useCommandSearch) {
        $commandSearch.set("");
      }
      $commandContent.set(undefined);
    }
  };

  let matches = usedInInstances;
  const trimmedSearch = search.trim();
  const trimmedDefaultSearch = defaultSearch?.trim() ?? "";
  let effectiveSearch = trimmedSearch;
  if (trimmedDefaultSearch.length > 0) {
    if (trimmedSearch === trimmedDefaultSearch) {
      effectiveSearch = "";
    } else if (trimmedSearch.startsWith(trimmedDefaultSearch)) {
      const remainder = trimmedSearch.slice(trimmedDefaultSearch.length);
      if (/^[\s,]/.test(remainder)) {
        effectiveSearch = remainder.replace(/^[\s,]+/, "");
      }
    }
  }
  // prevent searching when value is empty or matches the initial context filter
  // to preserve original items order
  if (effectiveSearch.length > 0) {
    const queryWords = effectiveSearch.split(/[\s,]+/).filter(Boolean);
    for (const word of queryWords) {
      matches = matchSorter(matches, word, {
        keys: searchTermsByInstanceId ? ["label", "terms"] : ["label"],
      });
    }
  }

  const selectedInstance = usedInInstances.find(
    (instance) => instance.id === highlightedValue
  );

  return (
    <>
      <CommandInput
        action={{ name: "select", label: "Select" }}
        placeholder="Search instances..."
        value={search}
        onValueChange={setSearch}
        prefix={<CommandBackButton onClick={goBack} />}
        onBack={goBack}
      />
      <Flex direction="column" css={{ maxHeight: 300 }}>
        <ScrollArea>
          <CommandList ref={listRef}>
            <CommandGroup
              name="instance"
              actions={[
                { name: "select", label: "Select" },
                { name: "settings", label: "Settings" },
              ]}
            >
              {matches.length === 0 ? (
                <Flex justify="center" align="center" css={{ minHeight: 100 }}>
                  <Text color="subtle">No instances found</Text>
                </Flex>
              ) : (
                matches.map(({ id, label, pageName }) => (
                  <CommandItem
                    key={id}
                    value={id}
                    onSelect={() => {
                      if (action?.name === "select" || !action) {
                        onSelect(id);
                      }
                      if (action?.name === "settings") {
                        showInstance(id, "settings");
                      }
                    }}
                  >
                    <Text>{label}</Text>
                    <Text color="moreSubtle">{pageName}</Text>
                  </CommandItem>
                ))
              )}
            </CommandGroup>
          </CommandList>
        </ScrollArea>
      </Flex>
      <CommandFooter>
        {selectedInstance && (
          <InstancePathFooter instanceId={selectedInstance.id} />
        )}
      </CommandFooter>
    </>
  );
};

export const showInstance = (
  instanceId: Instance["id"],
  panel?: "style" | "settings"
) => {
  if (instanceId === ROOT_INSTANCE_ID) {
    selectInstance([ROOT_INSTANCE_ID]);
    if (panel !== undefined) {
      $activeInspectorPanel.set(panel);
    }
    return;
  }
  const instances = $instances.get();
  const pagesData = $pages.get();
  if (pagesData === undefined) {
    return;
  }
  const { pageId, instanceSelector } = findPageAndSelectorByInstanceId(
    pagesData,
    instances,
    instanceId
  );
  $selectedPageId.set(pageId);
  selectInstance(instanceSelector);
  if (panel !== undefined) {
    $activeInspectorPanel.set(panel);
  }
};
