import { useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "@nanostores/react";
import {
  Box,
  Button,
  Checkbox,
  CheckboxAndLabel,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  DialogTitle,
  Flex,
  InputField,
  Label,
  PanelBanner,
  PanelContent,
  Radio,
  RadioAndLabel,
  RadioGroup,
  ScrollAreaNative,
  Select,
  Text,
  css,
  cssVar,
  theme,
} from "@webstudio-is/design-system";
import {
  $styleManager,
  $styleSourceSelections,
  $styleSources,
  $styles,
} from "~/shared/sync/data-stores";
import {
  createDefaultDtcgImportSelection,
  exportStyleManagerToDtcg,
  importDtcgStyleManager,
  inspectDtcgImportSource,
  planDtcgStyleManagerImport,
  type DtcgExportScope,
  type DtcgImportSelection,
} from "./dtcg-transfer";
import { STYLE_MANAGER_COPY } from "./style-manager-copy";
import { $styleManagerBaseBreakpointId } from "./style-manager-state";

const codePreviewStyle = css({
  fontFamily: theme.fonts.mono,
  fontSize: theme.deprecatedFontSize[2],
  backgroundColor: cssVar("--background-secondary"),
  border: `1px solid ${cssVar("--border-default")}`,
  borderRadius: theme.borderRadius[4],
  padding: theme.spacing[3],
  margin: 0,
  maxHeight: 220,
  overflow: "auto",
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
});

export type DtcgImportDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Optional preloaded JSON payload for Storybook inspection. */
  initialDocument?: unknown;
  initialDocuments?: Record<string, unknown>;
};

const EMPTY_IMPORT_SELECTION: DtcgImportSelection = {
  selectedSetIds: [],
  selectedContexts: [],
  fixedContexts: {},
  customThemeNames: {},
  setDefaultAsActiveTheme: false,
};

export const DtcgImportDialog = ({
  open,
  onOpenChange,
  initialDocument,
  initialDocuments,
}: DtcgImportDialogProps) => {
  const styles = useStore($styles);
  const styleSources = useStore($styleSources);
  const styleSourceSelections = useStore($styleSourceSelections);
  const styleManager = useStore($styleManager);
  const baseBreakpointId = useStore($styleManagerBaseBreakpointId);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isOpenRef = useRef(open);
  isOpenRef.current = open;
  const fileReadRequestIdRef = useRef(0);
  const [primaryDoc, setPrimaryDoc] = useState<unknown>(initialDocument);
  const [extraDocs, setExtraDocs] = useState<Record<string, unknown>>(
    initialDocuments ?? {}
  );
  const [parseError, setParseError] = useState<string>();

  const inspection = useMemo(
    () =>
      primaryDoc === undefined
        ? undefined
        : inspectDtcgImportSource({
            document: primaryDoc,
            documents: extraDocs,
          }),
    [primaryDoc, extraDocs]
  );

  const [selection, setSelection] = useState<DtcgImportSelection>(() =>
    inspection === undefined
      ? EMPTY_IMPORT_SELECTION
      : createDefaultDtcgImportSelection(inspection)
  );

  // Reset transient file/parse/selection state whenever the dialog closes so reopening starts clean.
  const prevOpenRef = useRef(open);
  useEffect(() => {
    if (prevOpenRef.current && open === false) {
      fileReadRequestIdRef.current += 1;
      setPrimaryDoc(initialDocument);
      setExtraDocs(initialDocuments ?? {});
      setParseError(undefined);
      if (initialDocument === undefined) {
        setSelection(EMPTY_IMPORT_SELECTION);
      } else {
        setSelection(
          createDefaultDtcgImportSelection(
            inspectDtcgImportSource({
              document: initialDocument,
              documents: initialDocuments ?? {},
            })
          )
        );
      }
      if (fileInputRef.current !== null) {
        fileInputRef.current.value = "";
      }
    }
    prevOpenRef.current = open;
  }, [open, initialDocument, initialDocuments]);

  const plan = useMemo(() => {
    if (primaryDoc === undefined || inspection === undefined) {
      return undefined;
    }
    if (inspection.kind === "invalid") {
      return undefined;
    }
    return planDtcgStyleManagerImport({
      document: primaryDoc,
      documents: extraDocs,
      selection,
      styles,
      styleSources,
      styleSourceSelections,
      styleManager,
      breakpointId: baseBreakpointId,
      conflictResolution: "ours",
    });
  }, [
    primaryDoc,
    extraDocs,
    inspection,
    selection,
    styles,
    styleSources,
    styleSourceSelections,
    styleManager,
    baseBreakpointId,
  ]);

  const handleFilesSelected = async (files: ReadonlyArray<File>) => {
    if (files.length === 0) {
      return;
    }
    const requestId = ++fileReadRequestIdRef.current;
    setParseError(undefined);
    const parsedByPath: Record<string, unknown> = {};
    let resolverFile: unknown;
    let firstFile: unknown;

    for (const file of files) {
      try {
        const text = await file.text();
        if (
          requestId !== fileReadRequestIdRef.current ||
          isOpenRef.current === false
        ) {
          return;
        }
        const json = JSON.parse(text) as unknown;
        const key = file.webkitRelativePath || file.name;
        parsedByPath[file.name] = json;
        parsedByPath[key] = json;
        if (firstFile === undefined) {
          firstFile = json;
        }
        if (
          typeof json === "object" &&
          json !== null &&
          "version" in json &&
          (json as { version?: unknown }).version === "2025.10" &&
          "resolutionOrder" in json
        ) {
          resolverFile = json;
        }
      } catch {
        if (
          requestId !== fileReadRequestIdRef.current ||
          isOpenRef.current === false
        ) {
          return;
        }
        setPrimaryDoc(undefined);
        setExtraDocs({});
        setSelection(EMPTY_IMPORT_SELECTION);
        setParseError(`Invalid JSON in ${file.name}`);
        return;
      }
    }

    if (
      requestId !== fileReadRequestIdRef.current ||
      isOpenRef.current === false
    ) {
      return;
    }

    const nextPrimary = resolverFile ?? firstFile;
    setPrimaryDoc(nextPrimary);
    setExtraDocs(parsedByPath);
    if (nextPrimary !== undefined) {
      const nextInspection = inspectDtcgImportSource({
        document: nextPrimary,
        documents: parsedByPath,
      });
      setSelection(createDefaultDtcgImportSelection(nextInspection));
    }
  };

  const themeModifier =
    inspection?.kind === "resolver"
      ? inspection.modifiers.find(
          (item) => item.name === selection.themeModifierName
        )
      : undefined;
  const fixedModifiers =
    inspection?.kind === "resolver"
      ? inspection.modifiers.filter(
          (item) => item.name !== selection.themeModifierName
        )
      : [];

  const currentSiteThemeName = styleManager.themes.find(
    (themeItem) => themeItem.id === styleManager.activeThemeId
  )?.name;
  const wouldChangeActiveTheme =
    plan !== undefined &&
    plan.activeThemeName !== undefined &&
    plan.activeThemeName !== currentSiteThemeName;

  const canImport =
    parseError === undefined &&
    plan !== undefined &&
    plan.errors.length === 0 &&
    (plan.counts.baseCreate +
      plan.counts.baseConflicts +
      plan.counts.themeCreate +
      plan.counts.themeConflicts >
      0 ||
      wouldChangeActiveTheme);

  const unchangedBaseCount =
    plan === undefined
      ? 0
      : Math.max(0, plan.counts.baseSkip - plan.counts.baseConflicts);
  const unchangedThemeCount =
    plan === undefined
      ? 0
      : Math.max(0, plan.counts.themeSkip - plan.counts.themeConflicts);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent width={460}>
        <DialogTitle>{STYLE_MANAGER_COPY.dtcg.importTitle}</DialogTitle>
        <ScrollAreaNative css={{ maxHeight: "70vh" }}>
          <PanelContent as={Flex} direction="column" gap="3">
            <Flex align="center" gap="2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,.tokens,.tokens.json,.resolver.json"
                multiple
                style={{ display: "none" }}
                onChange={(event) => {
                  const selectedFiles =
                    event.target.files === null
                      ? []
                      : Array.from(event.target.files);
                  void handleFilesSelected(selectedFiles).finally(() => {
                    if (fileInputRef.current !== null) {
                      fileInputRef.current.value = "";
                    }
                  });
                }}
              />
              <Button
                color="neutral"
                onClick={() => fileInputRef.current?.click()}
              >
                {STYLE_MANAGER_COPY.dtcg.chooseFiles}
              </Button>
            </Flex>

            {parseError && (
              <PanelBanner variant="error">
                <Text>{parseError}</Text>
              </PanelBanner>
            )}

            {inspection?.kind === "invalid" && (
              <PanelBanner variant="error">
                <Text>{inspection.error}</Text>
              </PanelBanner>
            )}

            {inspection?.kind === "resolver" && (
              <>
                {inspection.sets.length > 0 && (
                  <Flex direction="column" gap="2">
                    <Label>{STYLE_MANAGER_COPY.dtcg.setsLabel}</Label>
                    <Flex gap="3" wrap="wrap">
                      {inspection.sets.map((setInfo) => {
                        const checked = selection.selectedSetIds.includes(
                          setInfo.id
                        );
                        const id = `dtcg-set-${setInfo.id}`;
                        return (
                          <CheckboxAndLabel key={setInfo.id}>
                            <Checkbox
                              id={id}
                              checked={checked}
                              onCheckedChange={() =>
                                setSelection((prev) => ({
                                  ...prev,
                                  selectedSetIds: checked
                                    ? prev.selectedSetIds.filter(
                                        (item) => item !== setInfo.id
                                      )
                                    : [...prev.selectedSetIds, setInfo.id],
                                }))
                              }
                            />
                            <Label htmlFor={id}>{setInfo.name}</Label>
                          </CheckboxAndLabel>
                        );
                      })}
                    </Flex>
                  </Flex>
                )}

                {inspection.modifiers.length > 0 && (
                  <Flex direction="column" gap="2">
                    <Label>{STYLE_MANAGER_COPY.dtcg.modifierLabel}</Label>
                    <Select
                      fullWidth
                      aria-label={STYLE_MANAGER_COPY.dtcg.modifierLabel}
                      options={inspection.modifiers.map((item) => item.name)}
                      value={selection.themeModifierName}
                      onChange={(nextModifierName) => {
                        const nextMod = inspection.modifiers.find(
                          (item) => item.name === nextModifierName
                        );
                        const nextFixed: Record<string, string> = {};
                        for (const mod of inspection.modifiers) {
                          if (mod.name === nextModifierName) {
                            continue;
                          }
                          const fallback =
                            selection.fixedContexts[mod.name] ??
                            mod.defaultContext ??
                            mod.contexts[0];
                          if (fallback !== undefined) {
                            nextFixed[mod.name] = fallback;
                          }
                        }
                        setSelection((prev) => ({
                          ...prev,
                          themeModifierName: nextModifierName,
                          selectedContexts: nextMod
                            ? [...nextMod.contexts]
                            : [],
                          fixedContexts: nextFixed,
                          setDefaultAsActiveTheme:
                            nextMod?.defaultContext !== undefined,
                        }));
                      }}
                    />
                  </Flex>
                )}

                {themeModifier !== undefined && (
                  <Flex direction="column" gap="2">
                    <Label>{STYLE_MANAGER_COPY.dtcg.contextsLabel}</Label>
                    <Flex direction="column" gap="2">
                      {themeModifier.contexts.map((contextName) => {
                        const checked =
                          selection.selectedContexts.includes(contextName);
                        const id = `dtcg-ctx-${contextName}`;
                        const plannedTheme = plan?.themes.find(
                          (item) => item.contextName === contextName
                        );
                        return (
                          <Flex key={contextName} direction="column" gap="1">
                            <CheckboxAndLabel>
                              <Checkbox
                                id={id}
                                checked={checked}
                                onCheckedChange={() =>
                                  setSelection((prev) => ({
                                    ...prev,
                                    selectedContexts: checked
                                      ? prev.selectedContexts.filter(
                                          (item) => item !== contextName
                                        )
                                      : [...prev.selectedContexts, contextName],
                                  }))
                                }
                              />
                              <Label htmlFor={id}>
                                {contextName}
                                {themeModifier.defaultContext === contextName
                                  ? " (default)"
                                  : ""}
                              </Label>
                            </CheckboxAndLabel>
                            {checked && plannedTheme?.invalidName && (
                              <InputField
                                aria-label={`Theme name for ${contextName}`}
                                color="error"
                                value={
                                  selection.customThemeNames[contextName] ??
                                  contextName
                                }
                                onChange={(event) =>
                                  setSelection((prev) => ({
                                    ...prev,
                                    customThemeNames: {
                                      ...prev.customThemeNames,
                                      [contextName]: event.target.value,
                                    },
                                  }))
                                }
                              />
                            )}
                          </Flex>
                        );
                      })}
                    </Flex>
                    {themeModifier.defaultContext !== undefined && (
                      <CheckboxAndLabel>
                        <Checkbox
                          id="dtcg-set-default-active"
                          checked={selection.setDefaultAsActiveTheme}
                          onCheckedChange={(next) =>
                            setSelection((prev) => ({
                              ...prev,
                              setDefaultAsActiveTheme: next === true,
                            }))
                          }
                        />
                        <Label htmlFor="dtcg-set-default-active">
                          {STYLE_MANAGER_COPY.dtcg.setDefaultTheme}
                        </Label>
                      </CheckboxAndLabel>
                    )}
                  </Flex>
                )}

                {fixedModifiers.length > 0 && (
                  <Flex direction="column" gap="2">
                    <Label>{STYLE_MANAGER_COPY.dtcg.otherModifiersLabel}</Label>
                    {fixedModifiers.map((mod) => (
                      <Flex key={mod.name} align="center" gap="2">
                        <Label css={{ minWidth: 80 }}>{mod.name}</Label>
                        <Box css={{ flexGrow: 1 }}>
                          <Select
                            fullWidth
                            aria-label={mod.name}
                            options={mod.contexts}
                            value={
                              selection.fixedContexts[mod.name] ??
                              mod.defaultContext ??
                              mod.contexts[0]
                            }
                            onChange={(nextValue) =>
                              setSelection((prev) => ({
                                ...prev,
                                fixedContexts: {
                                  ...prev.fixedContexts,
                                  [mod.name]: nextValue,
                                },
                              }))
                            }
                          />
                        </Box>
                      </Flex>
                    ))}
                  </Flex>
                )}
              </>
            )}

            {plan !== undefined && (
              <>
                {plan.errors.length > 0 && (
                  <PanelBanner variant="error">
                    <Flex direction="column" gap="1">
                      {plan.errors.map((errorText) => (
                        <Text key={errorText}>{errorText}</Text>
                      ))}
                    </Flex>
                  </PanelBanner>
                )}

                <Box
                  css={{
                    borderRadius: theme.borderRadius[4],
                    backgroundColor: cssVar("--background-secondary"),
                    padding: theme.spacing[3],
                  }}
                >
                  <Flex direction="column" gap="1">
                    <Text variant="titles">
                      CSS variables: +{plan.counts.baseCreate}
                      {unchangedBaseCount > 0
                        ? ` · skip ${unchangedBaseCount}`
                        : ""}
                    </Text>
                    {plan.kind === "resolver" && (
                      <Text variant="titles">
                        Themes: +{plan.counts.themeCreate}
                        {unchangedThemeCount > 0
                          ? ` · skip ${unchangedThemeCount}`
                          : ""}
                      </Text>
                    )}
                    {(plan.counts.baseConflicts > 0 ||
                      plan.counts.themeConflicts > 0) && (
                      <Text color="subtle">
                        Conflicts:{" "}
                        {plan.counts.baseConflicts + plan.counts.themeConflicts}
                      </Text>
                    )}
                  </Flex>
                </Box>
              </>
            )}
          </PanelContent>
        </ScrollAreaNative>
        <DialogActions>
          <Button
            color="primary"
            disabled={canImport === false}
            onClick={() => {
              if (primaryDoc === undefined || plan === undefined) {
                return;
              }
              onOpenChange(false);
              void importDtcgStyleManager({
                document: primaryDoc,
                documents: extraDocs,
                selection,
                breakpointId: baseBreakpointId,
              });
            }}
          >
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

export type DtcgExportDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialScope?: DtcgExportScope;
};

export const DtcgExportDialog = ({
  open,
  onOpenChange,
  initialScope = "project",
}: DtcgExportDialogProps) => {
  const styles = useStore($styles);
  const styleSources = useStore($styleSources);
  const styleSourceSelections = useStore($styleSourceSelections);
  const styleManager = useStore($styleManager);
  const baseBreakpointId = useStore($styleManagerBaseBreakpointId);

  const [scope, setScope] = useState<DtcgExportScope>(initialScope);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>(() =>
    styleManager.groups.map((group) => group.id)
  );
  const [selectedThemeIds, setSelectedThemeIds] = useState<string[]>(() =>
    styleManager.themes.map((themeItem) => themeItem.id)
  );
  const [copied, setCopied] = useState(false);

  // Sync scope/group/theme selections when reopening so newly created or deleted groups/themes stay accurate.
  const prevExportOpenRef = useRef(open);
  useEffect(() => {
    if (prevExportOpenRef.current === false && open) {
      setScope(initialScope);
      setSelectedGroupIds(styleManager.groups.map((group) => group.id));
      setSelectedThemeIds(styleManager.themes.map((themeItem) => themeItem.id));
      setCopied(false);
    }
    prevExportOpenRef.current = open;
  }, [open, initialScope, styleManager.groups, styleManager.themes]);

  const exportResult = useMemo(
    () =>
      exportStyleManagerToDtcg({
        scope,
        groupIds: selectedGroupIds,
        themeIds: selectedThemeIds,
        styles,
        styleSources,
        styleSourceSelections,
        styleManager,
        breakpointId: baseBreakpointId,
      }),
    [
      scope,
      selectedGroupIds,
      selectedThemeIds,
      styles,
      styleSources,
      styleSourceSelections,
      styleManager,
      baseBreakpointId,
    ]
  );

  const handleDownload = () => {
    const blob = new Blob([exportResult.json], {
      type:
        exportResult.format === "format"
          ? "application/design-tokens+json"
          : "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = exportResult.filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleCopy = async () => {
    await navigator.clipboard?.writeText(exportResult.json);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent width={460}>
        <DialogTitle>{STYLE_MANAGER_COPY.dtcg.exportTitle}</DialogTitle>
        <ScrollAreaNative css={{ maxHeight: "70vh" }}>
          <PanelContent as={Flex} direction="column" gap="3">
            <Flex direction="column" gap="2">
              <Label>{STYLE_MANAGER_COPY.dtcg.exportScopeLabel}</Label>
              <RadioGroup
                value={scope}
                onValueChange={(value) => setScope(value as DtcgExportScope)}
              >
                <Flex gap="4" wrap="wrap">
                  {(["project", "groups", "themes"] as const).map((item) => (
                    <RadioAndLabel key={item}>
                      <Radio id={`dtcg-export-${item}`} value={item} />
                      <Label htmlFor={`dtcg-export-${item}`}>
                        {STYLE_MANAGER_COPY.dtcg.exportScopes[item]}
                      </Label>
                    </RadioAndLabel>
                  ))}
                </Flex>
              </RadioGroup>
            </Flex>

            {scope === "groups" && (
              <Flex direction="column" gap="2">
                {styleManager.groups.length === 0 ? (
                  <Text color="subtle">{STYLE_MANAGER_COPY.empty.groups}</Text>
                ) : (
                  <Flex gap="3" wrap="wrap">
                    {styleManager.groups.map((group) => {
                      const checked = selectedGroupIds.includes(group.id);
                      const id = `dtcg-exp-group-${group.id}`;
                      return (
                        <CheckboxAndLabel key={group.id}>
                          <Checkbox
                            id={id}
                            checked={checked}
                            onCheckedChange={() =>
                              setSelectedGroupIds((prev) =>
                                checked
                                  ? prev.filter((item) => item !== group.id)
                                  : [...prev, group.id]
                              )
                            }
                          />
                          <Label htmlFor={id}>{group.name}</Label>
                        </CheckboxAndLabel>
                      );
                    })}
                  </Flex>
                )}
              </Flex>
            )}

            {scope === "themes" && (
              <Flex direction="column" gap="2">
                {styleManager.themes.length === 0 ? (
                  <Text color="subtle">{STYLE_MANAGER_COPY.empty.themes}</Text>
                ) : (
                  <Flex gap="3" wrap="wrap">
                    {styleManager.themes.map((themeItem) => {
                      const checked = selectedThemeIds.includes(themeItem.id);
                      const id = `dtcg-exp-theme-${themeItem.id}`;
                      return (
                        <CheckboxAndLabel key={themeItem.id}>
                          <Checkbox
                            id={id}
                            checked={checked}
                            onCheckedChange={() =>
                              setSelectedThemeIds((prev) =>
                                checked
                                  ? prev.filter((item) => item !== themeItem.id)
                                  : [...prev, themeItem.id]
                              )
                            }
                          />
                          <Label htmlFor={id}>{themeItem.name}</Label>
                        </CheckboxAndLabel>
                      );
                    })}
                  </Flex>
                )}
              </Flex>
            )}

            <Flex direction="column" gap="1">
              <Text variant="mono" color="subtle">
                {exportResult.filename} · {exportResult.exportedVariableCount}{" "}
                CSS{" "}
                {exportResult.exportedVariableCount === 1
                  ? "variable"
                  : "variables"}
                {exportResult.exportedThemeCount > 0
                  ? ` · ${exportResult.exportedThemeCount} ${
                      exportResult.exportedThemeCount === 1 ? "theme" : "themes"
                    }`
                  : ""}
                {exportResult.skippedNonVariableCount > 0
                  ? ` · ${exportResult.skippedNonVariableCount} non-variable omitted`
                  : ""}
              </Text>
              {exportResult.validationError && (
                <PanelBanner variant="warning">
                  <Text>{exportResult.validationError}</Text>
                </PanelBanner>
              )}
            </Flex>

            <pre className={codePreviewStyle()}>{exportResult.json}</pre>
          </PanelContent>
        </ScrollAreaNative>
        <DialogActions>
          <Button color="primary" onClick={handleDownload}>
            {STYLE_MANAGER_COPY.actions.download}
          </Button>
          <Button
            color="neutral"
            onClick={() => {
              void handleCopy();
            }}
          >
            {copied ? "Copied" : STYLE_MANAGER_COPY.actions.copy}
          </Button>
          <DialogClose>
            <Button color="ghost">{STYLE_MANAGER_COPY.actions.close}</Button>
          </DialogClose>
        </DialogActions>
      </DialogContent>
    </Dialog>
  );
};
