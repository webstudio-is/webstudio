import { expect, test } from "vitest";
import {
  encodeUploadProgress,
  mapUploadProgress,
  normalizeUploadProgress,
} from "./upload-progress";

test("encodes, normalizes, and maps 10..95 upload progress with clamping", () => {
  expect(encodeUploadProgress(0)).toBe(10);
  expect(encodeUploadProgress(0.5)).toBe(53);
  expect(encodeUploadProgress(1)).toBe(95);
  expect(encodeUploadProgress(-0.5)).toBe(10);
  expect(encodeUploadProgress(1.5)).toBe(95);
  expect(encodeUploadProgress(Number.NaN)).toBe(10);

  expect(normalizeUploadProgress(10)).toBe(0);
  expect(normalizeUploadProgress(52.5)).toBe(0.5);
  expect(normalizeUploadProgress(95)).toBe(1);
  expect(normalizeUploadProgress(0)).toBe(0);
  expect(normalizeUploadProgress(100)).toBe(1);
  expect(normalizeUploadProgress(Number.POSITIVE_INFINITY)).toBe(0);

  expect(mapUploadProgress(10, 10, 70)).toBe(10);
  expect(mapUploadProgress(52.5, 10, 70)).toBe(40);
  expect(mapUploadProgress(95, 10, 70)).toBe(70);
});
