import { renderToStaticMarkup } from "react-dom/server";
import hotToast, { resolveValue, useToaster } from "react-hot-toast/headless";
import { afterEach, describe, expect, test } from "vitest";
import { __testingToast__, toast } from "./toast";

const { getCopyText, getTextContent } = __testingToast__;

const getActiveToasts = () => {
  let toasts: ReturnType<typeof useToaster>["toasts"] = [];
  const Reader = () => {
    toasts = useToaster().toasts;
    return null;
  };
  renderToStaticMarkup(<Reader />);
  return toasts;
};

afterEach(() => {
  hotToast.remove();
});

describe("getTextContent", () => {
  test("returns string toast content as-is", () => {
    expect(getTextContent("Project saved successfully")).toBe(
      "Project saved successfully"
    );
  });

  test("extracts text from jsx toast content", () => {
    expect(
      getTextContent(
        <>
          A new version of Webstudio is available. Reload to get the latest -
          see what&apos;s new at{" "}
          <a href="https://wstd.us/changelog">wstd.us/changelog</a>
        </>
      )
    ).toBe(
      "A new version of Webstudio is available. Reload to get the latest - see what's new at wstd.us/changelog"
    );
  });
});

describe("toast copyText", () => {
  test("defaults success and error toasts to copying displayed text", () => {
    const successId = toast.success("Project saved successfully");
    const errorId = toast.error(<>Could not save project</>);

    const toasts = getActiveToasts();
    const successToast = toasts.find((item) => item.id === successId);
    const errorToast = toasts.find((item) => item.id === errorId);

    expect(successToast).toBeDefined();
    expect(errorToast).toBeDefined();
    expect(
      getCopyText(
        successToast!,
        resolveValue(successToast!.message, successToast!)
      )
    ).toBe("Project saved successfully");
    expect(
      getCopyText(errorToast!, resolveValue(errorToast!.message, errorToast!))
    ).toBe("Could not save project");
  });

  test("uses custom copyText for success and error toasts without changing displayed content", () => {
    const successId = toast.success(
      <>The project has been successfully published.</>,
      { copyText: "https://example.com/about" }
    );
    const errorId = toast.error("Could not copy link", {
      copyText: "https://example.com/page",
    });

    const toasts = getActiveToasts();
    const successToast = toasts.find((item) => item.id === successId);
    const errorToast = toasts.find((item) => item.id === errorId);

    expect(successToast).toBeDefined();
    expect(errorToast).toBeDefined();

    const successChildren = resolveValue(successToast!.message, successToast!);
    expect(getTextContent(successChildren)).toBe(
      "The project has been successfully published."
    );
    expect(getCopyText(successToast!, successChildren)).toBe(
      "https://example.com/about"
    );

    const errorChildren = resolveValue(errorToast!.message, errorToast!);
    expect(getTextContent(errorChildren)).toBe("Could not copy link");
    expect(getCopyText(errorToast!, errorChildren)).toBe(
      "https://example.com/page"
    );
  });

  test("supports default and custom copyText for info and warn toasts", () => {
    const infoDefaultId = toast.info("Info notice");
    const infoCustomId = toast.info("Update available", {
      copyText: "https://wstd.us/changelog",
    });
    const warnDefaultId = toast.warn("Warning notice");
    const warnCustomId = toast.warn("Truncated warning", {
      copyText: "Full warning details",
    });

    const toasts = getActiveToasts();
    const resolveToast = (id: string) => {
      const item = toasts.find((toastItem) => toastItem.id === id);
      expect(item).toBeDefined();
      const children = resolveValue(item!.message, item!);
      return {
        displayed: getTextContent(children),
        copied: getCopyText(item!, children),
      };
    };

    expect(resolveToast(infoDefaultId)).toEqual({
      displayed: "Info notice",
      copied: "Info notice",
    });
    expect(resolveToast(infoCustomId)).toEqual({
      displayed: "Update available",
      copied: "https://wstd.us/changelog",
    });
    expect(resolveToast(warnDefaultId)).toEqual({
      displayed: "Warning notice",
      copied: "Warning notice",
    });
    expect(resolveToast(warnCustomId)).toEqual({
      displayed: "Truncated warning",
      copied: "Full warning details",
    });
  });

  test("falls back to displayed text when copyText is empty or omitted on toast update", () => {
    const emptyId = toast.error("Something went wrong", { copyText: "" });
    toast.success("Published", {
      id: "shared-toast",
      copyText: "https://example.com/",
    });
    toast.success("Updated message", { id: "shared-toast" });

    toast.success("Published", {
      id: "cross-variant-toast",
      copyText: "https://example.com/",
    });
    toast.error("Publish failed", { id: "cross-variant-toast" });

    toast.info("Info", {
      id: "cross-variant-info-warn",
      copyText: "https://wstd.us/changelog",
    });
    toast.warn("Warned", { id: "cross-variant-info-warn" });

    const toasts = getActiveToasts();
    const emptyToast = toasts.find((item) => item.id === emptyId);
    const updatedToast = toasts.find((item) => item.id === "shared-toast");
    const crossVariantToast = toasts.find(
      (item) => item.id === "cross-variant-toast"
    );
    const infoWarnToast = toasts.find(
      (item) => item.id === "cross-variant-info-warn"
    );

    expect(emptyToast).toBeDefined();
    expect(updatedToast).toBeDefined();
    expect(crossVariantToast).toBeDefined();
    expect(infoWarnToast).toBeDefined();
    expect(
      getCopyText(emptyToast!, resolveValue(emptyToast!.message, emptyToast!))
    ).toBe("Something went wrong");
    expect(
      getCopyText(
        updatedToast!,
        resolveValue(updatedToast!.message, updatedToast!)
      )
    ).toBe("Updated message");
    expect(
      getCopyText(
        crossVariantToast!,
        resolveValue(crossVariantToast!.message, crossVariantToast!)
      )
    ).toBe("Publish failed");
    expect(
      getCopyText(
        infoWarnToast!,
        resolveValue(infoWarnToast!.message, infoWarnToast!)
      )
    ).toBe("Warned");
  });
});
