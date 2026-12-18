import { commands, page } from "@vitest/browser/context";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { afterEach, expect, test } from "vitest";
import "../colors/colors.css";
import { Button, LinkButton } from "./button";
import { IconButton } from "./icon-button";
import { PanelTabs, PanelTabsList, PanelTabsTrigger } from "./panel-tabs";
import { SmallToggleButton } from "./small-toggle-button";
import { IconToggleButton, ToggleButton } from "./toggle-button";
import { ToggleGroup, ToggleGroupButton } from "./toggle-group";
import { Tooltip, TooltipProvider } from "./tooltip";
import { Text } from "./text";
import { Label } from "./label";
import { MenuItemButton } from "./menu";
import { getSelectedItemBackground } from "./component-state-color";

let root: Root | undefined;

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  document.documentElement.removeAttribute("data-color-scheme");
  document.documentElement.removeAttribute("style");
});

const readColor = (color: string) => {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (context === null) {
    throw new Error("Canvas color evaluation is unavailable");
  }
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  return Array.from(context.getImageData(0, 0, 1, 1).data);
};

test("ghost-destructive shares ghost surfaces and destructive text in both themes", () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  for (const mode of ["light", "dark"]) {
    document.documentElement.dataset.colorScheme = mode;
    for (const state of [
      "auto",
      "hover",
      "focus",
      "pressed",
      "pending",
      "disabled",
    ] as const) {
      act(() =>
        root?.render(
          createElement(
            "div",
            null,
            ...(
              ["ghost", "neutral-destructive", "ghost-destructive"] as const
            ).map((color) =>
              createElement(
                Button,
                {
                  key: color,
                  color,
                  state: state === "disabled" ? undefined : state,
                  disabled: state === "disabled",
                },
                color
              )
            ),
            createElement(
              LinkButton,
              {
                color: "ghost-destructive",
                href: "#",
                state: state === "disabled" ? undefined : state,
                "aria-disabled": state === "disabled",
              },
              "Link"
            )
          )
        )
      );
      const [ghost, danger, combined] = Array.from(
        container.querySelectorAll("button"),
        (button) => getComputedStyle(button)
      );
      const link = getComputedStyle(container.querySelector("a")!);
      expect(combined.backgroundColor).toBe(ghost.backgroundColor);
      expect(combined.backgroundImage).toBe(ghost.backgroundImage);
      expect(combined.color).toBe(danger.color);
      expect(combined.outlineStyle).toBe(ghost.outlineStyle);
      expect(link.backgroundColor).toBe(combined.backgroundColor);
      expect(link.color).toBe(combined.color);
      if (state === "auto") {
        expect(readColor(combined.backgroundColor)[3]).toBe(0);
      }
    }
  }
});

const readRenderedBackground = async (element: Element) => {
  const { base64, path } = await page
    .elementLocator(element)
    .screenshot({ base64: true });
  await commands.removeFile(path);
  const image = new Image();
  image.src = `data:image/png;base64,${base64}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (context === null) {
    throw new Error("Canvas screenshot evaluation is unavailable");
  }
  context.drawImage(image, 0, 0);
  return [0.25, 0.5, 0.75].map((position) =>
    Array.from(
      context.getImageData(
        Math.floor(image.width * position),
        Math.floor(image.height / 2),
        1,
        1
      ).data
    )
  );
};

const luminance = (color: number[]) => {
  const linearize = (channel: number) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * linearize(color[0]) +
    0.7152 * linearize(color[1]) +
    0.0722 * linearize(color[2])
  );
};

const contrast = (first: number[], second: number[]) => {
  const firstLuminance = luminance(first);
  const secondLuminance = luminance(second);
  return (
    (Math.max(firstLuminance, secondLuminance) + 0.05) /
    (Math.min(firstLuminance, secondLuminance) + 0.05)
  );
};

test("secondary text stays readable in selected floating rows", () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  for (const mode of ["light", "dark"] as const) {
    document.documentElement.dataset.colorScheme = mode;
    act(() =>
      root?.render(
        createElement(
          "div",
          {
            style: {
              background: getSelectedItemBackground(
                "var(--background-floating-raised)"
              ),
            },
          },
          createElement(Text, { color: "moreSubtle" }, "Category")
        )
      )
    );
    const row = container.firstElementChild!;
    const text = row.firstElementChild!;
    expect(
      contrast(
        readColor(getComputedStyle(text).color),
        readColor(getComputedStyle(row).backgroundColor)
      ),
      mode
    ).toBeGreaterThanOrEqual(4.5);
  }
});

test("style source labels keep small text readable", () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  for (const mode of ["light", "dark"] as const) {
    document.documentElement.dataset.colorScheme = mode;
    act(() =>
      root?.render(
        createElement(
          "div",
          null,
          ...(["local", "overwritten", "remote"] as const).map((color) =>
            createElement(Label, { key: color, color, children: color })
          )
        )
      )
    );
    for (const label of container.querySelectorAll("button")) {
      const style = getComputedStyle(label);
      expect(
        contrast(readColor(style.color), readColor(style.backgroundColor)),
        `${mode} ${label.textContent}`
      ).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test("neutral destructive buttons keep small text readable", () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  for (const mode of ["light", "dark"] as const) {
    document.documentElement.dataset.colorScheme = mode;
    act(() =>
      root?.render(
        createElement(Button, { color: "neutral-destructive" }, "Delete")
      )
    );
    const style = getComputedStyle(container.querySelector("button")!);
    expect(
      contrast(readColor(style.color), readColor(style.backgroundColor)),
      mode
    ).toBeGreaterThanOrEqual(4.5);
  }
});

test("disabled menu items do not highlight on hover", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root?.render(createElement(MenuItemButton, { disabled: true }, "Disabled"))
  );
  const button = container.querySelector("button")!;
  const before = getComputedStyle(button).backgroundColor;
  await page.elementLocator(button).hover({ force: true });
  expect(getComputedStyle(button).backgroundColor).toBe(before);
});

test("strong button interaction states preserve text contrast", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  const themeColors = ["oklch(0% 0.4 0)", "oklch(100% 0.4 60)"];
  const variants = [
    ["primary", "accent"],
    ["destructive", "negative"],
  ] as const;

  for (const mode of ["light", "dark"] as const) {
    document.documentElement.dataset.colorScheme = mode;

    for (const themeColor of themeColors) {
      for (const [variant, themeColorName] of variants) {
        document.documentElement.style.setProperty(
          `--theme-color-${themeColorName}`,
          themeColor
        );

        for (const state of ["hover", "pressed"] as const) {
          act(() => {
            root?.render(
              createElement(Button, {
                "aria-label": variant,
                color: variant,
                state,
                css: { width: 20, height: 20, padding: 0 },
              })
            );
          });

          const button = container.querySelector("button");
          if (button === null) {
            throw new Error("Expected a rendered button");
          }

          const style = getComputedStyle(button);
          expect(style.backgroundImage, `${mode} ${variant} ${state}`).not.toBe(
            "none"
          );
          for (const background of await readRenderedBackground(button)) {
            expect(
              contrast(readColor(style.color), background),
              `${mode} ${variant} ${state} with ${themeColor}`
            ).toBeGreaterThanOrEqual(4.5);
          }
        }
      }
    }
  }
});

test("inactive panel tabs remain readable", () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  for (const mode of ["light", "dark"] as const) {
    document.documentElement.dataset.colorScheme = mode;
    act(() => {
      root?.render(
        createElement(
          "div",
          { style: { background: "var(--background-primary)" } },
          createElement(
            PanelTabs,
            { defaultValue: "active" },
            createElement(
              PanelTabsList,
              null,
              createElement(PanelTabsTrigger, { value: "active" }, "Active"),
              createElement(PanelTabsTrigger, { value: "inactive" }, "Inactive")
            )
          )
        )
      );
    });

    const inactiveTab = container.querySelector('[data-state="inactive"]');
    if (inactiveTab === null) {
      throw new Error("Expected an inactive tab");
    }
    const backgroundElement = container.firstElementChild;
    if (backgroundElement === null) {
      throw new Error("Expected a tab background");
    }
    const background = getComputedStyle(backgroundElement).backgroundColor;
    const foreground = getComputedStyle(inactiveTab).color;
    expect(
      contrast(readColor(foreground), readColor(background)),
      mode
    ).toBeGreaterThanOrEqual(4.5);
  }
});

test("icon buttons share selected styling across control semantics", () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  act(() => {
    root?.render(
      createElement(
        "div",
        null,
        createElement(IconButton, {
          "aria-label": "Toggle selection",
          "aria-pressed": true,
        }),
        createElement(IconButton, {
          "aria-label": "Tab selection",
          "aria-selected": true,
        }),
        createElement(IconButton, {
          "aria-label": "Checked selection",
          "aria-checked": true,
        })
      )
    );
  });

  const backgrounds = Array.from(
    container.querySelectorAll("button"),
    (item) => getComputedStyle(item).backgroundColor
  );
  expect(new Set(backgrounds).size).toBe(1);
  expect(backgrounds[0]).not.toBe("rgba(0, 0, 0, 0)");
});

test("text toggle buttons preserve button layout and toggle semantics", () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  act(() => {
    root?.render(
      createElement(
        TooltipProvider,
        null,
        createElement(Tooltip, {
          content: "Selected filter",
          children: createElement(
            ToggleButton,
            { pressed: true },
            "Selected filter"
          ),
        })
      )
    );
  });

  const button = container.querySelector("button");
  if (button === null) {
    throw new Error("Expected a rendered text toggle button");
  }

  const style = getComputedStyle(button);
  expect(button.getAttribute("aria-pressed")).toBe("true");
  expect(button.dataset.state).toBe("pressed");
  expect(style.display).toBe("inline-grid");
  expect(Number.parseFloat(style.paddingLeft)).toBeGreaterThan(0);
});

test("link buttons use anchor semantics and button interaction states", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  act(() => {
    root?.render(
      createElement(
        LinkButton,
        {
          href: "https://example.com/path",
          state: "hover",
          target: "_blank",
        },
        "Open"
      )
    );
  });

  const link = container.querySelector("a");
  if (link === null) {
    throw new Error("Expected LinkButton to render an anchor");
  }
  expect(link.href).toBe("https://example.com/path");
  expect(link.target).toBe("_blank");
  expect(link.dataset.state).toBe("hover");
  expect(getComputedStyle(link).cursor).toBe("pointer");
  expect(getComputedStyle(link).backgroundImage).not.toBe("none");

  act(() => {
    root?.render(
      createElement(LinkButton, { color: "primary", href: "/next" }, "Next")
    );
  });
  const autoLink = container.querySelector("a");
  if (autoLink === null) {
    throw new Error("Expected an automatic LinkButton state");
  }
  expect(autoLink.dataset.state).toBe("auto");
  expect(getComputedStyle(autoLink).backgroundImage).toBe("none");
  await page.elementLocator(autoLink).hover();
  expect(getComputedStyle(autoLink).backgroundImage).not.toBe("none");
});

test("toggle group states remain distinguishable", () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  for (const mode of ["light", "dark"] as const) {
    document.documentElement.dataset.colorScheme = mode;
    act(() => {
      root?.render(
        createElement(
          ToggleGroup,
          { type: "single", defaultValue: "selected" },
          createElement(
            ToggleGroupButton,
            { value: "selected", css: { height: 31 } },
            "Selected"
          ),
          createElement(ToggleGroupButton, { value: "inactive" }, "Inactive")
        )
      );
    });

    const selected = container.querySelector('[data-state="on"]');
    const inactive = container.querySelector('[data-state="off"]');
    const group = container.querySelector('[role="group"]');
    if (selected === null || inactive === null || group === null) {
      throw new Error(
        "Expected a toggle group with selected and inactive items"
      );
    }

    const selectedStyle = getComputedStyle(selected);
    const inactiveStyle = getComputedStyle(inactive);
    const groupStyle = getComputedStyle(group);

    expect(selectedStyle.height).toBe("31px");
    expect(
      contrast(
        readColor(selectedStyle.backgroundColor),
        readColor(groupStyle.backgroundColor)
      ),
      `${mode} selected surface`
    ).toBeGreaterThanOrEqual(1.2);
    expect(
      contrast(readColor(selectedStyle.color), readColor(inactiveStyle.color)),
      `${mode} foreground states`
    ).toBeGreaterThanOrEqual(1.5);
  }
});

test("small toggle selections remain distinguishable", () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  for (const mode of ["light", "dark"] as const) {
    document.documentElement.dataset.colorScheme = mode;
    act(() => {
      root?.render(
        createElement(
          "div",
          { style: { background: "var(--background-primary)" } },
          createElement(SmallToggleButton, {
            "aria-label": "Selected small toggle",
            icon: "Selected",
            pressed: true,
          }),
          createElement(SmallToggleButton, {
            "aria-label": "Inactive small toggle",
            icon: "Inactive",
            pressed: false,
          })
        )
      );
    });

    const background = container.firstElementChild;
    const smallSelected = container.querySelector(
      '[aria-label="Selected small toggle"]'
    );
    const smallInactive = container.querySelector(
      '[aria-label="Inactive small toggle"]'
    );
    if (
      background === null ||
      smallSelected === null ||
      smallInactive === null
    ) {
      throw new Error("Expected rendered small toggle states");
    }

    const selectedStyle = getComputedStyle(smallSelected);
    const inactiveStyle = getComputedStyle(smallInactive);
    expect(
      readColor(selectedStyle.backgroundColor)[3],
      `${mode} selected background alpha`
    ).toBe(0);
    expect(
      contrast(readColor(selectedStyle.color), readColor(inactiveStyle.color)),
      `${mode} foreground states`
    ).toBeGreaterThanOrEqual(1.5);
  }
});

test("chrome actions and toggles share open and selected surfaces", () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  for (const mode of ["light", "dark"] as const) {
    document.documentElement.dataset.colorScheme = mode;
    act(() => {
      root?.render(
        createElement(
          "div",
          null,
          createElement(
            IconButton,
            {
              "aria-label": "Open toolbar action",
              state: "open",
            },
            "Action"
          ),
          createElement(
            IconButton,
            { "aria-label": "Idle toolbar action" },
            "Idle"
          ),
          createElement(
            ToggleGroup,
            { type: "single", value: "selected", variant: "frameless" },
            createElement(
              ToggleGroupButton,
              {
                "aria-label": "Selected chrome toggle",
                value: "selected",
              },
              "Selected"
            )
          )
        )
      );
    });

    const openAction = container.querySelector(
      '[aria-label="Open toolbar action"]'
    );
    const selectedToggle = container.querySelector(
      '[aria-label="Selected chrome toggle"]'
    );
    const idleAction = container.querySelector(
      '[aria-label="Idle toolbar action"]'
    );
    if (openAction === null || selectedToggle === null || idleAction === null) {
      throw new Error("Expected rendered toolbar controls");
    }

    const actionStyle = getComputedStyle(openAction);
    const toggleStyle = getComputedStyle(selectedToggle);
    expect(
      readColor(toggleStyle.backgroundColor),
      `${mode} background`
    ).toEqual(readColor(actionStyle.backgroundColor));
    expect(readColor(toggleStyle.color), `${mode} foreground`).toEqual(
      readColor(actionStyle.color)
    );
    expect(
      readColor(getComputedStyle(idleAction).backgroundColor)[3],
      `${mode} idle background`
    ).toBe(0);
  }
});

test("disabled toggle group preserves selected background and readonly value", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  const colors = [
    "default",
    "preset",
    "local",
    "overwritten",
    "remote",
  ] as const;

  for (const mode of ["light", "dark"] as const) {
    document.documentElement.dataset.colorScheme = mode;

    for (const color of colors) {
      let valueChanges = 0;
      act(() => {
        root?.render(
          createElement(
            "div",
            null,
            createElement(
              ToggleGroup,
              {
                "aria-label": "Enabled group",
                color,
                type: "single",
                value: "selected",
              },
              createElement(
                ToggleGroupButton,
                { value: "selected" },
                "Selected"
              ),
              createElement(
                ToggleGroupButton,
                { value: "inactive" },
                "Inactive"
              )
            ),
            createElement(
              ToggleGroup,
              {
                "aria-label": "Disabled group",
                color,
                disabled: true,
                type: "single",
                value: "selected",
                onValueChange: () => {
                  valueChanges += 1;
                },
              },
              createElement(
                ToggleGroupButton,
                { value: "selected" },
                "Selected"
              ),
              createElement(
                ToggleGroupButton,
                { value: "inactive" },
                "Inactive"
              )
            )
          )
        );
      });

      const enabledSelected = container.querySelector(
        '[aria-label="Enabled group"] [data-state="on"]'
      );
      const disabledGroup = container.querySelector(
        '[aria-label="Disabled group"]'
      );
      const disabledSelected = container.querySelector<HTMLButtonElement>(
        '[aria-label="Disabled group"] [data-state="on"]'
      );
      const disabledInactive = container.querySelector<HTMLButtonElement>(
        '[aria-label="Disabled group"] [data-state="off"]'
      );
      if (
        enabledSelected === null ||
        disabledGroup === null ||
        disabledSelected === null ||
        disabledInactive === null
      ) {
        throw new Error("Expected enabled and disabled toggle group buttons");
      }

      const enabledSelectedBg =
        getComputedStyle(enabledSelected).backgroundColor;
      const disabledSelectedBg =
        getComputedStyle(disabledSelected).backgroundColor;
      const disabledInactiveBg =
        getComputedStyle(disabledInactive).backgroundColor;
      const disabledGroupBg = getComputedStyle(disabledGroup).backgroundColor;

      expect(disabledSelected.disabled).toBe(true);
      expect(disabledInactive.disabled).toBe(true);
      expect(disabledSelected.getAttribute("aria-checked")).toBe("true");
      expect(disabledInactive.getAttribute("aria-checked")).toBe("false");

      expect(
        readColor(disabledSelectedBg),
        `${mode} ${color} disabled selected matches enabled selected surface`
      ).toEqual(readColor(enabledSelectedBg));
      expect(
        readColor(disabledSelectedBg)[3],
        `${mode} ${color} disabled selected background alpha`
      ).toBeGreaterThan(0);
      expect(
        readColor(disabledInactiveBg)[3],
        `${mode} ${color} disabled inactive background alpha`
      ).toBe(0);
      expect(
        readColor(disabledSelectedBg),
        `${mode} ${color} disabled selected differs from group surface`
      ).not.toEqual(readColor(disabledGroupBg));

      await page.elementLocator(disabledSelected).hover({ force: true });
      expect(
        getComputedStyle(disabledSelected).backgroundColor,
        `${mode} ${color} disabled selected hover`
      ).toBe(disabledSelectedBg);

      await page.elementLocator(disabledInactive).hover({ force: true });
      expect(
        getComputedStyle(disabledInactive).backgroundColor,
        `${mode} ${color} disabled inactive hover`
      ).toBe(disabledInactiveBg);

      await page.elementLocator(disabledInactive).click({ force: true });
      expect(valueChanges).toBe(0);
      expect(disabledSelected.getAttribute("aria-checked")).toBe("true");
      expect(disabledInactive.getAttribute("aria-checked")).toBe("false");
    }
  }
});

test("disabled icon toggle button preserves pressed background and readonly state", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  const variants = [
    "default",
    "preset",
    "local",
    "overwritten",
    "remote",
  ] as const;

  for (const mode of ["light", "dark"] as const) {
    document.documentElement.dataset.colorScheme = mode;

    for (const variant of variants) {
      let pressedChanges = 0;
      act(() => {
        root?.render(
          createElement(
            "div",
            null,
            createElement(
              IconToggleButton,
              {
                "aria-label": "Enabled pressed",
                variant,
                pressed: true,
              },
              "P"
            ),
            createElement(
              IconToggleButton,
              {
                "aria-label": "Disabled pressed",
                variant,
                pressed: true,
                disabled: true,
                onPressedChange: () => {
                  pressedChanges += 1;
                },
              },
              "P"
            ),
            createElement(
              IconToggleButton,
              {
                "aria-label": "Disabled unpressed",
                variant,
                pressed: false,
                disabled: true,
              },
              "U"
            )
          )
        );
      });

      const enabledPressed = container.querySelector<HTMLButtonElement>(
        '[aria-label="Enabled pressed"]'
      );
      const disabledPressed = container.querySelector<HTMLButtonElement>(
        '[aria-label="Disabled pressed"]'
      );
      const disabledUnpressed = container.querySelector<HTMLButtonElement>(
        '[aria-label="Disabled unpressed"]'
      );
      if (
        enabledPressed === null ||
        disabledPressed === null ||
        disabledUnpressed === null
      ) {
        throw new Error("Expected rendered icon toggle buttons");
      }

      const enabledPressedBg = getComputedStyle(enabledPressed).backgroundColor;
      const disabledPressedBg =
        getComputedStyle(disabledPressed).backgroundColor;
      const disabledUnpressedBg =
        getComputedStyle(disabledUnpressed).backgroundColor;

      expect(
        readColor(disabledPressedBg),
        `${mode} ${variant} disabled pressed matches enabled pressed`
      ).toEqual(readColor(enabledPressedBg));
      expect(
        readColor(disabledPressedBg)[3],
        `${mode} ${variant} disabled pressed background alpha`
      ).toBeGreaterThan(0);
      expect(
        readColor(disabledUnpressedBg)[3],
        `${mode} ${variant} disabled unpressed background alpha`
      ).toBe(0);

      await page.elementLocator(disabledPressed).hover({ force: true });
      expect(
        getComputedStyle(disabledPressed).backgroundColor,
        `${mode} ${variant} disabled pressed hover`
      ).toBe(disabledPressedBg);

      await page.elementLocator(disabledPressed).click({ force: true });
      expect(pressedChanges).toBe(0);
      expect(disabledPressed.getAttribute("aria-pressed")).toBe("true");
    }
  }
});
