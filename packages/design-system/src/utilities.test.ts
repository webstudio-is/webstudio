import { afterEach, describe, expect, test, vi } from "vitest";
import { copyTextToClipboard } from "./utilities";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("copyTextToClipboard", () => {
  test("writes text when clipboard API is available", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });

    await expect(copyTextToClipboard("hello world")).resolves.toBeUndefined();
    expect(writeText).toHaveBeenCalledExactlyOnceWith("hello world");
  });

  test("rejects when navigator or clipboard writeText is missing", async () => {
    vi.stubGlobal("navigator", undefined);
    await expect(copyTextToClipboard("hello")).rejects.toThrow();

    vi.stubGlobal("navigator", {});
    await expect(copyTextToClipboard("hello")).rejects.toThrow();
  });

  test("propagates rejections from clipboard writeText", async () => {
    const error = new Error("Clipboard permission denied");
    const writeText = vi.fn().mockRejectedValue(error);
    vi.stubGlobal("navigator", { clipboard: { writeText } });

    await expect(copyTextToClipboard("hello")).rejects.toBe(error);
    expect(writeText).toHaveBeenCalledExactlyOnceWith("hello");
  });
});
