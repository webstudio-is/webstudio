import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { Lottie } from "./lottie";

test("server rendering keeps player configuration and canvas asset IDs off the wrapper", () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const html = renderToStaticMarkup(
      <Lottie
        src="https://example.com/animation.lottie"
        animationId="intro"
        direction="reverse"
        $webstudio$canvasOnly$assetId="asset"
        id="illustration"
      />
    );
    expect(html).toContain('id="illustration"');
    expect(html).not.toContain("animation.lottie");
    expect(html).not.toContain("intro");
    expect(html).not.toContain("reverse");
    expect(error).not.toHaveBeenCalled();
  } finally {
    error.mockRestore();
  }
});
