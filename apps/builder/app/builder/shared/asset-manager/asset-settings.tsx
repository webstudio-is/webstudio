import isValidFilename from "valid-filename";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useDebouncedCallback } from "use-debounce";
import prettyBytes from "pretty-bytes";
import { computed } from "nanostores";
import { useStore } from "@nanostores/react";
import {
  getAssetUrl,
  getFileNameParts,
  getMimeTypeByExtension,
  isTextFileAsset,
} from "@webstudio-is/sdk";
import type { Asset, Instance } from "@webstudio-is/sdk";
import {
  PanelContent,
  Box,
  Button,
  css,
  Dialog,
  DialogContent,
  DialogTitle,
  Flex,
  Grid,
  IconButton,
  InputErrorsTooltip,
  InfoTooltip,
  InputField,
  Label,
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTitle,
  SmallIconButton,
  styled,
  Text,
  TextArea,
  textVariants,
  theme,
  toast,
  Tooltip,
  cssVar,
} from "@webstudio-is/design-system";
import {
  AspectRatioIcon,
  CloudIcon,
  CopyIcon,
  DimensionsIcon,
  DownloadIcon,
  ListViewIcon,
  PageIcon,
  RefreshCcwIcon,
  TrashIcon,
} from "@webstudio-is/icons";
import {
  hyphenateProperty,
  isKeyframesProperty,
} from "@webstudio-is/css-engine";
import {
  $authPermit,
  $editingPageId,
  $permissions,
} from "~/shared/nano-states";
import { $assets, $project } from "~/shared/sync/data-stores";
import { $styleSourceSelections } from "~/shared/sync/data-stores";
import { $openProjectSettings } from "~/shared/nano-states/project-settings";
import { $styles } from "~/shared/sync/data-stores";
import { selectInstance } from "~/shared/nano-states";
import { selectPage } from "~/shared/nano-states";
import { findPageAndSelectorByInstanceId } from "@webstudio-is/project-build/runtime";
import { $selectedPageId } from "~/shared/nano-states";
import { executeRuntimeMutation } from "~/shared/instance-utils/data";
import { deleteAssets, updateAssetContent } from "~/builder/shared/assets";
import { normalizeTextFileConversion } from "~/builder/features/text-file-editor/text-file-utils";
import { isAssetFilenameUsed } from "~/builder/shared/assets/asset-utils";
import {
  $activeInspectorPanel,
  setActiveSidebarPanel,
} from "~/builder/shared/nano-states";
import {
  $instances,
  $pages,
  $projectSettings,
  $props,
} from "~/shared/sync/data-stores";
import {
  formatAssetName,
  getAssetDisplayNameParts,
} from "@webstudio-is/project-build/runtime";
import { AssetFolderSelector } from "./asset-folder-selector";
import { moveAssetManagerItems } from "./asset-manager-operations";
import { getFormattedAspectRatio } from "./utils";
import { CopyToClipboard } from "~/shared/copy-to-clipboard";
import {
  calculateUsagesByAssetId,
  type AssetUsage,
} from "@webstudio-is/project-build/runtime";

const $usagesByAssetId = computed(
  [$pages, $projectSettings, $props, $styles, $assets],
  (pages, projectSettings, props, styles, assets) => {
    return calculateUsagesByAssetId({
      pages,
      projectSettings,
      props,
      styles,
      assets,
    });
  }
);

const buttonLinkClass = css({
  all: "unset",
  cursor: "pointer",
  ...textVariants.link,
}).toString();

const dateTimeFormatter = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
});

const formatDateTime = (date: string) => {
  try {
    return dateTimeFormatter.format(new Date(date));
  } catch {
    return date;
  }
};

const AssetUsagesList = ({ usages }: { usages: AssetUsage[] }) => {
  const props = useStore($props);
  const styles = useStore($styles);
  return (
    <Text as="ul" css={{ paddingLeft: "1em", listStyleType: '"-"' }}>
      {usages.map((usage, index) => {
        if (usage.type === "favicon") {
          return (
            <li key={index}>
              <button
                className={buttonLinkClass}
                onClick={() => {
                  $openProjectSettings.set("general");
                  setActiveSidebarPanel("auto");
                }}
              >
                Favicon
              </button>
            </li>
          );
        }
        if (usage.type === "socialImage") {
          return (
            <li key={index}>
              <button
                className={buttonLinkClass}
                onClick={() => {
                  selectPage(usage.pageId);
                  setActiveSidebarPanel("pages");
                  $editingPageId.set(usage.pageId);
                }}
              >
                Page social image
              </button>
            </li>
          );
        }
        if (usage.type === "marketplaceThumbnail") {
          return (
            <li key={index}>
              <button
                className={buttonLinkClass}
                onClick={() => {
                  selectPage(usage.pageId);
                  setActiveSidebarPanel("pages");
                  $editingPageId.set(usage.pageId);
                }}
              >
                Marketplace page thumbnail
              </button>
            </li>
          );
        }
        if (usage.type === "prop") {
          return (
            <li key={index}>
              <button
                className={buttonLinkClass}
                onClick={() => {
                  const pages = $pages.get();
                  const instances = $instances.get();
                  const prop = $props.get().get(usage.propId);
                  if (!prop || !pages) {
                    return;
                  }
                  const { pageId, instanceSelector } =
                    findPageAndSelectorByInstanceId(
                      pages,
                      instances,
                      prop.instanceId
                    );
                  $selectedPageId.set(pageId);
                  selectInstance(instanceSelector);
                  setActiveSidebarPanel("auto");
                  $activeInspectorPanel.set("settings");
                }}
              >
                "{props.get(usage.propId)?.name}" property
              </button>
            </li>
          );
        }
        if (usage.type === "style") {
          const styleDecl = styles.get(usage.styleDeclKey);
          const property = styleDecl
            ? isKeyframesProperty(styleDecl.property)
              ? styleDecl.property
              : hyphenateProperty(styleDecl.property)
            : undefined;
          return (
            <li key={index}>
              <button
                className={buttonLinkClass}
                onClick={() => {
                  const pages = $pages.get();
                  const instances = $instances.get();
                  const styleDecl = $styles.get().get(usage.styleDeclKey);
                  const styleSourceSelections = $styleSourceSelections.get();
                  if (!styleDecl) {
                    return;
                  }
                  let styleInstanceId: undefined | Instance["id"];
                  for (const {
                    instanceId,
                    values,
                  } of styleSourceSelections.values()) {
                    if (values.includes(styleDecl.styleSourceId)) {
                      styleInstanceId = instanceId;
                      break;
                    }
                  }
                  if (!styleInstanceId || !pages) {
                    return;
                  }
                  const { pageId, instanceSelector } =
                    findPageAndSelectorByInstanceId(
                      pages,
                      instances,
                      styleInstanceId
                    );
                  $selectedPageId.set(pageId);
                  selectInstance(instanceSelector);
                  setActiveSidebarPanel("auto");
                  $activeInspectorPanel.set("style");
                }}
              >
                "{property}" style
              </button>
            </li>
          );
        }
        usage satisfies never;
      })}
    </Text>
  );
};

const AssetUsageIndicator = styled(Box, {
  width: 4,
  height: 4,
  backgroundColor: cssVar("--foreground-warning"),
  borderRadius: "50%",
  pointerEvents: "none",
});

const useLocalValue = <Type extends string>(
  savedValue: Type,
  onSave: (value: Type) => void,
  canSave: () => boolean
) => {
  const [localValue, setLocalValue] = useState(savedValue);

  const save = () => {
    if (canSave() && localValue !== savedValue) {
      // To synchronize with setState immediately followed by save
      onSave(localValue);
    }
  };

  const saveDebounced = useDebouncedCallback(save, 500);
  const updateLocalValue = (value: Type) => {
    setLocalValue(value);
    saveDebounced();
  };

  // onBlur will not trigger if control is unmounted when props panel is closed or similar.
  // So we're saving at the unmount
  // store save in ref to access latest saved value from render
  // instead of stale one
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    // access ref in the moment of unmount
    return () => saveRef.current();
  }, []);

  return [
    /**
     * Contains:
     *  - either the latest `savedValue`
     *  - or the latest value set via `set()`
     * (whichever changed most recently)
     */
    localValue,
    updateLocalValue,
  ] as const;
};

const AssetSettingsContent = ({
  asset,
  usages,
  onDelete,
  onReplace,
  focusName,
  canRename,
  canMove,
  isCollectionFile,
  canSaveChanges,
  canPersistChanges,
  unavailableDestinationFolderIds,
}: {
  asset: Asset;
  usages: AssetUsage[];
  onDelete?: () => void;
  onReplace?: () => void;
  focusName: boolean;
  canRename: boolean;
  canMove: boolean;
  isCollectionFile: boolean;
  canSaveChanges: boolean;
  canPersistChanges: (expectedAssetName?: string) => boolean;
  unavailableDestinationFolderIds?: ReadonlySet<string>;
}) => {
  const { canDownloadAssets } = useStore($permissions);
  const { size, meta, id } = asset;
  const { ext } = getAssetDisplayNameParts(asset);
  const [filenameError, setFilenameError] = useState<string>();
  const permissionsRef = useRef({ canRename, canMove });
  permissionsRef.current = { canRename, canMove };
  const saveFilename = async (newFilename: string) => {
    if (!permissionsRef.current.canRename || canPersistChanges() === false) {
      return;
    }
    const assetId = asset.id;
    let expectedAssetName = asset.name;
    if (!isValidFilename(newFilename)) {
      setFilenameError("Invalid filename");
      return;
    }

    const currentAsset = $assets.get().get(assetId) ?? asset;
    const currentExtension = getAssetDisplayNameParts(currentAsset).ext;
    const { basename, extension } = getFileNameParts(newFilename);
    if (extension === "" && currentExtension !== "") {
      setFilenameError("File extension is required");
      return;
    }

    if (
      isAssetFilenameUsed({
        assets: $assets.get().values(),
        filename: newFilename,
        folderId: currentAsset.folderId,
        excludeAssetId: assetId,
      })
    ) {
      setFilenameError("Filename already used");
      return;
    }

    if (extension.toLowerCase() !== currentExtension.toLowerCase()) {
      if (
        !isTextFileAsset(currentAsset) ||
        !isTextFileAsset({ format: extension })
      ) {
        setFilenameError("Only text file extensions can be changed");
        return;
      }

      try {
        const response = await fetch(
          getAssetUrl(currentAsset, window.location.origin)
        );
        if (response.ok === false) {
          throw new Error(`Unable to load asset: ${response.status}`);
        }
        const normalized = normalizeTextFileConversion(
          { format: extension },
          await response.text()
        );
        if ("error" in normalized) {
          setFilenameError(normalized.error);
          return;
        }
        if (
          !permissionsRef.current.canRename ||
          canPersistChanges() === false
        ) {
          return;
        }
        const updatedAsset = await updateAssetContent({
          asset: currentAsset,
          content: normalized.content,
          extension,
        });
        expectedAssetName = updatedAsset.name;
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unable to rename file";
        setFilenameError(message);
        toast.error(message);
        return;
      }
    }

    if (
      !permissionsRef.current.canRename ||
      canPersistChanges(expectedAssetName) === false
    ) {
      return;
    }
    executeRuntimeMutation({
      id: "assets.update",
      input: {
        assetId,
        values: { filename: basename },
      },
    });
  };
  const [filename, setFilename] = useLocalValue(
    formatAssetName(asset),
    (newFilename) => void saveFilename(newFilename),
    canPersistChanges
  );
  const [description, setDescription] = useLocalValue(
    asset.description ?? "",
    (newDescription) => {
      const assetId = asset.id;
      executeRuntimeMutation({
        id: "assets.update",
        input: {
          assetId,
          values: { description: newDescription },
        },
      });
    },
    canPersistChanges
  );

  const moveToFolder = (newFolderId: string | undefined) => {
    if (!permissionsRef.current.canMove || canPersistChanges() === false) {
      return;
    }
    moveAssetManagerItems([{ type: "asset", id: asset.id }], newFolderId);
  };

  const authPermit = useStore($authPermit);
  let downloadError: undefined | string;
  if (authPermit === "view") {
    downloadError =
      "Unavailable in View mode. Switch to Edit to download assets.";
  } else if (canDownloadAssets === false) {
    downloadError = "Upgrade to Pro to download assets.";
  }

  const isImage = asset.type === "image";
  let replaceError: undefined | string;
  if (authPermit === "view") {
    replaceError = "View mode. You can't replace assets.";
  }

  return (
    <>
      <PanelContent as={Box}>
        <Grid
          columns={2}
          css={{ gridTemplateColumns: "auto auto" }}
          align="center"
          gap={3}
        >
          <Flex align="center" css={{ gap: theme.spacing[3] }}>
            <CloudIcon />
            <Text variant="labels">{prettyBytes(size)}</Text>
          </Flex>
          <Flex align="center" css={{ gap: theme.spacing[3] }}>
            <PageIcon />
            <Text variant="labels">
              {getMimeTypeByExtension(ext) ?? "unknown"}
            </Text>
          </Flex>
          {"width" in meta && "height" in meta && (
            <>
              <Flex align="center" gap={1}>
                <DimensionsIcon />
                <Text variant="labels">
                  {meta.width} x {meta.height}
                </Text>
              </Flex>
              <Flex align="center" gap={1}>
                <AspectRatioIcon />
                <Text variant="labels">{getFormattedAspectRatio(meta)}</Text>
              </Flex>
            </>
          )}
          <Flex align="center" css={{ gap: theme.spacing[3] }}>
            <Flex
              css={{
                width: 16,
                height: 16,
                justifyContent: "center",
                alignItems: "center",
              }}
            >
              {isCollectionFile ? (
                <ListViewIcon aria-label="Used by collection" />
              ) : (
                <AssetUsageIndicator data-asset-settings-usage-indicator="" />
              )}
            </Flex>
            <Text variant="labels">
              {isCollectionFile
                ? "Used by collection"
                : `${usages.length} uses`}
            </Text>
          </Flex>
        </Grid>
      </PanelContent>

      <PanelContent
        as={Grid}
        columns={2}
        css={{
          gridTemplateColumns: "auto 1fr",
          columnGap: theme.spacing[5],
          rowGap: theme.spacing[3],
        }}
      >
        <Text variant="labels">Created</Text>
        <Text variant="labels" align="right">
          {formatDateTime(asset.createdAt)}
        </Text>
        {asset.updatedAt && (
          <>
            <Text variant="labels">Last modified</Text>
            <Text variant="labels" align="right">
              {formatDateTime(asset.updatedAt)}
            </Text>
          </>
        )}
      </PanelContent>

      <PanelContent as={Grid} css={{ gap: 4 }}>
        <Label htmlFor="asset-manager-filename">Name</Label>
        <InputErrorsTooltip
          errors={filenameError ? [filenameError] : undefined}
        >
          <InputField
            id="asset-manager-filename"
            autoFocus={focusName}
            readOnly={
              authPermit === "view" ||
              canRename === false ||
              canSaveChanges === false
            }
            color={filenameError ? "error" : undefined}
            value={filename}
            onChange={(event) => {
              setFilename(event.target.value);
              setFilenameError(undefined);
            }}
          />
        </InputErrorsTooltip>
      </PanelContent>

      <PanelContent as={Grid} css={{ gap: 4 }}>
        <AssetFolderSelector
          value={asset.folderId}
          onChange={moveToFolder}
          unavailableDestinationFolderIds={unavailableDestinationFolderIds}
          rootLabel="Folder"
          disabled={
            authPermit === "view" || !canMove || canSaveChanges === false
          }
          deferChangesUntilBlur
        />
      </PanelContent>

      <PanelContent as={Grid} css={{ gap: 4 }}>
        <Label
          htmlFor="asset-manager-description"
          css={{ display: "flex", alignItems: "center", gap: 4 }}
        >
          Description
          <InfoTooltip
            label="About asset description"
            content="The description is used as the default “alt” text for the image."
          />
        </Label>
        <TextArea
          id="asset-manager-description"
          readOnly={authPermit === "view" || canSaveChanges === false}
          placeholder='Enter "alt" text'
          rows={1}
          maxRows={6}
          autoGrow
          value={description}
          onChange={setDescription}
        />
      </PanelContent>

      <PanelContent as={Grid} css={{ gap: 4 }}>
        <Label htmlFor="asset-manager-id">ID</Label>
        <InputField
          id="asset-manager-id"
          readOnly
          value={id}
          suffix={
            <Flex justify="center" css={{ paddingInline: theme.spacing[2] }}>
              <CopyToClipboard text={id}>
                <SmallIconButton icon={<CopyIcon />} />
              </CopyToClipboard>
            </Flex>
          }
        />
      </PanelContent>

      <PanelContent as={Flex} justify="between">
        <Flex gap="1">
          {isImage && (
            <>
              {replaceError || onReplace === undefined ? (
                <Tooltip side="bottom" content={replaceError}>
                  <IconButton disabled>
                    <RefreshCcwIcon />
                  </IconButton>
                </Tooltip>
              ) : (
                <Tooltip side="bottom" content="Replace asset">
                  <IconButton aria-label="Replace asset" onClick={onReplace}>
                    <RefreshCcwIcon />
                  </IconButton>
                </Tooltip>
              )}
            </>
          )}
          {downloadError ? (
            <Tooltip side="bottom" content={downloadError}>
              <IconButton disabled>
                <DownloadIcon />
              </IconButton>
            </Tooltip>
          ) : (
            <Tooltip side="bottom" content="Download asset">
              <IconButton
                as="a"
                download={formatAssetName(asset)}
                href={getAssetUrl(asset, window.location.origin).href}
              >
                <DownloadIcon />
              </IconButton>
            </Tooltip>
          )}
        </Flex>
        {authPermit === "view" || isCollectionFile ? (
          <Tooltip
            side="bottom"
            content={
              isCollectionFile
                ? "This file is required by the collection."
                : "View mode. You can't delete assets."
            }
          >
            <Button disabled color="destructive" prefix={<TrashIcon />}>
              Delete
            </Button>
          </Tooltip>
        ) : usages.length === 0 ? (
          <Button color="destructive" onClick={onDelete} prefix={<TrashIcon />}>
            Delete
          </Button>
        ) : (
          <Button color="primary" onClick={onDelete}>
            Review & delete
          </Button>
        )}
      </PanelContent>
    </>
  );
};

export const AssetDeleteDialog = ({
  asset,
  open,
  onOpenChange,
}: {
  asset: Asset;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const usagesByAssetId = useStore($usagesByAssetId);
  const usages = usagesByAssetId.get(asset.id) ?? [];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent minWidth={360} aria-describedby={undefined}>
        <DialogTitle>Delete asset?</DialogTitle>
        <PanelContent as={Box}>
          <Text>Delete “{formatAssetName(asset)}”?</Text>
          {usages.length > 0 && (
            <>
              <Text css={{ marginTop: "1em", marginBottom: "1em" }}>
                This asset is used in the following places:
              </Text>
              <AssetUsagesList usages={usages} />
            </>
          )}
          <Flex justify="end" css={{ marginTop: theme.panel.paddingBlock }}>
            <Button
              autoFocus
              color="destructive"
              prefix={<TrashIcon />}
              onClick={() => deleteAssets([asset.id])}
            >
              Delete
            </Button>
          </Flex>
        </PanelContent>
      </DialogContent>
    </Dialog>
  );
};

export const AssetSettings = ({
  asset,
  open,
  onOpenChange,
  onDelete,
  onReplace,
  focusName = false,
  canRename = true,
  canMove = true,
  isCollectionFile = false,
  canSaveChanges = true,
  unavailableDestinationFolderIds,
  children,
}: {
  asset: Asset;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDelete?: () => void;
  onReplace?: () => void;
  focusName?: boolean;
  canRename?: boolean;
  canMove?: boolean;
  isCollectionFile?: boolean;
  canSaveChanges?: boolean;
  unavailableDestinationFolderIds?: ReadonlySet<string>;
  children: ReactNode;
}) => {
  const canSaveChangesRef = useRef(canSaveChanges);
  canSaveChangesRef.current = canSaveChanges;
  const canPersistChanges = (expectedAssetName = asset.name) => {
    if (canSaveChangesRef.current === false || $authPermit.get() === "view") {
      return false;
    }
    const currentProject = $project.get();
    const currentAsset = $assets.get().get(asset.id);
    return (
      currentProject?.id === asset.projectId &&
      currentAsset?.projectId === asset.projectId &&
      currentAsset.name === expectedAssetName
    );
  };
  const usagesByAssetId = useStore($usagesByAssetId);
  const usages = usagesByAssetId.get(asset.id) ?? [];
  const deleteAsset =
    onDelete === undefined
      ? undefined
      : () => {
          onOpenChange(false);
          onDelete();
        };
  const replaceAsset =
    onReplace === undefined
      ? undefined
      : () => {
          onOpenChange(false);
          onReplace();
        };
  return (
    <Popover modal open={open} onOpenChange={onOpenChange}>
      {usages.length === 0 && !isCollectionFile && (
        <AssetUsageIndicator
          role="img"
          aria-label="Unused asset"
          data-asset-thumbnail-indicator=""
        />
      )}
      <PopoverAnchor asChild>{children}</PopoverAnchor>
      <PopoverContent css={{ width: 250 }}>
        <PopoverTitle>Asset settings</PopoverTitle>
        <AssetSettingsContent
          asset={asset}
          usages={usages}
          onDelete={deleteAsset}
          onReplace={replaceAsset}
          focusName={focusName}
          canRename={canRename}
          canMove={canMove}
          isCollectionFile={isCollectionFile}
          canSaveChanges={canSaveChanges}
          canPersistChanges={canPersistChanges}
          unavailableDestinationFolderIds={unavailableDestinationFolderIds}
        />
      </PopoverContent>
    </Popover>
  );
};
