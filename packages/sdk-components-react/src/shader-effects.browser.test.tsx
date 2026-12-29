import { render, cleanup, waitFor } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { Shader } from "./shader";
import { paperEffects } from "./__generated__/paper-effects";

afterEach(cleanup);

test("plays a .frag file from a URL with separate uniforms", async () => {
  const src = new URL("./fixtures/water.frag?v=2", import.meta.url).href;
  const view = render(
    <Shader
      shader="File"
      src={src}
      code="unused"
      uniforms='{"amount":0.5}'
      style={{ width: 200, height: 200 }}
    />
  );
  await waitFor(
    () => expect(view.container.querySelector("canvas")).not.toBeNull(),
    { timeout: 10000 }
  );
});

test.each(Object.keys(paperEffects))(
  "renders %s with its default inputs",
  async (shader) => {
    const view = render(
      <Shader shader={shader} style={{ width: 200, height: 200 }} />
    );
    await waitFor(
      () => expect(view.container.querySelector("canvas")).not.toBeNull(),
      { timeout: 10000 }
    );
  }
);
