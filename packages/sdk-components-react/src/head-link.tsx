import {
  markServerCanonicalRendered,
  ReactSdkContext,
} from "@webstudio-is/react-sdk/runtime";
import {
  forwardRef,
  type ElementRef,
  type ComponentProps,
  useContext,
} from "react";
import { HeadSlotContext } from "./shared/head-slot-context";
import { XmlNode } from "./xml-node";

export const defaultTag = "link";

type LinkRel =
  | "alternate"
  | "author"
  | "canonical"
  | "dns-prefetch"
  | "help"
  | "icon"
  | "license"
  | "manifest"
  | "modulepreload"
  | "next"
  | "nofollow"
  | "noopener"
  | "noreferrer"
  | "opener"
  | "pingback"
  | "preconnect"
  | "prefetch"
  | "preload"
  | "prev"
  | "search"
  | "stylesheet"
  | "tag";

type LinkAs =
  | "audio"
  | "document"
  | "embed"
  | "fetch"
  | "font"
  | "image"
  | "object"
  | "script"
  | "style"
  | "track"
  | "video"
  | "worker";

const PROPS_ORDER = ["rel", "hrefLang", "href", "type", "as"] as const;

export const HeadLink = forwardRef<
  ElementRef<"div">,
  { rel?: LinkRel; as?: LinkAs } & ComponentProps<typeof defaultTag>
>(({ ...props }, ref) => {
  const sdkContext = useContext(ReactSdkContext);
  const { renderer } = sdkContext;
  const isInHeadSlot = useContext(HeadSlotContext);

  const propsSet = new Set([...PROPS_ORDER, ...Object.keys(props)]) as Set<
    keyof typeof props
  >;

  const cleanOrderedProps: Record<string, unknown> = {};

  for (const prop of propsSet) {
    if (prop in props && props[prop] !== undefined) {
      cleanOrderedProps[prop] = props[prop];
    }
  }

  if (renderer === undefined) {
    if (
      isInHeadSlot &&
      typeof cleanOrderedProps.rel === "string" &&
      cleanOrderedProps.rel.toLowerCase() === "canonical" &&
      typeof cleanOrderedProps.href === "string" &&
      cleanOrderedProps.href.trim().length > 0
    ) {
      markServerCanonicalRendered(sdkContext);
    }
    return <link {...cleanOrderedProps} />;
  }

  // HTML attributes are case-insensitive, but the convention is to use lowercase
  const htmlAttributes = Object.fromEntries(
    Object.entries(cleanOrderedProps).map(([key, value]) => [
      key?.toLowerCase(),
      value,
    ])
  );

  return <XmlNode tag={defaultTag} {...htmlAttributes} ref={ref} />;
});

HeadLink.displayName = "HeadLink";
