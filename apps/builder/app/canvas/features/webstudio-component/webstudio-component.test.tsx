import { createRef } from "react";
import { CanvasAnimationBindings } from "../animation-bindings";
import { Button } from "@webstudio-is/sdk-components-react/components";
import {
  Dialog,
  DialogTrigger,
  DialogOverlay,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@webstudio-is/sdk-components-react-radix";
import { $dataSourceVariables } from "~/shared/nano-states/variables";
import { atom } from "nanostores";
import {
  AnimationGroupContext,
  AnimationBindings,
  type AnimationValues,
} from "@webstudio-is/sdk-components-react/player-progress";
import { $propValuesByInstanceSelector } from "~/shared/nano-states/props";
import { $syncStatus } from "@webstudio-is/sync-client";
import { submitPreviewForm } from "~/shared/preview-form-bridge";
import { describe, test, expect, vi } from "vitest";
import {
  __testing__,
  WebstudioComponentPreview,
  WebstudioComponentCanvas,
} from "./webstudio-component";
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import {
  $pages,
  $instances,
  $props,
  $dataSources,
} from "~/shared/sync/data-stores";
import { $selectedPageId, $selectedPageHash } from "~/shared/nano-states/pages";
import { $systemDataByPage } from "~/shared/system";
import { registerContainers } from "~/shared/sync/sync-stores";
import type { ManagedFormResponse } from "@webstudio-is/sdk/runtime";
import {
  collectionComponent,
  type Prop,
  elementComponent,
  encodeDataVariableId,
  type Instance,
  type System,
} from "@webstudio-is/sdk";

vi.mock("~/shared/preview-form-bridge", () => ({ submitPreviewForm: vi.fn() }));

registerContainers();
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { computeComponentKey, getPreviewCurrentUrl, getHtmlEmbedCanvasProps } =
  __testing__;

describe("getHtmlEmbedCanvasProps", () => {
  test.each([
    [undefined, "settled", true],
    [false, "settled", true],
    [true, "settled", false],
    [false, "pending", false],
  ] as const)(
    "sets HtmlEmbed script execution for safeMode=%p and resources=%p",
    (isSafeMode, resourcesState, executeScripts) => {
      expect(
        getHtmlEmbedCanvasProps({
          component: "HtmlEmbed",
          isSafeMode,
          resourcesState,
        })
      ).toEqual({ $ws$executeScripts: executeScripts });
    }
  );

  test("does not pass the private prop to other components", () => {
    expect(
      getHtmlEmbedCanvasProps({
        component: "Button",
        isSafeMode: false,
        resourcesState: "settled",
      })
    ).toEqual({});
  });
});

describe("computeComponentKey - key generation logic", () => {
  test("prioritizes assetId over other props", () => {
    expect(
      computeComponentKey({
        $webstudio$canvasOnly$assetId: "asset-123",
        src: "/image.jpg",
        defaultValue: "default",
      })
    ).toBe("asset-123");
  });

  test("falls back to defaultValue when no assetId", () => {
    expect(
      computeComponentKey({
        src: "/image.jpg",
        defaultValue: "default-value",
      })
    ).toBe("default-value");
  });

  test("uses src when no assetId or defaultValue", () => {
    expect(
      computeComponentKey({
        src: "/path/to/video.mp4",
      })
    ).toBe("/path/to/video.mp4");
  });

  test("returns undefined when no relevant props", () => {
    expect(computeComponentKey({})).toBeUndefined();
  });

  test("handles null and undefined values", () => {
    expect(
      computeComponentKey({
        src: null,
        defaultValue: undefined,
      })
    ).toBeUndefined();
  });

  test("coerces defaultValue to string", () => {
    expect(computeComponentKey({ defaultValue: 42 })).toBe("42");
    expect(computeComponentKey({ defaultValue: true })).toBe("true");
    expect(computeComponentKey({ defaultValue: 0 })).toBe("0");
  });

  test("coerces src to string", () => {
    expect(computeComponentKey({ src: "string-src" })).toBe("string-src");
    expect(computeComponentKey({ src: 123 })).toBe("123");
    expect(computeComponentKey({ src: undefined })).toBeUndefined();
  });

  test("different assetIds produce different keys", () => {
    const key1 = computeComponentKey({
      $webstudio$canvasOnly$assetId: "asset-123",
      src: "/image.jpg",
    });
    const key2 = computeComponentKey({
      $webstudio$canvasOnly$assetId: "asset-456",
      src: "/image.jpg",
    });

    expect(key1).not.toBe(key2);
  });

  test("different src values produce different keys", () => {
    const key1 = computeComponentKey({ src: "/assets/video1.mp4" });
    const key2 = computeComponentKey({ src: "/assets/video2.mp4" });

    expect(key1).not.toBe(key2);
  });
});

describe("getPreviewCurrentUrl", () => {
  test("builds current preview url from pathname, search, and selected hash", () => {
    const url = getPreviewCurrentUrl(
      {
        pathname: "/my-page",
        search: {
          tag: "blue",
          empty: "",
          missing: undefined,
        },
      },
      "#section"
    );

    expect(url.pathname).toBe("/my-page");
    expect(url.search).toBe("?tag=blue&empty=");
    expect(url.hash).toBe("#section");
  });

  test("preserves repeated query values for Preview Form submissions", () => {
    const url = getPreviewCurrentUrl(
      {
        pathname: "/contact",
        search: { choice: ["a", "b"], source: "newsletter" },
      },
      ""
    );

    expect(url.searchParams.getAll("choice")).toEqual(["a", "b"]);
    expect(url.search).toBe("?choice=a&choice=b&source=newsletter");
  });
});

test("the Canvas Form adapter forwards dirty drafts to the parent persistence barrier", async () => {
  $syncStatus.set({ status: "syncing" });
  let finish:
    | ((response: Awaited<ReturnType<typeof submitPreviewForm>>) => void)
    | undefined;
  vi.mocked(submitPreviewForm).mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  try {
    const settled = vi.fn();
    const signal = new AbortController().signal;
    const result = __testing__
      .submitManagedFormFromPreview(
        "form",
        { email: "visitor@example.com" },
        signal
      )
      .then(settled);
    expect(submitPreviewForm).toHaveBeenCalledWith(
      expect.objectContaining({
        managedFormId: "form",
        values: { email: "visitor@example.com" },
        signal,
      })
    );
    await Promise.resolve();
    expect(settled).not.toHaveBeenCalled();
    const response = { success: true, status: 200, results: [], errors: [] };
    finish?.(response);
    await result;
    expect(settled).toHaveBeenCalledWith(response);
  } finally {
    $syncStatus.set({ status: "idle" });
    vi.mocked(submitPreviewForm).mockReset();
  }
});

test.each(["query", "hash", "params"] as const)(
  "Preview %s navigation cancels a pending Form without remounting",
  async (navigation) => {
    const savedPages = $pages.get();
    const savedPageId = $selectedPageId.get();
    const savedSystemData = $systemDataByPage.get();
    const savedHash = $selectedPageHash.get();
    $pages.set({
      homePageId: "home",
      rootFolderId: "folder",
      folders: new Map([
        [
          "folder",
          { id: "folder", name: "Root", slug: "", children: ["home"] },
        ],
      ]),
      pages: new Map([
        [
          "home",
          {
            id: "home",
            name: "Home",
            title: "Home",
            path: ":slug",
            rootInstanceId: "body",
            meta: {},
          },
        ],
      ]),
    });
    $selectedPageId.set("home");
    $systemDataByPage.set(
      new Map([["home", { params: { slug: "before" }, search: {} }]])
    );
    $selectedPageHash.set({ hash: "" });
    const location = window.location.href;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    let finish: ((response: ManagedFormResponse) => void) | undefined;
    let signal: AbortSignal | undefined;
    const redirect = vi.fn();
    const result = vi.fn();
    const state = vi.fn();
    const { PreviewResourceForm } = __testing__;
    try {
      await act(async () =>
        root.render(
          <PreviewResourceForm
            action={[{ dataSourceId: "resource" }]}
            successRedirect="/done"
            onManagedSubmit={(_values, requestSignal) => {
              signal = requestSignal;
              return new Promise((resolve) => {
                finish = resolve;
              });
            }}
            onSuccessRedirect={redirect}
            onResultChange={result}
            onStateChange={state}
          >
            <button type="submit">Send</button>
          </PreviewResourceForm>
        )
      );
      const form = container.querySelector("form");
      await act(async () => container.querySelector("button")?.click());
      expect(form?.getAttribute("aria-busy")).toBe("true");
      await act(async () => {
        if (navigation === "hash") {
          $selectedPageHash.set({ hash: "#next" });
        } else {
          $systemDataByPage.set(
            new Map<string, Pick<System, "params" | "search">>([
              [
                "home",
                {
                  params: {
                    slug: navigation === "params" ? "after" : "before",
                  },
                  search:
                    navigation === "query"
                      ? { q: ["next"] }
                      : navigation === "params"
                        ? { q: "next" }
                        : {},
                },
              ],
            ])
          );
        }
      });
      expect(container.querySelector("form")).toBe(form);
      expect(window.location.href).toBe(location);
      expect(signal?.aborted).toBe(true);
      await act(async () =>
        finish?.({ success: true, status: 200, results: [], errors: [] })
      );
      expect(redirect).not.toHaveBeenCalled();
      expect(result).not.toHaveBeenCalled();
      expect(state).not.toHaveBeenCalledWith("success");
      expect(form?.getAttribute("aria-busy")).toBeNull();
      expect(form?.getAttribute("data-state")).toBeNull();
    } finally {
      await act(async () => root.unmount());
      container.remove();
      $pages.set(savedPages);
      $selectedPageId.set(savedPageId);
      $systemDataByPage.set(savedSystemData);
      $selectedPageHash.set(savedHash);
    }
  }
);

test.each([WebstudioComponentPreview, WebstudioComponentCanvas])(
  "updates a bound prop and text on the rendered animation target",
  async (Component) => {
    const host = document.createElement("div");
    const root = createRoot(host);
    const target: Instance = {
      type: "instance",
      id: "target",
      component: elementComponent,
      tag: "section",
      children: [
        {
          type: "expression" as const,
          value:
            encodeDataVariableId("$animation$group") +
            ".toString.progress ?? 0",
        },
      ],
    };
    const $values = atom<AnimationValues | undefined>();
    const previous = {
      instances: $instances.get(),
      props: $props.get(),
      variables: $dataSourceVariables.get(),
      values: $propValuesByInstanceSelector.get(),
    };
    const group = {
      instanceId: "group",
      connect: () => {
        throw Error();
      },
      subscribeValues: (
        element: Element,
        listener: (values?: AnimationValues) => void
      ) => {
        expect(element).toBe(host.firstElementChild);
        return $values.subscribe(listener);
      },
    };
    try {
      $instances.set(
        new Map([
          ["target", target],
          [
            "group",
            {
              type: "instance",
              id: "group",
              component:
                "@webstudio-is/sdk-components-animation:AnimateChildren",
              children: [{ type: "id", value: "target" }],
            },
          ],
        ])
      );
      $props.set(
        new Map<string, Prop>([
          [
            "click",
            {
              id: "click",
              instanceId: "target",
              name: "onClick",
              type: "action",
              value: [
                {
                  type: "execute",
                  args: [],
                  code:
                    encodeDataVariableId("saved") +
                    " = " +
                    encodeDataVariableId("$animation$group") +
                    ".toString.progress",
                },
              ],
            },
          ],
          [
            "title",
            {
              type: "expression",
              name: "title",
              instanceId: "target",
              id: "title",
              value:
                encodeDataVariableId("$animation$group") +
                '.toString.playState ?? "waiting"',
            },
          ],
        ])
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
      $propValuesByInstanceSelector.set(
        new Map([[JSON.stringify(["target", "group"]), new Map()]])
      );
      await act(async () =>
        root.render(
          <AnimationGroupContext.Provider value={group}>
            <CanvasAnimationBindings>
              <Component
                instance={target}
                instanceSelector={["target", "group"]}
                components={new Map()}
              />
            </CanvasAnimationBindings>
          </AnimationGroupContext.Provider>
        )
      );
      const sample = {
        progress: 1.2,
        currentIteration: 1,
        overallProgress: undefined,
        playState: "running",
      } as const;
      await act(async () => $values.set({ toString: sample }));
      expect(host.firstElementChild?.getAttribute("title")).toBe("running");
      expect(host.textContent).toBe("1.2");
      if (Component === WebstudioComponentPreview) {
        await act(async () => host.querySelector("section")!.click());
        expect($dataSourceVariables.get().get("saved")).toBe(1.2);
      }
      const listeners = $instances.lc;
      for (let index = 0; index < 10; index++) {
        await act(async () =>
          $values.set({ toString: { ...sample, progress: index } })
        );
      }
      expect($instances.lc).toBe(listeners);
      await act(async () => $values.set(undefined));
      expect(host.firstElementChild?.getAttribute("title")).toBe("waiting");
      expect(host.textContent).toBe("0");
    } finally {
      await act(async () => root.unmount());
      $dataSourceVariables.set(previous.variables);
      $instances.set(previous.instances);
      $props.set(previous.props);
      $propValuesByInstanceSelector.set(previous.values);
    }
    expect($values.lc).toBe(0);
  }
);

test("a bound Dialog trigger keeps its click, ref and group while portal content has no target", async () => {
  const host = document.createElement("section");
  document.body.appendChild(host);
  const root = createRoot(host);
  const trigger = createRef<HTMLButtonElement>();
  const authored = createRef<HTMLButtonElement>();
  const onClick = vi.fn();
  const values = atom<AnimationValues | undefined>({
    Fade: {
      progress: 0.75,
      currentIteration: 0,
      overallProgress: undefined,
      playState: "running",
    },
  });
  const group = {
    instanceId: "group",
    connect: () => {
      throw Error();
    },
    subscribeValues: (
      element: Element,
      listener: (values?: AnimationValues) => void
    ) => (host.contains(element) ? values.subscribe(listener) : () => {}),
  };
  try {
    await act(async () =>
      root.render(
        <AnimationGroupContext.Provider value={group}>
          <AnimationBindings target groups={[]}>
            {() => (
              <Dialog>
                <DialogTrigger
                  ref={trigger}
                  {...{
                    title: "trigger",
                    style: { opacity: 0.4 },
                    className: "trigger",
                  }}
                >
                  <AnimationBindings groups={["group"]}>
                    {([source]) => (
                      <>
                        <Button
                          ref={authored}
                          type="submit"
                          className="button"
                          style={{ color: "red" }}
                          onClick={onClick}
                          title={String(source?.Fade.progress)}
                        >
                          Open
                        </Button>
                      </>
                    )}
                  </AnimationBindings>
                </DialogTrigger>
                <DialogOverlay>
                  <DialogContent>
                    <DialogTitle>Title</DialogTitle>
                    <DialogDescription>Description</DialogDescription>
                    <AnimationBindings groups={["group"]}>
                      {([source]) => (
                        <>
                          <output>{String(source?.Fade.progress)}</output>
                        </>
                      )}
                    </AnimationBindings>
                  </DialogContent>
                </DialogOverlay>
              </Dialog>
            )}
          </AnimationBindings>
        </AnimationGroupContext.Provider>
      )
    );
    const button = host.querySelector("button")!;
    expect.soft(button.title).toBe("0.75");
    expect.soft(button.type).toBe("submit");
    expect.soft(button.className).toBe("trigger button");
    expect.soft(button.style.opacity).toBe("0.4");
    expect.soft(button.style.color).toBe("red");
    expect.soft(trigger.current).toBe(button);
    expect(authored.current).toBe(button);
    expect.soft(button.getAttribute("aria-haspopup")).toBe("dialog");
    await act(async () => button.click());
    expect(onClick).toHaveBeenCalledOnce();
    await vi.waitFor(() =>
      expect(
        document.querySelector('[role="dialog"] output')?.textContent
      ).toBe("undefined")
    );
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

test.each([WebstudioComponentPreview, WebstudioComponentCanvas])(
  "renders live collection items from an animation-bound iterable",
  async (Component) => {
    const host = document.createElement("div");
    const root = createRoot(host);
    const target: Instance = {
      type: "instance",
      id: "target",
      component: elementComponent,
      tag: "section",
      children: [{ type: "id", value: "list" }],
    };
    const instances = new Map<string, Instance>([
      [
        "group",
        {
          type: "instance",
          id: "group",
          component: "@webstudio-is/sdk-components-animation:AnimateChildren",
          children: [{ type: "id", value: "target" }],
        },
      ],
      ["target", target],
      [
        "list",
        {
          type: "instance",
          id: "list",
          component: collectionComponent,
          children: [{ type: "id", value: "row" }],
        },
      ],
      [
        "row",
        {
          type: "instance",
          id: "row",
          component: elementComponent,
          tag: "span",
          children: [
            {
              type: "expression",
              value:
                encodeDataVariableId("prefix") +
                " + " +
                encodeDataVariableId("item"),
            },
          ],
        },
      ],
    ]);
    const previous = {
      instances: $instances.get(),
      props: $props.get(),
      sources: $dataSources.get(),
      values: $propValuesByInstanceSelector.get(),
    };
    const values = atom<AnimationValues | undefined>();
    const group = {
      instanceId: "group",
      connect: () => {
        throw Error();
      },
      subscribeValues: (
        _: Element,
        listener: (value?: AnimationValues) => void
      ) => values.subscribe(listener),
    };
    try {
      $instances.set(instances);
      $dataSources.set(
        new Map([
          [
            "prefix",
            {
              id: "prefix",
              scopeInstanceId: "row",
              name: "prefix",
              type: "variable",
              value: { type: "string", value: "Name" },
            },
          ],
        ])
      );
      $props.set(
        new Map<string, Prop>([
          [
            "data",
            {
              type: "expression",
              name: "data",
              instanceId: "list",
              id: "data",
              value:
                encodeDataVariableId("$animation$group") +
                '.Fade.progress > 0.5 ? ["A", "B"] : []',
            },
          ],
          [
            "item",
            {
              type: "parameter",
              name: "item",
              instanceId: "list",
              id: "item",
              value: "item",
            },
          ],
          [
            "title",
            {
              type: "expression",
              name: "title",
              instanceId: "row",
              id: "title",
              value: encodeDataVariableId("item") + ' + "!"',
            },
          ],
        ])
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
      $propValuesByInstanceSelector.set(
        new Map([
          [JSON.stringify(["target", "group"]), new Map()],
          [
            JSON.stringify(["list", "target", "group"]),
            new Map([["data", []]]),
          ],
        ])
      );
      await act(async () =>
        root.render(
          <AnimationGroupContext.Provider value={group}>
            <CanvasAnimationBindings>
              <Component
                instance={target}
                instanceSelector={["target", "group"]}
                components={new Map()}
              />
            </CanvasAnimationBindings>
          </AnimationGroupContext.Provider>
        )
      );
      await act(async () =>
        values.set({
          Fade: {
            progress: 0.75,
            overallProgress: undefined,
            currentIteration: 0,
            playState: "running",
          },
        })
      );
      expect(
        Array.from(host.querySelectorAll("span"), (element) => [
          element.textContent,
          element.title,
        ])
      ).toEqual([
        ["NameA", "A!"],
        ["NameB", "B!"],
      ]);
      await act(async () => values.set(undefined));
      expect(host.querySelectorAll("span")).toHaveLength(0);
    } finally {
      await act(async () => root.unmount());
      $instances.set(previous.instances);
      $props.set(previous.props);
      $dataSources.set(previous.sources);
      $propValuesByInstanceSelector.set(previous.values);
    }
  }
);

test.each([WebstudioComponentCanvas, WebstudioComponentPreview])(
  "preserves anchor refs and mode-specific fallbacks for missing components",
  async (Render) => {
    const host = document.createElement("div");
    const root = createRoot(host);
    const ref = createRef<HTMLElement>();
    const instance: Instance = {
      type: "instance",
      id: "anchor",
      component: elementComponent,
      tag: "a",
      children: [],
    };
    const props = { instanceSelector: [instance.id], components: new Map() };
    try {
      await act(async () =>
        root.render(<Render {...props} instance={instance} ref={ref} />)
      );
      expect(ref.current).toBe(host.querySelector("a"));
      const preview = Render === WebstudioComponentPreview;
      expect(ref.current?.getAttribute("href")).toBe(preview ? "#" : null);
      await act(async () =>
        root.render(
          <Render
            {...props}
            instance={{ ...instance, component: "Unavailable" }}
          />
        )
      );
      if (preview) {
        expect(host.childElementCount).toBe(0);
      } else {
        expect(host.textContent).toContain("Unavailable");
      }
    } finally {
      await act(async () => root.unmount());
    }
  }
);
