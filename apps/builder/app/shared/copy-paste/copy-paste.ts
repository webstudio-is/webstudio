import { copyTextToClipboard } from "@webstudio-is/design-system";
import type { pageCopyFailure } from "@webstudio-is/project-build/transfer";
import { toastError } from "../error/toast-error";
import {
  $authTokenPermissions,
  $textEditingInstanceSelector,
} from "../nano-states";
import { instanceText, instanceJson } from "./plugin-instance";
import {
  pageText,
  copyFolderData,
  copyPageData,
  copyTemplateData,
  handlePastePage,
} from "./plugin-page";
import { html } from "./plugin-html";
import { jsx } from "./plugin-jsx";
import { markdown } from "./plugin-markdown";
import { webflow } from "./plugin-webflow/plugin-webflow";
import { designTokens } from "./plugin-design-tokens";
import {
  styleSource,
  copyTokenData,
  copyReusableStyleSourceData,
} from "./plugin-style-source";
import { builderApi } from "../builder-api";
import { readClipboardText } from "../clipboard";
import { $selectedInstance } from "../nano-states";
import { $dataSources, $instances, $resources } from "../sync/data-stores";
import { serverSyncStore } from "../sync/sync-stores";
import { findAvailableVariables } from "@webstudio-is/project-build/runtime";
import { validateDataVariableName } from "~/builder/shared/data-variable-utils";
import {
  deserializeVariable,
  isVariableClipboardData,
} from "./variable-clipboard";

const isTextEditing = (event: ClipboardEvent) => {
  // Text is edited on the Canvas using the default Canvas text editor settings.
  if ($textEditingInstanceSelector.get() != null) {
    return true;
  }

  // Text is edited inside an input, textarea, or contenteditable (i.e. codemirror editor) field.
  if (
    event.target instanceof HTMLInputElement ||
    event.target instanceof HTMLTextAreaElement ||
    (event.target instanceof HTMLElement &&
      event.target.closest("[contenteditable]"))
  ) {
    return true;
  }

  return false;
};

/**
 *
 * # Note:
 * validateClipboardEvent determines when to use default copy/paste behavior or if a WebStudio instance will be copied, pasted, or cut.
 * # How to test:
 * 1. Focus on an input in the style panel (width, style source) or name input in settings. Select the text, then copy and paste any instance in the Navigator tree or on the Canvas.
 * 2. Edit text in a paragraph on the Canvas. Select text (single or multiple lines), then press Cmd+X. The paragraph should not be deleted.
 * 3. Select text in a Builder panel, then select an instance in the Navigator. Press Cmd+C, then Cmd+V.
 **/
const validateClipboardEvent = (event: ClipboardEvent) => {
  if (event.clipboardData === null) {
    return false;
  }

  if (isTextEditing(event)) {
    return false;
  }

  // Allows native selection of text in the Builder panels.
  if (event.type === "copy") {
    const isInBuilderContext = window.self === window.top;
    const selection = window.getSelection();

    if (isInBuilderContext && selection && selection.isCollapsed === false) {
      return false;
    }
  }

  return validateCopyPermission();
};

const isCopyAllowed = () => $authTokenPermissions.get().canCopy !== false;

const validateCopyPermission = () => {
  if (isCopyAllowed() === false) {
    toastError("Copying has been disabled by the project owner");
    return false;
  }
  return true;
};

export type Plugin = {
  name: string;
  mimeType: string;
  onCopy?: () => undefined | string | Promise<undefined | string>;
  // Delete the source only after writeClipboard confirms the data was saved.
  onCut?: (
    writeClipboard: (data: string) => Promise<boolean>
  ) => undefined | Promise<undefined | string>;
  onPaste?: (data: string) => PasteResult | Promise<PasteResult>;
};

export type PasteResult =
  | { success: true; data: { handled: false } }
  | { success: true; data: { handled: true } }
  | {
      success: false;
      error: string;
      transfer?: ReturnType<typeof pageCopyFailure>;
    };

export const pasteIgnored: PasteResult = {
  success: true,
  data: { handled: false },
};

export const pasteHandled: PasteResult = {
  success: true,
  data: { handled: true },
};

const isPasteHandled = (result: PasteResult) =>
  result.success === false || result.data.handled;

const reportPasteResult = (result: PasteResult) => {
  if (result.success) {
    return;
  }
  if (result.transfer === undefined) {
    builderApi.toast.error(result.error);
    return;
  }
  builderApi.toast.error(result.error, {
    copyText: JSON.stringify(result.transfer),
  });
};

const textMimeType = "text/plain";

const variableClipboard: Plugin = {
  name: "variable",
  mimeType: textMimeType,
  onPaste: (text) => {
    if (isVariableClipboardData(text) === false) {
      return pasteIgnored;
    }
    const instance = $selectedInstance.get();
    if (!instance) {
      return pasteHandled;
    }
    try {
      const copied = deserializeVariable(
        text,
        instance.id,
        new Map(
          findAvailableVariables({
            startingInstanceId: instance.id,
            instances: $instances.get(),
            dataSources: $dataSources.get(),
          }).map((variable) => [variable.id, variable])
        )
      );
      const originalName = copied.variable.name;
      let suffix = 2;
      let error = validateDataVariableName(
        copied.variable.name,
        undefined,
        instance.id
      );
      while (error?.type === "duplicate") {
        copied.variable.name = `${originalName} ${suffix++}`;
        error = validateDataVariableName(
          copied.variable.name,
          undefined,
          instance.id
        );
      }
      if (error) {
        return { success: false, error: error.message };
      }
      if (copied.resource) {
        copied.resource.name = copied.variable.name;
      }
      serverSyncStore.createTransaction(
        [$dataSources, $resources],
        (dataSources, resources) => {
          dataSources.set(copied.variable.id, copied.variable);
          if (copied.resource) {
            resources.set(copied.resource.id, copied.resource);
          }
        }
      );
      return pasteHandled;
    } catch (error) {
      return {
        success: false,
        error:
          error instanceof Error ? error.message : "Unable to paste variable",
      };
    }
  },
};

const readClipboardData = (
  mimeTypes: Array<string>,
  clipboardData: null | DataTransfer
) => {
  const dataByMimeType = new Map<string, string>();
  for (const mimeType of mimeTypes) {
    if (dataByMimeType.has(mimeType) === false) {
      dataByMimeType.set(
        mimeType,
        clipboardData?.getData(mimeType).trim() ?? ""
      );
    }
  }
  return dataByMimeType;
};

let pasteClipboardText: undefined | ((text: string) => Promise<void>);

const registerPasteClipboardText = (
  handler: (text: string) => Promise<void>,
  signal: AbortSignal
) => {
  pasteClipboardText = handler;
  signal.addEventListener("abort", () => {
    if (pasteClipboardText === handler) {
      pasteClipboardText = undefined;
    }
  });
};

const validatePasteCommand = () => {
  if ($textEditingInstanceSelector.get() != null) {
    return false;
  }
  return validateCopyPermission();
};

const initPlugins = ({
  plugins,
  signal,
}: {
  plugins: Array<Plugin>;
  signal: AbortSignal;
}) => {
  const handleCopy = (event: ClipboardEvent) => {
    if (validateClipboardEvent(event) === false) {
      return;
    }

    for (const { mimeType, onCopy } of plugins) {
      const data = onCopy?.();

      if (data instanceof Promise) {
        event.preventDefault();
        void writeClipboardText(data).catch(() =>
          builderApi.toast.error(
            "Could not prepare the selected content for copying."
          )
        );
        break;
      }
      if (data) {
        // must prevent default, otherwise setData() will not work
        event.preventDefault();
        event.clipboardData?.setData(mimeType, data);
        break;
      }
    }
  };

  const handleCut = (event: ClipboardEvent) => {
    if (validateClipboardEvent(event) === false) {
      return;
    }
    for (const { onCut } of plugins) {
      const operation = onCut?.(writeClipboardText);
      if (operation !== undefined) {
        event.preventDefault();
        operation.catch(() => {
          builderApi.toast.error("Could not cut the selected content.");
        });
        break;
      }
    }
  };

  const pasteData = async (dataByMimeType: Map<string, string>) => {
    for (const { mimeType, onPaste } of plugins) {
      if (onPaste === undefined) {
        continue;
      }
      const data = dataByMimeType.get(mimeType);
      if (data === undefined || data === "") {
        continue;
      }
      const result = await onPaste(data);
      if (isPasteHandled(result)) {
        reportPasteResult(result);
        break;
      }
    }
  };

  const handlePaste = async (event: ClipboardEvent) => {
    if (validateClipboardEvent(event) === false) {
      return;
    }
    event.preventDefault();
    await pasteData(
      readClipboardData(
        plugins.map((plugin) => plugin.mimeType),
        event.clipboardData
      )
    );
  };

  const handlePasteText = async (text: string) => {
    if (validatePasteCommand() === false) {
      return;
    }
    await pasteData(new Map([[textMimeType, text.trim()]]));
  };

  document.addEventListener("copy", handleCopy, { signal });
  document.addEventListener("cut", handleCut, { signal });
  // Capture is required so we get the element before content-editable removes it
  // This way we can detect when we are inside content-editable and ignore the event
  document.addEventListener("paste", handlePaste, { capture: true, signal });
  registerPasteClipboardText(handlePasteText, signal);
};

export const initCopyPaste = ({ signal }: { signal: AbortSignal }) => {
  initPlugins({
    plugins: [
      variableClipboard,
      styleSource,
      pageText,
      instanceJson,
      instanceText,
      designTokens,
      jsx,
      html,
      markdown,
      webflow,
    ],
    signal,
  });
};

export const initCopyPasteForContentEditMode = ({
  signal,
}: {
  signal: AbortSignal;
}) => {
  const showUnsupportedCopyMessage = () => {
    builderApi.toast.info("This selection cannot be copied here.");
  };

  const showUnsupportedPasteMessage = () => {
    builderApi.toast.info("This clipboard data cannot be pasted here.");
  };

  const showCutDesignModeOnlyMessage = () => {
    builderApi.toast.info("Cutting is allowed in design mode only.");
  };

  const handleCopy = (event: ClipboardEvent) => {
    if (validateClipboardEvent(event) === false) {
      return;
    }
    const data = instanceText.onCopy?.();
    if (data instanceof Promise) {
      event.preventDefault();
      void writeClipboardText(data).catch(() => undefined);
      return;
    }
    if (data) {
      event.preventDefault();
      event.clipboardData?.setData(instanceText.mimeType, data);
      return;
    }
    showUnsupportedCopyMessage();
  };

  const handlePaste = async (event: ClipboardEvent) => {
    if (validateClipboardEvent(event) === false) {
      return;
    }
    const dataByMimeType = readClipboardData(
      [instanceJson.mimeType, instanceText.mimeType],
      event.clipboardData
    );
    const jsonData = dataByMimeType.get(instanceJson.mimeType);
    if (jsonData) {
      event.preventDefault();
      const result = await instanceJson.onPaste(jsonData);
      if (isPasteHandled(result)) {
        reportPasteResult(result);
        return;
      }
      showUnsupportedPasteMessage();
      return;
    }
    const textData = dataByMimeType.get(instanceText.mimeType);
    if (textData) {
      event.preventDefault();
      const result = await instanceText.onPaste(textData);
      if (isPasteHandled(result)) {
        reportPasteResult(result);
        return;
      }
      showUnsupportedPasteMessage();
      return;
    }
    showUnsupportedPasteMessage();
  };

  const handlePasteText = async (text: string) => {
    if (validatePasteCommand() === false) {
      return;
    }
    const textData = text.trim();
    if (textData === "") {
      showUnsupportedPasteMessage();
      return;
    }
    const result = await instanceText.onPaste(textData);
    if (isPasteHandled(result)) {
      reportPasteResult(result);
      return;
    }
    showUnsupportedPasteMessage();
  };

  const handleCut = (event: ClipboardEvent) => {
    if (validateClipboardEvent(event) === false) {
      return;
    }
    showCutDesignModeOnlyMessage();
  };

  document.addEventListener("copy", handleCopy, { signal });
  document.addEventListener("cut", handleCut, { signal });
  // Capture is required so we get the element before content-editable removes it
  // This way we can detect when we are inside content-editable and ignore the event
  document.addEventListener("paste", handlePaste, {
    capture: true,
    signal,
  });
  registerPasteClipboardText(handlePasteText, signal);
};

class EmptyClipboardWriteError extends Error {}

const writeAsyncClipboardText = (
  dataPromise: Promise<string | undefined>
): Promise<boolean> => {
  if (
    typeof navigator.clipboard?.write === "function" &&
    typeof ClipboardItem === "function"
  ) {
    let resolvedValue: string | undefined;
    let sourceError: unknown;
    let hasSourceError = false;
    const blobPromise = dataPromise.then(
      (value) => {
        if (!value || isCopyAllowed() === false) {
          throw new EmptyClipboardWriteError();
        }
        resolvedValue = value;
        return new Blob([value], { type: textMimeType });
      },
      (error) => {
        hasSourceError = true;
        sourceError = error;
        throw error;
      }
    );
    // Avoid unhandled rejection noise if clipboard.write settles without consuming the Blob promise.
    void blobPromise.catch(() => {});
    let writePromise: Promise<void>;
    try {
      writePromise = Promise.resolve(
        navigator.clipboard.write([
          new ClipboardItem({ [textMimeType]: blobPromise }),
        ])
      );
    } catch (error) {
      writePromise = Promise.reject(error);
    }
    return writePromise.then(
      () => true,
      async (writeError) => {
        if (hasSourceError) {
          throw sourceError;
        }
        if (writeError instanceof EmptyClipboardWriteError) {
          return false;
        }
        if (resolvedValue === undefined) {
          const value = await dataPromise;
          if (!value || isCopyAllowed() === false) {
            return false;
          }
          resolvedValue = value;
        }
        if (typeof navigator.clipboard?.writeText === "function") {
          await copyTextToClipboard(resolvedValue);
          return true;
        }
        throw writeError;
      }
    );
  }
  return dataPromise.then(async (value) => {
    if (value && isCopyAllowed()) {
      await copyTextToClipboard(value);
      return true;
    }
    return false;
  });
};

const writeClipboardText = (
  data: string | undefined | Promise<string | undefined>
): Promise<boolean> => {
  if (data instanceof Promise) {
    return writeAsyncClipboardText(data);
  }
  if (data && isCopyAllowed()) {
    return copyTextToClipboard(data).then(() => true);
  }
  return Promise.resolve(false);
};

// Public API for programmatic copy/paste/cut operations
export const copyInstance = () => {
  if (validateCopyPermission() === false) {
    return Promise.resolve(false);
  }
  return writeClipboardText(instanceText.onCopy?.());
};

export const copyToken = async (tokenId: string) => {
  if (validateCopyPermission() === false) {
    return false;
  }
  return writeClipboardText(copyTokenData(tokenId));
};

export const copyReusableStyleSource = async (
  styleSourceId: string,
  sourceType: "tag" | "local"
) => {
  if (validateCopyPermission() === false) {
    return false;
  }
  return writeClipboardText(
    copyReusableStyleSourceData(styleSourceId, sourceType)
  );
};

export const pasteStyleSource = async (data: string) => {
  const result = await styleSource.onPaste?.(data);
  if (result !== undefined) {
    reportPasteResult(result);
  }
};

export const copyPage = (pageId: string) => {
  if (validateCopyPermission() === false) {
    return Promise.resolve(false);
  }
  try {
    return writeClipboardText(copyPageData(pageId)).catch(() => {
      builderApi.toast.error(
        "Could not prepare the selected content for copying."
      );
      return false;
    });
  } catch {
    builderApi.toast.error(
      "Could not prepare the selected content for copying."
    );
    return Promise.resolve(false);
  }
};

export const copyFolder = (folderId: string) => {
  if (validateCopyPermission() === false) {
    return Promise.resolve(false);
  }
  try {
    return writeClipboardText(copyFolderData(folderId)).catch(() => {
      builderApi.toast.error(
        "Could not prepare the selected content for copying."
      );
      return false;
    });
  } catch {
    builderApi.toast.error(
      "Could not prepare the selected content for copying."
    );
    return Promise.resolve(false);
  }
};

export const copyTemplate = (templateId: string) => {
  if (validateCopyPermission() === false) {
    return Promise.resolve(false);
  }
  try {
    return writeClipboardText(copyTemplateData(templateId)).catch(() => {
      builderApi.toast.error(
        "Could not prepare the selected content for copying."
      );
      return false;
    });
  } catch {
    builderApi.toast.error(
      "Could not prepare the selected content for copying."
    );
    return Promise.resolve(false);
  }
};

export const pastePage = async (targetFolderId?: string) => {
  const text = await readClipboardText();
  if (text === undefined) {
    return false;
  }
  const result = await handlePastePage(text, targetFolderId);
  reportPasteResult(result);
  return isPasteHandled(result);
};

export const emitPaste = async () => {
  const text = await readClipboardText();
  if (text === undefined) {
    return;
  }
  await pasteClipboardText?.(text);
};

export const cutInstance = async () => {
  if (validateCopyPermission() === false) {
    return;
  }
  await instanceText.onCut?.(writeClipboardText);
};
