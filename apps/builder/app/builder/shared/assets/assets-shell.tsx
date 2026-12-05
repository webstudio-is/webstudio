import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type JSX,
  type ReactNode,
  type PointerEvent,
} from "react";
import {
  PanelContent,
  ContextMenu,
  ContextMenuTrigger,
  Flex,
  ScrollAreaNative,
  SearchField,
  theme,
  toast,
  cssVar,
} from "@webstudio-is/design-system";
import { autoScrollForElements } from "@atlaskit/pragmatic-drag-and-drop-auto-scroll/element";
import {
  acceptUploadType,
  groupFilesByAssetType,
  validateFiles,
} from "./asset-upload";
import { AssetPanelState } from "./asset-panel-state";
import { Separator } from "./separator";
import { combine } from "@atlaskit/pragmatic-drag-and-drop/combine";
import { containsFiles } from "@atlaskit/pragmatic-drag-and-drop/external/file";
import { dropTargetForExternal } from "@atlaskit/pragmatic-drag-and-drop/external/adapter";
import invariant from "tiny-invariant";
import type { ContainsSource } from "@atlaskit/pragmatic-drag-and-drop/dist/types/public-utils/external/native-types";
import { uploadAssets } from "./upload-assets";
import { startGlobalProgress } from "~/shared/global-progress";
import {
  createDroppedAssetFolderStructure,
  readDroppedAssetItems,
  type DroppedAssetItems,
} from "./directory-drop";
import { $assetFolders } from "~/shared/sync/data-stores";
import { createAssetFolderHierarchy, type AssetType } from "@webstudio-is/sdk";
import { executeRuntimeMutation } from "~/shared/instance-utils/data";
import { onNextTransactionComplete } from "~/shared/sync/project-queue";
import {
  IDLE,
  isBlockedByBackdrop,
  registerDrop,
  useExternalDragStateEffect,
  type ExternalMonitorDragState,
} from "./drag-monitor";

type AssetsShellProps = {
  filters?: JSX.Element;
  searchProps: ComponentProps<typeof SearchField>;
  children: JSX.Element;
  interactionOverlay?: JSX.Element;
  footer?: JSX.Element;
  type: AssetType;
  accept?: string;
  isEmpty: boolean;
  emptyMessage?: string;
  emptyContent?: JSX.Element;
  contentNotice?: ReactNode;
  folderId?: string;
  contextMenu?: JSX.Element;
  onContextMenu?: ComponentProps<typeof Flex>["onContextMenu"];
  onPointerDown?: (
    event: PointerEvent<HTMLElement>,
    listViewport: HTMLElement | null
  ) => void;
  onKeyDown?: ComponentProps<typeof Flex>["onKeyDown"];
  onElementChange?: (element: HTMLDivElement | null) => void;
  autoScrollOnElementDrag?: boolean;
  allowFolderDrop?: boolean;
  allowExternalDrop?: boolean;
};

const containsFilesOrUri = (parameter: ContainsSource) => {
  return (
    containsFiles(parameter) || parameter.source.types.includes("text/uri-list")
  );
};

const OVER = 2;
type DropTargetState = typeof IDLE | typeof OVER;

const normalizeUploadProgress = (value: number) =>
  Math.max(0, Math.min(1, (value - 10) / 85));

const filterValidDropFiles = (
  files: File[],
  type: AssetType,
  accept?: string
) =>
  validateFiles(files).filter((file) => {
    if (acceptUploadType(type, accept, file)) {
      return true;
    }

    console.warn(
      `Unsupported file dropped for type=${type}, accept=${accept} and file.type=${file.type}, file.name=${file.name}`
    );
    return false;
  });

const uploadDroppedFiles = async ({
  validFiles,
  folderId,
  onProgress,
  upload = uploadAssets,
}: {
  validFiles: File[];
  folderId?: string;
  onProgress?: (value: number) => void;
  upload?: typeof uploadAssets;
}) => {
  if (validFiles.length === 0) {
    return { attempted: 0, uploaded: 0 };
  }
  const groups = Array.from(groupFilesByAssetType(validFiles));
  const progressByGroup = new Map<AssetType, number>();
  const uploads = groups.map(([detectedType, filesOfType]) =>
    upload(
      detectedType,
      filesOfType,
      { folderId },
      {
        onProgress:
          onProgress === undefined
            ? undefined
            : (value) => {
                progressByGroup.set(
                  detectedType,
                  normalizeUploadProgress(value) * filesOfType.length
                );
                const completedWeight = Array.from(
                  progressByGroup.values()
                ).reduce((sum, current) => sum + current, 0);
                onProgress(
                  10 + Math.round((completedWeight / validFiles.length) * 85)
                );
              },
      }
    )
  );
  const results = await Promise.all(uploads);
  return {
    attempted: validFiles.length,
    uploaded: results.reduce((sum, result) => sum + result.size, 0),
  };
};

const readDroppedUrls = (items: readonly DataTransferItem[]) =>
  Promise.all(
    items
      .filter((item) => item.type === "text/uri-list")
      .map(
        (item) =>
          new Promise<URL>((resolve, reject) =>
            item.getAsString((str) => {
              try {
                resolve(new URL(str));
              } catch (error) {
                reject(error);
              }
            })
          )
      )
  );

const handleExternalAssetDrop = async (
  {
    droppedItemsPromise,
    droppedUrlsPromise,
    externalFiles,
    type,
    accept,
    folderId,
    allowFolderDrop,
  }: {
    droppedItemsPromise: Promise<DroppedAssetItems>;
    droppedUrlsPromise: Promise<URL[]>;
    externalFiles: File[];
    type: AssetType;
    accept?: string;
    folderId?: string;
    allowFolderDrop: boolean;
  },
  dependencies: {
    upload?: typeof uploadAssets;
    createFolder?: (name: string, parentId: string | undefined) => string;
    waitForNextTransaction?: () => Promise<void>;
  } = {}
) => {
  const upload = dependencies.upload ?? uploadAssets;
  const waitForNextTransaction =
    dependencies.waitForNextTransaction ??
    (() =>
      new Promise<void>((resolve, reject) => {
        onNextTransactionComplete(resolve, () =>
          reject(
            new Error("Failed to sync created asset folders before uploading")
          )
        );
      }));
  const progress = startGlobalProgress(10);
  let completed = false;
  try {
    const [droppedItems, droppedUrls] = await Promise.all([
      droppedItemsPromise,
      droppedUrlsPromise,
    ]);
    const droppedFiles =
      droppedItems.files.length === 0 && droppedItems.directories.length === 0
        ? externalFiles
        : droppedItems.files;
    let didCreateFolder = false;
    const rawFolderGroups = allowFolderDrop
      ? await createDroppedAssetFolderStructure({
          directories: droppedItems.directories,
          parentFolderId: folderId,
          getOrCreateFolder: (name, parentId) => {
            if (dependencies.createFolder !== undefined) {
              didCreateFolder = true;
              return dependencies.createFolder(name, parentId);
            }
            const hierarchy = createAssetFolderHierarchy($assetFolders.get());
            const existing = hierarchy.findByName({ name, parentId });
            if (existing !== undefined) {
              return existing.id;
            }
            didCreateFolder = true;
            const result = executeRuntimeMutation({
              id: "assetFolders.create",
              input: { name, parentId },
            });
            if (result === undefined) {
              throw new Error(`Unable to create asset folder "${name}"`);
            }
            return result.result.folderId;
          },
        })
      : [];

    if (allowFolderDrop === false && droppedItems.directories.length > 0) {
      toast.error("Folder upload is only available in Assets.");
    }

    const rootFiles = filterValidDropFiles(droppedFiles, type, accept);
    const folderGroups = rawFolderGroups
      .map(({ files, folderId: groupFolderId }) => ({
        folderId: groupFolderId,
        files: filterValidDropFiles(files, type, accept),
      }))
      .filter((group) => group.files.length > 0);
    const totalBatches =
      (rootFiles.length > 0 ? 1 : 0) +
      (droppedUrls.length > 0 ? 1 : 0) +
      folderGroups.length;
    const uploadBatchProgress = new Map<string, number>();
    const reportBatchProgress = (key: string, value: number) => {
      uploadBatchProgress.set(key, normalizeUploadProgress(value));
      const totalFraction = Array.from(uploadBatchProgress.values()).reduce(
        (sum, current) => sum + current,
        0
      );
      progress.set(
        10 + Math.round((totalFraction / Math.max(1, totalBatches)) * 85)
      );
    };
    const uploadFolderFiles = () =>
      Promise.all(
        folderGroups.map(({ files, folderId: groupFolderId }, index) =>
          uploadDroppedFiles({
            validFiles: files,
            folderId: groupFolderId,
            onProgress: (value) =>
              reportBatchProgress(`folder-${index}`, value),
            upload,
          })
        )
      );
    const pendingUploads: Promise<
      | { attempted: number; uploaded: number }
      | { attempted: number; uploaded: number }[]
    >[] = [
      uploadDroppedFiles({
        validFiles: rootFiles,
        folderId,
        onProgress: (value) => reportBatchProgress("root", value),
        upload,
      }),
      upload(
        type,
        droppedUrls,
        { folderId },
        {
          onProgress: (value) => reportBatchProgress("urls", value),
        }
      ).then((result) => ({
        attempted: droppedUrls.length,
        uploaded: result.size,
      })),
    ];
    if (didCreateFolder && folderGroups.length > 0) {
      pendingUploads.push(waitForNextTransaction().then(uploadFolderFiles));
    } else {
      pendingUploads.push(uploadFolderFiles());
    }
    const outcomes = (await Promise.all(pendingUploads)).flat();
    const attempted = outcomes.reduce(
      (sum, outcome) => sum + outcome.attempted,
      0
    );
    const uploaded = outcomes.reduce(
      (sum, outcome) => sum + outcome.uploaded,
      0
    );
    if (attempted === 0 || uploaded > 0) {
      progress.complete();
      completed = true;
    }
  } catch (error) {
    toast.error(error instanceof Error ? error.message : String(error));
  } finally {
    if (completed === false) {
      progress.fail();
    }
  }
};

export const AssetsShell = ({
  filters,
  searchProps,
  isEmpty,
  emptyMessage,
  emptyContent,
  contentNotice,
  children,
  interactionOverlay,
  footer,
  folderId,
  contextMenu,
  onContextMenu,
  onPointerDown,
  onKeyDown,
  onElementChange,
  autoScrollOnElementDrag = false,
  allowFolderDrop = false,
  allowExternalDrop = true,
  type,
  accept,
}: AssetsShellProps) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const externalFilesRef = useRef<File[]>([]);
  const listViewportRef = useRef<HTMLDivElement | null>(null);
  const [monitorState, setMonitorState] =
    useState<ExternalMonitorDragState>(IDLE);

  const [dropTargetState, setDropTargetState] = useState<DropTargetState>(IDLE);
  const dropMessage = allowExternalDrop
    ? allowFolderDrop
      ? "Drop files or folders here"
      : "Drop files here"
    : "Uploads are unavailable here";
  const dropDescription = allowExternalDrop
    ? allowFolderDrop
      ? "Drop files or folders from your computer into this panel."
      : "Drop files from anywhere into this panel."
    : undefined;
  const resolvedEmptyMessage = emptyMessage ?? dropMessage;

  useEffect(() => {
    const element = listViewportRef.current;
    if (element === null || autoScrollOnElementDrag === false) {
      return;
    }
    return autoScrollForElements({
      element,
      getAllowedAxis: () => "vertical",
    });
  }, [autoScrollOnElementDrag, isEmpty]);

  useExternalDragStateEffect((state) => {
    const element = ref.current;

    if (element == null || allowExternalDrop === false) {
      setMonitorState(IDLE);
      return;
    }

    if (state === IDLE) {
      setMonitorState(IDLE);
      return;
    }

    if (isBlockedByBackdrop(element)) {
      setMonitorState(IDLE);
      return;
    }

    setMonitorState(state);
  });

  /**
   * Allow URL drop for images only
   */
  const containsByType = type === "image" ? containsFilesOrUri : containsFiles;

  useEffect(() => {
    const element = ref.current;

    invariant(element);

    // Do not react if any dialog is opened above
    const isBlockedByBackdropCallback = (
      blocked: typeof containsByType,
      notBlocked: typeof containsByType
    ) => {
      return (parameter: ContainsSource) => {
        // Check if this element is the original element or its descendant
        return isBlockedByBackdrop(element)
          ? blocked(parameter)
          : notBlocked(parameter);
      };
    };

    return combine(
      dropTargetForExternal({
        element: element,
        canDrop: isBlockedByBackdropCallback(
          () => false,
          allowExternalDrop ? containsByType : () => false
        ),
        onDragEnter: () => setDropTargetState(OVER),
        onDragLeave: () => setDropTargetState(IDLE),
        onDrop: async ({ source }) => {
          registerDrop();
          setMonitorState(IDLE);
          setDropTargetState(IDLE);

          // The external adapter may expose the native DataTransferItemList.
          // Snapshot it before awaiting so all dropped files are retained.
          const droppedItemsPromise = readDroppedAssetItems(
            Array.from(source.items)
          );
          const droppedUrlsPromise =
            type === "image"
              ? readDroppedUrls(source.items)
              : Promise.resolve([]);
          const externalFiles = externalFilesRef.current;
          externalFilesRef.current = [];
          await handleExternalAssetDrop({
            droppedItemsPromise,
            droppedUrlsPromise,
            externalFiles,
            type,
            accept,
            folderId,
            allowFolderDrop,
          });
        },
      })
    );
  }, [
    accept,
    allowExternalDrop,
    allowFolderDrop,
    containsByType,
    folderId,
    type,
  ]);

  const dragState = Math.max(monitorState, dropTargetState);

  const shell = (
    <Flex
      ref={(element) => {
        ref.current = element;
        onElementChange?.(element);
      }}
      onPointerDown={(event) => onPointerDown?.(event, listViewportRef.current)}
      onContextMenu={onContextMenu}
      onDropCapture={(event) => {
        externalFilesRef.current = Array.from(event.dataTransfer?.files ?? []);
      }}
      onKeyDown={onKeyDown}
      direction="column"
      css={{
        overflow: "hidden",
        paddingBlock: theme.panel.paddingBlock,
        flex: 1,
        position: "relative",
      }}
    >
      <PanelContent as={Flex} gap="2" wrap="wrap" shrink={false}>
        <SearchField
          css={{ flexGrow: 1 }}
          {...searchProps}
          autoFocus
          placeholder="Search"
        />
        {filters}
      </PanelContent>
      <Separator />
      {contentNotice}
      {isEmpty ? (
        <Flex direction="column" css={{ flex: 1, position: "relative" }}>
          {emptyContent}
          <AssetPanelState
            overlay={emptyContent !== undefined}
            message={resolvedEmptyMessage}
            active={dragState === OVER}
            description={
              emptyMessage === undefined ? dropDescription : undefined
            }
          />
        </Flex>
      ) : (
        <ScrollAreaNative
          data-asset-manager-scroll-area=""
          ref={listViewportRef}
          style={{ overflowY: "auto" }}
          css={{
            display: "flex",
            flexDirection: "column",
            flex: 1,
            minHeight: 0,
          }}
        >
          {children}
        </ScrollAreaNative>
      )}
      {interactionOverlay}
      {footer}
      <Flex
        css={{
          position: "absolute",
          inset: 0,
          display: dragState !== IDLE && isEmpty === false ? "flex" : "none",
          backgroundColor: cssVar("--background-primary"),
          color:
            dragState === OVER
              ? cssVar("--foreground-primary")
              : cssVar("--foreground-secondary"),
        }}
      >
        <AssetPanelState
          message={dropMessage}
          description={dropDescription}
          active={dragState === OVER}
        />
      </Flex>
    </Flex>
  );

  if (contextMenu === undefined) {
    return shell;
  }

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{shell}</ContextMenuTrigger>
      {contextMenu}
    </ContextMenu>
  );
};

export const __testing__ = {
  handleExternalAssetDrop,
  readDroppedUrls,
};
