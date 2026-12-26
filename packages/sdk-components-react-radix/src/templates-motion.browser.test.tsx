/// <reference types="@vitest/browser/providers/playwright" />
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { afterEach, describe, expect, test, vi } from "vitest";
import { cdp } from "@vitest/browser/context";
import { Accordion as AccordionStory } from "./__generated__/accordion.stories";
import { Checkbox as CheckboxStory } from "./__generated__/checkbox.stories";
import { Collapsible as CollapsibleStory } from "./__generated__/collapsible.stories";
import { Dialog as DialogStory } from "./__generated__/dialog.stories";
import { NavigationMenu as NavigationMenuStory } from "./__generated__/navigation-menu.stories";
import { Popover as PopoverStory } from "./__generated__/popover.stories";
import { RadioGroup as RadioGroupStory } from "./__generated__/radio-group.stories";
import { Select as SelectStory } from "./__generated__/select.stories";
import { Sheet as SheetStory } from "./__generated__/sheet.stories";
import { Tabs as TabsStory } from "./__generated__/tabs.stories";
import { Tooltip as TooltipStory } from "./__generated__/tooltip.stories";
import {
  Accordion,
  AccordionContent,
  AccordionHeader,
  AccordionItem,
  AccordionTrigger,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuList,
  NavigationMenuTrigger,
  NavigationMenuViewport,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "./components";

const getStoryStateAnimationName = (
  styleText: string,
  element: Element,
  stateSelector: string
): string => {
  const escapedState = stateSelector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (const className of Array.from(element.classList)) {
    const escapedClass = className.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = styleText.match(
      new RegExp(
        `\\.${escapedClass}${escapedState}\\s*\\{[^}]*animation-name:\\s*([^;\\s}]+)`
      )
    );
    if (match?.[1]) {
      expect(styleText).toContain(`@keyframes ${match[1]}`);
      return match[1];
    }
  }
  throw new Error(
    `Expected animation-name for .${Array.from(element.classList).join(".")}${stateSelector}`
  );
};

const nextAnimationFrames = async (count = 2) => {
  for (let index = 0; index < count; index += 1) {
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => resolve())
    );
  }
};

const getCssAnimation = (
  element: Element,
  animationName: string
): CSSAnimation | undefined =>
  (element.getAnimations() as CSSAnimation[]).find(
    (animation) => animation.animationName === animationName
  );

const waitForAnimationsToFinish = async (element: Element) => {
  await Promise.all(
    element
      .getAnimations()
      .map((animation) => animation.finished.catch(() => undefined))
  );
  await nextAnimationFrames(1);
};

const waitForDataState = <T,>(
  element: Element,
  expectedState: string,
  onMatch: () => T
): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const check = () => {
      if (element.getAttribute("data-state") !== expectedState) {
        return false;
      }
      observer.disconnect();
      window.clearTimeout(timeoutId);
      try {
        resolve(onMatch());
      } catch (error) {
        reject(error);
      }
      return true;
    };

    const observer = new MutationObserver(() => {
      check();
    });
    const timeoutId = window.setTimeout(() => {
      observer.disconnect();
      reject(
        new Error(
          `Timed out waiting for data-state="${expectedState}" (current: "${element.getAttribute("data-state")}")`
        )
      );
    }, 5000);

    observer.observe(element, {
      attributes: true,
      attributeFilter: ["data-state"],
    });
    check();
  });

const parseRgbaColor = (
  color: string
): { r: number; g: number; b: number; a: number } => {
  const match = color.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/
  );
  if (match === null) {
    throw new Error(`Expected rgb/rgba color, received "${color}"`);
  }
  return {
    r: Number.parseFloat(match[1]),
    g: Number.parseFloat(match[2]),
    b: Number.parseFloat(match[3]),
    a: match[4] === undefined ? 1 : Number.parseFloat(match[4]),
  };
};

const getRelativeLuminance = ({
  r,
  g,
  b,
}: {
  r: number;
  g: number;
  b: number;
}) => {
  const linearize = (channel: number) => {
    const normalized = channel / 255;
    return normalized <= 0.03928
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
};

const getContrastRatioOverWhite = (foreground: string, background: string) => {
  const fg = parseRgbaColor(foreground);
  const bg = parseRgbaColor(background);
  const effectiveBg = {
    r: bg.r * bg.a + 255 * (1 - bg.a),
    g: bg.g * bg.a + 255 * (1 - bg.a),
    b: bg.b * bg.a + 255 * (1 - bg.a),
  };
  const effectiveFg = {
    r: fg.r * fg.a + effectiveBg.r * (1 - fg.a),
    g: fg.g * fg.a + effectiveBg.g * (1 - fg.a),
    b: fg.b * fg.a + effectiveBg.b * (1 - fg.a),
  };
  const l1 = getRelativeLuminance(effectiveFg);
  const l2 = getRelativeLuminance(effectiveBg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
};

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute("style");
  document.documentElement.removeAttribute("dir");
});

describe("Radix template motion runtime (browser)", () => {
  test("Collapsible keeps closed content mounted and animates its intrinsic height", async () => {
    const { container, getByRole } = render(CollapsibleStory.render());
    const styleText = container.querySelector("style")!.textContent ?? "";
    const content = container.querySelector<HTMLElement>(
      ".w-collapsible-content-1"
    )!;
    const collapsibleDown = getStoryStateAnimationName(
      styleText,
      content,
      '[data-state="open"]'
    );
    const collapsibleUp = getStoryStateAnimationName(
      styleText,
      content,
      '[data-state="closed"]'
    );
    expect(collapsibleDown).not.toBe(collapsibleUp);
    expect(content).not.toBeNull();
    expect(content.getAttribute("data-state")).toBe("closed");
    expect(content.hidden).toBe(false);
    expect(content.childNodes.length).toBeGreaterThan(0);
    expect(content.getBoundingClientRect().height).toBe(
      Number.parseFloat(getComputedStyle(content).paddingTop) +
        Number.parseFloat(getComputedStyle(content).paddingBottom)
    );
    // Initial mount animation is suppressed
    expect(
      content
        .getAnimations()
        .filter((animation) => animation.playState === "running")
    ).toHaveLength(0);

    await nextAnimationFrames(2);

    const openAnimationPromise = waitForDataState(content, "open", () => {
      const animation = getCssAnimation(content, collapsibleDown);
      animation?.pause();
      return animation;
    });

    const trigger = getByRole("button");
    fireEvent.click(trigger);

    const openAnimation = await openAnimationPromise;
    expect(content.getAttribute("data-state")).toBe("open");
    expect(content.hidden).toBe(false);
    expect(openAnimation).toBeDefined();

    // At midpoint of the open animation, height must smoothly interpolate between 0 and target
    const openDuration = Number(
      openAnimation!.effect?.getComputedTiming().duration
    );
    expect(openDuration).toBeGreaterThan(0);
    openAnimation!.currentTime = openDuration / 2;
    await nextAnimationFrames(1);
    const midOpenHeight = content.getBoundingClientRect().height;
    expect(midOpenHeight).toBeGreaterThan(0);

    // Resume open animation and wait for completion
    openAnimation!.play();
    await waitForAnimationsToFinish(content);
    const initialOpenHeight = content.getBoundingClientRect().height;
    expect(initialOpenHeight).toBeGreaterThan(midOpenHeight);

    // Dynamic growth and child padding while open must collapse on close.
    const textChild = content.querySelector<HTMLElement>(".w-text")!;
    textChild.style.paddingBottom = "16px";
    const extraLine = document.createElement("div");
    extraLine.style.height = "60px";
    textChild.appendChild(extraLine);
    const grownHeight = content.getBoundingClientRect().height;
    expect(grownHeight).toBeGreaterThanOrEqual(initialOpenHeight + 70);

    let exitEnded = false;
    content.addEventListener("animationend", (event) => {
      if (event.animationName === collapsibleUp) {
        exitEnded = true;
      }
    });

    // Close measures updated height and keeps content visible until exit animation finishes
    fireEvent.click(trigger);
    await waitFor(() => {
      expect(content.getAttribute("data-state")).toBe("closed");
      expect(content.hidden).toBe(false);
      expect(content.getBoundingClientRect().height).toBeLessThan(grownHeight);
    });
    expect(
      (content.getAnimations() as CSSAnimation[]).some(
        (animation) => animation.animationName === collapsibleUp
      )
    ).toBe(true);

    // Force Mount keeps the closed content in the DOM after its exit animation.
    await waitFor(() => {
      expect(exitEnded).toBe(true);
      expect(content.hidden).toBe(false);
    });
    expect(content.childNodes.length).toBeGreaterThan(0);
    expect(content.getBoundingClientRect().height).toBe(
      Number.parseFloat(getComputedStyle(content).paddingTop) +
        Number.parseFloat(getComputedStyle(content).paddingBottom)
    );

    // Re-opening with the padded child still present animates smoothly
    fireEvent.click(trigger);
    await waitFor(() => {
      expect(content.getAttribute("data-state")).toBe("open");
      expect(content.hidden).toBe(false);
      expect(content.getBoundingClientRect().height).toBeGreaterThan(0);
    });
    expect(
      (content.getAnimations() as CSSAnimation[]).some(
        (animation) => animation.animationName === collapsibleDown
      )
    ).toBe(true);
  });

  test("Accordion keeps closed panels mounted and animates their intrinsic height", async () => {
    const { container, getAllByRole } = render(AccordionStory.render());
    const styleText = container.querySelector("style")!.textContent ?? "";
    const panels = Array.from(
      container.querySelectorAll<HTMLElement>('[role="region"]')
    );
    expect(panels).toHaveLength(3);
    const panel0Down = getStoryStateAnimationName(
      styleText,
      panels[0],
      '[data-state="open"]'
    );
    const panel0Up = getStoryStateAnimationName(
      styleText,
      panels[0],
      '[data-state="closed"]'
    );
    const panel1Down = getStoryStateAnimationName(
      styleText,
      panels[1],
      '[data-state="open"]'
    );
    expect(panel0Down).not.toBe(panel0Up);
    expect(panels[0].getAttribute("data-state")).toBe("open");
    expect(panels[1].getAttribute("data-state")).toBe("closed");
    expect(panels[2].getAttribute("data-state")).toBe("closed");
    expect(panels[0].hidden).toBe(false);
    expect(panels[1].hidden).toBe(false);
    expect(panels[2].hidden).toBe(false);
    expect(panels[0].inert).toBe(false);
    expect(panels[1].inert).toBe(true);
    expect(panels[2].inert).toBe(true);
    expect(panels[1].childNodes.length).toBeGreaterThan(0);
    expect(panels[2].childNodes.length).toBeGreaterThan(0);
    const initialPanel0Height = panels[0].getBoundingClientRect().height;
    expect(initialPanel0Height).toBeGreaterThan(0);
    expect(panels[1].getBoundingClientRect().height).toBe(0);
    expect(panels[2].getBoundingClientRect().height).toBe(0);
    expect(
      panels[0]
        .getAnimations()
        .filter((animation) => animation.playState === "running")
    ).toHaveLength(0);

    await nextAnimationFrames(2);

    // Add dynamic content inside the inner grid wrapper of the initially open panel before closing it
    const panel0Inner = panels[0].querySelector<HTMLElement>(".w-box");
    expect(panel0Inner).not.toBeNull();
    const extraLine = document.createElement("div");
    extraLine.style.height = "60px";
    extraLine.style.paddingBottom = "16px";
    panel0Inner!.appendChild(extraLine);
    const grownPanel0Height = panels[0].getBoundingClientRect().height;
    expect(grownPanel0Height).toBeGreaterThanOrEqual(initialPanel0Height + 70);

    let panel0ExitEnded = false;
    panels[0].addEventListener("animationend", (event) => {
      if (event.animationName === panel0Up) {
        panel0ExitEnded = true;
      }
    });

    const triggers = getAllByRole("button");
    fireEvent.click(triggers[1]);

    await waitFor(() => {
      expect(panels[1].getAttribute("data-state")).toBe("open");
      expect(panels[0].getAttribute("data-state")).toBe("closed");
      expect(panels[1].hidden).toBe(false);
      expect(panels[0].hidden).toBe(false);
      expect(panels[1].getBoundingClientRect().height).toBeGreaterThan(0);
      expect(panels[0].getBoundingClientRect().height).toBeLessThan(
        grownPanel0Height
      );
    });

    expect(
      (panels[1].getAnimations() as CSSAnimation[]).some(
        (animation) => animation.animationName === panel1Down
      )
    ).toBe(true);
    expect(
      (panels[0].getAnimations() as CSSAnimation[]).some(
        (animation) => animation.animationName === panel0Up
      )
    ).toBe(true);

    await waitFor(() => {
      expect(panel0ExitEnded).toBe(true);
      expect(panels[0].hidden).toBe(false);
    });
    expect(panels[0].getBoundingClientRect().height).toBe(
      Number.parseFloat(getComputedStyle(panels[0]).paddingTop) +
        Number.parseFloat(getComputedStyle(panels[0]).paddingBottom)
    );
    expect(panels[1].getBoundingClientRect().height).toBeGreaterThan(0);

    // Re-open item 0 with its dynamic child still present
    fireEvent.click(triggers[0]);
    await waitFor(() => {
      expect(panels[0].getAttribute("data-state")).toBe("open");
      expect(panels[0].hidden).toBe(false);
      expect(panels[0].getBoundingClientRect().height).toBeGreaterThan(0);
      expect(
        (panels[0].getAnimations() as CSSAnimation[]).some(
          (animation) => animation.animationName === panel0Down
        )
      ).toBe(true);
    });
    await waitFor(() => {
      expect(panels[0].getBoundingClientRect().height).toBeGreaterThanOrEqual(
        grownPanel0Height
      );
    });
  });

  test("Force-mounted Collapsible and Accordion keep closed interactive descendants inert and hidden without breaking animations", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    try {
      const collapsibleStyleStory = render(CollapsibleStory.render());
      const collapsibleStyleText =
        collapsibleStyleStory.container.querySelector("style")!.textContent ??
        "";
      cleanup();

      const collapsible = render(
        <>
          <style>{collapsibleStyleText}</style>
          <Collapsible>
            <CollapsibleTrigger>
              <button type="button">Toggle Collapsible</button>
            </CollapsibleTrigger>
            <CollapsibleContent
              forceMount={true}
              className="w-collapsible-content-1"
            >
              <div className="w-box-1">
                <button type="button">Inside Collapsible</button>
              </div>
            </CollapsibleContent>
          </Collapsible>
        </>
      );

      const collapsiblePanel = collapsible.container.querySelector<HTMLElement>(
        ".w-collapsible-content-1"
      )!;
      const collapsibleTrigger = collapsible.getByRole("button", {
        name: "Toggle Collapsible",
      });
      const collapsibleInnerButton =
        collapsible.container.querySelector<HTMLButtonElement>(
          ".w-collapsible-content-1 button"
        )!;

      expect(collapsiblePanel.getAttribute("data-state")).toBe("closed");
      expect(collapsiblePanel.hidden).toBe(false);
      expect(collapsiblePanel.inert).toBe(true);
      expect(getComputedStyle(collapsiblePanel).visibility).toBe("hidden");
      collapsibleInnerButton.focus();
      expect(document.activeElement).not.toBe(collapsibleInnerButton);

      await nextAnimationFrames(2);
      fireEvent.click(collapsibleTrigger);

      await waitFor(() => {
        expect(collapsiblePanel.getAttribute("data-state")).toBe("open");
        expect(collapsiblePanel.inert).toBe(false);
        expect(getComputedStyle(collapsiblePanel).visibility).toBe("visible");
        expect(
          (collapsiblePanel.getAnimations() as CSSAnimation[]).some(
            (animation) => animation.animationName === "expand-down"
          )
        ).toBe(true);
      });
      collapsibleInnerButton.focus();
      expect(document.activeElement).toBe(collapsibleInnerButton);

      await waitForAnimationsToFinish(collapsiblePanel);
      let collapsibleCloseEnded = false;
      collapsiblePanel.addEventListener("animationend", (event) => {
        if (event.animationName === "collapse-up") {
          collapsibleCloseEnded = true;
        }
      });

      fireEvent.click(collapsibleTrigger);
      await waitFor(() => {
        expect(collapsiblePanel.getAttribute("data-state")).toBe("closed");
        expect(collapsiblePanel.inert).toBe(true);
        expect(getComputedStyle(collapsiblePanel).visibility).toBe("visible");
        expect(
          (collapsiblePanel.getAnimations() as CSSAnimation[]).some(
            (animation) => animation.animationName === "collapse-up"
          )
        ).toBe(true);
      });
      expect(document.activeElement).not.toBe(collapsibleInnerButton);
      collapsibleInnerButton.focus();
      expect(document.activeElement).not.toBe(collapsibleInnerButton);

      await waitFor(() => {
        expect(collapsibleCloseEnded).toBe(true);
        expect(getComputedStyle(collapsiblePanel).visibility).toBe("hidden");
      });
      expect(collapsiblePanel.hidden).toBe(false);
      expect(collapsiblePanel.childNodes.length).toBeGreaterThan(0);
      cleanup();

      const accordionStyleStory = render(AccordionStory.render());
      const accordionStyleText =
        accordionStyleStory.container.querySelector("style")!.textContent ?? "";
      cleanup();

      const accordion = render(
        <>
          <style>{accordionStyleText}</style>
          <Accordion collapsible={true} value="0">
            <AccordionItem value="0">
              <AccordionHeader>
                <AccordionTrigger>Trigger 0</AccordionTrigger>
              </AccordionHeader>
              <AccordionContent forceMount={true} className="w-item-content-1">
                <div className="w-box-1">
                  <button type="button">Action 0</button>
                </div>
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="1">
              <AccordionHeader>
                <AccordionTrigger>Trigger 1</AccordionTrigger>
              </AccordionHeader>
              <AccordionContent forceMount={true} className="w-item-content-2">
                <div className="w-box-2">
                  <button type="button">Action 1</button>
                </div>
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </>
      );

      const panel0 =
        accordion.container.querySelector<HTMLElement>(".w-item-content-1")!;
      const panel1 =
        accordion.container.querySelector<HTMLElement>(".w-item-content-2")!;
      const action0 = panel0.querySelector<HTMLButtonElement>("button")!;
      const action1 = panel1.querySelector<HTMLButtonElement>("button")!;

      expect(panel0.getAttribute("data-state")).toBe("open");
      expect(panel0.inert).toBe(false);
      expect(getComputedStyle(panel0).visibility).toBe("visible");
      action0.focus();
      expect(document.activeElement).toBe(action0);

      expect(panel1.getAttribute("data-state")).toBe("closed");
      expect(panel1.hidden).toBe(false);
      expect(panel1.inert).toBe(true);
      expect(getComputedStyle(panel1).visibility).toBe("hidden");
      action1.focus();
      expect(document.activeElement).not.toBe(action1);

      await nextAnimationFrames(2);
      let panel0Closed = false;
      panel0.addEventListener("animationend", (event) => {
        if (event.animationName === "collapse-up") {
          panel0Closed = true;
        }
      });

      const trigger1 = accordion.getByRole("button", { name: "Trigger 1" });
      fireEvent.click(trigger1);

      await waitFor(() => {
        expect(panel0.getAttribute("data-state")).toBe("closed");
        expect(panel0.inert).toBe(true);
        expect(getComputedStyle(panel0).visibility).toBe("visible");
        expect(panel1.getAttribute("data-state")).toBe("open");
        expect(panel1.inert).toBe(false);
        expect(getComputedStyle(panel1).visibility).toBe("visible");
        expect(
          (panel0.getAnimations() as CSSAnimation[]).some(
            (animation) => animation.animationName === "collapse-up"
          )
        ).toBe(true);
        expect(
          (panel1.getAnimations() as CSSAnimation[]).some(
            (animation) => animation.animationName === "expand-down"
          )
        ).toBe(true);
      });
      action0.focus();
      expect(document.activeElement).not.toBe(action0);
      action1.focus();
      expect(document.activeElement).toBe(action1);

      await waitFor(() => {
        expect(panel0Closed).toBe(true);
        expect(getComputedStyle(panel0).visibility).toBe("hidden");
      });
      expect(panel0.hidden).toBe(false);
      expect(panel0.childNodes.length).toBeGreaterThan(0);

      // Collapsing the active item marks it inert and hides it after collapse-up completes.
      let panel1Closed = false;
      panel1.addEventListener("animationend", (event) => {
        if (event.animationName === "collapse-up") {
          panel1Closed = true;
        }
      });
      fireEvent.click(trigger1);
      await waitFor(() => {
        expect(panel1.getAttribute("data-state")).toBe("closed");
        expect(panel1.inert).toBe(true);
        expect(getComputedStyle(panel1).visibility).toBe("visible");
        expect(
          (panel1.getAnimations() as CSSAnimation[]).some(
            (animation) => animation.animationName === "collapse-up"
          )
        ).toBe(true);
      });
      action1.focus();
      expect(document.activeElement).not.toBe(action1);
      await waitFor(() => {
        expect(panel1Closed).toBe(true);
        expect(getComputedStyle(panel1).visibility).toBe("hidden");
      });
      expect(panel1.hidden).toBe(false);
      expect(panel1.childNodes.length).toBeGreaterThan(0);

      expect(consoleErrorSpy).not.toHaveBeenCalled();
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });

  test("SSR pre-hydration paint of force-mounted closed Collapsible and Accordion does not flash open or animate collapse-up, and preserves subsequent expand/collapse", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const collapsibleStory = render(CollapsibleStory.render());
    const collapsibleStyleText =
      collapsibleStory.container.querySelector("style")!.textContent ?? "";
    const collapsibleContentEl =
      collapsibleStory.container.querySelector<HTMLElement>(
        ".w-collapsible-content-1"
      )!;
    const collapsibleContentClass = collapsibleContentEl.className;
    const collapsibleAnimationDelay = collapsibleContentEl.style.animationDelay;
    const collapsibleInnerHtml = collapsibleContentEl.innerHTML;
    expect(collapsibleAnimationDelay).toBe("-99999s");
    cleanup();

    const accordionStory = render(AccordionStory.render());
    const accordionStyleText =
      accordionStory.container.querySelector("style")!.textContent ?? "";
    const accordionPanelsData = Array.from(
      accordionStory.container.querySelectorAll<HTMLElement>('[role="region"]')
    ).map((panel) => ({
      className: panel.className,
      state: panel.getAttribute("data-state")!,
      animationDelay: panel.style.animationDelay,
      innerHTML: panel.innerHTML,
    }));
    expect(accordionPanelsData[0].animationDelay).toBe("-99999s");
    expect(accordionPanelsData[1].animationDelay).toBe("-99999s");
    expect(accordionPanelsData[2].animationDelay).toBe("-99999s");
    cleanup();

    const container = document.createElement("div");
    document.body.appendChild(container);
    let hydratedRoot: ReturnType<typeof hydrateRoot> | undefined;

    try {
      // 1. Pre-hydration Collapsible SSR HTML using the component's emitted delay (closed, inert, no animation)
      container.innerHTML = `
        <style>${collapsibleStyleText}</style>
        <div class="${collapsibleContentClass}" data-state="closed" inert="" style="animation-delay:${collapsibleAnimationDelay}">${collapsibleInnerHtml}</div>
      `;
      const ssrCollapsibleContent = container.querySelector<HTMLElement>(
        ".w-collapsible-content-1"
      )!;
      expect(ssrCollapsibleContent.inert).toBe(true);
      expect(ssrCollapsibleContent.getBoundingClientRect().height).toBe(0);
      expect(getComputedStyle(ssrCollapsibleContent).visibility).toBe("hidden");
      expect(
        ssrCollapsibleContent
          .getAnimations()
          .filter((animation) => animation.playState === "running")
      ).toHaveLength(0);

      await nextAnimationFrames(3);
      expect(ssrCollapsibleContent.getBoundingClientRect().height).toBe(0);
      expect(getComputedStyle(ssrCollapsibleContent).visibility).toBe("hidden");

      // Hydrate exact SSR Collapsible DOM with deterministic IDs and verify delay clears on open/close toggles.
      const HydratableCollapsible = () => (
        <>
          <style>{collapsibleStyleText}</style>
          <Collapsible>
            <CollapsibleTrigger>
              <button
                type="button"
                aria-controls="ssr-collapsible-content"
                className="w-button w-button-1"
              >
                Toggle SSR
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent
              forceMount={true}
              id="ssr-collapsible-content"
              className="w-collapsible-content w-collapsible-content-1"
            >
              <div className="w-box w-box-1">
                <div className="w-text">Collapsible Content</div>
              </div>
            </CollapsibleContent>
          </Collapsible>
        </>
      );
      const hydrationProbe = render(<HydratableCollapsible />);
      const probeHtml = hydrationProbe.container.innerHTML.replace(
        /style="([^"]*)"/g,
        (_match, inlineStyle: string) =>
          `style="${inlineStyle.replace(
            /\s*(?:transition-duration:\s*0s|animation-name:\s*none|--radix-collapsible-content-(?:height|width):\s*[^;"]+);?\s*/g,
            ""
          )}"`
      );
      hydrationProbe.unmount();

      container.innerHTML = probeHtml;
      const preHydrationEl = container.querySelector<HTMLElement>(
        "#ssr-collapsible-content"
      )!;
      // Match React SSR's compact style serialization (browser CSSOM adds space/semicolon when serializing innerHTML).
      preHydrationEl.setAttribute(
        "style",
        `animation-delay:${collapsibleAnimationDelay}`
      );
      expect(preHydrationEl.style.animationDelay).toBe("-99999s");
      expect(preHydrationEl.getBoundingClientRect().height).toBe(0);
      expect(getComputedStyle(preHydrationEl).visibility).toBe("hidden");

      await act(async () => {
        hydratedRoot = hydrateRoot(container, <HydratableCollapsible />);
      });
      await nextAnimationFrames(2);
      expect(consoleErrorSpy).not.toHaveBeenCalled();
      expect(preHydrationEl.style.animationDelay).toBe("-99999s");

      const hydratedTrigger = container.querySelector<HTMLButtonElement>(
        'button[aria-controls="ssr-collapsible-content"]'
      )!;
      fireEvent.click(hydratedTrigger);
      await waitFor(() => {
        expect(preHydrationEl.getAttribute("data-state")).toBe("open");
        expect(preHydrationEl.style.animationDelay).toBe("");
        expect(preHydrationEl.inert).toBe(false);
        expect(getComputedStyle(preHydrationEl).visibility).toBe("visible");
        expect(
          (preHydrationEl.getAnimations() as CSSAnimation[]).some(
            (animation) => animation.animationName === "expand-down"
          )
        ).toBe(true);
      });

      await waitForAnimationsToFinish(preHydrationEl);
      let hydratedCollapseEnded = false;
      preHydrationEl.addEventListener("animationend", (event) => {
        if (event.animationName === "collapse-up") {
          hydratedCollapseEnded = true;
        }
      });
      fireEvent.click(hydratedTrigger);
      await waitFor(() => {
        expect(preHydrationEl.getAttribute("data-state")).toBe("closed");
        expect(preHydrationEl.style.animationDelay).toBe("");
        expect(preHydrationEl.inert).toBe(true);
        expect(
          (preHydrationEl.getAnimations() as CSSAnimation[]).some(
            (animation) => animation.animationName === "collapse-up"
          )
        ).toBe(true);
      });
      await waitFor(() => {
        expect(hydratedCollapseEnded).toBe(true);
        expect(getComputedStyle(preHydrationEl).visibility).toBe("hidden");
      });

      hydratedRoot?.unmount();
      hydratedRoot = undefined;

      // 2. Pre-hydration Accordion SSR HTML (item 0 open at full height, items 1 & 2 closed & collapsed)
      container.innerHTML = `
        <style>${accordionStyleText}</style>
        ${accordionPanelsData
          .map(
            (panel) =>
              `<div class="${panel.className}" role="region" data-state="${panel.state}"${panel.state === "closed" ? ' inert=""' : ""} style="animation-delay:${panel.animationDelay}">${panel.innerHTML}</div>`
          )
          .join("")}
      `;
      const ssrPanels = Array.from(
        container.querySelectorAll<HTMLElement>('[role="region"]')
      );
      expect(ssrPanels[0].inert).toBe(false);
      expect(ssrPanels[0].getBoundingClientRect().height).toBeGreaterThan(0);
      expect(getComputedStyle(ssrPanels[0]).visibility).toBe("visible");
      expect(
        ssrPanels[0]
          .getAnimations()
          .filter((animation) => animation.playState === "running")
      ).toHaveLength(0);
      for (const closedPanel of [ssrPanels[1], ssrPanels[2]]) {
        expect(closedPanel.inert).toBe(true);
        expect(closedPanel.getBoundingClientRect().height).toBe(0);
        expect(getComputedStyle(closedPanel).visibility).toBe("hidden");
        expect(
          closedPanel
            .getAnimations()
            .filter((animation) => animation.playState === "running")
        ).toHaveLength(0);
      }

      await nextAnimationFrames(3);
      for (const closedPanel of [ssrPanels[1], ssrPanels[2]]) {
        expect(closedPanel.getBoundingClientRect().height).toBe(0);
        expect(getComputedStyle(closedPanel).visibility).toBe("hidden");
      }

      // 3. Accordion post-mount toggle clears delay on toggled panels and runs expand-down / collapse-up
      container.innerHTML = "";
      const accordionLive = render(AccordionStory.render(), { container });
      const livePanels = Array.from(
        container.querySelectorAll<HTMLElement>('[role="region"]')
      );
      const liveTriggers = accordionLive.getAllByRole("button");
      expect(livePanels[0].style.animationDelay).toBe("-99999s");
      expect(livePanels[1].style.animationDelay).toBe("-99999s");
      expect(livePanels[2].style.animationDelay).toBe("-99999s");

      await nextAnimationFrames(2);
      let panel0Collapsed = false;
      livePanels[0].addEventListener("animationend", (event) => {
        if (event.animationName === "collapse-up") {
          panel0Collapsed = true;
        }
      });
      fireEvent.click(liveTriggers[1]);
      await waitFor(() => {
        expect(livePanels[0].getAttribute("data-state")).toBe("closed");
        expect(livePanels[0].style.animationDelay).toBe("");
        expect(livePanels[1].getAttribute("data-state")).toBe("open");
        expect(livePanels[1].style.animationDelay).toBe("");
        expect(livePanels[2].style.animationDelay).toBe("-99999s");
        expect(
          (livePanels[0].getAnimations() as CSSAnimation[]).some(
            (animation) => animation.animationName === "collapse-up"
          )
        ).toBe(true);
        expect(
          (livePanels[1].getAnimations() as CSSAnimation[]).some(
            (animation) => animation.animationName === "expand-down"
          )
        ).toBe(true);
      });
      await waitFor(() => {
        expect(panel0Collapsed).toBe(true);
        expect(getComputedStyle(livePanels[0]).visibility).toBe("hidden");
      });
      accordionLive.unmount();

      // 4. Caller animation shorthand is preserved across toggles without React style conflict warnings
      const customRender = render(
        <Collapsible>
          <CollapsibleTrigger>
            <button type="button">Toggle Custom</button>
          </CollapsibleTrigger>
          <CollapsibleContent
            forceMount={true}
            className="custom-collapsible-content"
            style={{ animation: "custom-open 150ms linear" }}
          >
            Custom Content
          </CollapsibleContent>
        </Collapsible>
      );
      const customPanel = customRender.container.querySelector<HTMLElement>(
        ".custom-collapsible-content"
      )!;
      expect(customPanel.style.animationDelay).toBe("0s");
      await nextAnimationFrames(2);
      fireEvent.click(
        customRender.getByRole("button", { name: "Toggle Custom" })
      );
      await waitFor(() => {
        expect(customPanel.getAttribute("data-state")).toBe("open");
      });
      expect(customPanel.style.animationName).toBe("custom-open");
      expect(customPanel.style.animationDelay).toBe("0s");
      expect(consoleErrorSpy).not.toHaveBeenCalled();

      // 5. Explicit { animationDelay: undefined } in caller style does not wipe out -99999s suppression
      const undefinedDelayCollapsible = render(
        <Collapsible>
          <CollapsibleContent
            forceMount={true}
            className="undefined-delay-collapsible"
            style={{ color: "red", animationDelay: undefined }}
          >
            Body
          </CollapsibleContent>
        </Collapsible>
      );
      const undefinedCollapsiblePanel =
        undefinedDelayCollapsible.container.querySelector<HTMLElement>(
          ".undefined-delay-collapsible"
        );
      expect(undefinedCollapsiblePanel?.style.animationDelay).toBe("-99999s");
      expect(undefinedCollapsiblePanel?.style.color).toBe("red");
      undefinedDelayCollapsible.unmount();

      const undefinedDelayAccordion = render(
        <Accordion defaultValue="0">
          <AccordionItem value="0">
            <AccordionContent
              forceMount={true}
              className="undefined-delay-accordion"
              style={{ color: "blue", animationDelay: undefined }}
            >
              Body
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      );
      const undefinedAccordionPanel =
        undefinedDelayAccordion.container.querySelector<HTMLElement>(
          ".undefined-delay-accordion"
        );
      expect(undefinedAccordionPanel?.style.animationDelay).toBe("-99999s");
      expect(undefinedAccordionPanel?.style.color).toBe("blue");
      undefinedDelayAccordion.unmount();
    } finally {
      hydratedRoot?.unmount();
      container.remove();
      consoleErrorSpy.mockRestore();
    }
  });

  test("Dialog shares its animation duration across overlay and content, and releases transform after open", async () => {
    document.documentElement.style.setProperty(
      "--radix-dialog-duration",
      "180ms"
    );

    const { container, getByRole } = render(DialogStory.render());
    const styleText = container.querySelector("style")!.textContent ?? "";
    fireEvent.click(getByRole("button", { name: "Button" }));

    const dialog = await waitFor(() => getByRole("dialog"));
    const overlay = dialog.parentElement!;
    expect(getComputedStyle(overlay).backgroundColor).toBe(
      "rgba(0, 0, 0, 0.15)"
    );
    const overlayOut = getStoryStateAnimationName(
      styleText,
      overlay,
      '[data-state="closed"]'
    );
    const dialogContentOut = getStoryStateAnimationName(
      styleText,
      dialog,
      '[data-state="closed"]'
    );
    await waitForAnimationsToFinish(overlay);
    await waitForAnimationsToFinish(dialog);

    // Resting open DialogContent must not retain transform: matrix(...) from forwards fill
    expect(getComputedStyle(dialog).transform).toBe("none");

    // A position: fixed descendant should align to the viewport, not DialogContent
    const fixedChild = document.createElement("div");
    fixedChild.style.position = "fixed";
    fixedChild.style.top = "0px";
    fixedChild.style.left = "0px";
    fixedChild.style.width = "10px";
    fixedChild.style.height = "10px";
    dialog.appendChild(fixedChild);
    const fixedRect = fixedChild.getBoundingClientRect();
    expect(fixedRect.top).toBe(0);
    expect(fixedRect.left).toBe(0);
    fixedChild.remove();

    let overlayExitEnded = false;
    overlay.addEventListener("animationend", (event) => {
      if (event.target === overlay && event.animationName === overlayOut) {
        overlayExitEnded = true;
      }
    });
    let contentExitEnded = false;
    dialog.addEventListener("animationend", (event) => {
      if (event.target === dialog && event.animationName === dialogContentOut) {
        contentExitEnded = true;
      }
    });

    const exitAnimationsPromise = waitForDataState(dialog, "closed", () => {
      const overlayExit = getCssAnimation(overlay, overlayOut);
      const contentExit = getCssAnimation(dialog, dialogContentOut);
      overlayExit?.pause();
      contentExit?.pause();
      return { overlayExit, contentExit };
    });

    const closeButton = dialog.querySelector<HTMLButtonElement>("button")!;
    fireEvent.click(closeButton);

    const { overlayExit, contentExit } = await exitAnimationsPromise;
    expect(overlayExit).toBeDefined();
    expect(contentExit).toBeDefined();
    expect(overlayExit!.effect?.getComputedTiming().duration).toBe(180);
    expect(contentExit!.effect?.getComputedTiming().duration).toBe(180);

    // Hold both exit animations at midpoint (90ms of 180ms) and verify neither unmounts early.
    overlayExit!.currentTime = 90;
    contentExit!.currentTime = 90;
    await nextAnimationFrames(2);
    expect(document.body.contains(overlay)).toBe(true);
    expect(document.body.contains(dialog)).toBe(true);
    expect(overlayExitEnded).toBe(false);
    expect(contentExitEnded).toBe(false);

    // Resume exit animations; completion fires animationend and unmounts dialog.
    overlayExit!.play();
    contentExit!.play();
    await Promise.all([overlayExit!.finished, contentExit!.finished]);
    await waitFor(() => {
      expect(overlayExitEnded).toBe(true);
      expect(contentExitEnded).toBe(true);
      expect(document.body.contains(overlay)).toBe(false);
      expect(document.body.contains(dialog)).toBe(false);
    });
  });

  test("Sheet uses the shared animation duration, avoids RTL horizontal scrollbar, and releases transform after open", async () => {
    document.documentElement.setAttribute("dir", "rtl");
    document.documentElement.style.setProperty(
      "--radix-sheet-duration",
      "180ms"
    );

    const { container, getByRole } = render(
      <div dir="rtl">{SheetStory.render()}</div>
    );
    const styleText = container.querySelector("style")!.textContent ?? "";
    fireEvent.click(getByRole("button"));

    const sheet = await waitFor(() => getByRole("dialog"));
    const overlay = sheet.parentElement!;
    const overlayOut = getStoryStateAnimationName(
      styleText,
      overlay,
      '[data-state="closed"]'
    );
    expect(getComputedStyle(overlay).backgroundColor).toBe(
      "rgba(0, 0, 0, 0.15)"
    );

    const sheetFadeIn = getCssAnimation(sheet, "fade-in");
    const sheetSlideIn = getCssAnimation(sheet, "slide-in-left");
    expect(sheetFadeIn).toBeDefined();
    expect(sheetSlideIn).toBeDefined();
    expect(sheetFadeIn!.effect?.getComputedTiming().duration).toBe(180);
    expect(sheetSlideIn!.effect?.getComputedTiming().duration).toBe(180);
    await Promise.all([sheetFadeIn!.ready, sheetSlideIn!.ready]);
    sheetFadeIn!.pause();
    sheetSlideIn!.pause();
    sheetFadeIn!.currentTime = 90;
    sheetSlideIn!.currentTime = 90;
    await nextAnimationFrames(1);
    const midOpenOpacity = Number.parseFloat(getComputedStyle(sheet).opacity);
    expect(midOpenOpacity).toBeGreaterThan(0);
    expect(midOpenOpacity).toBeLessThan(1);
    expect(getComputedStyle(sheet).transform).not.toBe("none");

    // During RTL slide-in, overlay hides horizontal overflow so no horizontal scrollbar appears
    expect(getComputedStyle(overlay).overflowX).toBe("hidden");
    expect(overlay.offsetHeight - overlay.clientHeight).toBe(0);

    sheetFadeIn!.play();
    sheetSlideIn!.play();
    await waitForAnimationsToFinish(overlay);
    await waitForAnimationsToFinish(sheet);
    expect(getComputedStyle(sheet).transform).toBe("none");
    expect(getComputedStyle(sheet).opacity).toBe("1");

    let overlayExitEnded = false;
    overlay.addEventListener("animationend", (event) => {
      if (event.target === overlay && event.animationName === overlayOut) {
        overlayExitEnded = true;
      }
    });
    const sheetEndedExitAnimations = new Set<string>();
    sheet.addEventListener("animationend", (event) => {
      if (event.target === sheet) {
        sheetEndedExitAnimations.add(event.animationName);
      }
    });

    const exitAnimationsPromise = waitForDataState(sheet, "closed", () => {
      const overlayExit = getCssAnimation(overlay, overlayOut);
      const contentFadeExit = getCssAnimation(sheet, "fade-out");
      const contentSlideExit = getCssAnimation(sheet, "slide-out-left");
      overlayExit?.pause();
      contentFadeExit?.pause();
      contentSlideExit?.pause();
      return { overlayExit, contentFadeExit, contentSlideExit };
    });

    const closeButton = sheet.querySelector<HTMLButtonElement>("button")!;
    fireEvent.click(closeButton);

    const { overlayExit, contentFadeExit, contentSlideExit } =
      await exitAnimationsPromise;
    expect(overlayExit).toBeDefined();
    expect(contentFadeExit).toBeDefined();
    expect(contentSlideExit).toBeDefined();
    expect(overlayExit!.effect?.getComputedTiming().duration).toBe(180);
    expect(contentFadeExit!.effect?.getComputedTiming().duration).toBe(180);
    expect(contentSlideExit!.effect?.getComputedTiming().duration).toBe(180);

    // Hold exit animations at midpoint (90ms of 180ms) and verify neither unmounts early.
    overlayExit!.currentTime = 90;
    contentFadeExit!.currentTime = 90;
    contentSlideExit!.currentTime = 90;
    await nextAnimationFrames(2);
    expect(document.body.contains(overlay)).toBe(true);
    expect(document.body.contains(sheet)).toBe(true);
    const midExitOpacity = Number.parseFloat(getComputedStyle(sheet).opacity);
    expect(midExitOpacity).toBeGreaterThan(0);
    expect(midExitOpacity).toBeLessThan(1);
    expect(getComputedStyle(sheet).transform).not.toBe("none");
    expect(overlayExitEnded).toBe(false);
    expect(sheetEndedExitAnimations.size).toBe(0);

    overlayExit!.play();
    contentFadeExit!.play();
    contentSlideExit!.play();
    await Promise.all([
      overlayExit!.finished,
      contentFadeExit!.finished,
      contentSlideExit!.finished,
    ]);
    await waitFor(() => {
      expect(overlayExitEnded).toBe(true);
      expect(sheetEndedExitAnimations.has("fade-out")).toBe(true);
      expect(sheetEndedExitAnimations.has("slide-out-left")).toBe(true);
      expect(document.body.contains(overlay)).toBe(false);
      expect(document.body.contains(sheet)).toBe(false);
    });
  });

  test("TabsContent suppresses initial mount animation and runs fade animation on subsequent tab switches", async () => {
    const { container, getAllByRole } = render(TabsStory.render());
    const styleText = container.querySelector("style")!.textContent ?? "";
    const tabs = getAllByRole("tab");
    const panels = Array.from(
      container.querySelectorAll<HTMLElement>('[role="tabpanel"]')
    );
    const panel0Active = getStoryStateAnimationName(
      styleText,
      panels[0],
      '[data-state="active"]'
    );
    const panel1Active = getStoryStateAnimationName(
      styleText,
      panels[1],
      '[data-state="active"]'
    );

    expect(panels[0].getAttribute("data-state")).toBe("active");
    expect(panels[0].style.animationDuration).toBe("0s");

    await nextAnimationFrames(2);

    // Switch to Password tab (Radix TabsTrigger activates on mouseDown)
    fireEvent.mouseDown(tabs[1], { button: 0 });
    await waitFor(() => {
      expect(panels[1].getAttribute("data-state")).toBe("active");
    });
    expect(panels[1].style.animationDuration).toBe("");
    expect(
      (panels[1].getAnimations() as CSSAnimation[]).some(
        (animation) => animation.animationName === panel1Active
      )
    ).toBe(true);
    expect(getComputedStyle(panels[1]).animationFillMode).toBe("none");

    // Switch back to Account tab
    fireEvent.mouseDown(tabs[0], { button: 0 });
    await waitFor(() => {
      expect(panels[0].getAttribute("data-state")).toBe("active");
    });
    expect(panels[0].style.animationDuration).toBe("");
    expect(
      (panels[0].getAnimations() as CSSAnimation[]).some(
        (animation) => animation.animationName === panel0Active
      )
    ).toBe(true);
  });

  test("NavigationMenu directional data-motion matches visual left/right layout in both LTR and RTL and releases transform", async () => {
    const ltr = render(NavigationMenuStory.render());
    const styleText = ltr.container.querySelector("style")!.textContent ?? "";
    const ltrAbout = ltr.getByRole("button", { name: "About" });
    const ltrComponents = ltr.getByRole("button", { name: "Components" });
    expect(ltrAbout.getBoundingClientRect().left).toBeLessThan(
      ltrComponents.getBoundingClientRect().left
    );

    fireEvent.click(ltrAbout);
    await waitFor(() => {
      expect(ltr.container.querySelector(".w-menu-content-1")).not.toBeNull();
    });

    fireEvent.click(ltrComponents);
    await waitFor(() => {
      const exiting =
        ltr.container.querySelector<HTMLElement>(".w-menu-content-1");
      const entering =
        ltr.container.querySelector<HTMLElement>(".w-menu-content-2");
      expect(exiting?.getAttribute("data-motion")).toBe("to-start");
      expect(entering?.getAttribute("data-motion")).toBe("from-end");
    });

    const ltrActiveContent =
      ltr.container.querySelector<HTMLElement>(".w-menu-content-2")!;
    const ltrViewport =
      ltr.container.querySelector<HTMLElement>(".w-menu-viewport-1")!;
    await waitForAnimationsToFinish(ltrActiveContent);
    await waitForAnimationsToFinish(ltrViewport);
    expect(getComputedStyle(ltrActiveContent).transform).toBe("none");

    const viewportOut = getStoryStateAnimationName(
      styleText,
      ltrViewport,
      '[data-state="closed"]'
    );
    expect(getComputedStyle(ltrViewport).transform).toBe("none");
    let viewportExitEnded = false;
    ltrViewport.addEventListener("animationend", (event) => {
      if (event.animationName === viewportOut) {
        viewportExitEnded = true;
      }
    });
    fireEvent.click(ltrComponents);
    await waitFor(() => {
      expect(ltrViewport.getAttribute("data-state")).toBe("closed");
    });
    expect(ltr.container.contains(ltrViewport)).toBe(true);
    await waitFor(() => {
      expect(viewportExitEnded).toBe(true);
      expect(ltr.container.contains(ltrViewport)).toBe(false);
    });
    cleanup();

    // RTL: About is right of Components. Switching About -> Components enters from left (from-start, -100% -> 0) and exits right (to-end, 0 -> +100%).
    const rtl = render(
      <div dir="rtl">
        <style>{styleText}</style>
        <NavigationMenu
          dir="rtl"
          className="w-navigation-menu w-navigation-menu-1"
        >
          <NavigationMenuList className="w-menu-list w-menu-list-1">
            <NavigationMenuItem data-ws-index="0" className="w-menu-item">
              <NavigationMenuTrigger>
                <button type="button">About</button>
              </NavigationMenuTrigger>
              <NavigationMenuContent className="w-menu-content w-menu-content-1">
                <div>About panel</div>
              </NavigationMenuContent>
            </NavigationMenuItem>
            <NavigationMenuItem data-ws-index="1" className="w-menu-item">
              <NavigationMenuTrigger>
                <button type="button">Components</button>
              </NavigationMenuTrigger>
              <NavigationMenuContent className="w-menu-content w-menu-content-2">
                <div>Components panel</div>
              </NavigationMenuContent>
            </NavigationMenuItem>
          </NavigationMenuList>
          <div className="w-viewport-container">
            <NavigationMenuViewport className="w-menu-viewport w-menu-viewport-1" />
          </div>
        </NavigationMenu>
      </div>
    );
    const rtlAbout = rtl.getByRole("button", { name: "About" });
    const rtlComponents = rtl.getByRole("button", { name: "Components" });
    expect(rtlAbout.getBoundingClientRect().left).toBeGreaterThan(
      rtlComponents.getBoundingClientRect().left
    );

    fireEvent.click(rtlAbout);
    await waitFor(() => {
      expect(rtl.container.querySelector(".w-menu-content-1")).not.toBeNull();
    });

    fireEvent.click(rtlComponents);
    await waitFor(() => {
      const exiting =
        rtl.container.querySelector<HTMLElement>(".w-menu-content-1");
      const entering =
        rtl.container.querySelector<HTMLElement>(".w-menu-content-2");
      expect(exiting?.getAttribute("data-motion")).toBe("to-end");
      expect(entering?.getAttribute("data-motion")).toBe("from-start");
      const enterFromStart = getStoryStateAnimationName(
        styleText,
        entering!,
        '[data-motion="from-start"]'
      );
      const exitToEnd = getStoryStateAnimationName(
        styleText,
        exiting!,
        '[data-motion="to-end"]'
      );
      expect(
        (entering?.getAnimations() as CSSAnimation[]).some(
          (animation) => animation.animationName === enterFromStart
        )
      ).toBe(true);
      expect(
        (exiting?.getAnimations() as CSSAnimation[]).some(
          (animation) => animation.animationName === exitToEnd
        )
      ).toBe(true);
    });
  });

  test("Popover releases transform after open and plays exit animation before unmount", async () => {
    const { container, getByRole } = render(PopoverStory.render());
    const styleText = container.querySelector("style")!.textContent ?? "";
    fireEvent.click(getByRole("button", { name: "Button" }));

    const popover = await waitFor(() => getByRole("dialog"));
    const popoverOut = getStoryStateAnimationName(
      styleText,
      popover,
      '[data-state="closed"]'
    );
    await waitForAnimationsToFinish(popover);
    expect(getComputedStyle(popover).transform).toBe("none");

    let exitEnded = false;
    popover.addEventListener("animationend", (event) => {
      if (event.animationName === popoverOut) {
        exitEnded = true;
      }
    });

    const closeButton = popover.querySelector<HTMLButtonElement>("button")!;
    fireEvent.click(closeButton);

    await waitFor(() => {
      expect(popover.getAttribute("data-state")).toBe("closed");
    });
    expect(document.body.contains(popover)).toBe(true);

    await waitFor(() => {
      expect(exitEnded).toBe(true);
      expect(document.body.contains(popover)).toBe(false);
    });
  });

  test("Select animates open and releases transform without dead closed-state keyframes", async () => {
    const { getByRole } = render(SelectStory.render());
    const trigger = getByRole("combobox");
    fireEvent.keyDown(trigger, { key: "ArrowDown" });

    const listbox = await waitFor(() => getByRole("listbox"));
    await waitForAnimationsToFinish(listbox);
    expect(getComputedStyle(listbox).transform).toBe("none");

    fireEvent.keyDown(listbox, { key: "Escape" });
    await waitFor(() => {
      expect(document.body.contains(listbox)).toBe(false);
    });
  });

  test("Tooltip animates instant-open and delayed-open, releases transform, and plays exit animation before unmount", async () => {
    const story = render(TooltipStory.render());
    const styleText = story.container.querySelector("style")!.textContent ?? "";
    const trigger = story.getByRole("button", { name: "Button" });

    // Focus opens Tooltip with data-state="instant-open"
    fireEvent.focus(trigger);
    const tooltipContent = await waitFor(() => {
      const element = document.body.querySelector<HTMLElement>(
        ".w-tooltip-content-1"
      );
      expect(element).not.toBeNull();
      return element!;
    });
    expect(tooltipContent.getAttribute("data-state")).toBe("instant-open");
    const tooltipIn = getStoryStateAnimationName(
      styleText,
      tooltipContent,
      '[data-state="delayed-open"]'
    );
    const tooltipOut = getStoryStateAnimationName(
      styleText,
      tooltipContent,
      '[data-state="closed"]'
    );
    await waitForAnimationsToFinish(tooltipContent);
    expect(getComputedStyle(tooltipContent).transform).toBe("none");

    let exitEnded = false;
    tooltipContent.addEventListener("animationend", (event) => {
      if (event.animationName === tooltipOut) {
        exitEnded = true;
      }
    });
    fireEvent.blur(trigger);
    await waitFor(() => {
      expect(tooltipContent.getAttribute("data-state")).toBe("closed");
    });
    expect(document.body.contains(tooltipContent)).toBe(true);
    await waitFor(() => {
      expect(exitEnded).toBe(true);
      expect(document.body.contains(tooltipContent)).toBe(false);
    });
    cleanup();

    // Pointer hover with delayDuration=0 opens Tooltip with data-state="delayed-open"
    const delayed = render(
      <>
        <style>{styleText}</style>
        <Tooltip delayDuration={0}>
          <TooltipTrigger>
            <button type="button">Hover me</button>
          </TooltipTrigger>
          <TooltipContent className="w-tooltip-content w-tooltip-content-1">
            Delayed tooltip
          </TooltipContent>
        </Tooltip>
      </>
    );
    const hoverTrigger = delayed.getByRole("button", { name: "Hover me" });
    fireEvent(
      hoverTrigger,
      new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse" })
    );
    const delayedContent = await waitFor(() => {
      const element = document.body.querySelector<HTMLElement>(
        ".w-tooltip-content-1"
      );
      expect(element).not.toBeNull();
      return element!;
    });
    expect(delayedContent.getAttribute("data-state")).toBe("delayed-open");
    expect(
      (delayedContent.getAnimations() as CSSAnimation[]).some(
        (animation) => animation.animationName === tooltipIn
      )
    ).toBe(true);
    await waitForAnimationsToFinish(delayedContent);
    expect(getComputedStyle(delayedContent).transform).toBe("none");
  });

  test("Checkbox and RadioGroup indicators animate in, release transform, and play exit animation before unmount", async () => {
    const checkbox = render(CheckboxStory.render());
    const checkboxStyleText =
      checkbox.container.querySelector("style")!.textContent ?? "";
    const checkboxButton = checkbox.getByRole("checkbox");
    fireEvent.click(checkboxButton);
    const checkboxIndicator = await waitFor(
      () =>
        checkbox.container.querySelector<HTMLElement>(
          ".w-checkbox-indicator-1"
        )!
    );
    expect(checkboxIndicator).not.toBeNull();
    const checkboxIndicatorOut = getStoryStateAnimationName(
      checkboxStyleText,
      checkboxIndicator,
      '[data-state="unchecked"]'
    );
    await waitForAnimationsToFinish(checkboxIndicator);
    expect(getComputedStyle(checkboxIndicator).transform).toBe("none");
    const checkedIndicatorColor = getComputedStyle(checkboxIndicator).color;
    const checkedBackgroundColor =
      getComputedStyle(checkboxButton).backgroundColor;
    expect(
      getContrastRatioOverWhite(checkedIndicatorColor, checkedBackgroundColor)
    ).toBeGreaterThanOrEqual(4.5);

    let checkboxExitEnded = false;
    checkboxIndicator.addEventListener("animationend", (event) => {
      if (event.animationName === checkboxIndicatorOut) {
        checkboxExitEnded = true;
      }
    });
    fireEvent.click(checkboxButton);
    await waitFor(() => {
      expect(checkboxIndicator.getAttribute("data-state")).toBe("unchecked");
    });
    const uncheckedIndicatorColor = getComputedStyle(checkboxIndicator).color;
    const uncheckedBackgroundColor =
      getComputedStyle(checkboxButton).backgroundColor;
    expect(uncheckedIndicatorColor).not.toBe(checkedIndicatorColor);
    expect(
      getContrastRatioOverWhite(
        uncheckedIndicatorColor,
        uncheckedBackgroundColor
      )
    ).toBeGreaterThanOrEqual(4.5);
    await waitFor(() => {
      expect(checkboxExitEnded).toBe(true);
      expect(checkbox.container.contains(checkboxIndicator)).toBe(false);
    });
    cleanup();

    const radio = render(RadioGroupStory.render());
    const radioStyleText =
      radio.container.querySelector("style")!.textContent ?? "";
    const radios = radio.getAllByRole("radio");
    fireEvent.click(radios[0]);
    const radioIndicator1 = await waitFor(
      () =>
        radio.container.querySelector<HTMLElement>(
          ".w-radio-group-indicator-1"
        )!
    );
    expect(radioIndicator1).not.toBeNull();
    const radioIndicatorOut = getStoryStateAnimationName(
      radioStyleText,
      radioIndicator1,
      '[data-state="unchecked"]'
    );
    await waitForAnimationsToFinish(radioIndicator1);
    expect(getComputedStyle(radioIndicator1).transform).toBe("none");

    let radioExitEnded = false;
    radioIndicator1.addEventListener("animationend", (event) => {
      if (event.animationName === radioIndicatorOut) {
        radioExitEnded = true;
      }
    });
    fireEvent.click(radios[1]);
    await waitFor(() => {
      expect(radioExitEnded).toBe(true);
      expect(radio.container.contains(radioIndicator1)).toBe(false);
    });
  });

  test("prefers-reduced-motion: reduce resolves Radix enter/exit animation-name to none and unmounts cleanly", async () => {
    await cdp().send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    });
    try {
      expect(
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ).toBe(true);

      // Dialog opens and closes with animation-name: none and unmounts cleanly without waiting for exit animation
      const dialog = render(DialogStory.render());
      const openButton = dialog.getByRole("button");
      fireEvent.click(openButton);

      const overlay = await waitFor(() => {
        const el = document.querySelector<HTMLElement>(".w-dialog-overlay-1");
        expect(el).not.toBeNull();
        return el!;
      });
      const content = document.querySelector<HTMLElement>(
        ".w-dialog-content-1"
      )!;
      expect(content).not.toBeNull();
      expect(getComputedStyle(overlay).animationName).toBe("none");
      expect(getComputedStyle(content).animationName).toBe("none");
      expect(overlay.getAnimations()).toHaveLength(0);
      expect(content.getAnimations()).toHaveLength(0);

      // Close dialog: Radix Presence sees animation-name: none and unmounts cleanly
      const closeButton =
        content.querySelector<HTMLButtonElement>(".w-close-button-1")!;
      expect(closeButton).not.toBeNull();
      fireEvent.click(closeButton);
      await waitFor(() => {
        expect(document.querySelector(".w-dialog-content-1")).toBeNull();
        expect(document.querySelector(".w-dialog-overlay-1")).toBeNull();
      });
      cleanup();

      // Sheet (multi-layer animations) also resolves animation-name to none and exits cleanly
      const sheet = render(SheetStory.render());
      fireEvent.click(sheet.getByRole("button"));
      const sheetContent = await waitFor(() => {
        const el = document.querySelector<HTMLElement>(".w-sheet-content");
        expect(el).not.toBeNull();
        return el!;
      });
      expect(getComputedStyle(sheetContent).animationName).toBe("none");
      expect(sheetContent.getAnimations()).toHaveLength(0);

      fireEvent.click(
        sheetContent.querySelector<HTMLButtonElement>(".w-close-button")!
      );
      await waitFor(() => {
        expect(document.querySelector(".w-sheet-content")).toBeNull();
      });
      cleanup();

      // Collapsible toggles open/closed with animation-name: none in both states
      const collapsible = render(CollapsibleStory.render());
      const collapsibleContent =
        collapsible.container.querySelector<HTMLElement>(
          ".w-collapsible-content-1"
        )!;
      expect(getComputedStyle(collapsibleContent).animationName).toBe("none");
      fireEvent.click(collapsible.getByRole("button"));
      await waitFor(() => {
        expect(collapsibleContent.getAttribute("data-state")).toBe("open");
      });
      expect(getComputedStyle(collapsibleContent).animationName).toBe("none");
      expect(collapsibleContent.getAnimations()).toHaveLength(0);

      fireEvent.click(collapsible.getByRole("button"));
      await waitFor(() => {
        expect(collapsibleContent.getAttribute("data-state")).toBe("closed");
      });
      expect(getComputedStyle(collapsibleContent).animationName).toBe("none");
      expect(collapsibleContent.getAnimations()).toHaveLength(0);
      cleanup();

      // NavigationMenu viewport has neither animations nor dimension transitions under reduced motion
      const nav = render(NavigationMenuStory.render());
      const navTriggers = nav.getAllByRole("button");
      fireEvent.click(navTriggers[0]);
      const navViewport = await waitFor(() => {
        const el = nav.container.querySelector<HTMLElement>(".w-menu-viewport");
        expect(el).not.toBeNull();
        return el!;
      });
      expect(getComputedStyle(navViewport).animationName).toBe("none");
      expect(getComputedStyle(navViewport).transitionProperty).toBe("all");
      expect(getComputedStyle(navViewport).transitionDuration).toBe("0s");
      fireEvent.click(navTriggers[1]);
      expect(navViewport.getAnimations()).toHaveLength(0);
    } finally {
      await cdp().send("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-reduced-motion", value: "no-preference" }],
      });
    }
  });
});
