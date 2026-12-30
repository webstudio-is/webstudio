import {
  ContentBlockIcon,
  ListViewIcon,
  PaintBrushIcon,
  SettingsIcon,
  AddTemplateInstanceIcon,
} from "@webstudio-is/icons/svg";
import { html } from "./__generated__/normalize.css";
import * as normalize from "./__generated__/normalize.css";
import type { WsComponentMeta } from "./schema/component-meta";
import type { Instance } from "./schema/instances";
import { tagProperty } from "./runtime";
import { tags } from "./__generated__/tags";
import { contentBlockSourceProp } from "./schema/content-block";

export const rootComponent = "ws:root";

const rootMeta: WsComponentMeta = {
  label: "Global root",
  icon: SettingsIcon,
  presetStyle: {
    html,
  },
};

export const elementComponent = "ws:element";
export const htmlTagDescription = "Choose the HTML tag for this element.";

const elementMeta: WsComponentMeta = {
  selectionReveal: { type: "native-option" },
  label: "Element",
  // convert [object Module] to [object Object] to enable structured cloning
  presetStyle: { ...normalize },
  initialProps: [tagProperty, "id", "class"],
  props: {
    [tagProperty]: {
      description: htmlTagDescription,
      type: "string",
      control: "tag",
      required: true,
      options: tags,
    },
  },
};

export const portalComponent = "Slot";

export const collectionComponent = "ws:collection";

export const collectionDescription =
  "Use Collection when an array or object from a resource or data variable should render repeated UI. Collection iterates the complete value and renders its child structure once for every item, exposing the current item and key to descendants.";

const collectionMeta: WsComponentMeta = {
  label: "Collection",
  description: collectionDescription,
  icon: ListViewIcon,
  contentModel: {
    category: "instance",
    children: ["instance"],
  },
  initialProps: ["data"],
  props: {
    data: {
      description:
        "Choose the array or object to repeat the Collection’s children for.",
      required: true,
      control: "json",
      type: "json",
    },
    item: {
      description:
        "The current value available to elements inside the Collection.",
      required: false,
      control: "text",
      type: "string",
    },
    itemKey: {
      description:
        "The current array index or object key available to elements inside the Collection.",
      required: false,
      control: "text",
      type: "string",
    },
  },
};

export const descendantComponent = "ws:descendant";

const descendantMeta: WsComponentMeta = {
  label: "Descendant",
  icon: PaintBrushIcon,
  contentModel: {
    category: "none",
    children: [],
  },
  // @todo infer possible presets
  presetStyle: {},
  initialProps: ["selector"],
  props: {
    selector: {
      description: "Choose which elements inside the parent to style.",
      required: true,
      type: "string",
      control: "select",
      options: [
        " p",
        " h1",
        " h2",
        " h3",
        " h4",
        " h5",
        " h6",
        " :where(strong, b)",
        " :where(em, i)",
        " a",
        " img",
        " blockquote",
        " code",
        " :where(ul, ol)",
        " li",
        " hr",
      ],
    },
  },
};

export const blockComponent = "ws:block";

export const blockBodyComponent = "ws:content-block-body";

export const blockTemplateComponent = "ws:block-template";

export const blockBodyMeta: WsComponentMeta = {
  category: "hidden",
  label: "Content Block Body",
  contentModel: {
    category: "none",
    children: ["instance"],
  },
};

export const blockTemplateMeta: WsComponentMeta = {
  icon: AddTemplateInstanceIcon,
  contentModel: {
    category: "none",
    children: ["instance"],
  },
};

const blockMeta: WsComponentMeta = {
  label: "Content Block",
  icon: ContentBlockIcon,
  contentModel: {
    category: "instance",
    children: [blockBodyComponent, blockTemplateComponent, "instance"],
    descendants: [blockBodyComponent],
  },
  initialProps: [contentBlockSourceProp],
  props: {
    [contentBlockSourceProp]: {
      type: "string",
      control: "file",
      label: "Source",
      description:
        "Create an .mdx file in Assets, then select or bind it here.",
      required: false,
      accept: ".mdx",
      contentMode: false,
    },
  },
};

export const coreMetas = {
  [rootComponent]: rootMeta,
  [elementComponent]: elementMeta,
  [collectionComponent]: collectionMeta,
  [descendantComponent]: descendantMeta,
  [blockComponent]: blockMeta,
  [blockBodyComponent]: blockBodyMeta,
  [blockTemplateComponent]: blockTemplateMeta,
};

// components with custom implementation
// should not be imported as react component
export const isCoreComponent = (component: Instance["component"]) =>
  component === rootComponent ||
  component === elementComponent ||
  component === collectionComponent ||
  component === descendantComponent ||
  component === blockComponent ||
  component === blockBodyComponent ||
  component === blockTemplateComponent;

export const isComponentDetachable = (component: Instance["component"]) =>
  component !== rootComponent &&
  component !== blockBodyComponent &&
  component !== blockTemplateComponent &&
  component !== descendantComponent;
