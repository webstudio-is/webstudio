import { createElement, forwardRef, type HTMLAttributes } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { expect, test } from "vitest";
import type {
  AnyComponent,
  WebstudioComponentSystemProps,
} from "@webstudio-is/react-sdk";
import { $registeredComponentMetas } from "~/shared/nano-states";
import { $instances } from "~/shared/sync/data-stores";
import {
  WebstudioComponentCanvas,
  WebstudioComponentPreview,
} from "./webstudio-component";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const TestComponent: AnyComponent = forwardRef<
  HTMLElement,
  HTMLAttributes<HTMLElement> & WebstudioComponentSystemProps
>((props, ref) => createElement("div", { ...props, ref }));

test.each([WebstudioComponentCanvas, WebstudioComponentPreview])(
  "provides opted-in components with their Navigator name",
  async (Render) => {
    const instances = $instances.get();
    const metas = $registeredComponentMetas.get();
    const instance = {
      id: "group",
      type: "instance" as const,
      component: "TestGroup",
      label: "Hero",
      children: [],
    };
    $instances.set(new Map([[instance.id, instance]]));
    $registeredComponentMetas.set(
      new Map([[instance.component, { includeInstanceLabel: true }]])
    );
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          <Render
            instance={instance}
            instanceSelector={[instance.id]}
            components={new Map([[instance.component, TestComponent]])}
          />
        );
      });
      expect(
        container
          .querySelector('[data-ws-id="group"]')
          ?.getAttribute("data-ws-label")
      ).toBe("Hero");
    } finally {
      await act(async () => root.unmount());
      container.remove();
      $instances.set(instances);
      $registeredComponentMetas.set(metas);
    }
  }
);
