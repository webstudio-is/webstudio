const uploadProgressStart = 10;
const uploadProgressSpan = 85;

const clampFraction = (fraction: number) =>
  Number.isFinite(fraction) ? Math.max(0, Math.min(1, fraction)) : 0;

export const encodeUploadProgress = (fraction: number) =>
  Math.round(
    uploadProgressStart + clampFraction(fraction) * uploadProgressSpan
  );

export const normalizeUploadProgress = (value: number) =>
  Number.isFinite(value)
    ? clampFraction((value - uploadProgressStart) / uploadProgressSpan)
    : 0;

export const mapUploadProgress = (value: number, start: number, end: number) =>
  Math.round(start + normalizeUploadProgress(value) * (end - start));
