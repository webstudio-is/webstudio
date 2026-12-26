import { useContext, useEffect, useState } from "react";
import { defaultReactSdkContext, ReactSdkContext } from "./context";
import { isElementRenderedWithReact } from "./page-settings-meta";

type PageSettingsCanonicalLinkProps = {
  href: string;
};

const isServer = typeof window === "undefined";
const serverCanonicalContexts = new WeakSet<object>();

export const markServerCanonicalRendered = (sdkContext: object) => {
  if (isServer && sdkContext !== defaultReactSdkContext) {
    serverCanonicalContexts.add(sdkContext);
  }
};

/**
 * Link canonical tag are deduplicated on the server using the HTMLRewriter interface,
 * and skipped directly during SSR when HeadSlot/HeadLink already rendered a canonical link.
 * To prevent React on the client from re-adding the removed link tag, we skip rendering them client-side.
 * This approach works because React retains server-rendered link tag as long as they are not re-rendered by the client.
 *
 * The following component behavior ensures this:
 * 1. On the server: Render link tag unless HeadSlot/HeadLink already rendered one in this render context.
 * 2. On the client: Before rendering, remove any link tag with the same `name` or `property` that were not rendered by Client React,
 *    and then proceed with rendering as usual.
 */
export const PageSettingsCanonicalLink = (
  props: PageSettingsCanonicalLinkProps
) => {
  const sdkContext = useContext(ReactSdkContext);
  const [localProps, setLocalProps] = useState<
    PageSettingsCanonicalLinkProps | undefined
  >();

  useEffect(() => {
    const selector = `head > link[rel="canonical"]`;
    let allLinks = document.querySelectorAll(selector);

    for (const meta of allLinks) {
      if (!isElementRenderedWithReact(meta)) {
        meta.remove();
      }
    }

    allLinks = document.querySelectorAll(selector);

    // Keep already client-rendered tags in sync when the same component
    // stays mounted across navigation (same route, different params).
    // Once this component renders its own tag, keep it in sync with props: a same-route navigation keeps it mounted.
    setLocalProps((current) =>
      allLinks.length === 0 || current !== undefined ? props : current
    );
  }, [props]);

  if (isServer) {
    if (serverCanonicalContexts.has(sdkContext)) {
      return;
    }
    return <link rel="canonical" {...props} />;
  }

  if (localProps === undefined) {
    // This method also works during hydration because React retains server-rendered tags
    // as long as they are not re-rendered by the client.
    return;
  }

  return <link rel="canonical" {...localProps} />;
};
