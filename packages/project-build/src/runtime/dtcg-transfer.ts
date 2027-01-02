import { z } from "zod";
import {
  cssTryParseValue,
  parseColor,
  parseCssValue,
  parseLinearGradient,
} from "@webstudio-is/css-data";
import {
  color as colorEngine,
  hyphenateProperty,
  isKeyframesProperty,
  toValue,
  type ShadowValue,
  type StyleValue,
} from "@webstudio-is/css-engine";
import { fontWeightNames } from "@webstudio-is/fonts";
import {
  ROOT_INSTANCE_ID,
  getRootLocalStyleSourceIds,
  cssVariableType,
  type CssVariableType,
  type StyleDecl,
  type StyleDeclDtcgMeta,
  type StyleSource,
} from "@webstudio-is/sdk";
import type { BuilderState } from "../state/builder-state";
import { isPlainRecord as isRecord } from "../shared/type-utils";
import type { BuilderRuntimeContext } from "./context";
import { throwBuilderRuntimeError } from "./errors";
import { createRuntimeMutationAccumulator } from "./mutation";
import { isBaseWidthBreakpoint } from "./breakpoints";
import { getUniqueNameWithSuffix, mapCssValueVariables } from "./style-utils";
import {
  createDesignTokens,
  getCssVariableRootTarget,
  setStyleSourceLock,
} from "./styles";
import {
  createStyleCollection,
  createVariableGroup,
  getStyleManagerSettings,
  inferCssVariableTypeFromValue,
  setStyleManagerDeclaration,
  updateStyleCollection,
  updateVariableGroup,
} from "./style-manager";

export const WEBSTUDIO_DTCG_EXTENSION_KEY =
  "is.webstudio.style-manager" as const;
export const WEBSTUDIO_DTCG_EXTENSION_VERSION = 1 as const;

const DTCG_FORMAT_SCHEMA_URL =
  "https://www.designtokens.org/schemas/2025.10/format.json";
const DTCG_RESOLVER_SCHEMA_URL =
  "https://www.designtokens.org/schemas/2025.10/resolver.json";

const supportedDtcgTypes = new Set<string>(cssVariableType.options);

const cssCalculationPattern =
  /\b(?:calc|clamp|min|max|color-mix|light-dark)\s*\(/i;

const escapeJsonPointer = (segment: string) =>
  segment.replaceAll("~", "~0").replaceAll("/", "~1");

const unescapeJsonPointer = (segment: string) =>
  segment.replaceAll("~1", "/").replaceAll("~0", "~");

const resolveJsonPointer = (root: unknown, pointer: string): unknown => {
  if (pointer === "#" || pointer === "") {
    return root;
  }
  if (pointer.startsWith("#/") === false) {
    return undefined;
  }
  let current: unknown = root;
  for (const encoded of pointer.slice(2).split("/")) {
    const segment = unescapeJsonPointer(encoded);
    if (Array.isArray(current)) {
      const idx = Number(segment);
      if (!Number.isInteger(idx) || idx < 0 || idx >= current.length) {
        return undefined;
      }
      current = current[idx];
      continue;
    }
    if (
      isRecord(current) === false ||
      Object.hasOwn(current, segment) === false
    ) {
      return undefined;
    }
    current = current[segment];
  }
  return current;
};

const isResolverDocument = (
  value: unknown
): value is Record<string, unknown> & {
  version: "2025.10";
  resolutionOrder: unknown[];
} =>
  isRecord(value) &&
  value.version === "2025.10" &&
  Array.isArray(value.resolutionOrder);

const isDtcgTokenNode = (value: unknown): boolean =>
  isRecord(value) &&
  ("$value" in value ||
    (Object.keys(value).every((key) => key.startsWith("$")) &&
      "$ref" in value));

const mergeDtcgTrees = (
  target: Record<string, unknown>,
  source: Record<string, unknown>
): Record<string, unknown> => {
  const result: Record<string, unknown> = { ...target };
  for (const [key, value] of Object.entries(source)) {
    const prev = result[key];
    result[key] =
      isRecord(prev) &&
      isRecord(value) &&
      !isDtcgTokenNode(prev) &&
      !isDtcgTokenNode(value)
        ? mergeDtcgTrees(prev, value)
        : value;
  }
  return result;
};

const normalizeExternalPath = (pathname: string) =>
  pathname.replace(/^(?:\.\/)+/, "");

const lookupExternalDocument = (
  pathname: string,
  documents: Record<string, unknown>
): unknown => {
  if (Object.hasOwn(documents, pathname)) {
    return documents[pathname];
  }
  const normalized = normalizeExternalPath(pathname);
  if (Object.hasOwn(documents, normalized)) {
    return documents[normalized];
  }
  const basename = normalized.split("/").at(-1);
  if (basename !== undefined && Object.hasOwn(documents, basename)) {
    return documents[basename];
  }
  return undefined;
};

const toCssVarNameFromPath = (tokenPath: string): `--${string}` => {
  const normalized = tokenPath
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return `--${normalized || "token"}`;
};

const toDtcgPathSegments = (
  property: string,
  storedPath?: string
): string[] => {
  if (storedPath !== undefined && storedPath.trim().length > 0) {
    const segments = storedPath
      .split(".")
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && !s.startsWith("$"));
    if (segments.length > 0) {
      return segments;
    }
  }
  const raw = property.startsWith("--") ? property.slice(2) : property;
  const segments = raw
    .split(/[.]+/)
    .map((s) => s.replace(/[{}.$]/g, "-").trim())
    .filter((s) => s.length > 0);
  return segments.length > 0 ? segments : ["token"];
};

const setNestedToken = (
  root: Record<string, unknown>,
  segments: readonly string[],
  tokenObject: Record<string, unknown>
) => {
  let cursor = root;
  for (let index = 0; index < segments.length - 1; index += 1) {
    const seg = segments[index];
    const existing = cursor[seg];
    if (isRecord(existing) && !isDtcgTokenNode(existing)) {
      cursor = existing;
    } else if (isRecord(existing) && isDtcgTokenNode(existing)) {
      // Promote colliding token into group's $root per DTCG 2025.10
      const promoted: Record<string, unknown> = { $root: existing };
      cursor[seg] = promoted;
      cursor = promoted;
    } else {
      const next: Record<string, unknown> = {};
      cursor[seg] = next;
      cursor = next;
    }
  }
  const leaf = segments[segments.length - 1];
  const existingLeaf = cursor[leaf];
  if (isRecord(existingLeaf) && !isDtcgTokenNode(existingLeaf)) {
    existingLeaf.$root = tokenObject;
  } else {
    cursor[leaf] = tokenObject;
  }
};

// ---------------------------------------------------------------------------
// Portable DTCG value conversion (Webstudio -> DTCG 2025.10)
// ---------------------------------------------------------------------------

const parseVarReferenceWithFallback = (
  cssText: string
): { targetProperty: `--${string}`; hasFallback: boolean } | undefined => {
  const ast = cssTryParseValue(cssText.trim());
  if (!ast || ast.type !== "Value" || ast.children.size !== 1) {
    return undefined;
  }
  const first = ast.children.first;
  if (
    !first ||
    first.type !== "Function" ||
    first.name.toLowerCase() !== "var"
  ) {
    return undefined;
  }
  const children = first.children.toArray();
  const ident = children.find((node) => node.type === "Identifier");
  if (!ident || ident.type !== "Identifier" || !ident.name.startsWith("--")) {
    return undefined;
  }
  const hasComma = children.some(
    (node) => node.type === "Operator" && node.value === ","
  );
  return {
    targetProperty: ident.name as `--${string}`,
    hasFallback: hasComma,
  };
};

const cssColorToDtcgValue = (
  cssText: string
): Record<string, unknown> | undefined => {
  const trimmed = cssText.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  try {
    const parsed = colorEngine.parse(trimmed);
    const srgb = colorEngine.to(parsed, colorEngine.sRGB);
    const [r, g, b] = srgb.coords;
    const alpha = typeof srgb.alpha === "number" ? srgb.alpha : 1;
    const clamp = (n: number | null) =>
      n === null || Number.isNaN(n) ? 0 : Math.min(1, Math.max(0, n));
    const toHexByte = (n: number) =>
      Math.round(n * 255)
        .toString(16)
        .padStart(2, "0");
    const cr = clamp(r);
    const cg = clamp(g);
    const cb = clamp(b);
    const hex = `#${toHexByte(cr)}${toHexByte(cg)}${toHexByte(cb)}`;
    return {
      colorSpace: "srgb",
      components: [
        Math.round(cr * 10000) / 10000,
        Math.round(cg * 10000) / 10000,
        Math.round(cb * 10000) / 10000,
      ],
      ...(alpha < 1 ? { alpha: Math.round(alpha * 10000) / 10000 } : {}),
      hex,
    };
  } catch {
    return undefined;
  }
};

const shadowToDtcg = (
  shadow: ShadowValue
): Record<string, unknown> | undefined => {
  const offsetX =
    shadow.offsetX.type === "unit" &&
    (shadow.offsetX.unit === "px" || shadow.offsetX.unit === "rem")
      ? { value: shadow.offsetX.value, unit: shadow.offsetX.unit }
      : undefined;
  const offsetY =
    shadow.offsetY.type === "unit" &&
    (shadow.offsetY.unit === "px" || shadow.offsetY.unit === "rem")
      ? { value: shadow.offsetY.value, unit: shadow.offsetY.unit }
      : undefined;
  const blur =
    shadow.blur === undefined
      ? { value: 0, unit: "px" }
      : shadow.blur.type === "unit" &&
          (shadow.blur.unit === "px" || shadow.blur.unit === "rem")
        ? { value: shadow.blur.value, unit: shadow.blur.unit }
        : undefined;
  const spread =
    shadow.spread === undefined
      ? { value: 0, unit: "px" }
      : shadow.spread.type === "unit" &&
          (shadow.spread.unit === "px" || shadow.spread.unit === "rem")
        ? { value: shadow.spread.value, unit: shadow.spread.unit }
        : undefined;
  const colorValue =
    shadow.color !== undefined
      ? cssColorToDtcgValue(toValue(shadow.color))
      : undefined;
  if (!offsetX || !offsetY || !blur || !spread || !colorValue) {
    return undefined;
  }
  return {
    color: colorValue,
    offsetX,
    offsetY,
    blur,
    spread,
    ...(shadow.position === "inset" ? { inset: true } : {}),
  };
};

const toDtcgPortableValue = ({
  type,
  cssText,
  value,
}: {
  type: CssVariableType;
  cssText: string;
  value: StyleValue;
}): unknown => {
  const trimmed = cssText.trim();
  if (cssCalculationPattern.test(trimmed)) {
    return undefined;
  }
  switch (type) {
    case "color":
      return cssColorToDtcgValue(trimmed);
    case "dimension": {
      const parsed =
        value.type === "unit" ? value : parseCssValue("margin-top", trimmed);
      if (
        parsed.type === "unit" &&
        (parsed.unit === "px" || parsed.unit === "rem")
      ) {
        return { value: parsed.value, unit: parsed.unit };
      }
      return undefined;
    }
    case "duration": {
      const parsed =
        value.type === "unit"
          ? value
          : parseCssValue("transition-duration", trimmed);
      const unitVal =
        parsed.type === "layers" && parsed.value.length === 1
          ? parsed.value[0]
          : parsed;
      if (
        unitVal?.type === "unit" &&
        (unitVal.unit === "ms" || unitVal.unit === "s")
      ) {
        return { value: unitVal.value, unit: unitVal.unit };
      }
      return undefined;
    }
    case "number": {
      if (value.type === "unit" && value.unit === "number") {
        return value.value;
      }
      if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(trimmed)) {
        return Number(trimmed);
      }
      return undefined;
    }
    case "fontFamily": {
      if (value.type === "fontFamily" && value.value.length > 0) {
        return value.value.length === 1 ? value.value[0] : value.value;
      }
      const parts = trimmed
        .split(",")
        .map((part) => part.trim().replace(/^["']|["']$/g, ""))
        .filter((part) => part.length > 0);
      if (parts.length === 0) {
        return undefined;
      }
      return parts.length === 1 ? parts[0] : parts;
    }
    case "fontWeight": {
      const numeric = Number(trimmed);
      if (Number.isFinite(numeric) && numeric >= 1 && numeric <= 1000) {
        return numeric;
      }
      const mapped = fontWeightNames.get(trimmed.toLowerCase());
      if (mapped !== undefined) {
        return Number(mapped);
      }
      return undefined;
    }
    case "cubicBezier": {
      const match = trimmed.match(
        /^cubic-bezier\(\s*([^,]+)\s*,\s*([^,]+)\s*,\s*([^,]+)\s*,\s*([^)]+)\s*\)$/i
      );
      if (!match) {
        return undefined;
      }
      const nums = match.slice(1).map(Number);
      if (
        nums.every(Number.isFinite) &&
        nums[0] >= 0 &&
        nums[0] <= 1 &&
        nums[2] >= 0 &&
        nums[2] <= 1
      ) {
        return nums;
      }
      return undefined;
    }
    case "strokeStyle": {
      const allowed = new Set([
        "solid",
        "dashed",
        "dotted",
        "double",
        "groove",
        "ridge",
        "outset",
        "inset",
      ]);
      if (allowed.has(trimmed.toLowerCase())) {
        return trimmed.toLowerCase();
      }
      return undefined;
    }
    case "shadow": {
      const parsed =
        value.type === "shadow" || value.type === "layers"
          ? value
          : parseCssValue("box-shadow", trimmed);
      if (parsed.type === "shadow") {
        return shadowToDtcg(parsed);
      }
      if (
        parsed.type === "layers" &&
        parsed.value.length > 0 &&
        parsed.value.every((layer) => layer.type === "shadow")
      ) {
        const converted = parsed.value
          .map((layer) => shadowToDtcg(layer as ShadowValue))
          .filter(
            (item): item is Record<string, unknown> => item !== undefined
          );
        if (converted.length !== parsed.value.length) {
          return undefined;
        }
        return converted.length === 1 ? converted[0] : converted;
      }
      return undefined;
    }
    case "gradient": {
      const parsed = parseLinearGradient(trimmed);
      if (!parsed || parsed.stops.length === 0) {
        return undefined;
      }
      const stops: Array<{ color: Record<string, unknown>; position: number }> =
        [];
      const count = parsed.stops.length;
      for (let index = 0; index < count; index += 1) {
        const stop = parsed.stops[index];
        const color = cssColorToDtcgValue(toValue(stop.color));
        if (!color) {
          return undefined;
        }
        let position = count === 1 ? 0 : index / (count - 1);
        if (stop.position?.type === "unit" && stop.position.unit === "%") {
          position = Math.min(1, Math.max(0, stop.position.value / 100));
        }
        stops.push({ color, position });
      }
      return stops;
    }
    case "border":
    case "transition":
    case "typography":
      return undefined;
  }
};

// ---------------------------------------------------------------------------
// DTCG -> CSS value conversion (Import)
// ---------------------------------------------------------------------------

const dtcgColorToCss = (value: unknown): string | undefined => {
  if (typeof value === "string") {
    return value.trim() || undefined;
  }
  if (isRecord(value) === false) {
    return undefined;
  }
  if (typeof value.hex === "string" && value.hex.trim().length > 0) {
    if (typeof value.alpha === "number" && value.alpha < 1) {
      const parsed = parseColor(value.hex.trim());
      if (parsed !== undefined) {
        return toValue({ ...parsed, alpha: value.alpha });
      }
    }
    return value.hex.trim();
  }
  const colorSpace = value.colorSpace;
  const components = value.components;
  if (
    typeof colorSpace === "string" &&
    Array.isArray(components) &&
    components.length === 3
  ) {
    const comps = components
      .map((c) => (c === "none" ? "none" : String(c)))
      .join(" ");
    const alpha =
      typeof value.alpha === "number" && value.alpha < 1
        ? ` / ${value.alpha}`
        : "";
    if (colorSpace === "srgb") {
      const r =
        typeof components[0] === "number" ? Math.round(components[0] * 255) : 0;
      const g =
        typeof components[1] === "number" ? Math.round(components[1] * 255) : 0;
      const b =
        typeof components[2] === "number" ? Math.round(components[2] * 255) : 0;
      return alpha ? `rgb(${r} ${g} ${b}${alpha})` : `rgb(${r}, ${g}, ${b})`;
    }
    if (
      colorSpace === "oklch" ||
      colorSpace === "oklab" ||
      colorSpace === "lab" ||
      colorSpace === "lch"
    ) {
      return `${colorSpace}(${comps}${alpha})`;
    }
    return `color(${colorSpace} ${comps}${alpha})`;
  }
  return undefined;
};

const dtcgDimensionOrDurationToCss = (value: unknown): string | undefined => {
  if (typeof value === "string") {
    return value.trim() || undefined;
  }
  if (
    isRecord(value) &&
    typeof value.value === "number" &&
    typeof value.unit === "string"
  ) {
    return `${value.value}${value.unit}`;
  }
  return undefined;
};

const dtcgValueToCss = (type: string | undefined, value: unknown): string => {
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (type === "color") {
    return dtcgColorToCss(value) ?? JSON.stringify(value);
  }
  if (type === "dimension" || type === "duration") {
    return dtcgDimensionOrDurationToCss(value) ?? JSON.stringify(value);
  }
  if (type === "fontFamily" && Array.isArray(value)) {
    return value
      .map((item) =>
        typeof item === "string" && /\s/.test(item) ? `"${item}"` : String(item)
      )
      .join(", ");
  }
  if (type === "cubicBezier" && Array.isArray(value) && value.length === 4) {
    return `cubic-bezier(${value.join(", ")})`;
  }
  if (type === "shadow") {
    const items = Array.isArray(value) ? value : [value];
    const shadows = items.flatMap((item) => {
      if (!isRecord(item)) {
        return [];
      }
      const ox = dtcgDimensionOrDurationToCss(item.offsetX) ?? "0px";
      const oy = dtcgDimensionOrDurationToCss(item.offsetY) ?? "0px";
      const blur = dtcgDimensionOrDurationToCss(item.blur) ?? "0px";
      const spread = dtcgDimensionOrDurationToCss(item.spread) ?? "0px";
      const color = dtcgColorToCss(item.color) ?? "black";
      return [
        `${item.inset ? "inset " : ""}${ox} ${oy} ${blur} ${spread} ${color}`,
      ];
    });
    if (shadows.length > 0) {
      return shadows.join(", ");
    }
  }
  if (type === "gradient" && Array.isArray(value)) {
    const stops = value.flatMap((stop) => {
      if (!isRecord(stop)) {
        return [];
      }
      const color = dtcgColorToCss(stop.color);
      if (!color) {
        return [];
      }
      const pos =
        typeof stop.position === "number"
          ? ` ${Math.round(stop.position * 10000) / 100}%`
          : "";
      return [`${color}${pos}`];
    });
    if (stops.length > 0) {
      return `linear-gradient(${stops.join(", ")})`;
    }
  }
  if (type === "border" && isRecord(value)) {
    const width = dtcgDimensionOrDurationToCss(value.width) ?? "1px";
    const style = typeof value.style === "string" ? value.style : "solid";
    const color = dtcgColorToCss(value.color) ?? "currentColor";
    return `${width} ${style} ${color}`;
  }
  if (type === "transition" && isRecord(value)) {
    const duration = dtcgDimensionOrDurationToCss(value.duration) ?? "0s";
    const timing =
      Array.isArray(value.timingFunction) && value.timingFunction.length === 4
        ? `cubic-bezier(${value.timingFunction.join(", ")})`
        : "ease";
    const delay = dtcgDimensionOrDurationToCss(value.delay) ?? "0s";
    return `all ${duration} ${timing} ${delay}`;
  }
  if (type === "typography" && isRecord(value)) {
    const weight = value.fontWeight !== undefined ? `${value.fontWeight} ` : "";
    const size = dtcgDimensionOrDurationToCss(value.fontSize) ?? "16px";
    const lineHeight =
      value.lineHeight !== undefined ? `/${value.lineHeight}` : "";
    const family = dtcgValueToCss(
      "fontFamily",
      value.fontFamily ?? "sans-serif"
    );
    return `${weight}${size}${lineHeight} ${family}`;
  }
  return JSON.stringify(value);
};

// ---------------------------------------------------------------------------
// Webstudio Extension Payload Schema (v1)
// ---------------------------------------------------------------------------

type WebstudioExtensionDeclaration = {
  property: string;
  cssValue: string;
  breakpoint?: string;
  state?: string;
  modes?: Array<{ name: string; value: string }>;
  type?: CssVariableType;
  dtcg?: StyleDeclDtcgMeta;
};

type WebstudioExtensionToken = {
  name: string;
  locked?: boolean;
  declarations: WebstudioExtensionDeclaration[];
};

type WebstudioExtensionPayload = {
  version: typeof WEBSTUDIO_DTCG_EXTENSION_VERSION;
  collections?: Array<{ name: string; tokenNames: string[] }>;
  variableGroups?: Array<{
    styleSource: string; // ":root" or token name
    name: string;
    variables: string[];
  }>;
  modes?: Array<{ name: string; value: string }>;
  siteModes?: Array<{ name: string; value: string }>;
  nonPortableVariables?: WebstudioExtensionDeclaration[];
  tokens?: WebstudioExtensionToken[];
};

export type DtcgExportWarning = {
  code: "non_portable_expression" | "uncertain_type" | "non_portable_value";
  property: string;
  styleSource: string;
  message: string;
};

export const dtcgExportInput = z.strictObject({
  scope: z.enum(["project", "collections"]).default("project"),
  collectionIds: z.array(z.string().min(1)).optional(),
  format: z.enum(["auto", "format", "resolver"]).default("auto"),
});

export type DtcgExportResult = {
  format: "format" | "resolver";
  document: Record<string, unknown>;
  warnings: DtcgExportWarning[];
  counts: {
    portableTokens: number;
    nonPortableVariables: number;
    exportedCollections: number;
    exportedWebstudioTokens: number;
  };
};

// ---------------------------------------------------------------------------
// Export Implementation
// ---------------------------------------------------------------------------

export const exportStyleManagerDtcg = (
  state: Pick<
    BuilderState,
    | "breakpoints"
    | "styles"
    | "styleSources"
    | "styleSourceSelections"
    | "styleManager"
  >,
  rawInput: z.input<typeof dtcgExportInput> = {}
): DtcgExportResult => {
  const input = dtcgExportInput.parse(rawInput);
  if (
    state.styles === undefined ||
    state.styleSources === undefined ||
    state.styleSourceSelections === undefined ||
    state.breakpoints === undefined
  ) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Style namespaces are missing"
    );
  }
  const settings = getStyleManagerSettings(state);
  const baseBreakpoint =
    Array.from(state.breakpoints.values()).find(isBaseWidthBreakpoint) ??
    Array.from(state.breakpoints.values())[0];
  const breakpointLabelById = new Map(
    Array.from(state.breakpoints.values()).map((bp) => [bp.id, bp.label])
  );
  const rootSourceIds = new Set(
    getRootLocalStyleSourceIds({
      styleSources: state.styleSources,
      styleSourceSelections: state.styleSourceSelections,
    })
  );
  const tokensById = new Map<string, Extract<StyleSource, { type: "token" }>>();
  for (const source of state.styleSources.values()) {
    if (source.type === "token") {
      tokensById.set(source.id, source);
    }
  }
  const legacyModes = settings.modes ?? [];
  const modeById = new Map(legacyModes.map((m) => [m.id, m]));

  // Select collections and tokens according to scope
  const selectedCollectionSet =
    input.scope === "collections"
      ? new Set(input.collectionIds ?? settings.collections.map((c) => c.id))
      : undefined;
  const selectedCollections =
    selectedCollectionSet !== undefined
      ? settings.collections.filter((c) => selectedCollectionSet.has(c.id))
      : settings.collections;

  // Deduplicate tokens across overlapping collections
  const includedTokenIds = new Set<string>();
  if (input.scope === "collections") {
    for (const collection of selectedCollections) {
      for (const tokenId of collection.tokenIds) {
        if (tokensById.has(tokenId)) {
          includedTokenIds.add(tokenId);
        }
      }
    }
  } else {
    for (const tokenId of tokensById.keys()) {
      includedTokenIds.add(tokenId);
    }
  }

  const format = input.format === "auto" ? "format" : input.format;
  const warnings: DtcgExportWarning[] = [];
  const nonPortableVariables: WebstudioExtensionDeclaration[] = [];

  // Collect all :root CSS variables on base breakpoint (unconditional + mode overrides)
  const rootVarDecls: StyleDecl[] = [];
  for (const decl of state.styles.values()) {
    if (
      rootSourceIds.has(decl.styleSourceId) &&
      decl.property.startsWith("--") &&
      isKeyframesProperty(decl.property) === false
    ) {
      rootVarDecls.push(decl);
    }
  }

  // Map property -> canonical DTCG path for alias resolution
  const exportedPathByVar = new Map<string, string>();
  const baseRootVarDecls = rootVarDecls.filter(
    (decl) =>
      decl.breakpointId === baseBreakpoint?.id &&
      (decl.state === undefined || decl.state === "") &&
      (decl.modes === undefined || decl.modes.length === 0)
  );
  const paths = new Set<string>();
  for (const decl of [...baseRootVarDecls, ...rootVarDecls]) {
    if (exportedPathByVar.has(decl.property)) {
      continue;
    }
    const preferred = toDtcgPathSegments(decl.property, decl.dtcg?.path).join(
      "."
    );
    const path = paths.has(preferred)
      ? getUniqueNameWithSuffix(preferred, paths)
      : preferred;
    paths.add(path);
    exportedPathByVar.set(decl.property, path);
  }

  // Resolve value recursively for clear type inference on var() chains
  const baseDeclByVar = new Map(baseRootVarDecls.map((d) => [d.property, d]));
  const resolveEffectiveType = (
    decl: StyleDecl,
    visited = new Set<string>()
  ): CssVariableType | undefined => {
    if (decl.type !== undefined) {
      return decl.type;
    }
    const inferred = inferCssVariableTypeFromValue({ value: decl.value });
    if (inferred !== undefined) {
      return inferred;
    }
    const varRef = parseVarReferenceWithFallback(toValue(decl.value));
    if (varRef && !visited.has(varRef.targetProperty)) {
      visited.add(varRef.targetProperty);
      const targetDecl = baseDeclByVar.get(varRef.targetProperty);
      if (targetDecl !== undefined) {
        return resolveEffectiveType(targetDecl, visited);
      }
    }
    return undefined;
  };

  let portableTokenCount = 0;

  const buildDtcgTokenEntry = (
    decl: StyleDecl,
    styleSourceLabel: string
  ): Record<string, unknown> | undefined => {
    const cssText = toValue(decl.value).trim();
    const resolvedType = resolveEffectiveType(decl);

    // Check for CSS calculation expression: never snapshot!
    if (cssCalculationPattern.test(cssText)) {
      warnings.push({
        code: "non_portable_expression",
        property: decl.property,
        styleSource: styleSourceLabel,
        message: `CSS expression "${cssText}" on ${decl.property} cannot be represented in standard DTCG; preserved verbatim in Webstudio $extensions.`,
      });
      return undefined;
    }

    // Check var(--other) / var(--other, fallback)
    const varRef = parseVarReferenceWithFallback(cssText);
    const tokenExtensions: Record<string, unknown> = {
      ...(decl.dtcg?.extensions ?? {}),
    };
    let portableValue: unknown;
    let portableType: CssVariableType | undefined = resolvedType;

    if (varRef !== undefined) {
      const targetDtcgPath = exportedPathByVar.get(varRef.targetProperty);
      if (targetDtcgPath !== undefined && resolvedType !== undefined) {
        portableValue = `{${targetDtcgPath}}`;
        if (varRef.hasFallback) {
          tokenExtensions[WEBSTUDIO_DTCG_EXTENSION_KEY] = {
            version: WEBSTUDIO_DTCG_EXTENSION_VERSION,
            cssValue: cssText,
          };
        }
      } else {
        // Resolve dependent var() reference if target is not exported
        const targetDecl = baseDeclByVar.get(varRef.targetProperty);
        if (targetDecl !== undefined && resolvedType !== undefined) {
          portableValue = toDtcgPortableValue({
            type: resolvedType,
            cssText: toValue(targetDecl.value),
            value: targetDecl.value,
          });
          if (portableValue !== undefined) {
            tokenExtensions[WEBSTUDIO_DTCG_EXTENSION_KEY] = {
              version: WEBSTUDIO_DTCG_EXTENSION_VERSION,
              cssValue: cssText,
            };
          }
        }
      }
    } else if (resolvedType !== undefined) {
      portableValue = toDtcgPortableValue({
        type: resolvedType,
        cssText,
        value: decl.value,
      });
    }

    if (portableType === undefined) {
      warnings.push({
        code: "uncertain_type",
        property: decl.property,
        styleSource: styleSourceLabel,
        message: `Could not determine a standard DTCG $type for ${decl.property} ("${cssText}"); preserved in Webstudio $extensions.`,
      });
      return undefined;
    }

    if (portableValue === undefined) {
      warnings.push({
        code: "non_portable_value",
        property: decl.property,
        styleSource: styleSourceLabel,
        message: `Value "${cssText}" on ${decl.property} (${portableType}) cannot be represented in standard DTCG; preserved in Webstudio $extensions.`,
      });
      return undefined;
    }

    const tokenObj: Record<string, unknown> = {
      $type: portableType,
      $value: portableValue,
    };
    if (decl.dtcg?.description !== undefined) {
      tokenObj.$description = decl.dtcg.description;
    }
    if (decl.dtcg?.deprecated !== undefined) {
      tokenObj.$deprecated = decl.dtcg.deprecated;
    }
    const path = exportedPathByVar.get(decl.property);
    if (path !== undefined && toCssVarNameFromPath(path) !== decl.property) {
      const ext = tokenExtensions[WEBSTUDIO_DTCG_EXTENSION_KEY];
      tokenExtensions[WEBSTUDIO_DTCG_EXTENSION_KEY] = {
        ...(isRecord(ext) ? ext : {}),
        version: WEBSTUDIO_DTCG_EXTENSION_VERSION,
        property: decl.property,
      };
    }
    if (Object.keys(tokenExtensions).length > 0) {
      tokenObj.$extensions = tokenExtensions;
    }
    portableTokenCount += 1;
    return tokenObj;
  };

  const toExtDecl = (decl: StyleDecl): WebstudioExtensionDeclaration => ({
    property: decl.property.startsWith("--")
      ? decl.property
      : hyphenateProperty(decl.property as never),
    cssValue: toValue(decl.value),
    ...(decl.breakpointId !== baseBreakpoint?.id
      ? {
          breakpoint:
            breakpointLabelById.get(decl.breakpointId) ?? decl.breakpointId,
        }
      : {}),
    ...(decl.state ? { state: decl.state } : {}),
    ...(decl.modes && decl.modes.length > 0
      ? {
          modes: decl.modes.map((modeId) => {
            const mode = modeById.get(modeId);
            if (mode === undefined) {
              return throwBuilderRuntimeError(
                "NOT_FOUND",
                `Style mode "${modeId}" not found`
              );
            }
            return { name: mode.name, value: mode.value };
          }),
        }
      : {}),
    ...(decl.type ? { type: decl.type } : {}),
    ...(decl.dtcg ? { dtcg: decl.dtcg } : {}),
  });

  // Build base DTCG token tree from :root base variables
  const baseTokenTree: Record<string, unknown> = {};
  for (const decl of baseRootVarDecls) {
    const entry = buildDtcgTokenEntry(decl, ROOT_INSTANCE_ID);
    if (entry !== undefined) {
      setNestedToken(
        baseTokenTree,
        exportedPathByVar.get(decl.property)!.split("."),
        entry
      );
    } else {
      nonPortableVariables.push(toExtDecl(decl));
    }
  }

  for (const decl of rootVarDecls) {
    const isBase = decl.breakpointId === baseBreakpoint?.id;
    const isStateless = decl.state === undefined || decl.state === "";
    const declModes = decl.modes ?? [];
    if (isBase && isStateless && declModes.length === 0) {
      continue; // already handled above
    }
    nonPortableVariables.push(toExtDecl(decl));
  }

  // Build Webstudio tokens payload (NO warnings for routine ordinary CSS properties!)
  const exportedWebstudioTokens: WebstudioExtensionToken[] = [];
  for (const tokenId of includedTokenIds) {
    const token = tokensById.get(tokenId);
    if (token === undefined) {
      continue;
    }
    const tokenDecls: WebstudioExtensionDeclaration[] = [];
    for (const decl of state.styles.values()) {
      if (decl.styleSourceId !== tokenId) {
        continue;
      }
      tokenDecls.push(toExtDecl(decl));
    }
    exportedWebstudioTokens.push({
      name: token.name,
      ...(token.locked ? { locked: true } : {}),
      declarations: tokenDecls,
    });
  }

  // Build Webstudio $extensions payload
  const extensionPayload: WebstudioExtensionPayload = {
    version: WEBSTUDIO_DTCG_EXTENSION_VERSION,
    ...(selectedCollections.length > 0
      ? {
          collections: selectedCollections.map((collection) => ({
            name: collection.name,
            tokenNames: collection.tokenIds
              .map((id) => tokensById.get(id)?.name)
              .filter((name): name is string => name !== undefined),
          })),
        }
      : {}),
    ...(settings.groups.length > 0
      ? {
          variableGroups: settings.groups
            .filter(
              (group) =>
                group.styleSourceId === ROOT_INSTANCE_ID ||
                includedTokenIds.has(group.styleSourceId)
            )
            .map((group) => ({
              styleSource:
                group.styleSourceId === ROOT_INSTANCE_ID
                  ? ROOT_INSTANCE_ID
                  : (tokensById.get(group.styleSourceId)?.name ??
                    group.styleSourceId),
              name: group.name,
              variables: group.properties,
            })),
        }
      : {}),
    ...(legacyModes.length > 0
      ? {
          modes: legacyModes.map((mode) => ({
            name: mode.name,
            value: mode.value,
          })),
        }
      : {}),
    ...(settings.siteModeIds?.length
      ? {
          siteModes: settings.siteModeIds.flatMap((id) => {
            const mode = modeById.get(id);
            return mode ? [{ name: mode.name, value: mode.value }] : [];
          }),
        }
      : {}),
    ...(nonPortableVariables.length > 0 ? { nonPortableVariables } : {}),
    ...(exportedWebstudioTokens.length > 0
      ? { tokens: exportedWebstudioTokens }
      : {}),
  };

  let document: Record<string, unknown>;
  if (format === "resolver") {
    document = {
      $schema: DTCG_RESOLVER_SCHEMA_URL,
      version: "2025.10",
      sets: {
        base: {
          sources: [baseTokenTree],
        },
      },
      resolutionOrder: [{ $ref: "#/sets/base" }],
      $extensions: {
        [WEBSTUDIO_DTCG_EXTENSION_KEY]: extensionPayload,
      },
    };
  } else {
    document = {
      $schema: DTCG_FORMAT_SCHEMA_URL,
      ...baseTokenTree,
      $extensions: {
        [WEBSTUDIO_DTCG_EXTENSION_KEY]: extensionPayload,
      },
    };
  }

  return {
    format,
    document,
    warnings,
    counts: {
      portableTokens: portableTokenCount,
      nonPortableVariables: nonPortableVariables.length,
      exportedCollections: selectedCollections.length,
      exportedWebstudioTokens: exportedWebstudioTokens.length,
    },
  };
};

// ---------------------------------------------------------------------------
// Inspection, Planning & Import (DTCG 2025.10 Format + Resolver + Webstudio Ext)
// ---------------------------------------------------------------------------

export type DtcgModifierInspection = {
  name: string;
  contexts: string[];
  defaultContext?: string;
  requiresContext: boolean;
};

export type DtcgDocumentInspection =
  | {
      kind: "format";
      tokenCount: number;
      modifiers: DtcgModifierInspection[];
      hasWebstudioExtension: boolean;
    }
  | {
      kind: "resolver";
      sets: string[];
      modifiers: DtcgModifierInspection[];
      missingReferences: string[];
      hasWebstudioExtension: boolean;
    }
  | {
      kind: "invalid";
      error: string;
    };

const collectExternalRefs = (
  value: unknown,
  documents: Record<string, unknown>,
  missing: Set<string>
) => {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectExternalRefs(item, documents, missing);
    }
    return;
  }
  if (!isRecord(value)) {
    return;
  }
  if (typeof value.$ref === "string" && !value.$ref.startsWith("#")) {
    const [pathname] = value.$ref.split("#", 2);
    if (pathname && lookupExternalDocument(pathname, documents) === undefined) {
      missing.add(pathname);
    }
  }
  for (const child of Object.values(value)) {
    collectExternalRefs(child, documents, missing);
  }
};

type ExtractedDtcgToken = {
  path: string;
  property: `--${string}`;
  rawType?: string;
  type?: CssVariableType;
  cssValue: string;
  dtcg: StyleDeclDtcgMeta;
};

const extractTokensFromFormatTree = (
  document: Record<string, unknown>
): ExtractedDtcgToken[] => {
  type RawToken = {
    path: string;
    pointerPath: string[];
    rawType?: string;
    rawValue: unknown;
    description?: string;
    deprecated?: boolean | string;
    extensions?: Record<string, unknown>;
    property: `--${string}`;
    webstudioCssValue?: string;
  };
  const rawTokens = new Map<string, RawToken>();
  const byAlias = new Map<string, RawToken>();
  const byPointer = new Map<string, RawToken>();

  // Resolve $extends on groups before walking tokens
  const groupsByPath = new Map<string, Record<string, unknown>>();
  const collectGroups = (node: Record<string, unknown>, path: string[]) => {
    if (isDtcgTokenNode(node)) {
      return;
    }
    if (path.length > 0) {
      groupsByPath.set(path.join("."), node);
    }
    for (const [key, child] of Object.entries(node)) {
      if (!key.startsWith("$") && isRecord(child)) {
        collectGroups(child, [...path, key]);
      }
    }
  };
  collectGroups(document, []);

  const expandGroup = (
    node: Record<string, unknown>,
    stack: string[]
  ): Record<string, unknown> => {
    if (isDtcgTokenNode(node)) {
      return node;
    }
    const extendsRef =
      typeof node.$extends === "string" ? node.$extends : undefined;
    let merged = node;
    if (extendsRef !== undefined) {
      const target =
        extendsRef.startsWith("{") && extendsRef.endsWith("}")
          ? groupsByPath.get(extendsRef.slice(1, -1))
          : resolveJsonPointer(document, extendsRef);
      if (!isRecord(target) || isDtcgTokenNode(target)) {
        return throwBuilderRuntimeError(
          "INVALID_INPUT",
          `DTCG group $extends target "${extendsRef}" does not exist`
        );
      }
      if (stack.includes(extendsRef)) {
        return throwBuilderRuntimeError(
          "INVALID_INPUT",
          `DTCG group $extends cycle: ${[...stack, extendsRef].join(" -> ")}`
        );
      }
      const { $extends: _ignored, ...local } = node;
      merged = mergeDtcgTrees(
        expandGroup(target, [...stack, extendsRef]),
        local
      );
    }
    return Object.fromEntries(
      Object.entries(merged).map(([key, child]) => [
        key,
        !key.startsWith("$") && isRecord(child)
          ? expandGroup(child, stack)
          : child,
      ])
    );
  };

  const expandedDoc = expandGroup(document, []);

  const visit = (
    node: Record<string, unknown>,
    path: string[],
    pointerPath: string[],
    inheritedType: string | undefined
  ) => {
    const localType = typeof node.$type === "string" ? node.$type : undefined;
    const effectiveType = localType ?? inheritedType;
    if (isDtcgTokenNode(node)) {
      if (path.length === 0) {
        return;
      }
      const tokenPath = path.join(".");
      const rawExt = isRecord(node.$extensions) ? node.$extensions : undefined;
      let property = toCssVarNameFromPath(tokenPath);
      let webstudioCssValue: string | undefined;
      let thirdPartyExtensions: Record<string, unknown> | undefined;
      if (rawExt !== undefined) {
        const wsExt = rawExt[WEBSTUDIO_DTCG_EXTENSION_KEY];
        if (
          isRecord(wsExt) &&
          wsExt.version === WEBSTUDIO_DTCG_EXTENSION_VERSION &&
          typeof wsExt.property === "string" &&
          wsExt.property.startsWith("--")
        ) {
          property = wsExt.property as `--${string}`;
        }
        if (isRecord(wsExt) && typeof wsExt.cssValue === "string") {
          webstudioCssValue = wsExt.cssValue;
        }
        const remaining = Object.fromEntries(
          Object.entries(rawExt).filter(
            ([key]) => key !== WEBSTUDIO_DTCG_EXTENSION_KEY
          )
        );
        if (Object.keys(remaining).length > 0) {
          thirdPartyExtensions = remaining;
        }
      }
      const rawToken: RawToken = {
        path: tokenPath,
        property,
        pointerPath,
        rawType: effectiveType,
        rawValue: "$value" in node ? node.$value : { $ref: node.$ref },
        ...(typeof node.$description === "string"
          ? { description: node.$description }
          : {}),
        ...(typeof node.$deprecated === "boolean" ||
        typeof node.$deprecated === "string"
          ? { deprecated: node.$deprecated }
          : {}),
        ...(thirdPartyExtensions ? { extensions: thirdPartyExtensions } : {}),
        ...(webstudioCssValue !== undefined ? { webstudioCssValue } : {}),
      };
      rawTokens.set(tokenPath, rawToken);
      byAlias.set(pointerPath.join("."), rawToken);
      const pointer = `#/${pointerPath.map(escapeJsonPointer).join("/")}`;
      byPointer.set(pointer, rawToken);
      byPointer.set(`${pointer}/$value`, rawToken);
      return;
    }
    for (const [key, child] of Object.entries(node)) {
      if (!isRecord(child)) {
        continue;
      }
      if (key === "$root") {
        visit(child, path, [...pointerPath, "$root"], effectiveType);
        continue;
      }
      if (key.startsWith("$")) {
        continue;
      }
      visit(child, [...path, key], [...pointerPath, key], effectiveType);
    }
  };
  visit(expandedDoc, [], [], undefined);

  const resolveRefTarget = (value: unknown): RawToken | undefined => {
    if (
      typeof value === "string" &&
      value.startsWith("{") &&
      value.endsWith("}") &&
      value.length > 2
    ) {
      const alias = value.slice(1, -1);
      return byAlias.get(alias) ?? rawTokens.get(alias);
    }
    if (isRecord(value) && typeof value.$ref === "string") {
      return byPointer.get(value.$ref);
    }
    return undefined;
  };

  const resolveTypeAndValue = (
    token: RawToken,
    stack: string[]
  ): { rawType?: string; value: unknown; aliasTarget?: RawToken } => {
    const directTarget = resolveRefTarget(token.rawValue);
    if (directTarget !== undefined) {
      if (stack.includes(directTarget.path)) {
        return throwBuilderRuntimeError(
          "INVALID_INPUT",
          `DTCG alias cycle: ${[...stack, directTarget.path].join(" -> ")}`
        );
      }
      const resolvedTarget = resolveTypeAndValue(directTarget, [
        ...stack,
        token.path,
      ]);
      return {
        rawType: token.rawType ?? resolvedTarget.rawType,
        value: resolvedTarget.value,
        aliasTarget: directTarget,
      };
    }
    const resolveNested = (val: unknown): unknown => {
      const nestedTarget = resolveRefTarget(val);
      if (nestedTarget !== undefined) {
        if (stack.includes(nestedTarget.path)) {
          return throwBuilderRuntimeError(
            "INVALID_INPUT",
            `DTCG alias cycle: ${[...stack, nestedTarget.path].join(" -> ")}`
          );
        }
        return resolveTypeAndValue(nestedTarget, [...stack, token.path]).value;
      }
      if (Array.isArray(val)) {
        return val.map(resolveNested);
      }
      if (isRecord(val)) {
        return Object.fromEntries(
          Object.entries(val).map(([k, v]) => [k, resolveNested(v)])
        );
      }
      return val;
    };
    return {
      rawType: token.rawType,
      value: resolveNested(token.rawValue),
    };
  };

  const results: ExtractedDtcgToken[] = [];
  for (const token of rawTokens.values()) {
    const resolved = resolveTypeAndValue(token, []);
    // Leave Webstudio type unset when $type is absent or unsupported (do NOT guess!)
    const webstudioType: CssVariableType | undefined =
      resolved.rawType !== undefined && supportedDtcgTypes.has(resolved.rawType)
        ? (resolved.rawType as CssVariableType)
        : undefined;

    let cssValue: string;
    if (token.webstudioCssValue !== undefined) {
      cssValue = token.webstudioCssValue;
    } else if (resolved.aliasTarget !== undefined) {
      cssValue = `var(${resolved.aliasTarget.property})`;
    } else {
      cssValue = dtcgValueToCss(resolved.rawType, resolved.value);
    }

    const dtcgMeta: StyleDeclDtcgMeta = {
      path: token.path,
      ...(token.description !== undefined
        ? { description: token.description }
        : {}),
      ...(token.deprecated !== undefined
        ? { deprecated: token.deprecated }
        : {}),
      ...(token.extensions !== undefined
        ? { extensions: token.extensions }
        : {}),
    };

    results.push({
      path: token.path,
      property: token.property,
      rawType: resolved.rawType,
      type: webstudioType,
      cssValue,
      dtcg: dtcgMeta,
    });
  }
  return results;
};

const resolveResolverSources = ({
  sources,
  rootDoc,
  documents,
  stack = [],
}: {
  sources: unknown[];
  rootDoc: Record<string, unknown>;
  documents: Record<string, unknown>;
  stack?: string[];
}): Record<string, unknown> => {
  let merged: Record<string, unknown> = {};
  for (const source of sources) {
    let resolved: unknown = source;
    if (
      isRecord(source) &&
      typeof source.$ref === "string" &&
      Object.keys(source).every((k) => k.startsWith("$"))
    ) {
      const ref = source.$ref;
      if (stack.includes(ref)) {
        return throwBuilderRuntimeError(
          "INVALID_INPUT",
          `DTCG resolver reference cycle: ${[...stack, ref].join(" -> ")}`
        );
      }
      const [pathname, fragment] = ref.split("#", 2);
      const targetDoc =
        pathname === "" ? rootDoc : lookupExternalDocument(pathname, documents);
      if (targetDoc === undefined) {
        return throwBuilderRuntimeError(
          "INVALID_INPUT",
          `DTCG resolver source "${pathname}" was not provided in documents`
        );
      }
      const target =
        fragment === undefined
          ? targetDoc
          : resolveJsonPointer(targetDoc, `#${fragment}`);
      if (target === undefined) {
        return throwBuilderRuntimeError(
          "INVALID_INPUT",
          `DTCG resolver reference "${ref}" does not exist`
        );
      }
      if (isRecord(target) && Array.isArray(target.sources)) {
        resolved = resolveResolverSources({
          sources: target.sources,
          rootDoc,
          documents,
          stack: [...stack, ref],
        });
      } else {
        resolved = target;
      }
    }
    if (!isRecord(resolved)) {
      return throwBuilderRuntimeError(
        "INVALID_INPUT",
        "DTCG resolver source must resolve to a token document object"
      );
    }
    merged = mergeDtcgTrees(merged, resolved);
  }
  return merged;
};

type ResolvedResolverEntry =
  | { type: "set"; name: string; sources: unknown[] }
  | {
      type: "modifier";
      name: string;
      contexts: Record<string, unknown[]>;
      defaultContext?: string;
    };

const parseResolverEntries = (
  document: Record<string, unknown> & { resolutionOrder: unknown[] }
): ResolvedResolverEntry[] => {
  const entries: ResolvedResolverEntry[] = [];
  for (const rawEntry of document.resolutionOrder) {
    let item: unknown = rawEntry;
    if (isRecord(rawEntry) && typeof rawEntry.$ref === "string") {
      const match = rawEntry.$ref.match(/^#\/(sets|modifiers)\/([^/]+)$/);
      const target = resolveJsonPointer(document, rawEntry.$ref);
      if (match && isRecord(target)) {
        item = {
          ...target,
          type: match[1] === "sets" ? "set" : "modifier",
          name: unescapeJsonPointer(match[2]),
        };
      }
    }
    if (!isRecord(item) || (item.type !== "set" && item.type !== "modifier")) {
      return throwBuilderRuntimeError(
        "INVALID_INPUT",
        "DTCG resolver resolutionOrder entries must resolve to sets or modifiers"
      );
    }
    if (item.type === "set") {
      if (!Array.isArray(item.sources)) {
        return throwBuilderRuntimeError(
          "INVALID_INPUT",
          `DTCG resolver set "${String(item.name ?? "")}" is missing sources`
        );
      }
      entries.push({
        type: "set",
        name: typeof item.name === "string" ? item.name : "set",
        sources: item.sources,
      });
    } else {
      if (
        typeof item.name !== "string" ||
        !isRecord(item.contexts) ||
        Object.keys(item.contexts).length === 0
      ) {
        return throwBuilderRuntimeError(
          "INVALID_INPUT",
          "DTCG resolver modifier must have a name and non-empty contexts"
        );
      }
      const contexts: Record<string, unknown[]> = {};
      for (const [ctxName, ctxSources] of Object.entries(item.contexts)) {
        if (!Array.isArray(ctxSources)) {
          return throwBuilderRuntimeError(
            "INVALID_INPUT",
            `DTCG resolver modifier "${item.name}" context "${ctxName}" must be an array of sources`
          );
        }
        contexts[ctxName] = ctxSources;
      }
      entries.push({
        type: "modifier",
        name: item.name,
        contexts,
        defaultContext:
          typeof item.default === "string" ? item.default : undefined,
      });
    }
  }
  return entries;
};

// Earlier Webstudio exports can carry conditional values in the extension
// even in Format documents. Offer those choices through the same context picker.
const legacyContexts = (extension?: WebstudioExtensionPayload) => {
  const values = new Map<string, Set<string>>();
  for (const { name, value } of extension?.modes ?? []) {
    const contexts = values.get(name) ?? new Set<string>();
    contexts.add(value);
    values.set(name, contexts);
  }
  return Array.from(values, ([name, values]) => {
    const defaultContext = extension?.siteModes?.find(
      (item) => item.name === name
    )?.value;
    return {
      name,
      contexts: [...values],
      defaultContext,
      requiresContext: defaultContext === undefined,
    };
  });
};

export const inspectDtcgDocument = (
  document: unknown,
  documents: Record<string, unknown> = {}
): DtcgDocumentInspection => {
  if (!isRecord(document)) {
    return { kind: "invalid", error: "DTCG document must be a JSON object" };
  }
  const hasWebstudioExtension =
    isRecord(document.$extensions) &&
    isRecord(document.$extensions[WEBSTUDIO_DTCG_EXTENSION_KEY]);

  if (isResolverDocument(document)) {
    const missing = new Set<string>();
    collectExternalRefs(document, documents, missing);
    try {
      const entries = parseResolverEntries(document);
      const sets: string[] = [];
      const modifiers: DtcgModifierInspection[] = [];
      for (const entry of entries) {
        if (entry.type === "set") {
          sets.push(entry.name);
        } else {
          modifiers.push({
            name: entry.name,
            contexts: Object.keys(entry.contexts),
            defaultContext: entry.defaultContext,
            requiresContext: entry.defaultContext === undefined,
          });
        }
      }
      return {
        kind: "resolver",
        sets,
        modifiers: [
          ...modifiers,
          ...legacyContexts(parseWebstudioExtension(document)).filter(
            (item) => !modifiers.some((modifier) => modifier.name === item.name)
          ),
        ],
        missingReferences: Array.from(missing),
        hasWebstudioExtension,
      };
    } catch (error) {
      return {
        kind: "invalid",
        error:
          error instanceof Error
            ? error.message
            : "Invalid DTCG resolver document",
      };
    }
  }

  try {
    const tokens = extractTokensFromFormatTree(document);
    if (tokens.length === 0 && !hasWebstudioExtension) {
      return {
        kind: "invalid",
        error: "DTCG document does not contain any tokens",
      };
    }
    return {
      kind: "format",
      tokenCount: tokens.length,
      modifiers: legacyContexts(parseWebstudioExtension(document)),
      hasWebstudioExtension,
    };
  } catch (error) {
    return {
      kind: "invalid",
      error:
        error instanceof Error ? error.message : "Invalid DTCG format document",
    };
  }
};

export const dtcgImportInput = z.strictObject({
  document: z.unknown(),
  documents: z.record(z.string(), z.unknown()).optional(),
  // Choose one context per modifier. Only declared defaults may be omitted.
  contexts: z.record(z.string(), z.string()).optional(),
  /**
   * Optional subset of Resolver set names to include. Defaults to all sets.
   */
  sets: z.array(z.string().min(1)).optional(),
  /**
   * Conflict resolution strategy when incoming CSS variables or tokens collide
   * with existing project definitions that have different values.
   * Omit to fail with `CONFLICT` listing conflicting names when collisions exist.
   */
  collision: z.enum(["skip", "overwrite", "rename"]).optional(),
});

export type DtcgImportConflict = {
  kind: "css-variable" | "token";
  name: string;
};

export type DtcgImportPlan = {
  kind: "format" | "resolver";
  conflicts: DtcgImportConflict[];
  rootDeclarations: WebstudioExtensionDeclaration[];
  extension?: WebstudioExtensionPayload;
};

const parseWebstudioExtension = (
  document: Record<string, unknown>
): WebstudioExtensionPayload | undefined => {
  if (!isRecord(document.$extensions)) {
    return undefined;
  }
  const ext = document.$extensions[WEBSTUDIO_DTCG_EXTENSION_KEY];
  if (!isRecord(ext) || ext.version !== WEBSTUDIO_DTCG_EXTENSION_VERSION) {
    return undefined;
  }
  return ext as unknown as WebstudioExtensionPayload;
};

export const planStyleManagerDtcgImport = (
  state: Pick<
    BuilderState,
    | "breakpoints"
    | "styles"
    | "styleSources"
    | "styleSourceSelections"
    | "styleManager"
  >,
  rawInput: z.input<typeof dtcgImportInput>
): DtcgImportPlan => {
  const input = dtcgImportInput.parse(rawInput);
  if (!isRecord(input.document)) {
    return throwBuilderRuntimeError(
      "INVALID_INPUT",
      "DTCG document must be a JSON object"
    );
  }
  const documents = input.documents ?? {};
  let extension = parseWebstudioExtension(input.document);

  let kind: "format" | "resolver" = "format";
  let baseVariables: ExtractedDtcgToken[] = [];
  const fixed = new Map<string, string>();
  const chooseContext = (
    name: string,
    contexts: string[],
    defaultContext?: string
  ) => {
    const selected = input.contexts?.[name] ?? defaultContext;
    if (selected === undefined) {
      return throwBuilderRuntimeError(
        "INVALID_INPUT",
        `Resolver modifier "${name}" has no default and requires an explicit context (${contexts.join(", ")})`
      );
    }
    if (!contexts.includes(selected)) {
      return throwBuilderRuntimeError(
        "INVALID_INPUT",
        `Resolver modifier "${name}" has no context "${selected}"`
      );
    }
    fixed.set(name, selected);
    return selected;
  };

  if (isResolverDocument(input.document)) {
    kind = "resolver";
    const entries = parseResolverEntries(input.document);
    const allowedSets = input.sets ? new Set(input.sets) : undefined;
    // Merge selected sets and contexts in resolutionOrder before resolving aliases.
    let baseTree: Record<string, unknown> = {};
    for (const entry of entries) {
      if (entry.type === "set") {
        if (allowedSets !== undefined && !allowedSets.has(entry.name)) {
          continue;
        }
        baseTree = mergeDtcgTrees(
          baseTree,
          resolveResolverSources({
            sources: entry.sources,
            rootDoc: input.document,
            documents,
          })
        );
        continue;
      }
      baseTree = mergeDtcgTrees(
        baseTree,
        resolveResolverSources({
          sources:
            entry.contexts[
              chooseContext(
                entry.name,
                Object.keys(entry.contexts),
                entry.defaultContext
              )
            ],
          rootDoc: input.document,
          documents,
        })
      );
    }

    baseVariables = extractTokensFromFormatTree(baseTree);
  } else {
    baseVariables = extractTokensFromFormatTree(input.document);
  }

  const declarationKey = (
    decl: Omit<WebstudioExtensionDeclaration, "cssValue">
  ) => JSON.stringify([decl.property, decl.breakpoint, decl.state]);
  for (const { name, contexts, defaultContext } of legacyContexts(extension)) {
    if (!fixed.has(name)) {
      chooseContext(name, contexts, defaultContext);
    }
  }
  let rootDeclarations: WebstudioExtensionDeclaration[] = [
    ...(extension?.nonPortableVariables ?? []),
    ...baseVariables,
  ];
  if (extension) {
    // At equal specificity the later-defined condition wins in earlier drafts.
    const conditions = extension.modes ?? [];
    const rank = (decl: WebstudioExtensionDeclaration) =>
      (decl.modes ?? [])
        .map(({ name, value }) =>
          conditions.findIndex(
            (mode) => mode.name === name && mode.value === value
          )
        )
        .sort((a, b) => b - a);
    const flatten = (declarations: WebstudioExtensionDeclaration[]) => {
      if (
        fixed.size === 0 &&
        !declarations.some((decl) => decl.modes?.length)
      ) {
        return declarations;
      }
      const byKey = new Map<string, WebstudioExtensionDeclaration>();
      const ordered = declarations.toSorted((a, b) => {
        const left = rank(a);
        const right = rank(b);
        if (left.length !== right.length) {
          return left.length - right.length;
        }
        for (const [index, order] of left.entries()) {
          if (order !== right[index]) {
            return order - right[index];
          }
        }
        return 0;
      });
      for (const decl of ordered) {
        if (decl.modes?.some((mode) => fixed.get(mode.name) !== mode.value)) {
          continue;
        }
        const { modes: _modes, ...next } = decl;
        const key = declarationKey(next);
        byKey.set(key, { ...byKey.get(key), ...next });
      }
      return Array.from(byKey.values());
    };
    rootDeclarations = flatten(rootDeclarations);
    extension = {
      ...extension,
      tokens: extension.tokens?.map((token) => ({
        ...token,
        declarations: flatten(token.declarations),
      })),
    };
  }
  const conflicts: DtcgImportConflict[] = [];
  const seenConflicts = new Set<string>();
  const rootTarget = getCssVariableRootTarget(state, undefined);
  const existingBySource = new Map<string, Map<string, string>>();
  for (const decl of state.styles?.values() ?? []) {
    if (decl.modes?.length) {
      continue;
    }
    let source = existingBySource.get(decl.styleSourceId);
    if (!source) {
      source = new Map();
      existingBySource.set(decl.styleSourceId, source);
    }
    const key = declarationKey({
      property: hyphenateProperty(decl.property as string),
      breakpoint:
        decl.breakpointId === rootTarget.breakpointId
          ? undefined
          : (state.breakpoints?.get(decl.breakpointId)?.label ??
            decl.breakpointId),
      state: decl.state,
    });
    source.set(key, toValue(decl.value));
  }
  const root =
    rootTarget.styleSourceId && existingBySource.get(rootTarget.styleSourceId);
  for (const declaration of rootDeclarations) {
    const existing = root ? root.get(declarationKey(declaration)) : undefined;
    if (
      existing !== undefined &&
      existing !== declaration.cssValue &&
      !seenConflicts.has(declaration.property)
    ) {
      seenConflicts.add(declaration.property);
      conflicts.push({ kind: "css-variable", name: declaration.property });
    }
  }

  const existingTokensByName = new Map<string, string>();
  for (const source of state.styleSources?.values() ?? []) {
    if (source.type === "token") {
      existingTokensByName.set(source.name, source.id);
    }
  }
  for (const extToken of extension?.tokens ?? []) {
    const existingId = existingTokensByName.get(extToken.name);
    if (existingId === undefined) {
      continue;
    }
    const existingDecls = existingBySource.get(existingId);
    const source = state.styleSources?.get(existingId);
    const allMatch =
      source?.type === "token" &&
      Boolean(source.locked) === Boolean(extToken.locked) &&
      (existingDecls?.size ?? 0) === extToken.declarations.length &&
      extToken.declarations.every(
        (decl) => existingDecls?.get(declarationKey(decl)) === decl.cssValue
      );
    if (!allMatch) {
      const key = `token:${extToken.name}`;
      if (!seenConflicts.has(key)) {
        seenConflicts.add(key);
        conflicts.push({ kind: "token", name: extToken.name });
      }
    }
  }

  return {
    kind,
    conflicts,
    rootDeclarations,
    extension,
  };
};

export const importStyleManagerDtcg = (
  state: Pick<
    BuilderState,
    | "breakpoints"
    | "styles"
    | "styleSources"
    | "styleSourceSelections"
    | "styleManager"
  >,
  rawInput: z.input<typeof dtcgImportInput>,
  context: BuilderRuntimeContext
) => {
  const input = dtcgImportInput.parse(rawInput);
  const plan = planStyleManagerDtcgImport(state, input);
  if (plan.conflicts.length > 0 && input.collision === undefined) {
    return throwBuilderRuntimeError(
      "CONFLICT",
      `Import conflicts with ${plan.conflicts.length} existing definition(s): ${plan.conflicts.map((c) => c.name).join(", ")}. Pass collision ("skip", "overwrite", or "rename") to resolve.`
    );
  }
  const collision = input.collision ?? "skip";
  const accumulator = createRuntimeMutationAccumulator(state);

  // Import base CSS variables with conflict handling
  const existingVarNames = new Set<string>();
  for (const decl of accumulator.state.styles?.values() ?? []) {
    if (decl.property.startsWith("--")) {
      existingVarNames.add(decl.property);
    }
  }
  const conflictVarSet = new Set(
    plan.conflicts.filter((c) => c.kind === "css-variable").map((c) => c.name)
  );
  const varNameMap = new Map<string, `--${string}`>();
  // Allocate names before processing references, including aliases preceding their target.
  if (collision === "rename") {
    for (const declaration of plan.rootDeclarations) {
      existingVarNames.add(declaration.property);
    }
    for (const name of conflictVarSet) {
      const renamed = getUniqueNameWithSuffix(
        name,
        existingVarNames
      ) as `--${string}`;
      existingVarNames.add(renamed);
      varNameMap.set(name, renamed);
    }
  }
  const rewriteReferences = (value: string) =>
    varNameMap.size === 0
      ? value
      : mapCssValueVariables(value, (name) => varNameMap.get(name));
  let importedVariables = 0;
  let skippedCount = 0;

  const getRenamedProperty = (styleSourceId: string, property: string) =>
    styleSourceId === ROOT_INSTANCE_ID ? varNameMap.get(property) : undefined;
  const writeDeclaration = (
    styleSourceId: string,
    decl: WebstudioExtensionDeclaration
  ) => {
    const renamed = getRenamedProperty(styleSourceId, decl.property);
    accumulator.stage(
      setStyleManagerDeclaration(
        accumulator.state,
        {
          styleSourceId,
          property: renamed ?? decl.property,
          value: rewriteReferences(decl.cssValue),
          breakpoint: decl.breakpoint,
          state: decl.state,
          type: decl.type ?? null,
          dtcg: renamed
            ? { ...decl.dtcg, path: renamed.slice(2) }
            : (decl.dtcg ?? null),
        },
        context
      )
    );
  };
  for (const declaration of plan.rootDeclarations) {
    if (collision === "skip" && conflictVarSet.has(declaration.property)) {
      skippedCount += 1;
      continue;
    }
    writeDeclaration(ROOT_INSTANCE_ID, declaration);
    importedVariables += 1;
  }

  // Import Webstudio tokens from extension
  const conflictTokenSet = new Set(
    plan.conflicts.filter((c) => c.kind === "token").map((c) => c.name)
  );
  const existingTokenNames = new Set(
    Array.from(accumulator.state.styleSources?.values() ?? [])
      .filter((s) => s.type === "token")
      .map((s) => s.name)
  );
  const tokenIdByImportedName = new Map<string, string>();
  let importedTokens = 0;

  for (const extToken of plan.extension?.tokens ?? []) {
    const existingToken = Array.from(
      accumulator.state.styleSources?.values() ?? []
    ).find((s) => s.type === "token" && s.name === extToken.name);
    const isConflict = conflictTokenSet.has(extToken.name);
    if (isConflict && collision === "skip") {
      if (existingToken) {
        tokenIdByImportedName.set(extToken.name, existingToken.id);
      }
      skippedCount += 1;
      continue;
    }
    let tokenId: string;
    if (existingToken && (!isConflict || collision === "overwrite")) {
      tokenId = existingToken.id;
    } else {
      const targetName =
        existingToken && collision === "rename"
          ? getUniqueNameWithSuffix(extToken.name, existingTokenNames)
          : extToken.name;
      existingTokenNames.add(targetName);
      const created = accumulator.stage(
        createDesignTokens(
          accumulator.state,
          { tokens: [{ name: targetName }] },
          context
        )
      );
      tokenId = created.tokenIds[0];
    }
    tokenIdByImportedName.set(extToken.name, tokenId);
    for (const decl of extToken.declarations) {
      writeDeclaration(tokenId, decl);
    }
    const target = accumulator.state.styleSources?.get(tokenId);
    if (
      target?.type === "token" &&
      Boolean(target.locked) !== Boolean(extToken.locked)
    ) {
      accumulator.stage(
        setStyleSourceLock(accumulator.state, {
          styleSourceId: tokenId,
          locked: !!extToken.locked,
        })
      );
    }
    importedTokens += 1;
  }

  // Restore collections and groups from the extension.
  for (const extCol of plan.extension?.collections ?? []) {
    const tokenIds = extCol.tokenNames
      .map((name) => {
        const mapped = tokenIdByImportedName.get(name);
        if (mapped) {
          return mapped;
        }
        return Array.from(accumulator.state.styleSources?.values() ?? []).find(
          (s) => s.type === "token" && s.name === name
        )?.id;
      })
      .filter((id): id is string => id !== undefined);
    const currentSettings = getStyleManagerSettings(accumulator.state);
    const existingCol = currentSettings.collections.find(
      (c) => c.name.toLowerCase() === extCol.name.toLowerCase()
    );
    if (existingCol) {
      accumulator.stage(
        updateStyleCollection(accumulator.state, {
          collectionId: existingCol.id,
          addTokenIds: tokenIds,
        })
      );
    } else {
      accumulator.stage(
        createStyleCollection(
          accumulator.state,
          { name: extCol.name, tokenIds },
          context
        )
      );
    }
  }

  for (const extGroup of plan.extension?.variableGroups ?? []) {
    const targetSourceId =
      extGroup.styleSource === ROOT_INSTANCE_ID
        ? ROOT_INSTANCE_ID
        : (tokenIdByImportedName.get(extGroup.styleSource) ??
          Array.from(accumulator.state.styleSources?.values() ?? []).find(
            (s) => s.type === "token" && s.name === extGroup.styleSource
          )?.id);
    if (targetSourceId === undefined) {
      continue;
    }
    const properties = extGroup.variables.map(
      (property) => getRenamedProperty(targetSourceId, property) ?? property
    );
    const currentSettings = getStyleManagerSettings(accumulator.state);
    const existingGroup = currentSettings.groups.find(
      (g) =>
        g.styleSourceId === targetSourceId &&
        g.name.toLowerCase() === extGroup.name.toLowerCase()
    );
    if (existingGroup) {
      accumulator.stage(
        updateVariableGroup(accumulator.state, {
          groupId: existingGroup.id,
          addVariables: properties,
        })
      );
    } else {
      accumulator.stage(
        createVariableGroup(
          accumulator.state,
          {
            styleSourceId: targetSourceId,
            name: extGroup.name,
            variables: properties,
          },
          context
        )
      );
    }
  }

  return accumulator.complete({
    kind: plan.kind,
    counts: {
      importedVariables,
      importedTokens,
      skipped: skippedCount,
      conflicts: plan.conflicts.length,
    },
  });
};
