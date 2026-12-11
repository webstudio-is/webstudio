import { useId, useMemo, useState, useEffect } from "react";
import { linter, type Diagnostic } from "@codemirror/lint";
import { useStore } from "@nanostores/react";
import {
  Grid,
  InputField,
  InfoTooltip,
  Label,
  theme,
  Text,
  Separator,
  Button,
  css,
  Flex,
  IconButton,
  cssVar,
} from "@webstudio-is/design-system";
import { CopyIcon } from "@webstudio-is/icons";
import { getImageAttributes, wsImageLoader } from "@webstudio-is/image";
import {
  formatPrePublishAuditFinding,
  getProjectCustomCodeDiagnostics,
  getProjectCustomCodeValidation,
  limitPrePublishAuditFindings,
} from "@webstudio-is/project-build/runtime";
import type { ProjectMeta } from "@webstudio-is/sdk";
import { ImageControl } from "./image-control";
import { $assets, $project } from "~/shared/sync/data-stores";
import { $projectSettings } from "~/shared/sync/data-stores";
import { sectionSpacing } from "./utils";
import { CodeEditor } from "~/shared/code-editor";
import { CopyToClipboard } from "~/shared/copy-to-clipboard";
import { executeRuntimeMutation } from "~/shared/instance-utils/data";

const imgStyle = css({
  objectFit: "contain",
  width: 72,
  height: 72,
  borderRadius: theme.borderRadius[4],
  borderWidth: 1,
  borderStyle: "solid",
  borderColor: cssVar("--border-default"),
});

const defaultMetaSettings: ProjectMeta = {
  siteName: "",
  faviconAssetId: "",
  code: "",
};

const customCodeLintDelayMs = 250;

export const getCustomCodeEditorDiagnostics = (code: string): Diagnostic[] => {
  const diagnostics = getProjectCustomCodeDiagnostics(code);
  const rangeByFinding = new Map(
    diagnostics.map(({ finding, from, to }) => [finding, { from, to }])
  );
  return limitPrePublishAuditFindings(
    diagnostics.map(({ finding }) => finding)
  ).map((finding) => {
    const range = rangeByFinding.get(finding) ?? { from: 0, to: code.length };
    return {
      from: range.from,
      to: range.to,
      severity: finding.severity,
      message: formatPrePublishAuditFinding(finding),
    };
  });
};

export const SectionGeneral = ({
  projectId,
  executeMutation = executeRuntimeMutation,
}: {
  projectId?: string;
  executeMutation?: typeof executeRuntimeMutation;
}) => {
  const projectSettings = useStore($projectSettings);
  const project = useStore($project);
  const assets = useStore($assets);
  const [meta, setMeta] = useState(
    () => projectSettings?.meta ?? defaultMetaSettings
  );
  const [hasCustomCodeError, setHasCustomCodeError] = useState(
    () =>
      getProjectCustomCodeValidation(projectSettings?.meta?.code).issues
        .length > 0
  );
  const siteNameId = useId();

  // Update meta when project settings load (important for dashboard mode)
  useEffect(() => {
    if (projectSettings?.meta) {
      setMeta(projectSettings.meta);
    }
  }, [projectSettings?.meta]);

  const customCodeExtensions = useMemo(
    () => [
      linter(
        (view) => {
          const diagnostics = getCustomCodeEditorDiagnostics(
            view.state.doc.toString()
          );
          setHasCustomCodeError(
            diagnostics.some(({ severity }) => severity === "error")
          );
          return diagnostics;
        },
        { delay: customCodeLintDelayMs }
      ),
    ],
    []
  );

  const asset = assets.get(meta.faviconAssetId ?? "");
  const favIconUrl = asset ? `${asset.name}` : undefined;

  // Use projectId prop if available (dashboard mode), otherwise use project from store (builder mode)
  const effectiveProjectId = projectId ?? project?.id ?? "";

  const handleSave = <Name extends keyof ProjectMeta>(
    name: keyof ProjectMeta
  ) => {
    return (value: ProjectMeta[Name]) => {
      setMeta((current) => ({ ...current, [name]: value }));
      executeMutation({
        id: "projectSettings.update",
        input: { meta: { [name]: value } },
      });
    };
  };

  return (
    <Grid gap={2}>
      <Text variant="titles" css={sectionSpacing}>
        General
      </Text>

      <Grid gap={1} css={sectionSpacing}>
        <Flex gap={1} align="center">
          <Text variant="labels">Project ID:</Text>
          <Text userSelect="text">{effectiveProjectId}</Text>
          <CopyToClipboard text={effectiveProjectId} copyText="Copy ID">
            <IconButton aria-label="Copy ID">
              <CopyIcon aria-hidden />
            </IconButton>
          </CopyToClipboard>
        </Flex>
      </Grid>

      <Grid gap={1} css={sectionSpacing}>
        <Flex gap={1} align="center">
          <Label htmlFor={siteNameId}>Site name</Label>
          <InfoTooltip
            label="About site name"
            content="Used in search results and social previews."
          />
        </Flex>
        <InputField
          id={siteNameId}
          placeholder="Current site name"
          autoFocus={true}
          value={meta.siteName ?? ""}
          onChange={(event) => {
            handleSave("siteName")(event.target.value);
          }}
        />
      </Grid>

      <Grid gap={2} css={sectionSpacing} justify={"start"}>
        <Label>Favicon</Label>
        <Grid flow="column" gap={3}>
          <img
            className={imgStyle()}
            {...getImageAttributes({
              width: 72,
              height: 72,
              src: favIconUrl,
              loader: wsImageLoader,
            })}
          />

          <Grid gap={2}>
            <Text color="subtle">
              Upload a square image to display in browser tabs.
            </Text>
            <ImageControl onAssetIdChange={handleSave("faviconAssetId")}>
              <Button color="primary" css={{ justifySelf: "start" }}>
                Upload
              </Button>
            </ImageControl>
          </Grid>
        </Grid>
      </Grid>

      <Separator />

      <Grid gap={2} css={sectionSpacing}>
        <Label>Custom code</Label>
        <Text color="subtle">
          Custom code and scripts will be added at the end of the &lt;head&gt;
          tag to every page across the published project and will run{" "}
          <strong>only</strong> on the published site.
        </Text>
        <CodeEditor
          title="Custom code"
          lang="html"
          color={hasCustomCodeError ? "error" : undefined}
          invalid={hasCustomCodeError}
          languageExtensions={customCodeExtensions}
          value={meta.code ?? ""}
          onChange={handleSave("code")}
          onChangeComplete={handleSave("code")}
        />
      </Grid>
    </Grid>
  );
};
