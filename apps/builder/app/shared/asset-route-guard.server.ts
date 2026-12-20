import env from "~/env/env.server";

const PROTECTED_HOST =
  /^(?:assets(?:-dev)?\.webstudio\.is|(?:.+\.)?(?:(?:staging|development)\.webstudio\.is|wstd\.(?:work|io)))$/;
const PERCENT_ENCODED = /%[0-9a-f]{2}/i;
const MAX_DECODE_PASSES = 3;

const decodeBounded = (raw: string): string | undefined => {
  let current = raw;
  for (let pass = 0; pass < MAX_DECODE_PASSES; pass += 1) {
    try {
      current = decodeURIComponent(current);
    } catch {
      return undefined;
    }
    if (!PERCENT_ENCODED.test(current)) {
      return current;
    }
  }
  return undefined;
};

const toSegments = (value: string): string[] | undefined => {
  if (value.includes("\0")) {
    return undefined;
  }
  const parts = value
    .replace(/\\/g, "/")
    .split("/")
    .filter((p) => p && p !== ".");
  return parts.includes("..") ? undefined : parts.map((p) => p.toLowerCase());
};

const matchesPrefix = (segments: string[], prefixes: string[][]) =>
  prefixes.some(
    (p) => segments.length >= p.length && p.every((s, i) => segments[i] === s)
  );

export type PublicAssetGuardOptions = {
  rawName: string;
  requestHostname?: string;
  keyPrefix?: string;
  protectedOrigins?: ReadonlyArray<string | undefined>;
  protectedBuckets?: ReadonlyArray<string | undefined>;
};

export const isBlockedBuildSnapshotAssetRequest = (
  options: PublicAssetGuardOptions
): boolean => {
  const decoded = decodeBounded(options.rawName);
  if (decoded === undefined) {
    return true;
  }
  const custom = toSegments(options.keyPrefix ?? env.BUILD_S3_KEY_PREFIX) ?? [];
  const prefixes = custom.length > 0 ? [["builds"], custom] : [["builds"]];

  if (!URL.canParse(decoded)) {
    const segments =
      decoded.startsWith("/") || decoded.startsWith("\\")
        ? undefined
        : toSegments(decoded);
    return segments === undefined || matchesPrefix(segments, prefixes);
  }

  const parsed = new URL(decoded);
  const host = parsed.hostname.toLowerCase();
  const origins = options.protectedOrigins ?? [
    env.RESIZE_ORIGIN,
    env.S3_ENDPOINT,
    env.BUILD_S3_ENDPOINT,
  ];
  const isProtected =
    PROTECTED_HOST.test(host) ||
    host === options.requestHostname?.toLowerCase() ||
    origins.some(
      (o) => o && URL.canParse(o) && new URL(o).hostname.toLowerCase() === host
    );
  if (!isProtected) {
    return false;
  }
  const pathname = decodeBounded(parsed.pathname);
  const segments =
    pathname === undefined
      ? undefined
      : toSegments(
          pathname
            .replace(/\\/g, "/")
            .replace(/^\/+cgi\/(?:asset|image|video)\//i, "")
        );
  if (segments === undefined || matchesPrefix(segments, prefixes)) {
    return true;
  }
  const buckets = options.protectedBuckets ?? [
    env.S3_BUCKET,
    env.BUILD_S3_BUCKET,
  ];
  return (
    segments.length >= 2 &&
    buckets.some((b) => b?.toLowerCase() === segments[0]) &&
    matchesPrefix(segments.slice(1), prefixes)
  );
};

export const assertPublicAssetPathAllowed = (
  options: PublicAssetGuardOptions
): void => {
  if (isBlockedBuildSnapshotAssetRequest(options)) {
    throw new Response("Not found", {
      status: 404,
      headers: { "cache-control": "no-store" },
    });
  }
};
