import {
  Button,
  cssVar,
  theme,
  Text,
  Tooltip,
  IconButton,
  Grid,
  InputField,
  styled,
  Flex,
  Link,
  SmallIconButton,
  NestedInputButton,
  Separator,
  toast,
} from "@webstudio-is/design-system";
import type { Project } from "@webstudio-is/project";
import {
  AlertIcon,
  CopyIcon,
  HelpIcon,
  InfoCircleIcon,
} from "@webstudio-is/icons";
import { CollapsibleDomainSection } from "./collapsible-domain-section";
import {
  Fragment,
  startTransition,
  useEffect,
  useOptimistic,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Entri } from "./entri";
import { nativeClient } from "~/shared/trpc/trpc-client";
import { useStore } from "@nanostores/react";
import { $publisherHost } from "~/shared/sync/data-stores";
import { $authPermit } from "~/shared/nano-states";
import { extractCname } from "./cname";
import { useEffectEvent } from "~/shared/hook-utils/effect-event";
import { DomainCheckbox } from "./domain-checkbox";
import { CopyToClipboard } from "~/shared/copy-to-clipboard";
import { getPublishStatusDisplay } from "./publish-status";
import { $currentSystem } from "~/shared/system";
import { getPublishUrl } from "./publish-url";
import type { SessionPublish } from "./session-publishes";
import { DomainStatusButton } from "./domain-status-button";

export type Domain = Project["domainsVirtual"][number];

const DAY_IN_MS = 24 * 60 * 60 * 1000;

const InputEllipsis = styled(InputField, {
  "&>input": {
    textOverflow: "ellipsis",
  },
});

export const getStatus = (projectDomain: Domain) =>
  projectDomain.verified
    ? (`VERIFIED_${projectDomain.status}` as const)
    : `UNVERIFIED`;

const shouldRefreshStatusOnOpen = ({
  initiallyOpen,
  projectDomain,
  canRefreshStatus,
}: {
  initiallyOpen: boolean;
  projectDomain: Domain;
  canRefreshStatus: boolean;
}) => {
  if (initiallyOpen || canRefreshStatus === false) {
    return false;
  }

  const status = getStatus(projectDomain);

  if (status === "VERIFIED_ACTIVE") {
    return false;
  }

  const timeSinceLastUpdateMs =
    Date.now() - new Date(projectDomain.updatedAt).getTime();

  if (status === "UNVERIFIED") {
    return !(timeSinceLastUpdateMs > DAY_IN_MS);
  }

  return true;
};

const getStatusText = (props: {
  projectDomain: Domain;
  isLoading: boolean;
}) => {
  const status = getStatus(props.projectDomain);

  let color = cssVar("--foreground-negative");
  let Icon = AlertIcon;
  let text: ReactNode = "Something went wrong";

  switch (status) {
    case "UNVERIFIED":
      text = "Status: Not verified";
      break;

    case "VERIFIED_INITIALIZING":
      text = "Status: Initializing CNAME";
      break;
    case "VERIFIED_PENDING":
      text = "Status: Waiting for CNAME propagation";
      break;
    case "VERIFIED_ACTIVE":
      color = cssVar("--foreground-secondary");
      Icon = InfoCircleIcon;
      text = "Status: Active, not published";

      if (props.projectDomain.latestBuildVirtual !== null) {
        const publishText = getPublishStatusDisplay(
          props.projectDomain.latestBuildVirtual
        );

        text = publishText.statusContent;
        color = publishText.color;
        Icon = publishText.Icon;
      }
      break;
    case "VERIFIED_ERROR":
      text = props.projectDomain.error ?? text;
      break;

    default:
      ((_value: never) => {
        /* exhaustive check */
      })(status);
      break;
  }

  return {
    color: props.isLoading ? cssVar("--foreground-secondary") : color,
    Icon,
    text: props.isLoading ? "Loading status..." : text,
  };
};

const StatusIcon = (props: {
  projectDomain: Domain;
  isLoading: boolean;
  latestPublish?: SessionPublish;
  onOpenReport?: (domain: string) => void;
}) => {
  const fallback = getStatusText(props);
  return (
    <DomainStatusButton
      domain={props.projectDomain.domain}
      buildId={props.projectDomain.latestBuildVirtual?.buildId}
      latestPublish={props.latestPublish}
      fallback={fallback}
      onOpenReport={() => props.onOpenReport?.(props.projectDomain.domain)}
    />
  );
};
const DomainItem = ({
  initiallyOpen,
  projectDomain,
  project,
  refresh,
  validatedDomains,
  onOpenReport,
  latestPublish,
}: {
  initiallyOpen: boolean;
  projectDomain: Domain;
  project: Project;
  refresh: () => Promise<void>;
  validatedDomains?: readonly string[];
  onOpenReport?: (domain: string) => void;
  latestPublish?: SessionPublish;
}) => {
  const status = getStatus(projectDomain);
  const authPermit = useStore($authPermit);
  const canRefreshStatus = authPermit === "own" || authPermit === "admin";

  const [isStatusLoading, setIsStatusLoading] = useState(() =>
    shouldRefreshStatusOnOpen({
      initiallyOpen,
      projectDomain,
      canRefreshStatus,
    })
  );

  const [isCheckStateInProgress, setIsCheckStateInProgress] =
    useOptimistic(false);

  const [isRemoveInProgress, setIsRemoveInProgress] = useOptimistic(false);

  const [isUnpublishInProgress, setIsUnpublishInProgress] =
    useOptimistic(false);

  const handleUnpublish = async () => {
    setIsUnpublishInProgress(true);
    const result = await nativeClient.domain.unpublish.mutate({
      projectId: projectDomain.projectId,
      domain: projectDomain.domain,
    });

    if (result.success === false) {
      toast.error(result.message);
      return;
    }

    await refresh();
    toast.success(result.message);
  };

  const handleRemoveDomain = async () => {
    setIsRemoveInProgress(true);
    const result = await nativeClient.domain.remove.mutate({
      projectId: projectDomain.projectId,
      domainId: projectDomain.domainId,
    });

    if (result.success === false) {
      toast.error(result.error);
      return;
    }

    await refresh();
  };

  const [verifyError, setVerifyError] = useState<string | undefined>(undefined);

  const handleVerify = useEffectEvent(async () => {
    setVerifyError(undefined);
    setIsCheckStateInProgress(true);

    let verified = false;

    try {
      const verifyResult = await nativeClient.domain.verify.mutate({
        projectId: projectDomain.projectId,
        domainId: projectDomain.domainId,
      });

      if (verifyResult.success === false) {
        setVerifyError(verifyResult.error);
        return false;
      }

      await refresh();
      verified = true;
      return true;
    } catch {
      return false;
    } finally {
      if (verified === false) {
        setIsStatusLoading(false);
        setIsCheckStateInProgress(false);
      }
    }
  });

  const [updateStatusError, setUpdateStatusError] = useState<
    string | undefined
  >(undefined);

  const handleUpdateStatus = useEffectEvent(
    async (mode: "automatic" | "manual" = "manual") => {
      setUpdateStatusError(undefined);
      setIsCheckStateInProgress(true);

      try {
        const updateStatusResult =
          await nativeClient.domain.updateStatus.mutate({
            projectId: projectDomain.projectId,
            domain: projectDomain.domain,
            mode,
          });

        if (updateStatusResult.success === false) {
          setUpdateStatusError(updateStatusResult.error);
          return;
        }

        await refresh();
      } finally {
        setIsStatusLoading(false);
        setIsCheckStateInProgress(false);
      }
    }
  );

  const onceRef = useRef(false);
  useEffect(() => {
    if (onceRef.current) {
      return;
    }
    onceRef.current = true;

    if (isStatusLoading === false) {
      return;
    }

    if (status === "UNVERIFIED") {
      startTransition(async () => {
        const verified = await handleVerify();
        if (verified) {
          await handleUpdateStatus("automatic");
        }
      });
      return;
    }
    startTransition(async () => {
      await handleUpdateStatus("automatic");
    });
  }, [status, isStatusLoading]);

  const domainStatus = getStatus(projectDomain);

  const { color, text } = getStatusText({
    projectDomain,
    isLoading: false,
  });

  const publisherHost = useStore($publisherHost);
  const currentSystem = useStore($currentSystem);
  const pageUrl = getPublishUrl({
    domain: projectDomain.domain,
    pathname: currentSystem.pathname,
  });
  const cname = extractCname(projectDomain.domain);
  const dnsRecords = [
    {
      type: "CNAME",
      host: cname,
      value: `${projectDomain.cname}.customers.${publisherHost}`,
      ttl: 300,
    } as const,
    {
      type: "TXT",
      host: cname === "@" ? "_webstudio_is" : `_webstudio_is.${cname}`,
      value: projectDomain.expectedTxtRecord,
      ttl: 300,
    } as const,
  ];

  return (
    <CollapsibleDomainSection
      prefix={
        <DomainCheckbox
          buildId={projectDomain.latestBuildVirtual?.buildId}
          defaultChecked={
            projectDomain.latestBuildVirtual == null ||
            projectDomain.latestBuildVirtual.buildId ===
              project.latestBuildVirtual?.buildId
          }
          validatedDomains={validatedDomains}
          domain={projectDomain.domain}
          disabled={domainStatus !== "VERIFIED_ACTIVE"}
          isCustomDomain
        />
      }
      initiallyOpen={initiallyOpen}
      title={projectDomain.domain}
      suffix={
        <Grid flow="column">
          <StatusIcon
            projectDomain={projectDomain}
            isLoading={isStatusLoading}
            onOpenReport={onOpenReport}
            latestPublish={latestPublish}
          />

          <CopyToClipboard
            text={pageUrl.toString()}
            copyText={
              <Text css={{ overflowWrap: "anywhere" }}>
                Copy link: {pageUrl.toString()}
              </Text>
            }
          >
            <IconButton type="button" tabIndex={-1}>
              <CopyIcon />
            </IconButton>
          </CopyToClipboard>
        </Grid>
      }
    >
      {status === "UNVERIFIED" && (
        <>
          <Button
            // oxlint-disable-next-line react-hooks/rules-of-hooks -- our useEffectEvent is a stable callback
            formAction={handleVerify}
            state={isCheckStateInProgress ? "pending" : undefined}
            css={{ width: "100%", flexShrink: 0, mt: theme.spacing[3] }}
          >
            Check status
          </Button>
        </>
      )}

      {status !== "UNVERIFIED" && (
        <>
          {updateStatusError && (
            <Text color="destructive">{updateStatusError}</Text>
          )}
          <Button
            // oxlint-disable-next-line react-hooks/rules-of-hooks -- our useEffectEvent is a stable callback
            formAction={() => handleUpdateStatus("manual")}
            state={isCheckStateInProgress ? "pending" : undefined}
            css={{ width: "100%", flexShrink: 0, mt: theme.spacing[3] }}
          >
            Check status
          </Button>
        </>
      )}

      {projectDomain.latestBuildVirtual && (
        <Button
          formAction={handleUnpublish}
          state={isUnpublishInProgress ? "pending" : undefined}
          color="destructive"
          css={{ width: "100%", flexShrink: 0 }}
        >
          Unpublish
        </Button>
      )}

      <Button
        formAction={handleRemoveDomain}
        state={isRemoveInProgress ? "pending" : undefined}
        color="destructive"
        css={{ width: "100%", flexShrink: 0 }}
      >
        Remove domain
      </Button>

      <Grid gap={2} css={{ mt: theme.spacing[5] }}>
        <Grid gap={1}>
          {status === "UNVERIFIED" && (
            <>
              {verifyError ? (
                <Text color="destructive">
                  Status: Failed to verify
                  <br />
                  {verifyError}
                </Text>
              ) : (
                <>
                  <Text color="destructive">Status: Not verified</Text>
                  <Text color="subtle">
                    Verification may take up to 24 hours but usually takes only
                    a few minutes.
                  </Text>
                </>
              )}
            </>
          )}

          {status !== "UNVERIFIED" && (
            <>
              <Text
                css={{ color, overflowWrap: "anywhere", userSelect: "text" }}
              >
                {text}
              </Text>
            </>
          )}
        </Grid>

        <Flex align="center" gap="1">
          <Text color="subtle">
            <strong>Connect your domain</strong>
          </Text>
          <Tooltip
            variant="wrapped"
            content={
              <Text>
                Visit the admin console of your domain registrar (the website
                you purchased your domain from) and create one CNAME record and
                one TXT record with the values shown below.{" "}
                <Link
                  color="inherit"
                  href="https://docs.webstudio.is/university/foundations/publishing-and-custom-domains"
                  target="_blank"
                  rel="noreferrer"
                >
                  Learn more.
                </Link>
              </Text>
            }
          >
            <SmallIconButton icon={<HelpIcon />} />
          </Tooltip>
        </Flex>

        <Grid
          gap={2}
          css={{ gridTemplateColumns: `${theme.spacing[18]} 1fr 1fr` }}
        >
          <Text color="subtle" variant="titles">
            TYPE
          </Text>
          <Text color="subtle" variant="titles">
            NAME
          </Text>
          <Text color="subtle" variant="titles">
            VALUE
          </Text>

          {dnsRecords.map((record, index) => (
            <Fragment key={index}>
              <InputEllipsis readOnly value={record.type} />
              <InputEllipsis
                readOnly
                value={record.host}
                suffix={
                  <CopyToClipboard text={record.host}>
                    <NestedInputButton type="button">
                      <CopyIcon />
                    </NestedInputButton>
                  </CopyToClipboard>
                }
              />
              <InputEllipsis
                readOnly
                value={record.value}
                suffix={
                  <CopyToClipboard text={record.value}>
                    <NestedInputButton type="button">
                      <CopyIcon />
                    </NestedInputButton>
                  </CopyToClipboard>
                }
              />
            </Fragment>
          ))}
        </Grid>

        <Grid
          gap={2}
          align={"center"}
          css={{
            gridTemplateColumns: `1fr auto 1fr`,
          }}
        >
          <Separator css={{ alignSelf: "unset" }} />
          <Text color="main">or</Text>
          <Separator css={{ alignSelf: "unset" }} />
        </Grid>

        <Entri
          dnsRecords={dnsRecords}
          domain={projectDomain.domain}
          onClose={() => {
            // Sometimes Entri modal dialog hangs even if it's successful,
            // until they fix that, we'll just refresh the status here on every onClose event
            if (status === "UNVERIFIED") {
              startTransition(async () => {
                // oxlint-disable-next-line react-hooks/rules-of-hooks -- our useEffectEvent is a stable callback
                const verified = await handleVerify();
                if (verified === false) {
                  return;
                }
                // oxlint-disable-next-line react-hooks/rules-of-hooks -- our useEffectEvent is a stable callback
                await handleUpdateStatus();
              });
              return;
            }
            startTransition(async () => {
              // oxlint-disable-next-line react-hooks/rules-of-hooks -- our useEffectEvent is a stable callback
              await handleUpdateStatus();
            });
          }}
        />
      </Grid>
    </CollapsibleDomainSection>
  );
};

type DomainsProps = {
  newDomains: Set<string>;
  domains: Domain[];
  refresh: () => Promise<void>;
  project: Project;
  validatedDomains?: readonly string[];
  onOpenReport?: (domain: string) => void;
  sessionPublishes?: SessionPublish[];
};

export const Domains = ({
  newDomains,
  domains,
  refresh,
  project,
  validatedDomains,
  onOpenReport,
  sessionPublishes = [],
}: DomainsProps) => {
  return (
    <>
      {domains.map((projectDomain) => (
        <DomainItem
          key={projectDomain.domain}
          projectDomain={projectDomain}
          initiallyOpen={newDomains.has(projectDomain.domain)}
          refresh={refresh}
          project={project}
          validatedDomains={validatedDomains}
          onOpenReport={onOpenReport}
          latestPublish={sessionPublishes.find(
            (item) =>
              item.target === "site" &&
              item.domains.includes(projectDomain.domain)
          )}
        />
      ))}
    </>
  );
};

export const __testing__ = { StatusIcon };
