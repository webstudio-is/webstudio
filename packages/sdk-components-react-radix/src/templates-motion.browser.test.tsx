import { createLocalKeyframesName } from "@webstudio-is/css-engine";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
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

const nextAnimationFrames = async (count = 2) => {
  for (let index = 0; index < count; index += 1) {
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => resolve())
    );
  }
};

const waitMs = (ms: number) =>
  new Promise<void>((resolve) => window.setTimeout(resolve, ms));

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute("style");
  document.documentElement.removeAttribute("dir");
});

describe("Radix template motion runtime (browser)", () => {
  test("Collapsible measures content height on open/close with forceMount, interpolates smoothly, and rests at height: auto", async () => {
    const { container, getByRole } = render(CollapsibleStory.render());
    const content = container.querySelector<HTMLElement>(
      ".w-collapsible-content-1"
    )!;
    expect(content).not.toBeNull();
    expect(content.getAttribute("data-state")).toBe("closed");
    expect(content.getBoundingClientRect().height).toBe(0);
    // Initial mount animation is suppressed
    expect(
      content
        .getAnimations()
        .filter((animation) => animation.playState === "running")
    ).toHaveLength(0);

    await nextAnimationFrames(2);

    const trigger = getByRole("button");
    fireEvent.click(trigger);

    await waitFor(() => {
      expect(content.getAttribute("data-state")).toBe("open");
      expect(
        content.style.getPropertyValue("--radix-collapsible-content-height")
      ).toMatch(/^[1-9]\d*(\.\d+)?px$/);
    });

    const openAnimations = content.getAnimations() as CSSAnimation[];
    expect(
      openAnimations.some(
        (animation) =>
          animation.animationName ===
          createLocalKeyframesName("cold0001", "collapsible-down")
      )
    ).toBe(true);

    // Mid-animation (before 50% of 200ms), height must smoothly interpolate between 0 and target
    const targetHeight = Number.parseFloat(
      content.style.getPropertyValue("--radix-collapsible-content-height")
    );
    await waitMs(50);
    const midOpenHeight = content.getBoundingClientRect().height;
    expect(midOpenHeight).toBeGreaterThan(0);
    expect(midOpenHeight).toBeLessThan(targetHeight);

    // Wait for 200ms open animation to finish
    await waitMs(220);
    const initialOpenHeight = content.getBoundingClientRect().height;
    expect(initialOpenHeight).toBeGreaterThan(0);

    // Dynamic growth while open must not be clipped by a stale pixel height,
    // and vertical padding on the content panel must still measure full open
    // height on close rather than stopping at the border-box padding height.
    content.style.paddingBottom = "16px";
    const extraLine = document.createElement("div");
    extraLine.style.height = "60px";
    content.appendChild(extraLine);
    const grownHeight = content.getBoundingClientRect().height;
    expect(grownHeight).toBeGreaterThanOrEqual(initialOpenHeight + 70);

    // Close measures updated height and runs close animation
    fireEvent.click(trigger);
    await waitFor(() => {
      expect(content.getAttribute("data-state")).toBe("closed");
      const measuredCloseHeight = Number.parseFloat(
        content.style.getPropertyValue("--radix-collapsible-content-height")
      );
      expect(measuredCloseHeight).toBeGreaterThanOrEqual(grownHeight - 1);
    });
    expect(
      (content.getAnimations() as CSSAnimation[]).some(
        (animation) =>
          animation.animationName ===
          createLocalKeyframesName("colu0001", "collapsible-up")
      )
    ).toBe(true);

    await waitMs(260);
    // With padding-bottom: 16px and border-box height: 0, resting closed height equals the padding box
    expect(content.getBoundingClientRect().height).toBe(16);
    // Content remains force-mounted in DOM
    expect(container.contains(content)).toBe(true);

    // Re-opening again measures and animates smoothly
    fireEvent.click(trigger);
    await waitFor(() => {
      expect(content.getAttribute("data-state")).toBe("open");
      const measuredReopenHeight = Number.parseFloat(
        content.style.getPropertyValue("--radix-collapsible-content-height")
      );
      expect(measuredReopenHeight).toBeGreaterThanOrEqual(grownHeight - 1);
    });
    expect(
      (content.getAnimations() as CSSAnimation[]).some(
        (animation) =>
          animation.animationName ===
          createLocalKeyframesName("cold0001", "collapsible-down")
      )
    ).toBe(true);
  });

  test("Accordion opens, closes, and re-opens force-mounted panels with measured height and no initial flash", async () => {
    const { container, getAllByRole } = render(AccordionStory.render());
    const panels = Array.from(
      container.querySelectorAll<HTMLElement>('[role="region"]')
    );
    expect(panels).toHaveLength(3);
    expect(panels[0].getAttribute("data-state")).toBe("open");
    expect(panels[1].getAttribute("data-state")).toBe("closed");
    expect(panels[2].getAttribute("data-state")).toBe("closed");
    expect(panels[0].getBoundingClientRect().height).toBeGreaterThan(0);
    expect(panels[1].getBoundingClientRect().height).toBe(0);
    expect(panels[2].getBoundingClientRect().height).toBe(0);

    await nextAnimationFrames(2);

    const triggers = getAllByRole("button");
    fireEvent.click(triggers[1]);

    await waitFor(() => {
      expect(panels[1].getAttribute("data-state")).toBe("open");
      expect(panels[0].getAttribute("data-state")).toBe("closed");
      expect(
        panels[1].style.getPropertyValue("--radix-collapsible-content-height")
      ).toMatch(/^[1-9]\d*(\.\d+)?px$/);
      expect(
        panels[0].style.getPropertyValue("--radix-collapsible-content-height")
      ).toMatch(/^[1-9]\d*(\.\d+)?px$/);
    });

    expect(
      (panels[1].getAnimations() as CSSAnimation[]).some(
        (animation) =>
          animation.animationName ===
          createLocalKeyframesName("accd0002", "accordion-down")
      )
    ).toBe(true);
    expect(
      (panels[0].getAnimations() as CSSAnimation[]).some(
        (animation) =>
          animation.animationName ===
          createLocalKeyframesName("accu0001", "accordion-up")
      )
    ).toBe(true);

    await waitMs(260);
    expect(panels[0].getBoundingClientRect().height).toBe(0);
    expect(panels[1].getBoundingClientRect().height).toBeGreaterThan(0);

    // Re-open item 0
    fireEvent.click(triggers[0]);
    await waitFor(() => {
      expect(panels[0].getAttribute("data-state")).toBe("open");
      expect(
        panels[0].style.getPropertyValue("--radix-collapsible-content-height")
      ).toMatch(/^[1-9]\d*(\.\d+)?px$/);
    });
    expect(
      (panels[0].getAnimations() as CSSAnimation[]).some(
        (animation) =>
          animation.animationName ===
          createLocalKeyframesName("accd0001", "accordion-down")
      )
    ).toBe(true);
  });

  test("Dialog keeps overlay mounted through content exit even when overlay duration is overridden shorter, and releases transform after open", async () => {
    document.documentElement.style.setProperty(
      "--dialog-overlay-duration",
      "60ms"
    );
    document.documentElement.style.setProperty(
      "--dialog-content-duration",
      "180ms"
    );

    const { getByRole } = render(DialogStory.render());
    fireEvent.click(getByRole("button", { name: "Button" }));

    const dialog = await waitFor(() => getByRole("dialog"));
    await waitMs(240);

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

    let contentExitEnded = false;
    dialog.addEventListener("animationend", (event) => {
      if (
        event.animationName ===
        createLocalKeyframesName("dlgco001", "dialog-content-out")
      ) {
        contentExitEnded = true;
      }
    });

    const closeButton = dialog.querySelector<HTMLButtonElement>("button")!;
    fireEvent.click(closeButton);

    await waitFor(() => {
      expect(dialog.getAttribute("data-state")).toBe("closed");
    });

    // At 100ms (> 60ms overlay override, < 180ms content duration), dialog must still be mounted
    await waitMs(100);
    expect(document.body.contains(dialog)).toBe(true);
    expect(contentExitEnded).toBe(false);

    // After 180ms content duration, content exit completes and dialog unmounts
    await waitFor(() => {
      expect(contentExitEnded).toBe(true);
      expect(document.body.contains(dialog)).toBe(false);
    });
  });

  test("Sheet couples overlay close timing to content close duration, avoids RTL horizontal scrollbar, and releases transform after open", async () => {
    document.documentElement.setAttribute("dir", "rtl");
    document.documentElement.style.setProperty(
      "--sheet-overlay-duration",
      "60ms"
    );
    document.documentElement.style.setProperty(
      "--sheet-content-open-duration",
      "120ms"
    );
    document.documentElement.style.setProperty(
      "--sheet-content-close-duration",
      "180ms"
    );

    const { getByRole } = render(<div dir="rtl">{SheetStory.render()}</div>);
    fireEvent.click(getByRole("button"));

    const sheet = await waitFor(() => getByRole("dialog"));
    const overlay = sheet.parentElement!;

    // During RTL slide-in, overlay hides horizontal overflow so no horizontal scrollbar appears
    expect(getComputedStyle(overlay).overflowX).toBe("hidden");
    expect(overlay.offsetHeight - overlay.clientHeight).toBe(0);

    await waitMs(180);
    expect(getComputedStyle(sheet).transform).toBe("none");

    let sheetExitEnded = false;
    sheet.addEventListener("animationend", (event) => {
      if (
        event.animationName ===
        createLocalKeyframesName("shtco001", "sheet-content-out")
      ) {
        sheetExitEnded = true;
      }
    });

    const closeButton = sheet.querySelector<HTMLButtonElement>("button")!;
    fireEvent.click(closeButton);

    await waitFor(() => {
      expect(sheet.getAttribute("data-state")).toBe("closed");
    });

    await waitMs(100);
    expect(document.body.contains(sheet)).toBe(true);
    expect(sheetExitEnded).toBe(false);

    await waitFor(() => {
      expect(sheetExitEnded).toBe(true);
      expect(document.body.contains(sheet)).toBe(false);
    });
  });

  test("TabsContent suppresses initial mount animation and runs fade animation on subsequent tab switches", async () => {
    const { container, getAllByRole } = render(TabsStory.render());
    const tabs = getAllByRole("tab");
    const panels = Array.from(
      container.querySelectorAll<HTMLElement>('[role="tabpanel"]')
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
        (animation) =>
          animation.animationName ===
          createLocalKeyframesName("tabi0002", "tabs-content-in")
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
        (animation) =>
          animation.animationName ===
          createLocalKeyframesName("tabi0001", "tabs-content-in")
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

    await waitMs(260);
    const ltrActiveContent =
      ltr.container.querySelector<HTMLElement>(".w-menu-content-2")!;
    expect(getComputedStyle(ltrActiveContent).transform).toBe("none");

    const ltrViewport =
      ltr.container.querySelector<HTMLElement>(".w-menu-viewport-1")!;
    expect(getComputedStyle(ltrViewport).transform).toBe("none");
    let viewportExitEnded = false;
    ltrViewport.addEventListener("animationend", (event) => {
      if (
        event.animationName ===
        createLocalKeyframesName("nmvo0001", "navigation-menu-viewport-out")
      ) {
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

    // RTL: About is right of Components. Switching About -> Components enters from left (from-start, -200px -> 0) and exits right (to-end, 0 -> +200px).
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
      expect(
        (entering?.getAnimations() as CSSAnimation[]).some(
          (animation) =>
            animation.animationName ===
            createLocalKeyframesName(
              "nmfs0002",
              "navigation-menu-enter-from-start"
            )
        )
      ).toBe(true);
      expect(
        (exiting?.getAnimations() as CSSAnimation[]).some(
          (animation) =>
            animation.animationName ===
            createLocalKeyframesName("nmte0001", "navigation-menu-exit-to-end")
        )
      ).toBe(true);
    });
  });

  test("Popover releases transform after open and plays exit animation before unmount", async () => {
    const { getByRole } = render(PopoverStory.render());
    fireEvent.click(getByRole("button", { name: "Button" }));

    const popover = await waitFor(() => getByRole("dialog"));
    await waitMs(220);
    expect(getComputedStyle(popover).transform).toBe("none");

    let exitEnded = false;
    popover.addEventListener("animationend", (event) => {
      if (
        event.animationName ===
        createLocalKeyframesName("popo0001", "popover-out")
      ) {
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
    await waitMs(220);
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
    await waitMs(220);
    expect(getComputedStyle(tooltipContent).transform).toBe("none");

    let exitEnded = false;
    tooltipContent.addEventListener("animationend", (event) => {
      if (
        event.animationName ===
        createLocalKeyframesName("ttpo0001", "tooltip-out")
      ) {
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
        (animation) =>
          animation.animationName ===
          createLocalKeyframesName("ttpi0001", "tooltip-in")
      )
    ).toBe(true);
    await waitMs(220);
    expect(getComputedStyle(delayedContent).transform).toBe("none");
  });

  test("Checkbox and RadioGroup indicators animate in, release transform, and play exit animation before unmount", async () => {
    const checkbox = render(CheckboxStory.render());
    const checkboxButton = checkbox.getByRole("checkbox");
    fireEvent.click(checkboxButton);
    const checkboxIndicator = await waitFor(
      () =>
        checkbox.container.querySelector<HTMLElement>(
          ".w-checkbox-indicator-1"
        )!
    );
    expect(checkboxIndicator).not.toBeNull();
    await waitMs(200);
    expect(getComputedStyle(checkboxIndicator).transform).toBe("none");
    const checkedIndicatorColor = getComputedStyle(checkboxIndicator).color;

    let checkboxExitEnded = false;
    checkboxIndicator.addEventListener("animationend", (event) => {
      if (
        event.animationName ===
        createLocalKeyframesName("chko0001", "checkbox-indicator-out")
      ) {
        checkboxExitEnded = true;
      }
    });
    fireEvent.click(checkboxButton);
    await waitFor(() => {
      expect(checkboxIndicator.getAttribute("data-state")).toBe("unchecked");
    });
    expect(getComputedStyle(checkboxIndicator).color).toBe(
      checkedIndicatorColor
    );
    await waitFor(() => {
      expect(checkboxExitEnded).toBe(true);
      expect(checkbox.container.contains(checkboxIndicator)).toBe(false);
    });
    cleanup();

    const radio = render(RadioGroupStory.render());
    const radios = radio.getAllByRole("radio");
    fireEvent.click(radios[0]);
    const radioIndicator1 = await waitFor(
      () =>
        radio.container.querySelector<HTMLElement>(
          ".w-radio-group-indicator-1"
        )!
    );
    expect(radioIndicator1).not.toBeNull();
    await waitMs(200);
    expect(getComputedStyle(radioIndicator1).transform).toBe("none");

    let radioExitEnded = false;
    radioIndicator1.addEventListener("animationend", (event) => {
      if (
        event.animationName ===
        createLocalKeyframesName("rado0001", "radio-indicator-out")
      ) {
        radioExitEnded = true;
      }
    });
    fireEvent.click(radios[1]);
    await waitFor(() => {
      expect(radioExitEnded).toBe(true);
      expect(radio.container.contains(radioIndicator1)).toBe(false);
    });
  });
});
