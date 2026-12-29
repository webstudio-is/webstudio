import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { renderTemplate } from "@webstudio-is/template";
import { Lottie } from "./lottie";
import { meta as lottieTemplate } from "./lottie.template";
import { resolveLottieMachine } from "./lottie-options";

test("new Lottie instances select the file's state machine without changing existing instances", () => {
  const fragment = renderTemplate(lottieTemplate.template, undefined, [], {
    componentIds: new Map([[Lottie, "Lottie"]]),
  });
  const selection = fragment.props.find((prop) => prop.name === "stateMachine");
  expect(selection).toMatchObject({ type: "string", value: "Auto" });
  const manifest = { stateMachines: [{ id: "first" }] } as Parameters<
    typeof resolveLottieMachine
  >[0];
  expect(resolveLottieMachine(manifest, "Auto")).toBe("first");
  expect(resolveLottieMachine(manifest)).toBeUndefined();
});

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
