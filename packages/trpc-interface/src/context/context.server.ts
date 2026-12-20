import type { TrpcInterfaceClient } from "../shared/shared-router";
import type { Client } from "@webstudio-is/postgrest/index.server";
import type { PlanFeatures, Purchase } from "@webstudio-is/plans";
import type { ApiClient } from "../api-compatibility";

/**
 * All necessary parameters for Authorization
 */
type AuthorizationContext =
  | {
      type: "user";
      /**
       * userId of the current authenticated user
       */
      userId: string;
      sessionCreatedAt: number;
      /**
       * Has projectId in the tracked sessions
       */
      isLoggedInToBuilder: (projectId: string) => Promise<boolean>;
    }
  | {
      type: "token";
      /**
       * token URLSearchParams or hostname
       */
      authToken: string;

      /**
       * In case of authToken, this is the ownerId of the project
       */
      ownerId: string;
    }
  | {
      type: "service";
      /**
       * Allow service 2 service communications to skip authorization for view calls
       */
      isServiceCall: boolean;
    }
  | {
      type: "anonymous";
    };

type DomainContext = {
  domainTrpc: TrpcInterfaceClient["domain"];
};

// https://developers.entri.com/docs/install
type EntriContext = {
  entryApi: {
    getEntriToken: () => Promise<{
      token: string;
      applicationId: string;
    }>;
  };
};

type DeploymentContext = {
  deploymentTrpc: TrpcInterfaceClient["deployment"];
  env: {
    BUILDER_ORIGIN: string;
    GITHUB_REF_NAME: string;
    GITHUB_SHA: string | undefined;
    PUBLISHER_HOST: string;
  };
};

type TrpcCache = {
  setMaxAge: (path: string, value: number) => void;
  getMaxAge: (path: string) => number | undefined;
};

type PostgrestContext = {
  client: Client;
};

export type BuildSnapshotListEntry = {
  key: string;
  lastModified: Date;
};

export type BuildSnapshotListResult = {
  entries: BuildSnapshotListEntry[];
  isTruncated: boolean;
  lastKey: string | undefined;
};

export type BuildSnapshotObjectStore = {
  get: (key: string) => Promise<string | undefined>;
  putIfAbsent: (key: string, body: string) => Promise<void>;
  delete: (key: string) => Promise<void>;
  list?: (options: {
    prefix: string;
    maxKeys?: number;
    startAfter?: string;
  }) => Promise<BuildSnapshotListResult>;
  deleteMany?: (keys: readonly string[]) => Promise<void>;
};

export type BuildStorageContext = {
  store: BuildSnapshotObjectStore;
  writeEnabled: boolean;
  keyPrefix: string;
  gcEnabled?: boolean;
};

type ApiClientContext =
  | {
      type: ApiClient;
      version: string | undefined;
      contractVersion?: string;
    }
  | {
      type: "unknown";
      version: undefined;
      contractVersion?: undefined;
    };

/**
 * AppContext is a global context that is passed to all trpc/api queries/mutations
 * "authorization" is made inside the namespace because eventually there will be
 * logging parameters, potentially "request" cache, etc.
 */
export type AppContext = {
  authorization: AuthorizationContext;
  domain: DomainContext;
  deployment: DeploymentContext;
  entri: EntriContext;
  planFeatures: PlanFeatures;
  purchases: Array<Purchase>;
  apiClient: ApiClientContext;
  trpcCache: TrpcCache;
  postgrest: PostgrestContext;
  buildStorage?: BuildStorageContext;
  signal?: AbortSignal;
  createTokenContext: (token: string) => Promise<AppContext>;
  /**
   * Resolves plan features for a given user ID.
   * Use the shared plan helper when possible so repeated lookups are cached
   * consistently within the request.
   */
  getOwnerPlanFeatures: (userId: string) => Promise<PlanFeatures>;
};
