import { z } from "zod";
import { type StyleProperty, styleValue } from "@webstudio-is/css-engine";
import type { Simplify } from "type-fest";
import { canonicalizeModeIds } from "./style-manager";

export const cssVariableTypes = [
  "color",
  "dimension",
  "fontFamily",
  "fontWeight",
  "duration",
  "cubicBezier",
  "number",
  "strokeStyle",
  "border",
  "transition",
  "shadow",
  "gradient",
  "typography",
] as const;

export const cssVariableType = z.enum(cssVariableTypes);

export type CssVariableType = z.infer<typeof cssVariableType>;

export const styleDeclDtcgMeta = z.object({
  path: z.string().min(1).optional(),
  description: z.string().optional(),
  deprecated: z.union([z.boolean(), z.string()]).optional(),
  extensions: z.record(z.string(), z.unknown()).optional(),
});

export type StyleDeclDtcgMeta = z.infer<typeof styleDeclDtcgMeta>;

const styleDeclRaw = z
  .object({
    styleSourceId: z.string(),
    breakpointId: z.string(),
    state: z.optional(z.string()),
    modes: z
      .array(z.string().min(1))
      .transform((value) => {
        if (value.length === 0) {
          return undefined;
        }
        return canonicalizeModeIds(value);
      })
      .optional()
      .describe(
        "Optional mode IDs scoping this individual declaration to active mode condition(s)"
      ),
    // @todo can't figure out how to make property to be enum
    property: z.string(),
    value: styleValue,
    listed: z
      .boolean()
      .optional()
      .describe("Whether the style is from the Advanced panel"),
    type: cssVariableType
      .optional()
      .describe("Optional type metadata for CSS custom property definitions"),
    dtcg: styleDeclDtcgMeta
      .optional()
      .describe(
        "Optional DTCG metadata ($description, $deprecated, third-party $extensions, original path) preserved across round trips"
      ),
  })
  .refine(
    (declaration) =>
      declaration.type === undefined || declaration.property.startsWith("--"),
    {
      message:
        "Style declaration type metadata is only allowed on CSS custom property definitions",
      path: ["type"],
    }
  );

export type StyleDecl = Simplify<
  Omit<z.infer<typeof styleDeclRaw>, "property"> & {
    property: StyleProperty;
  }
>;
export const styleDecl = styleDeclRaw as z.ZodType<StyleDecl>;

export type StyleDeclKey = string;

export const getStyleDeclKey = (
  styleDecl: Omit<StyleDecl, "value">
): StyleDeclKey => {
  const baseKey = `${styleDecl.styleSourceId}:${styleDecl.breakpointId}:${
    styleDecl.property
  }:${styleDecl.state ?? ""}`;
  const canonicalModes = canonicalizeModeIds(styleDecl.modes);
  return canonicalModes.length === 0
    ? baseKey
    : `${baseKey}:modes=${canonicalModes.join(",")}`;
};

export const styles = z.map(z.string(), styleDecl);

export type Styles = Map<string, StyleDecl>;
