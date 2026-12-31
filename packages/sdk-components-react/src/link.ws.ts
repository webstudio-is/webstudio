import type { PresetStyle, WsComponentMeta } from "@webstudio-is/sdk";
import { a } from "@webstudio-is/sdk/normalize.css";
import type { defaultTag } from "./link";
import { props } from "./__generated__/link.props";

const presetStyle = {
  a: [
    ...a,
    {
      property: "display",
      value: { type: "keyword", value: "inline-block" },
    },
  ],
} satisfies PresetStyle<typeof defaultTag>;

export const meta: WsComponentMeta = {
  deprecated: true,
  presetStyle,
  states: [{ label: "Current page", selector: "[aria-current=page]" }],
  initialProps: ["id", "class", "href", "target", "prefetch", "download"],
  props: {
    ...props,
    prefetch: {
      ...props.prefetch,
      description:
        "Choose when to load the destination’s data before visitors follow the link.",
    },
    preventScrollReset: {
      ...props.preventScrollReset,
      description: "Keep the current scroll position when following the link.",
    },
    reloadDocument: {
      ...props.reloadDocument,
      description: "Load the destination as a new document.",
    },
    replace: {
      ...props.replace,
      description: "Replace the current entry in the browser’s history.",
    },
    href: {
      type: "string",
      control: "url",
      required: false,
      contentMode: true,
    },
    target: {
      ...props.target!,
      description:
        "Choose where the link opens, such as the current tab or a new tab.",
      contentMode: true,
    },
    download: {
      ...props.download!,
      contentMode: true,
    },
  },
};
