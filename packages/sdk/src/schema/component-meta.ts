import { z } from "zod";
import type { HtmlTags } from "html-tags";
import type { Simplify } from "type-fest";
import { styleValue, type CssProperty } from "@webstudio-is/css-engine";
import { propMeta, textContentPropMeta } from "./prop-meta";

export const presetStyleDecl = z.object({
  // State selector, e.g. :hover
  state: z.optional(z.string()),
  property: z.string(),
  value: styleValue,
});

export type PresetStyleDecl = Simplify<
  Omit<z.infer<typeof presetStyleDecl>, "property"> & {
    property: CssProperty;
  }
>;

export type PresetStyle<Tag extends HtmlTags = HtmlTags> = Partial<
  Record<Tag, PresetStyleDecl[]>
>;

export const componentCategories = [
  "general",
  "typography",
  "media",
  "animations",
  "data",
  "forms",
  "localization",
  "radix",
  "xml",
  "text",
  "other",
  "hidden",
  "internal",
] as const;

export type ComponentCategory = (typeof componentCategories)[number];

/**
 * Component palettes treat an omitted category as hidden. This keeps
 * structural components such as Body available to the runtime without
 * advertising them as user-insertable components.
 */
export const normalizeComponentCategory = (
  category: string | undefined
): ComponentCategory => {
  return (category ?? "hidden") as ComponentCategory;
};

export const shouldFilterComponentCategory = (
  category: string | undefined
): boolean => {
  const normalized = normalizeComponentCategory(category);
  return normalized === "hidden" || normalized === "internal";
};

export const componentState = z.object({
  selector: z.string(),
  label: z.string(),
});

export type ComponentState = z.infer<typeof componentState>;

/**
 * rich-text - can be edited as rich text
 * instance - other instances accepted
 * ComponentName - accept specific components with none category
 */
const componentContent = z.string() as z.ZodType<
  "instance" | "rich-text" | (string & {})
>;

export const contentModel = z.object({
  /*
   * instance - accepted by any parent with "instance" in children categories
   * none - accepted by parents with this component name in children categories
   */
  category: z.union([z.literal("instance"), z.literal("none")]),
  /**
   * enforce direct children of category or components
   */
  children: z.array(componentContent),
  /**
   * enforce descendants of category or components
   */
  descendants: z.array(componentContent).optional(),
});

export type ContentModel = z.infer<typeof contentModel>;

/** Temporary Builder prop overrides for the selected instance and its path. */
export const selectionReveal = z.discriminatedUnion("type", [
  // Native options use HTML value/text semantics and the closest select owner.
  z.object({ type: z.literal("native-option") }),
  z.object({
    type: z.literal("fixed"),
    // "self" addresses the instance declaring this rule.
    ancestor: z.string(),
    selectedOnly: z.boolean().optional(),
    prop: z.string(),
    value: z.union([z.string(), z.number(), z.boolean()]),
  }),
  z.object({
    type: z.literal("value"),
    ancestor: z.string(),
    prop: z.string(),
    source: z.string(),
  }),
]);

export const wsComponentMeta = z.object({
  category: z.enum(componentCategories).optional(),
  contentModel: contentModel.optional(),
  // when this field is specified component receives
  // prop with index of same components withiin specified ancestor
  // important to automatically enumerate collections without
  // naming every item manually
  indexWithinAncestor: z.optional(z.string()),
  /** Keep the Builder instance ID available for references in published components. */
  includeInstanceId: z.boolean().optional(),
  /** Make an instance's Navigator name available to the rendered component. */
  includeInstanceLabel: z.boolean().optional(),
  selectionReveal: selectionReveal.optional(),
  label: z.optional(z.string()),
  description: z.string().optional(),
  deprecated: z.boolean().optional(),
  icon: z.string().optional(),
  presetStyle: z.optional(z.record(z.string(), z.array(presetStyleDecl))),
  /** Selects the rendered HTML tag from a serializable component prop. */
  renderedTag: z
    .object({
      prop: z.string(),
      values: z.record(z.string(), z.string()),
      default: z.string(),
    })
    .optional(),
  /** Controls whether the Builder exposes the rendered tag's HTML attributes. */
  htmlAttributes: z.enum(["show", "hide"]).optional(),
  states: z.optional(z.array(componentState)),
  order: z.number().optional(),
  // properties and html attributes that will be always visible in properties panel
  initialProps: z.array(z.string()).optional(),
  props: z.record(z.string(), propMeta).optional(),
  // Editing metadata for authored text children; this is not a persisted prop.
  textContent: textContentPropMeta.optional(),
});

export type WsComponentMeta = Omit<
  z.infer<typeof wsComponentMeta>,
  "presetStyle"
> & {
  presetStyle?: PresetStyle;
};
