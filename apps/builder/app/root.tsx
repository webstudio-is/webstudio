// Our root outlet doesn't contain a layout because we have 2 types of documents: canvas and builder and we need to decide down the line which one to render, thre is no single root document.
import {
  Outlet,
  json,
  useLoaderData,
  type ShouldRevalidateFunction,
} from "@remix-run/react";
import { setEnv } from "@webstudio-is/feature-flags";
import env from "./env/env.server";
import { isBuildStorageSyncEnabled } from "./shared/build-storage-client.server";
import { setBuildStorageSyncAvailable } from "./shared/build-storage-capability";
import { useSetFeatures } from "./shared/use-set-features";

export const loader = () => {
  return json({
    featureFlags: env.FEATURE_FLAGS,
    buildStorageSyncAvailable: isBuildStorageSyncEnabled(env),
  });
};

export default function App() {
  const { featureFlags, buildStorageSyncAvailable } =
    useLoaderData<typeof loader>();
  setEnv(featureFlags);
  setBuildStorageSyncAvailable(buildStorageSyncAvailable);
  useSetFeatures();

  return <Outlet />;
}

export const shouldRevalidate: ShouldRevalidateFunction = () => {
  return false;
};
