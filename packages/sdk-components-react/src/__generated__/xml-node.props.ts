import type { PropMeta } from "@webstudio-is/sdk";

export const props: Record<string, PropMeta> = {
  href: {
    required: false,
    control: "text",
    type: "string",
    description: "Address of the hyperlink",
  },
  hreflang: {
    required: false,
    control: "text",
    type: "string",
    description: "Language of the linked resource",
  },
  rel: {
    required: false,
    control: "text",
    type: "string",
    description:
      "Relationship between the location in the document containing the hyperlink and the destination resource",
  },
  tag: {
    description: "Enter the XML element name.",
    required: false,
    control: "text",
    type: "string",
    defaultValue: "",
  },
  xmlns: {
    description:
      "Set the default XML namespace for this element and its children.",
    required: false,
    control: "text",
    type: "string",
  },
  "xmlns:xhtml": {
    description: "Set the namespace for elements with the xhtml prefix.",
    required: false,
    control: "text",
    type: "string",
  },
};
