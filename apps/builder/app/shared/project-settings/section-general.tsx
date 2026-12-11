import { useId, useMemo, useRef, useState, useEffect } from "react";
import { useStore } from "@nanostores/react";
import {
  Grid,
  InputField,
  InfoTooltip,
  Label,
  PanelBanner,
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
  getProjectCustomCodeFindings,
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

const customCodeValidationDebounceMs = 250;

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
  const [validatedCode, setValidatedCode] = useState(
    () => projectSettings?.meta?.code ?? ""
  );
  const lastLocalCodeRef = useRef<string | undefined>(undefined);
  const siteNameId = useId();

  // Update meta when project settings load (important for dashboard mode)
  useEffect(() => {
    if (projectSettings?.meta) {
      setMeta(projectSettings.meta);
      if (projectSettings.meta.code !== lastLocalCodeRef.current) {
        setValidatedCode(projectSettings.meta.code ?? "");
      } else {
        lastLocalCodeRef.current = undefined;
      }
    }
  }, [projectSettings?.meta]);

  useEffect(() => {
    const nextCode = meta.code ?? "";
    if (nextCode === validatedCode) {
      return;
    }
    const timeoutId = window.setTimeout(() => {
      setValidatedCode(nextCode);
    }, customCodeValidationDebounceMs);
    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [meta.code, validatedCode]);

  const customCodeFindings = useMemo(
    () =>
      limitPrePublishAuditFindings(getProjectCustomCodeFindings(validatedCode)),
    [validatedCode]
  );
  const hasCustomCodeError = customCodeFindings.some(
    ({ severity }) => severity === "error"
  );

  const asset = assets.get(meta.faviconAssetId ?? "");
  const favIconUrl = asset ? `${asset.name}` : undefined;

  // Use projectId prop if available (dashboard mode), otherwise use project from store (builder mode)
  const effectiveProjectId = projectId ?? project?.id ?? "";

  const handleSave = <Name extends keyof ProjectMeta>(
    name: keyof ProjectMeta
  ) => {
    return (value: ProjectMeta[Name]) => {
      if (name === "code") {
        lastLocalCodeRef.current = typeof value === "string" ? value : "";
      }
      setMeta({ ...meta, [name]: value });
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
          value={meta.code ?? ""}
          onChange={handleSave("code")}
          onChangeComplete={(value) => {
            setValidatedCode(value);
            handleSave("code")(value);
          }}
        />
        {customCodeFindings.length > 0 && (
          <PanelBanner
            variant={hasCustomCodeError ? "error" : "warning"}
            role="status"
          >
            <Grid gap={1} css={{ maxHeight: 160, overflowY: "auto" }}>
              {customCodeFindings.map((finding, index) => (
                <Text key={`${finding.ruleId}-${finding.severity}-${index}`}>
                  {formatPrePublishAuditFinding(finding)}
                </Text>
              ))}
            </Grid>
          </PanelBanner>
        )}
      </Grid>
    </Grid>
  );
};
