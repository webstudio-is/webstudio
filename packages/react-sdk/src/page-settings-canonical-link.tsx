import { useContext } from "react";
import { defaultReactSdkContext, ReactSdkContext } from "./context";
import { markPageSetting, PageSettingsHead } from "./page-settings-head";

const isServer = typeof window === "undefined";
const serverCanonicalContexts = new WeakSet<object>();

export const markServerCanonicalRendered = (sdkContext: object) => {
  if (isServer && sdkContext !== defaultReactSdkContext) {
    serverCanonicalContexts.add(sdkContext);
  }
};

export const PageSettingsCanonicalLink = ({ href }: { href: string }) => {
  const sdkContext = useContext(ReactSdkContext);
  if (isServer && serverCanonicalContexts.has(sdkContext)) {
    return null;
  }
  return (
    <PageSettingsHead selector='link[rel="canonical"]'>
      <link ref={markPageSetting} rel="canonical" href={href} />
    </PageSettingsHead>
  );
};
