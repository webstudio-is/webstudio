import { render, cleanup, waitFor } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { Shader } from "./shader";
import { paperEffects } from "./__generated__/paper-effects";

afterEach(cleanup);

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
