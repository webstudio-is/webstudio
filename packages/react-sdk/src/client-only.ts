import { type ReactNode, useSyncExternalStore } from "react";

const emptySubscribe = () => () => {};

export const useIsServer = () => {
  // https://tkdodo.eu/blog/avoiding-hydration-mismatches-with-use-sync-external-store
  return useSyncExternalStore(
    emptySubscribe,
    () => false,
    () => true
  );
};

export const ClientOnly = ({
  fallback,
  children,
}: {
  fallback?: ReactNode;
  children: ReactNode;
}) => {
  const isServer = useIsServer();
  if (isServer) {
    return fallback;
  }
  return children;
};
