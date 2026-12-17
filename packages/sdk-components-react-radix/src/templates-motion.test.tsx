import {
  createLocalKeyframesName,
  getKeyframesName,
  getLocalKeyframesCustomName,
  isKeyframesProperty,
  isLocalKeyframesName,
  isStatelessKeyframesState,
  styleValue,
  toValue,
} from "@webstudio-is/css-engine";
import {
  generateCss,
  getStyleDeclKey,
  type WsComponentMeta,
} from "@webstudio-is/sdk";
import * as baseComponents from "@webstudio-is/sdk-components-react/components";
import * as baseMetas from "@webstudio-is/sdk-components-react/metas";
import {
  css,
  renderTemplate,
  type TemplateComponent,
} from "@webstudio-is/template";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import * as radixComponents from "./components";
import * as radixMetas from "./metas";
import * as radixTemplates from "./templates";
import { getRadixComponentId } from "./shared/component-id";
import { createLocalKeyframes } from "./shared/keyframes";

const componentIds = new Map<TemplateComponent, string>();
const componentMetas = new Map<string, WsComponentMeta>();

for (const [name, component] of Object.entries(baseComponents)) {
  if (typeof component === "function" || typeof component === "object") {
    componentIds.set(component as TemplateComponent, name);
  }
}
for (const [name, meta] of Object.entries(baseMetas)) {
  componentMetas.set(name, meta as WsComponentMeta);
}
type RadixComponentName = keyof typeof radixComponents;

for (const [name, component] of Object.entries(radixComponents)) {
  if (typeof component === "function" || typeof component === "object") {
    componentIds.set(
      component as TemplateComponent,
      getRadixComponentId(name as RadixComponentName)
    );
  }
}
for (const [name, meta] of Object.entries(radixMetas)) {
  componentMetas.set(
    getRadixComponentId(name as RadixComponentName),
    meta as WsComponentMeta
  );
}

const renderRadixTemplate = (
  templateName: keyof typeof radixTemplates,
  { atomic = false }: { atomic?: boolean } = {}
) => {
  const fragment = renderTemplate(
    radixTemplates[templateName].template,
    undefined,
    [],
    { componentIds }
  );
  const { cssText } = generateCss({
    assets: new Map(),
    breakpoints: new Map(
      fragment.breakpoints.map((breakpoint) => [breakpoint.id, breakpoint])
    ),
    instances: new Map(
      fragment.instances.map((instance) => [instance.id, instance])
    ),
    props: new Map(fragment.props.map((prop) => [prop.id, prop])),
    styleSources: new Map(
      fragment.styleSources.map((source) => [source.id, source])
    ),
    styleSourceSelections: new Map(
      fragment.styleSourceSelections.map((selection) => [
        selection.instanceId,
        selection,
      ])
    ),
    styles: new Map(
      fragment.styles.map((style) => [getStyleDeclKey(style), style])
    ),
    componentMetas,
    assetBaseUrl: "",
    atomic,
  });
  return { fragment, cssText };
};

const getStylesForComponent = (
  fragment: ReturnType<typeof renderTemplate>,
  componentName: RadixComponentName
) => {
  const componentId = getRadixComponentId(componentName);
  const instanceIds = new Set(
    fragment.instances
      .filter((instance) => instance.component === componentId)
      .map((instance) => instance.id)
  );
  const styleSourceIds = new Set(
    fragment.styleSourceSelections
      .filter((selection) => instanceIds.has(selection.instanceId))
      .flatMap((selection) => selection.values)
  );
  return fragment.styles.filter((style) =>
    styleSourceIds.has(style.styleSourceId)
  );
};

describe("Radix template motion", () => {
  test("createLocalKeyframes validates ids, custom names, and stop declarations", () => {
    const valid = createLocalKeyframes("a1b2c3d4", "fade-in", [
      {
        offset: 0,
        styles: css`
          opacity: 0;
        `,
      },
      {
        offset: 1,
        styles: css`
          opacity: 1;
        `,
      },
    ]);
    expect(valid.name).toBe("fade-in-a1b2c3d4");
    expect(valid.declaration.property).toBe("@keyframes fade-in-a1b2c3d4");
    expect(styleValue.safeParse(valid.declaration.value).success).toBe(true);

    const hashed = createLocalKeyframes("test0001", "fade-in", [
      {
        offset: 0,
        styles: css`
          opacity: 0;
        `,
      },
    ]);
    expect(hashed.name).toBe(createLocalKeyframesName("test0001", "fade-in"));
    expect(hashed.name).toMatch(/^fade-in-(?=[0-9a-f]*[0-9])[a-f][0-9a-f]{7}$/);

    expect(() =>
      createLocalKeyframes("too-long-id", "fade-in", [
        {
          offset: 0,
          styles: css`
            opacity: 0;
          `,
        },
      ])
    ).toThrow(/1-8 characters/);

    expect(() =>
      createLocalKeyframes("test0001", "none", [
        {
          offset: 0,
          styles: css`
            opacity: 0;
          `,
        },
      ])
    ).toThrow(/Invalid local keyframes custom name/);

    expect(() =>
      createLocalKeyframes("test0001", "bad-stop", [
        {
          offset: 0,
          styles: css`
            opacity: not-a-number;
          `,
        },
      ])
    ).toThrow(/Invalid CSS value/);

    expect(() =>
      createLocalKeyframes("test0001", "empty-stop", [
        { offset: 0, styles: [] },
      ])
    ).toThrow(/at least one valid declaration/);

    expect(() =>
      createLocalKeyframes("test0001", "state-stop", [
        {
          offset: 0,
          styles: css`
            &:hover {
              opacity: 0;
            }
          `,
        },
      ])
    ).toThrow(/cannot contain state or breakpoint/);
  });

  test("all template keyframes use globally unique suffixed local names, stateless declarations, non-radix timing variables, and exit-only fill-mode", () => {
    const seenKeyframeNames = new Set<string>();
    const allowedFillModeStates = new Set([
      '[data-state="closed"]',
      '[data-state="unchecked"]',
      '[data-motion="to-start"]',
      '[data-motion="to-end"]',
    ]);

    for (const templateName of Object.keys(radixTemplates) as Array<
      keyof typeof radixTemplates
    >) {
      const { fragment } = renderRadixTemplate(templateName);
      const { cssText: atomicCssText } = renderRadixTemplate(templateName, {
        atomic: true,
      });
      const keyframesBySource = new Map<string, Set<string>>();

      for (const style of fragment.styles) {
        expect(
          styleValue.safeParse(style.value).success,
          `${templateName} ${style.property} must satisfy styleValue schema`
        ).toBe(true);

        if (
          style.property.endsWith("-duration") ||
          style.property.endsWith("-easing")
        ) {
          expect(
            false,
            `${templateName} must use fallback values instead of declaring ${style.property}`
          ).toBe(true);
        }

        if (
          style.property === "animationDuration" ||
          style.property === "animationTimingFunction"
        ) {
          const value = toValue(style.value);
          expect(value, `${templateName} ${style.property}`).toContain("var(");
          expect(value, `${templateName} ${style.property}`).toContain(",");
        }

        if (
          style.property === "animationFillMode" &&
          toValue(style.value) === "forwards"
        ) {
          expect(
            allowedFillModeStates.has(style.state ?? ""),
            `${templateName}: animation-fill-mode: forwards must be scoped to exit states, found on "${style.state ?? "(base)"}"`
          ).toBe(true);
        }

        if (
          style.property === "transitionDuration" ||
          style.property === "transitionTimingFunction"
        ) {
          const value = toValue(style.value);
          if (value.includes("var(")) {
            expect(value, `${templateName} ${style.property}`).toContain(",");
          }
        }

        if (style.property.startsWith("--")) {
          expect(
            style.property.startsWith("--radix-"),
            `${templateName} must not declare custom variable ${style.property}`
          ).toBe(false);
        }

        if (isKeyframesProperty(style.property)) {
          const name = getKeyframesName(style.property);
          expect(isLocalKeyframesName(name), `${templateName}: ${name}`).toBe(
            true
          );
          expect(
            name.startsWith("ws-kf-"),
            `${templateName}: ${name} must not use legacy ws-kf- prefix`
          ).toBe(false);
          expect(
            getLocalKeyframesCustomName(name),
            `${templateName}: ${name} should preserve custom name`
          ).toBeTruthy();
          expect(
            isStatelessKeyframesState(style.state),
            `${templateName}: ${name} must be stateless`
          ).toBe(true);
          expect(style.value.type).toBe("keyframes");
          if (style.value.type === "keyframes") {
            expect(style.value.value.length).toBeGreaterThanOrEqual(2);
            for (const stop of style.value.value) {
              expect(
                Object.keys(stop.styles).length,
                `${templateName}: ${name} stop ${stop.offset} must have declarations`
              ).toBeGreaterThan(0);
            }
          }
          expect(
            seenKeyframeNames.has(name),
            `${templateName}: duplicate local keyframe name ${name}`
          ).toBe(false);
          seenKeyframeNames.add(name);
          expect(
            atomicCssText,
            `${templateName}: atomic CSS must include @keyframes ${name}`
          ).toContain(`@keyframes ${name}`);

          let sourceKeyframes = keyframesBySource.get(style.styleSourceId);
          if (sourceKeyframes === undefined) {
            sourceKeyframes = new Set();
            keyframesBySource.set(style.styleSourceId, sourceKeyframes);
          }
          sourceKeyframes.add(name);
        }
      }

      for (const style of fragment.styles) {
        if (style.property === "animationName") {
          const referencedName = toValue(style.value);
          expect(isLocalKeyframesName(referencedName)).toBe(true);
          expect(
            keyframesBySource.get(style.styleSourceId)?.has(referencedName),
            `${templateName}: animation-name ${referencedName} must match local keyframe on same styleSourceId`
          ).toBe(true);
          expect(
            atomicCssText,
            `${templateName}: atomic CSS must reference animation-name ${referencedName}`
          ).toContain(`animation-name: ${referencedName}`);
        }
      }
    }
  });

  test("Accordion replaces content transition with local keyframes while keeping forceMount and chevron transition", () => {
    const { fragment, cssText } = renderRadixTemplate("Accordion");
    const contentStyles = getStylesForComponent(fragment, "AccordionContent");

    expect(
      contentStyles.some((style) => style.property.startsWith("transition"))
    ).toBe(false);
    const accordionDown = createLocalKeyframesName(
      "accd0001",
      "accordion-down"
    );
    const accordionUp = createLocalKeyframesName("accu0001", "accordion-up");
    expect(cssText).toContain(`@keyframes ${accordionDown}`);
    expect(cssText).toContain(`@keyframes ${accordionUp}`);
    expect(cssText).toMatch(
      new RegExp(
        `\\[data-state="open"\\] \\{[^}]*animation-name: ${accordionDown}`
      )
    );
    expect(cssText).toMatch(
      new RegExp(
        `\\[data-state="closed"\\] \\{[^}]*animation-name: ${accordionUp}`
      )
    );
    expect(cssText).toContain(
      "animation-duration: var(--accordion-content-duration, 200ms)"
    );
    expect(cssText).toContain(
      "height: var(--radix-accordion-content-height, 0)"
    );
    expect(cssText).not.toMatch(
      /\[data-state="open"\] \{[^}]*height: var\(--radix-accordion-content-height\)/
    );

    // SSR renders animation-duration: 0s on force-mounted AccordionContent to prevent initial flash
    const ssrHtml = renderToStaticMarkup(
      <radixComponents.Accordion collapsible={true} value="0">
        <radixComponents.AccordionItem value="0">
          <radixComponents.AccordionContent forceMount={true}>
            Open
          </radixComponents.AccordionContent>
        </radixComponents.AccordionItem>
        <radixComponents.AccordionItem value="1">
          <radixComponents.AccordionContent forceMount={true}>
            Closed
          </radixComponents.AccordionContent>
        </radixComponents.AccordionItem>
      </radixComponents.Accordion>
    );
    expect(ssrHtml.match(/animation-duration:0s/g)).toHaveLength(2);

    // Chevron transition is preserved
    expect(cssText).toContain(
      "rotate: var(--accordion-trigger-icon-transform)"
    );
    expect(cssText).toContain("transition-property: all");

    // forceMount remains enabled on every AccordionContent
    const contentInstances = fragment.instances.filter(
      (instance) =>
        instance.component === getRadixComponentId("AccordionContent")
    );
    expect(contentInstances.length).toBeGreaterThan(0);
    for (const instance of contentInstances) {
      expect(
        fragment.props.find(
          (prop) =>
            prop.instanceId === instance.id && prop.name === "forceMount"
        )
      ).toMatchObject({ type: "boolean", value: true });
    }
  });

  test("Collapsible animates open/closed with local keyframes and keeps forceMount", () => {
    const { fragment, cssText } = renderRadixTemplate("Collapsible");
    const collapsibleDown = createLocalKeyframesName(
      "cold0001",
      "collapsible-down"
    );
    const collapsibleUp = createLocalKeyframesName(
      "colu0001",
      "collapsible-up"
    );
    expect(cssText).toContain(`@keyframes ${collapsibleDown}`);
    expect(cssText).toContain(`@keyframes ${collapsibleUp}`);
    expect(cssText).toContain(
      "height: var(--radix-collapsible-content-height, 0)"
    );
    expect(cssText).not.toMatch(
      /\[data-state="open"\] \{[^}]*height: var\(--radix-collapsible-content-height\)/
    );

    // SSR renders animation-duration: 0s on force-mounted CollapsibleContent to prevent initial flash
    const ssrHtml = renderToStaticMarkup(
      <radixComponents.Collapsible>
        <radixComponents.CollapsibleContent forceMount={true}>
          Closed
        </radixComponents.CollapsibleContent>
      </radixComponents.Collapsible>
    );
    expect(ssrHtml).toContain("animation-duration:0s");
    expect(cssText).toMatch(
      new RegExp(
        `\\[data-state="open"\\] \\{[^}]*animation-name: ${collapsibleDown}`
      )
    );
    expect(cssText).toMatch(
      new RegExp(
        `\\[data-state="closed"\\] \\{[^}]*animation-name: ${collapsibleUp}`
      )
    );
    const contentInstance = fragment.instances.find(
      (instance) =>
        instance.component === getRadixComponentId("CollapsibleContent")
    );
    expect(
      fragment.props.find(
        (prop) =>
          prop.instanceId === contentInstance?.id && prop.name === "forceMount"
      )
    ).toMatchObject({ type: "boolean", value: true });
  });

  test("Dialog and Sheet animate overlay and content entrance/exit", () => {
    const dialog = renderRadixTemplate("Dialog");
    expect(dialog.cssText).toContain(
      `@keyframes ${createLocalKeyframesName("dlgoi001", "dialog-overlay-in")}`
    );
    expect(dialog.cssText).toContain(
      `@keyframes ${createLocalKeyframesName("dlgoo001", "dialog-overlay-out")}`
    );
    expect(dialog.cssText).toContain(
      `@keyframes ${createLocalKeyframesName("dlgci001", "dialog-content-in")}`
    );
    expect(dialog.cssText).toContain(
      `@keyframes ${createLocalKeyframesName("dlgco001", "dialog-content-out")}`
    );

    expect(dialog.cssText).toContain(
      "animation-duration: max(var(--dialog-overlay-duration, 200ms),var(--dialog-content-duration, 200ms))"
    );

    const sheet = renderRadixTemplate("Sheet");
    expect(sheet.cssText).toContain(
      `@keyframes ${createLocalKeyframesName("shtoi001", "sheet-overlay-in")}`
    );
    expect(sheet.cssText).toContain(
      `@keyframes ${createLocalKeyframesName("shtoo001", "sheet-overlay-out")}`
    );
    expect(sheet.cssText).toContain(
      `@keyframes ${createLocalKeyframesName("shtci001", "sheet-content-in")}`
    );
    expect(sheet.cssText).toContain(
      `@keyframes ${createLocalKeyframesName("shtco001", "sheet-content-out")}`
    );
    expect(sheet.cssText).toContain("translateX(-100%)");
    expect(sheet.cssText).toContain("overflow-x: hidden");
    expect(sheet.cssText).toContain(
      "animation-duration: max(var(--sheet-overlay-duration, 200ms),var(--sheet-content-close-duration, 200ms))"
    );
    expect(sheet.cssText).toContain(
      "animation-duration: var(--sheet-content-open-duration, 300ms)"
    );
    expect(sheet.cssText).toContain(
      "animation-duration: var(--sheet-content-close-duration, 200ms)"
    );
  });

  test("Popover, Tooltip, and Select emit state-specific local keyframe animations without dead Select exit keyframes", () => {
    const popover = renderRadixTemplate("Popover");
    expect(popover.cssText).toContain(
      `@keyframes ${createLocalKeyframesName("popi0001", "popover-in")}`
    );
    expect(popover.cssText).toContain(
      `@keyframes ${createLocalKeyframesName("popo0001", "popover-out")}`
    );

    const tooltip = renderRadixTemplate("Tooltip");
    const tooltipIn = createLocalKeyframesName("ttpi0001", "tooltip-in");
    const tooltipOut = createLocalKeyframesName("ttpo0001", "tooltip-out");
    expect(tooltip.cssText).toContain(`@keyframes ${tooltipIn}`);
    expect(tooltip.cssText).toContain(`@keyframes ${tooltipOut}`);
    expect(tooltip.cssText).toMatch(
      new RegExp(
        `\\[data-state="delayed-open"\\] \\{[^}]*animation-name: ${tooltipIn}`
      )
    );
    expect(tooltip.cssText).toMatch(
      new RegExp(
        `\\[data-state="instant-open"\\] \\{[^}]*animation-name: ${tooltipIn}`
      )
    );
    expect(tooltip.cssText).toMatch(
      new RegExp(
        `\\[data-state="closed"\\] \\{[^}]*animation-name: ${tooltipOut}`
      )
    );

    const select = renderRadixTemplate("Select");
    expect(select.cssText).toContain(
      `@keyframes ${createLocalKeyframesName("seli0001", "select-in")}`
    );
    expect(select.cssText).not.toContain("@keyframes select-out-");
    expect(select.cssText).not.toMatch(/\[data-state="closed"\]/);
    expect(select.cssText).toContain(
      `@keyframes ${createLocalKeyframesName("slii0001", "select-indicator-in")}`
    );
  });

  test("NavigationMenu animates directional data-motion states and keeps dimension and chevron transitions", () => {
    const { cssText } = renderRadixTemplate("NavigationMenu");
    expect(cssText).toContain(
      `@keyframes ${createLocalKeyframesName("nmvi0001", "navigation-menu-viewport-in")}`
    );
    expect(cssText).toContain(
      `@keyframes ${createLocalKeyframesName("nmvo0001", "navigation-menu-viewport-out")}`
    );
    expect(cssText).toContain("transition-property: width, height");
    expect(cssText).toContain(
      "rotate: var(--navigation-menu-trigger-icon-transform)"
    );
    expect(cssText).toMatch(
      new RegExp(
        `\\[data-motion="from-start"\\] \\{[^}]*animation-name: ${createLocalKeyframesName("nmfs0001", "navigation-menu-enter-from-start")}`
      )
    );
    expect(cssText).toMatch(
      new RegExp(
        `\\[data-motion="from-end"\\] \\{[^}]*animation-name: ${createLocalKeyframesName("nmfe0001", "navigation-menu-enter-from-end")}`
      )
    );
    expect(cssText).toMatch(
      new RegExp(
        `\\[data-motion="to-start"\\] \\{[^}]*animation-name: ${createLocalKeyframesName("nmts0001", "navigation-menu-exit-to-start")}`
      )
    );
    expect(cssText).toMatch(
      new RegExp(
        `\\[data-motion="to-end"\\] \\{[^}]*animation-name: ${createLocalKeyframesName("nmte0001", "navigation-menu-exit-to-end")}`
      )
    );
  });

  test("Tabs, Checkbox, RadioGroup animate indicators/panels while Switch and Label preserve existing behavior", () => {
    const tabs = renderRadixTemplate("Tabs");
    const tabsContentIn = createLocalKeyframesName(
      "tabi0001",
      "tabs-content-in"
    );
    expect(tabs.cssText).toContain(`@keyframes ${tabsContentIn}`);
    expect(tabs.cssText).toMatch(
      new RegExp(
        `\\[data-state="active"\\] \\{[^}]*animation-name: ${tabsContentIn}`
      )
    );
    // TabsTrigger transition is preserved
    expect(tabs.cssText).toContain("transition-property: all");

    const checkbox = renderRadixTemplate("Checkbox");
    const checkboxIndicatorIn = createLocalKeyframesName(
      "chki0001",
      "checkbox-indicator-in"
    );
    const checkboxIndicatorOut = createLocalKeyframesName(
      "chko0001",
      "checkbox-indicator-out"
    );
    expect(checkbox.cssText).toContain(`@keyframes ${checkboxIndicatorIn}`);
    expect(checkbox.cssText).toContain(`@keyframes ${checkboxIndicatorOut}`);
    expect(checkbox.cssText).toMatch(
      new RegExp(
        `\\[data-state="indeterminate"\\] \\{[^}]*animation-name: ${checkboxIndicatorIn}`
      )
    );
    expect(checkbox.cssText).toMatch(
      /\[data-state="unchecked"\] \{[^}]*color: hsl\(210 40% 98% \/ 1\)/
    );

    const radioGroup = renderRadixTemplate("RadioGroup");
    expect(radioGroup.cssText).toContain(
      `@keyframes ${createLocalKeyframesName("radi0001", "radio-indicator-in")}`
    );
    expect(radioGroup.cssText).toContain(
      `@keyframes ${createLocalKeyframesName("rado0001", "radio-indicator-out")}`
    );

    const switchTemplate = renderRadixTemplate("Switch");
    expect(switchTemplate.cssText).not.toContain("@keyframes");
    expect(switchTemplate.cssText).toContain("transition-property: all");
    expect(switchTemplate.cssText).toContain("transition-property: transform");

    const label = renderRadixTemplate("Label");
    expect(label.cssText).not.toContain("@keyframes");
    expect(label.cssText).not.toContain("animation-");
  });
});
