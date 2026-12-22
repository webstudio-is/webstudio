import {
  analyzeCssKeyframes,
  extractCssCustomProperties,
  extractKeyframesNameToken,
  parseCss,
  parseMediaQuery,
  parseValidatedCssStylesheet,
  validateSelector,
} from "@webstudio-is/css-data";
import {
  createRegularStyleSheet,
  FakeStyleElement,
  isKeyframesProperty,
  isStandaloneMediaQueryList,
  parseMediaQueryCondition,
  toKeyframesProperty,
  toValue,
  type TransformValue,
} from "@webstudio-is/css-engine";
import {
  FONT_FORMATS,
  getFontFaces,
  type FontFormat,
} from "@webstudio-is/fonts";
import {
  addKeyframesRules,
  getAssetUrl,
  getTagStyleId,
  isTagStyleTag,
  type Asset,
  type Breakpoint,
  type StyleDecl,
  type WebstudioFragment,
} from "@webstudio-is/sdk";
import * as cssTree from "css-tree";
import { parseWebstudioPragma } from "./webstudio-pragma";
import {
  mapCssValueUrls,
  mapParsedCssStyles,
  traverseStyleValue,
} from "../style-utils";

const tokenId = "clipboard-token";
const rootId = "clipboard-root";
const baseId = "clipboard-base";

export type TokenTransferData = {
  tokenId: string;
  fragment: WebstudioFragment;
  sourceOrigin?: string;
};

type TransferKind = "token" | "tag" | "local";

const transferFormat = (kind: TransferKind) =>
  kind === "token"
    ? { namespace: "token-css", selector: ".ws-token" }
    : kind === "tag"
      ? { namespace: "tag-style-css", selector: ".ws-tag-style" }
      : { namespace: "local-style-css", selector: ".ws-local" };

export const serializeTokenCss = (
  data: TokenTransferData,
  kind: TransferKind = "token"
): string => {
  const { fragment, sourceOrigin } = data;
  const token = fragment.styleSources.find(
    (source) => source.id === data.tokenId
  );
  if (token?.type !== kind) {
    throw new Error("Invalid token data");
  }
  const sheet = createRegularStyleSheet({ element: new FakeStyleElement() });
  const assets = new Map(fragment.assets.map((asset) => [asset.id, asset]));
  const transformValue: TransformValue = (value) => {
    if (value.type === "unparsed" && sourceOrigin !== undefined) {
      const rebased = mapCssValueUrls(value.value, (url) => {
        try {
          return new URL(url, sourceOrigin).href;
        } catch {
          return;
        }
      });
      if (rebased !== value.value) {
        return { ...value, value: rebased };
      }
    }
    if (value.type !== "image" || value.value.type !== "asset") {
      return;
    }
    const asset = assets.get(value.value.value);
    if (asset === undefined) {
      return;
    }
    const url = getAssetUrl(asset, sourceOrigin ?? "https://webstudio.invalid");
    return {
      type: "image",
      value: {
        type: "url",
        url: sourceOrigin ? url.href : url.pathname + url.search,
      },
      hidden: value.hidden,
    };
  };
  sheet.setTransformer(transformValue);
  for (const breakpoint of fragment.breakpoints) {
    sheet.addMediaRule(breakpoint.id, breakpoint);
  }
  const tokenMixin = sheet.addMixinRule(data.tokenId);
  const rootMixin = sheet.addMixinRule(rootId);
  const rootKeyframes: StyleDecl[] = [];
  const rootKeyframeSourceOrder: string[] = [];
  const seenRootKeyframeSources = new Set<string>();
  for (const style of fragment.styles) {
    if (isKeyframesProperty(style.property)) {
      if (
        style.styleSourceId !== data.tokenId &&
        style.value.type === "keyframes"
      ) {
        rootKeyframes.push(style);
        if (seenRootKeyframeSources.has(style.styleSourceId) === false) {
          seenRootKeyframeSources.add(style.styleSourceId);
          rootKeyframeSourceOrder.push(style.styleSourceId);
        }
      }
      continue;
    }
    (style.styleSourceId === data.tokenId
      ? tokenMixin
      : rootMixin
    ).setDeclaration({
      breakpoint: style.breakpointId,
      selector: style.state ?? "",
      property: style.property,
      value: style.value,
    });
  }
  sheet.addNestingRule(":root").applyMixins([rootId]);
  sheet
    .addNestingRule(transferFormat(kind).selector)
    .applyMixins([data.tokenId]);
  if (rootKeyframes.length > 0) {
    addKeyframesRules({
      sheet,
      styles: rootKeyframes,
      rootStyleSourceOrder: rootKeyframeSourceOrder,
    });
  }
  const fonts = fragment.assets.filter((asset) => asset.type === "font");
  for (const face of getFontFaces(fonts, {
    assetBaseUrl: sourceOrigin ? `${sourceOrigin}/cgi/asset/` : "/cgi/asset/",
  })) {
    sheet.addFontFaceRule(face);
  }
  const name = JSON.stringify(
    token.type === "token"
      ? token.name
      : token.type === "tag"
        ? token.tag
        : "local"
  ).replaceAll("*/", "*\\/");
  return `/* @webstudio/${transferFormat(kind).namespace}/v1 ${name} */\n${sheet.cssText}`;
};

type ParsedTokenCss =
  | { owned: false; valid: false }
  | { owned: true; valid: false }
  | { owned: true; valid: true; data: TokenTransferData };

const assetFromUrl = (
  urlText: string,
  type: "image" | "font",
  fontMeta?: {
    family: string;
    style: "normal" | "italic" | "oblique";
    weight: number;
  }
): Asset | undefined => {
  let url: URL;
  try {
    url = new URL(urlText, "https://webstudio.invalid");
  } catch {
    return;
  }
  if (
    url.pathname.startsWith("/cgi/image/") === false &&
    url.pathname.startsWith("/cgi/asset/") === false
  ) {
    return;
  }
  let name: string;
  try {
    name = decodeURIComponent(url.pathname.split("/").at(-1) ?? "");
  } catch {
    return;
  }
  if (name === "") {
    return;
  }
  const format = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  const common = {
    id: url.href,
    projectId: "",
    size: 0,
    name,
    description: null,
    createdAt: "",
  };
  if (type === "font") {
    if (
      FONT_FORMATS.has(format as FontFormat) === false ||
      fontMeta === undefined
    ) {
      return;
    }
    return { ...common, type, format: format as FontFormat, meta: fontMeta };
  }
  return { ...common, type, format, meta: { width: 0, height: 0 } };
};

const isSupportedTokenMediaPrelude = (
  prelude: cssTree.Atrule["prelude"]
): boolean => {
  if (prelude === null || prelude.type !== "AtrulePrelude") {
    return false;
  }
  const rawPrelude = cssTree.generate(prelude).trim();
  const parsed = parseMediaQueryCondition(rawPrelude);
  if (
    parsed === undefined ||
    parsed.wrappedAsFeature ||
    parsed.queries.length === 0
  ) {
    return false;
  }
  if (
    parsed.queries.length === 1 &&
    parsed.queries[0].modifier === null &&
    parsed.queries[0].mediaType?.toLowerCase() === "all" &&
    parsed.queries[0].condition === null
  ) {
    return true;
  }
  return parsed.queries.every(
    (query) =>
      query.modifier === null &&
      (query.mediaType === null || query.mediaType.toLowerCase() === "all") &&
      query.condition !== null
  );
};

const parseTokenBreakpointMedia = (
  breakpointId: string
): Pick<Breakpoint, "minWidth" | "maxWidth" | "condition"> | undefined => {
  const media = parseMediaQuery(breakpointId, { preserveNonPixelWidth: true });
  if (media !== undefined) {
    const representedQuery =
      media.condition === undefined
        ? [
            media.minWidth === undefined
              ? undefined
              : `(min-width:${media.minWidth}px)`,
            media.maxWidth === undefined
              ? undefined
              : `(max-width:${media.maxWidth}px)`,
          ]
            .filter(Boolean)
            .join(" and ")
        : isStandaloneMediaQueryList(media.condition)
          ? media.condition
          : `(${media.condition})`;
    if (breakpointId.toLowerCase() === representedQuery.toLowerCase()) {
      return media;
    }
  }
  const parsedCondition = parseMediaQueryCondition(breakpointId);
  if (
    parsedCondition === undefined ||
    parsedCondition.wrappedAsFeature ||
    parsedCondition.queries.some(
      (query) =>
        query.modifier !== null ||
        query.mediaType !== null ||
        query.condition === null
    )
  ) {
    return undefined;
  }
  if (parsedCondition.queries.length === 1) {
    const [onlyQuery] = parsedCondition.queries;
    if (onlyQuery.condition?.type === "feature") {
      return {
        condition:
          onlyQuery.condition.value === null
            ? onlyQuery.condition.name
            : `${onlyQuery.condition.name}:${onlyQuery.condition.value}`,
      };
    }
    if (onlyQuery.condition?.type === "raw") {
      return { condition: onlyQuery.condition.text.slice(1, -1) };
    }
  }
  return { condition: breakpointId };
};

const parseStyleSourceTransferData = (
  source: string,
  kind: TransferKind
): ParsedTokenCss => {
  const format = transferFormat(kind);
  const pragma = parseWebstudioPragma({
    source,
    syntax: "css",
    namespace: format.namespace,
  });
  if (pragma.valid === false) {
    return pragma;
  }
  if (
    pragma.version !== "v1" ||
    typeof pragma.value !== "string" ||
    (kind === "tag" && !isTagStyleTag(pragma.value)) ||
    (kind === "local" && pragma.value !== "local") ||
    source.slice(0, pragma.start).trim() !== ""
  ) {
    return { owned: true, valid: false };
  }
  const body = source.slice(pragma.end);
  const { ast, error: syntaxError } = parseValidatedCssStylesheet(body);
  const fonts: Asset[] = [];
  const visit = (
    nodes: cssTree.List<cssTree.CssNode>,
    inMedia = false
  ): boolean =>
    nodes.toArray().every((node) => {
      if (node.type === "Rule") {
        const rootSelector =
          node.prelude.type === "SelectorList" &&
          node.prelude.children
            .toArray()
            .every(
              (item) =>
                item.type === "Selector" &&
                item.children.first?.type === "PseudoClassSelector" &&
                item.children.first.name === "root"
            );
        const tokenSelector =
          node.prelude.type === "SelectorList" &&
          node.prelude.children
            .toArray()
            .every(
              (item) =>
                item.type === "Selector" &&
                item.children.first?.type === "ClassSelector" &&
                item.children.first.name === format.selector.slice(1)
            );
        return node.block !== null && (rootSelector || tokenSelector);
      }
      if (node.type !== "Atrule" || node.block === null) {
        return false;
      }
      if (node.name.toLowerCase() === "keyframes") {
        return extractKeyframesNameToken(node) !== undefined;
      }
      if (inMedia) {
        return false;
      }
      if (node.name.toLowerCase() === "media") {
        return (
          isSupportedTokenMediaPrelude(node.prelude) &&
          visit(node.block.children, true)
        );
      }
      if (node.name.toLowerCase() === "font-face") {
        const declarations = new Map<string, cssTree.Declaration>();
        node.block.children.forEach((child) => {
          if (child.type === "Declaration") {
            declarations.set(child.property.toLowerCase(), child);
          }
        });
        const familyText = declarations.get("font-family")?.value;
        const familyPart =
          familyText?.type === "Value" && familyText.children.size === 1
            ? familyText.children.first
            : undefined;
        const family =
          familyPart?.type === "String"
            ? familyPart.value
            : familyText
              ? cssTree.generate(familyText)
              : "";
        const styleText = declarations.get("font-style")?.value;
        const style = styleText ? cssTree.generate(styleText) : "normal";
        const weightText = declarations.get("font-weight")?.value;
        let weight = 400;
        let foundWeight = false;
        if (weightText !== undefined) {
          cssTree.walk(weightText, (part) => {
            if (part.type === "Number" && !foundWeight) {
              weight = Number(part.value);
              foundWeight = true;
            }
          });
        }
        const src = declarations.get("src")?.value;
        if (
          family === "" ||
          (style !== "normal" && style !== "italic" && style !== "oblique") ||
          Number.isFinite(weight) === false ||
          src === undefined
        ) {
          return false;
        }
        let foundUrl = false;
        let validUrls = true;
        cssTree.walk(src, (node) => {
          if (node.type !== "Url") {
            return;
          }
          foundUrl = true;
          const asset = assetFromUrl(node.value, "font", {
            family,
            style,
            weight,
          });
          if (asset === undefined) {
            validUrls = false;
          } else {
            fonts.push(asset);
          }
        });
        return foundUrl && validUrls;
      }
      return false;
    });
  if (
    syntaxError !== undefined ||
    ast === undefined ||
    ast.type !== "StyleSheet" ||
    !visit(ast.children)
  ) {
    return { owned: true, valid: false };
  }
  const customProperties = extractCssCustomProperties(body, ast);
  const parsed = parseCss(body, customProperties, ast, {
    preserveShorthandVariables: true,
    preserveNonPixelWidth: true,
    parseSelector: (selector) => {
      const name =
        selector.children.first?.type === "PseudoClassSelector"
          ? ":root"
          : format.selector;
      return {
        name,
        state: cssTree.generate(selector).slice(name.length) || undefined,
      };
    },
  });
  const analyzedKeyframes = analyzeCssKeyframes(
    body,
    customProperties,
    {
      preserveShorthandVariables: true,
      preserveNonPixelWidth: true,
      strictMedia: false,
    },
    ast
  );
  if (
    parsed.errors.length > 0 ||
    analyzedKeyframes.errors.length > 0 ||
    analyzedKeyframes.unextractableNames.size > 0 ||
    parsed.styles.some(
      (style) =>
        (style.selector === ":root" && !style.property.startsWith("--")) ||
        (kind === "tag" &&
          style.selector !== ":root" &&
          style.state !== undefined &&
          validateSelector(style.state).success === false)
    )
  ) {
    return { owned: true, valid: false };
  }
  const breakpoints = new Map<string, Breakpoint>();
  breakpoints.set(baseId, { id: baseId, label: "Base" });
  const assets = new Map<string, Asset>(
    fonts.map((asset) => [asset.id, asset])
  );
  let sourceOrigin: string | undefined;
  let invalidBreakpoint = false;
  const ensureBreakpoint = (breakpoint: string | undefined) => {
    const breakpointId = breakpoint ?? baseId;
    if (!breakpoints.has(breakpointId)) {
      const media = parseTokenBreakpointMedia(breakpointId);
      if (media === undefined) {
        invalidBreakpoint = true;
        return;
      }
      breakpoints.set(breakpointId, {
        id: breakpointId,
        label: breakpointId,
        ...media,
      });
    }
    return breakpointId;
  };
  const collectStyleAssets = (value: StyleDecl["value"]) => {
    traverseStyleValue(value, (item) => {
      if (item.type === "image" && item.value.type === "url") {
        const asset = assetFromUrl(item.value.url, "image");
        if (asset !== undefined) {
          assets.set(asset.id, asset);
          item.value = { type: "asset", value: asset.id };
        }
      }
      if (item.type === "unparsed") {
        mapCssValueUrls(item.value, (url) => {
          const asset = assetFromUrl(url, "image");
          if (asset !== undefined) {
            assets.set(asset.id, asset);
          }
          return;
        });
      }
    });
  };
  const styles = mapParsedCssStyles(parsed.styles, (style) => {
    const breakpointId = ensureBreakpoint(style.breakpoint);
    if (breakpointId === undefined) {
      return;
    }
    const value = structuredClone(
      style.value.type === "var"
        ? { type: "unparsed" as const, value: toValue(style.value) }
        : style.value
    );
    collectStyleAssets(value);
    const isRoot = style.selector === ":root";
    return {
      styleSourceId: isRoot ? rootId : tokenId,
      breakpointId,
      value,
      state: style.state,
    };
  });
  for (const keyframe of analyzedKeyframes.keyframes) {
    const breakpointId = ensureBreakpoint(keyframe.breakpoint);
    if (breakpointId === undefined) {
      continue;
    }
    const value = structuredClone(keyframe.value);
    collectStyleAssets(value);
    styles.push({
      styleSourceId: rootId,
      breakpointId,
      property: toKeyframesProperty(keyframe.name),
      value,
    });
  }
  if (invalidBreakpoint) {
    return { owned: true, valid: false };
  }
  for (const asset of assets.values()) {
    const url = new URL(asset.id);
    if (url.hostname !== "webstudio.invalid") {
      if (sourceOrigin !== undefined && sourceOrigin !== url.origin) {
        return { owned: true, valid: false };
      }
      sourceOrigin = url.origin;
    }
  }
  const tagStyleId = kind === "tag" ? getTagStyleId(pragma.value) : tokenId;
  const fragment: WebstudioFragment = {
    children: [],
    instances: [],
    props: [],
    dataSources: [],
    resources: [],
    styleSourceSelections: [],
    styleSources: [
      kind === "token"
        ? { type: "token", id: tokenId, name: pragma.value }
        : kind === "tag"
          ? { type: "tag", id: tagStyleId, tag: pragma.value }
          : { type: "local", id: tokenId },
    ],
    styles,
    breakpoints: [...breakpoints.values()],
    assets: [...assets.values()],
  };
  return {
    owned: true,
    valid: true,
    data: {
      tokenId: tagStyleId,
      fragment: {
        ...fragment,
        styles:
          kind === "token"
            ? fragment.styles
            : fragment.styles.map((style) =>
                style.styleSourceId === tokenId
                  ? { ...style, styleSourceId: tagStyleId }
                  : style
              ),
      },
      sourceOrigin,
    },
  };
};

export const parseTokenTransferData = (source: string) =>
  parseStyleSourceTransferData(source, "token");

export const parseTagStyleTransferData = (source: string) =>
  parseStyleSourceTransferData(source, "tag");

export const parseLocalStyleTransferData = (source: string) =>
  parseStyleSourceTransferData(source, "local");

export const parseReusableStyleSourceTransferData = (source: string) => {
  const tagStyle = parseTagStyleTransferData(source);
  return tagStyle.owned ? tagStyle : parseLocalStyleTransferData(source);
};
