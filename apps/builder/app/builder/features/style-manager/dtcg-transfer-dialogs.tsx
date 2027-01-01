import { useMemo, useRef, useState } from "react";
import { useStore } from "@nanostores/react";
import {
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  DialogTitle,
  Flex,
  PanelContent,
  Select,
  Text,
  TextArea,
  cssVar,
  theme,
  toast,
} from "@webstudio-is/design-system";
import { CopyIcon, DownloadIcon, UploadIcon } from "@webstudio-is/icons";
import {
  exportStyleManagerDtcg,
  inspectDtcgDocument,
  planStyleManagerDtcgImport,
  type DtcgDocumentInspection,
} from "@webstudio-is/project-build/runtime";
import {
  $breakpoints,
  $projectSettings,
  $styleSourceSelections,
  $styleSources,
  $styles,
} from "~/shared/sync/data-stores";
import { $styleManagerSettings } from "~/shared/nano-states";
import { executeRuntimeMutation } from "~/shared/instance-utils/data";
import { resolveTokenConflicts } from "~/shared/resolve-token-conflicts";
import { STYLE_MANAGER_COPY } from "./style-manager-copy";

const collisionByResolution = {
  ours: "skip",
  theirs: "rename",
  merge: "overwrite",
} as const;

export const DtcgImportDialog = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [rawJson, setRawJson] = useState("");
  const [externalDocs, setExternalDocs] = useState<Record<string, unknown>>({});
  const [selectedSets, setSelectedSets] = useState<string[] | undefined>();
  const [importModes, setImportModes] = useState(true);
  const [contexts, setContexts] = useState<Record<string, string>>({});
  const [error, setError] = useState<string>();

  const parsedDoc = useMemo(() => {
    if (!rawJson.trim()) {
      return undefined;
    }
    try {
      return JSON.parse(rawJson) as unknown;
    } catch {
      return null;
    }
  }, [rawJson]);

  const inspection: DtcgDocumentInspection | undefined = useMemo(() => {
    if (parsedDoc === undefined) {
      return undefined;
    }
    if (parsedDoc === null) {
      return { kind: "invalid", error: "Invalid JSON syntax" };
    }
    return inspectDtcgDocument(parsedDoc, externalDocs);
  }, [parsedDoc, externalDocs]);

  const revision = useRef(0);
  const replaceDocument = (text: string) => {
    revision.current += 1;
    setError(undefined);
    setRawJson(text);
    setExternalDocs({});
    setSelectedSets(undefined);
    setContexts({});
  };

  const handleFilesSelected = async (files: File[]) => {
    if (files.length === 0) {
      return;
    }
    replaceDocument("");
    const current = revision.current;
    const loaded: Array<{ name: string; text: string; parsed: unknown }> = [];
    for (const file of files) {
      try {
        const text = await file.text();
        if (revision.current !== current) {
          return;
        }
        loaded.push({ name: file.name, text, parsed: JSON.parse(text) });
      } catch {
        if (revision.current === current) {
          setError(`Invalid JSON in ${file.name}`);
        }
        return;
      }
    }
    // Prefer a 2025.10 Resolver file as main document when multiple files are selected
    const mainFile =
      loaded.find(
        (item) =>
          typeof item.parsed === "object" &&
          item.parsed !== null &&
          (item.parsed as Record<string, unknown>).version === "2025.10" &&
          Array.isArray(
            (item.parsed as Record<string, unknown>).resolutionOrder
          )
      ) ?? loaded[0];
    const extras: Record<string, unknown> = {};
    for (const item of loaded) {
      if (item !== mainFile) {
        extras[item.name] = item.parsed;
      }
    }
    setRawJson(mainFile.text);
    setExternalDocs(extras);
  };

  const missingRequiredContexts = useMemo(() => {
    if (inspection?.kind !== "resolver" || importModes) {
      return [];
    }
    return inspection.modifiers.filter(
      (mod) => mod.requiresContext && !contexts[mod.name]
    );
  }, [inspection, importModes, contexts]);

  const canImport =
    parsedDoc !== undefined &&
    parsedDoc !== null &&
    inspection !== undefined &&
    inspection.kind !== "invalid" &&
    (inspection.kind !== "resolver" ||
      (inspection.missingReferences.length === 0 &&
        missingRequiredContexts.length === 0));

  const handleImport = async () => {
    if (!canImport || parsedDoc === undefined || parsedDoc === null) {
      return;
    }
    setError(undefined);
    try {
      const state = {
        breakpoints: $breakpoints.get(),
        styles: $styles.get(),
        styleSources: $styleSources.get(),
        styleSourceSelections: $styleSourceSelections.get(),
        projectSettings: $projectSettings.get() ?? { meta: {}, compiler: {} },
      };
      const baseInput = {
        document: parsedDoc,
        documents:
          Object.keys(externalDocs).length > 0 ? externalDocs : undefined,
        sets: selectedSets,
        importModes,
        contexts: Object.keys(contexts).length > 0 ? contexts : undefined,
      };
      const plan = planStyleManagerDtcgImport(state, baseInput);
      const resolution = await resolveTokenConflicts(
        plan.conflicts.map((conflict) => ({ tokenName: conflict.name }))
      );
      if (resolution === "cancel") {
        return;
      }
      const mutation = executeRuntimeMutation({
        id: "styleManager.importDtcg",
        input: {
          ...baseInput,
          collision: collisionByResolution[resolution],
        },
      });
      if (mutation) {
        const { importedVariables, importedTokens, createdModes } =
          mutation.result.counts;
        toast.success(
          `Imported ${importedVariables} variables, ${importedTokens} tokens, ${createdModes} modes.`
        );
        onOpenChange(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not import DTCG.");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent width={560}>
        <DialogTitle>{STYLE_MANAGER_COPY.dtcg.importTitle}</DialogTitle>
        <PanelContent as={Flex} direction="column" gap="3">
          <Flex gap="2" align="center">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              multiple
              style={{ display: "none" }}
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = "";
                handleFilesSelected(files);
              }}
            />
            <Button
              type="button"
              prefix={<UploadIcon />}
              onClick={() => fileInputRef.current?.click()}
            >
              {STYLE_MANAGER_COPY.dtcg.chooseFiles}
            </Button>
          </Flex>
          <TextArea
            aria-label={STYLE_MANAGER_COPY.dtcg.importTitle}
            rows={8}
            value={rawJson}
            onChange={replaceDocument}
          />
          {inspection?.kind === "invalid" && (
            <Text color="destructive">{inspection.error}</Text>
          )}
          {inspection?.kind === "resolver" && (
            <Flex direction="column" gap="2">
              {inspection.missingReferences.length > 0 && (
                <Text color="destructive">
                  Missing referenced files:{" "}
                  {inspection.missingReferences.join(", ")}
                </Text>
              )}
              {inspection.sets.length > 0 && (
                <Flex direction="column" gap="1">
                  <Text variant="titles">
                    {STYLE_MANAGER_COPY.dtcg.setsLabel}
                  </Text>
                  <Flex gap="2" wrap="wrap">
                    {inspection.sets.map((setName) => {
                      const activeSets = selectedSets ?? inspection.sets;
                      const checked = activeSets.includes(setName);
                      return (
                        <Flex
                          as="label"
                          key={setName}
                          align="center"
                          gap="1"
                          css={{ cursor: "pointer" }}
                        >
                          <Checkbox
                            checked={checked}
                            onCheckedChange={(nextChecked) => {
                              const next =
                                nextChecked === true
                                  ? Array.from(
                                      new Set([...activeSets, setName])
                                    )
                                  : activeSets.filter(
                                      (item) => item !== setName
                                    );
                              setSelectedSets(next);
                            }}
                          />
                          <Text>{setName}</Text>
                        </Flex>
                      );
                    })}
                  </Flex>
                </Flex>
              )}
              {inspection.modifiers.length > 0 && (
                <Flex direction="column" gap="2">
                  <Flex
                    as="label"
                    align="center"
                    gap="1"
                    css={{ cursor: "pointer" }}
                  >
                    <Checkbox
                      checked={importModes}
                      onCheckedChange={(checked) =>
                        setImportModes(checked === true)
                      }
                    />
                    <Text>{STYLE_MANAGER_COPY.dtcg.importAsModes}</Text>
                  </Flex>
                  {!importModes &&
                    inspection.modifiers.map((modifier) => (
                      <Flex
                        key={modifier.name}
                        justify="between"
                        align="center"
                        gap="2"
                      >
                        <Text>
                          {modifier.name}
                          {modifier.requiresContext ? " *" : ""}
                        </Text>
                        <Select
                          aria-label={`${STYLE_MANAGER_COPY.dtcg.contextLabel} ${modifier.name}`}
                          options={modifier.contexts}
                          value={
                            contexts[modifier.name] ?? modifier.defaultContext
                          }
                          placeholder={STYLE_MANAGER_COPY.dtcg.contextLabel}
                          onChange={(value) =>
                            setContexts((prev) => ({
                              ...prev,
                              [modifier.name]: value,
                            }))
                          }
                        />
                      </Flex>
                    ))}
                </Flex>
              )}
            </Flex>
          )}
          {error && <Text color="destructive">{error}</Text>}
        </PanelContent>
        <DialogActions>
          <Button color="primary" disabled={!canImport} onClick={handleImport}>
            {STYLE_MANAGER_COPY.actions.import}
          </Button>
          <DialogClose>
            <Button color="ghost">{STYLE_MANAGER_COPY.actions.cancel}</Button>
          </DialogClose>
        </DialogActions>
      </DialogContent>
    </Dialog>
  );
};

export const DtcgExportDialog = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const settings = useStore($styleManagerSettings);
  const breakpoints = useStore($breakpoints);
  const styles = useStore($styles);
  const styleSources = useStore($styleSources);
  const styleSourceSelections = useStore($styleSourceSelections);
  const projectSettings = useStore($projectSettings);

  const [scope, setScope] = useState<"project" | "collections" | "modes">(
    "project"
  );
  const [format, setFormat] = useState<"auto" | "format" | "resolver">("auto");
  const [selectedCollectionIds, setSelectedCollectionIds] = useState<string[]>(
    []
  );
  const [selectedModeIds, setSelectedModeIds] = useState<string[]>([]);

  const exportResult = useMemo(() => {
    if (!open) {
      return undefined;
    }
    return exportStyleManagerDtcg(
      {
        breakpoints,
        styles,
        styleSources,
        styleSourceSelections,
        projectSettings: projectSettings ?? { meta: {}, compiler: {} },
      },
      {
        scope,
        format,
        collectionIds:
          scope === "collections" && selectedCollectionIds.length > 0
            ? selectedCollectionIds
            : undefined,
        modeIds:
          scope === "modes" && selectedModeIds.length > 0
            ? selectedModeIds
            : undefined,
      }
    );
  }, [
    open,
    breakpoints,
    styles,
    styleSources,
    styleSourceSelections,
    projectSettings,
    scope,
    format,
    selectedCollectionIds,
    selectedModeIds,
  ]);

  const jsonOutput = useMemo(
    () => (exportResult ? JSON.stringify(exportResult.document, null, 2) : ""),
    [exportResult]
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(jsonOutput);
      toast.success("Copied DTCG JSON.");
    } catch (error) {
      toast.error(String(error));
    }
  };

  const handleDownload = () => {
    const filename =
      exportResult?.format === "resolver"
        ? "tokens.resolver.json"
        : "tokens.json";
    const blob = new Blob([jsonOutput], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent width={580}>
        <DialogTitle>{STYLE_MANAGER_COPY.dtcg.exportTitle}</DialogTitle>
        <PanelContent as={Flex} direction="column" gap="3">
          <Flex gap="2">
            <Flex direction="column" gap="1" grow>
              <Text variant="titles">
                {STYLE_MANAGER_COPY.dtcg.exportScopeLabel}
              </Text>
              <Select<"project" | "collections" | "modes">
                aria-label={STYLE_MANAGER_COPY.dtcg.exportScopeLabel}
                options={["project", "collections", "modes"]}
                getLabel={(value: typeof scope) =>
                  STYLE_MANAGER_COPY.dtcg.exportScopes[value]
                }
                value={scope}
                onChange={setScope}
              />
            </Flex>
            <Flex direction="column" gap="1" grow>
              <Text variant="titles">
                {STYLE_MANAGER_COPY.dtcg.exportFormatLabel}
              </Text>
              <Select<"auto" | "format" | "resolver">
                aria-label={STYLE_MANAGER_COPY.dtcg.exportFormatLabel}
                options={["auto", "format", "resolver"]}
                getLabel={(value: typeof format) =>
                  STYLE_MANAGER_COPY.dtcg.exportFormats[value]
                }
                value={format}
                onChange={setFormat}
              />
            </Flex>
          </Flex>

          {scope === "collections" && settings.collections.length > 0 && (
            <Flex gap="2" wrap="wrap">
              {settings.collections.map((collection) => (
                <Flex
                  as="label"
                  key={collection.id}
                  align="center"
                  gap="1"
                  css={{ cursor: "pointer" }}
                >
                  <Checkbox
                    checked={selectedCollectionIds.includes(collection.id)}
                    onCheckedChange={(checked) => {
                      setSelectedCollectionIds((prev) =>
                        checked === true
                          ? [...prev, collection.id]
                          : prev.filter((id) => id !== collection.id)
                      );
                    }}
                  />
                  <Text>{collection.name}</Text>
                </Flex>
              ))}
            </Flex>
          )}

          {scope === "modes" && settings.modes.length > 0 && (
            <Flex gap="2" wrap="wrap">
              {settings.modes.map((mode) => (
                <Flex
                  as="label"
                  key={mode.id}
                  align="center"
                  gap="1"
                  css={{ cursor: "pointer" }}
                >
                  <Checkbox
                    checked={selectedModeIds.includes(mode.id)}
                    onCheckedChange={(checked) => {
                      setSelectedModeIds((prev) =>
                        checked === true
                          ? [...prev, mode.id]
                          : prev.filter((id) => id !== mode.id)
                      );
                    }}
                  />
                  <Text>
                    {mode.name}={mode.value}
                  </Text>
                </Flex>
              ))}
            </Flex>
          )}

          {exportResult && exportResult.warnings.length > 0 && (
            <Box
              css={{
                maxHeight: 110,
                overflowY: "auto",
                padding: theme.spacing[3],
                borderRadius: theme.borderRadius[4],
                border: `1px solid ${cssVar("--border-default")}`,
              }}
            >
              {exportResult.warnings.map((warning, index) => (
                <Text key={`${warning.property}:${index}`} color="subtle">
                  {warning.message}
                </Text>
              ))}
            </Box>
          )}

          <TextArea
            aria-label={STYLE_MANAGER_COPY.dtcg.exportTitle}
            rows={10}
            readOnly
            value={jsonOutput}
          />
        </PanelContent>
        <DialogActions>
          <Button
            color="primary"
            prefix={<DownloadIcon />}
            onClick={handleDownload}
          >
            {STYLE_MANAGER_COPY.actions.download}
          </Button>
          <Button prefix={<CopyIcon />} onClick={handleCopy}>
            {STYLE_MANAGER_COPY.actions.copy}
          </Button>
          <DialogClose>
            <Button color="ghost">{STYLE_MANAGER_COPY.actions.close}</Button>
          </DialogClose>
        </DialogActions>
      </DialogContent>
    </Dialog>
  );
};
