import {
  getKeyframesId,
  isKeyframesProperty,
  isLocalKeyframesValue,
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
import { renderTemplate, type TemplateComponent } from "@webstudio-is/template";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import * as radixComponents from "./components";
import * as radixMetas from "./metas";
import * as radixTemplates from "./templates";
import { getRadixComponentId } from "./shared/component-id";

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

const INTERNAL_KEYFRAME_ID_PATTERN = /^k[0-9a-z]+$/;

const getComponentStateKeyframeId = (
  fragment: ReturnType<typeof renderTemplate>,
  componentName: RadixComponentName,
  state?: string,
  index = 0
): string => {
  const animationNames = getStylesForComponent(fragment, componentName)
    .filter(
      (style) => style.property === "animationName" && style.state === state
    )
    .map((style) => toValue(style.value));
  const id = animationNames[index];
  expect(
    id,
    `expected local keyframe animation-name for ${componentName}${state ?? ""}[${index}]`
  ).toBeDefined();
  expect(id).toMatch(INTERNAL_KEYFRAME_ID_PATTERN);
  return id!;
};

describe("Radix template motion", () => {
  test("all template keyframes use globally unique internal local IDs, stateless declarations, non-radix timing variables, and exit-only fill-mode", () => {
    const seenKeyframeIds = new Set<string>();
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
          const id = getKeyframesId(style.property);
          expect(
            isLocalKeyframesValue(style.value),
            `${templateName}: ${id} must omit authored name`
          ).toBe(true);
          expect(
            id.startsWith("ws-kf-"),
            `${templateName}: ${id} must not use legacy ws-kf- prefix`
          ).toBe(false);
          expect(
            id,
            `${templateName}: ${id} should use an internal keyframe ID`
          ).toMatch(INTERNAL_KEYFRAME_ID_PATTERN);
          expect(
            isStatelessKeyframesState(style.state),
            `${templateName}: ${id} must be stateless`
          ).toBe(true);
          expect(style.value.type).toBe("keyframes");
          if (style.value.type === "keyframes") {
            expect(style.value.value.length).toBeGreaterThanOrEqual(2);
            for (const stop of style.value.value) {
              expect(
                Object.keys(stop.styles).length,
                `${templateName}: ${id} stop ${stop.offset} must have declarations`
              ).toBeGreaterThan(0);
            }
          }
          expect(
            seenKeyframeIds.has(id),
            `${templateName}: duplicate local keyframe ID ${id}`
          ).toBe(false);
          seenKeyframeIds.add(id);
          expect(
            atomicCssText,
            `${templateName}: atomic CSS must include @keyframes ${id}`
          ).toContain(`@keyframes ${id}`);

          let sourceKeyframes = keyframesBySource.get(style.styleSourceId);
          if (sourceKeyframes === undefined) {
            sourceKeyframes = new Set();
            keyframesBySource.set(style.styleSourceId, sourceKeyframes);
          }
          sourceKeyframes.add(id);
        }
      }

      for (const style of fragment.styles) {
        if (style.property === "animationName") {
          const referencedName = toValue(style.value);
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

  test("Accordion replaces content transition with local keyframes, omits template forceMount, and preserves explicit forceMount and chevron transition", () => {
    const { fragment, cssText } = renderRadixTemplate("Accordion");
    const contentStyles = getStylesForComponent(fragment, "AccordionContent");

    expect(
      contentStyles.some((style) => style.property.startsWith("transition"))
    ).toBe(false);
    const accordionDown = getComponentStateKeyframeId(
      fragment,
      "AccordionContent",
      '[data-state="open"]'
    );
    const accordionUp = getComponentStateKeyframeId(
      fragment,
      "AccordionContent",
      '[data-state="closed"]'
    );
    expect(accordionDown).not.toBe(accordionUp);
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
    expect(cssText).toContain("height: var(--radix-accordion-content-height)");
    expect(cssText).not.toMatch(/\[data-state="closed"\] \{[^}]*height: 0/);
    expect(cssText).not.toMatch(
      /\[data-state="open"\] \{[^}]*height: var\(--radix-accordion-content-height\)/
    );

    // Default AccordionContent unmounts closed children; explicit forceMount keeps closed content mounted without JS animation-duration injection
    const defaultSsrHtml = renderToStaticMarkup(
      <radixComponents.Accordion collapsible={true} value="0">
        <radixComponents.AccordionItem value="0">
          <radixComponents.AccordionContent>
            Open
          </radixComponents.AccordionContent>
        </radixComponents.AccordionItem>
        <radixComponents.AccordionItem value="1">
          <radixComponents.AccordionContent>
            Closed
          </radixComponents.AccordionContent>
        </radixComponents.AccordionItem>
      </radixComponents.Accordion>
    );
    expect(defaultSsrHtml).toContain("Open");
    expect(defaultSsrHtml).not.toContain("Closed");
    expect(defaultSsrHtml).not.toContain("animation-duration:0s");

    const forceMountSsrHtml = renderToStaticMarkup(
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
    expect(forceMountSsrHtml).toContain("Open");
    expect(forceMountSsrHtml).toContain("Closed");
    expect(forceMountSsrHtml).not.toContain("animation-duration:0s");

    // Chevron transition is preserved
    expect(cssText).toContain(
      "rotate: var(--accordion-trigger-icon-transform)"
    );
    expect(cssText).toContain("transition-property: all");

    // forceMount is omitted on default template AccordionContent instances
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
      ).toBeUndefined();
    }
  });

  test("Collapsible animates open/closed with local keyframes, omits template forceMount, and preserves explicit forceMount", () => {
    const { fragment, cssText } = renderRadixTemplate("Collapsible");
    const collapsibleDown = getComponentStateKeyframeId(
      fragment,
      "CollapsibleContent",
      '[data-state="open"]'
    );
    const collapsibleUp = getComponentStateKeyframeId(
      fragment,
      "CollapsibleContent",
      '[data-state="closed"]'
    );
    expect(collapsibleDown).not.toBe(collapsibleUp);
    expect(cssText).toContain(`@keyframes ${collapsibleDown}`);
    expect(cssText).toContain(`@keyframes ${collapsibleUp}`);
    expect(cssText).toContain(
      "height: var(--radix-collapsible-content-height)"
    );
    expect(cssText).not.toMatch(/\[data-state="closed"\] \{[^}]*height: 0/);
    expect(cssText).not.toMatch(
      /\[data-state="open"\] \{[^}]*height: var\(--radix-collapsible-content-height\)/
    );

    const defaultSsrHtml = renderToStaticMarkup(
      <radixComponents.Collapsible>
        <radixComponents.CollapsibleContent>
          Closed
        </radixComponents.CollapsibleContent>
      </radixComponents.Collapsible>
    );
    expect(defaultSsrHtml).not.toContain("Closed");
    expect(defaultSsrHtml).not.toContain("animation-duration:0s");

    const forceMountSsrHtml = renderToStaticMarkup(
      <radixComponents.Collapsible>
        <radixComponents.CollapsibleContent forceMount={true}>
          Closed
        </radixComponents.CollapsibleContent>
      </radixComponents.Collapsible>
    );
    expect(forceMountSsrHtml).toContain("Closed");
    expect(forceMountSsrHtml).not.toContain("animation-duration:0s");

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
    ).toBeUndefined();
  });

  test("Dialog and Sheet animate overlay and content entrance/exit", () => {
    const dialog = renderRadixTemplate("Dialog");
    expect(dialog.cssText).toContain(
      `@keyframes ${getComponentStateKeyframeId(dialog.fragment, "DialogOverlay", '[data-state="open"]')}`
    );
    expect(dialog.cssText).toContain(
      `@keyframes ${getComponentStateKeyframeId(dialog.fragment, "DialogOverlay", '[data-state="closed"]')}`
    );
    expect(dialog.cssText).toContain(
      `@keyframes ${getComponentStateKeyframeId(dialog.fragment, "DialogContent", '[data-state="open"]')}`
    );
    expect(dialog.cssText).toContain(
      `@keyframes ${getComponentStateKeyframeId(dialog.fragment, "DialogContent", '[data-state="closed"]')}`
    );

    expect(dialog.cssText).toContain(
      "animation-duration: max(var(--dialog-overlay-duration, 200ms),var(--dialog-content-duration, 200ms))"
    );

    const sheet = renderRadixTemplate("Sheet");
    expect(sheet.cssText).toContain(
      `@keyframes ${getComponentStateKeyframeId(sheet.fragment, "DialogOverlay", '[data-state="open"]')}`
    );
    expect(sheet.cssText).toContain(
      `@keyframes ${getComponentStateKeyframeId(sheet.fragment, "DialogOverlay", '[data-state="closed"]')}`
    );
    expect(sheet.cssText).toContain(
      `@keyframes ${getComponentStateKeyframeId(sheet.fragment, "DialogContent", '[data-state="open"]')}`
    );
    expect(sheet.cssText).toContain(
      `@keyframes ${getComponentStateKeyframeId(sheet.fragment, "DialogContent", '[data-state="closed"]')}`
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
      `@keyframes ${getComponentStateKeyframeId(popover.fragment, "PopoverContent", '[data-state="open"]')}`
    );
    expect(popover.cssText).toContain(
      `@keyframes ${getComponentStateKeyframeId(popover.fragment, "PopoverContent", '[data-state="closed"]')}`
    );

    const tooltip = renderRadixTemplate("Tooltip");
    const tooltipIn = getComponentStateKeyframeId(
      tooltip.fragment,
      "TooltipContent",
      '[data-state="delayed-open"]'
    );
    const tooltipOut = getComponentStateKeyframeId(
      tooltip.fragment,
      "TooltipContent",
      '[data-state="closed"]'
    );
    expect(tooltipIn).not.toBe(tooltipOut);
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
    const selectContentKeyframes = getStylesForComponent(
      select.fragment,
      "SelectContent"
    ).filter((style) => isKeyframesProperty(style.property));
    expect(selectContentKeyframes).toHaveLength(1);
    expect(select.cssText).toContain(
      `@keyframes ${getComponentStateKeyframeId(select.fragment, "SelectContent", '[data-state="open"]')}`
    );
    expect(select.cssText).not.toMatch(/\[data-state="closed"\]/);
    expect(select.cssText).toContain(
      `@keyframes ${getComponentStateKeyframeId(select.fragment, "SelectItemIndicator")}`
    );
  });

  test("NavigationMenu animates directional data-motion states and keeps dimension and chevron transitions", () => {
    const { fragment, cssText } = renderRadixTemplate("NavigationMenu");
    expect(cssText).toContain(
      `@keyframes ${getComponentStateKeyframeId(fragment, "NavigationMenuViewport", '[data-state="open"]')}`
    );
    expect(cssText).toContain(
      `@keyframes ${getComponentStateKeyframeId(fragment, "NavigationMenuViewport", '[data-state="closed"]')}`
    );
    expect(cssText).toContain("transition-property: width, height");
    expect(cssText).toContain(
      "rotate: var(--navigation-menu-trigger-icon-transform)"
    );
    expect(cssText).toMatch(
      new RegExp(
        `\\[data-motion="from-start"\\] \\{[^}]*animation-name: ${getComponentStateKeyframeId(fragment, "NavigationMenuContent", '[data-motion="from-start"]')}`
      )
    );
    expect(cssText).toMatch(
      new RegExp(
        `\\[data-motion="from-end"\\] \\{[^}]*animation-name: ${getComponentStateKeyframeId(fragment, "NavigationMenuContent", '[data-motion="from-end"]')}`
      )
    );
    expect(cssText).toMatch(
      new RegExp(
        `\\[data-motion="to-start"\\] \\{[^}]*animation-name: ${getComponentStateKeyframeId(fragment, "NavigationMenuContent", '[data-motion="to-start"]')}`
      )
    );
    expect(cssText).toMatch(
      new RegExp(
        `\\[data-motion="to-end"\\] \\{[^}]*animation-name: ${getComponentStateKeyframeId(fragment, "NavigationMenuContent", '[data-motion="to-end"]')}`
      )
    );
  });

  test("Tabs, Checkbox, RadioGroup animate indicators/panels while Switch and Label preserve existing behavior", () => {
    const tabs = renderRadixTemplate("Tabs");
    const tabsContentIn = getComponentStateKeyframeId(
      tabs.fragment,
      "TabsContent",
      '[data-state="active"]'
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
    const checkboxIndicatorIn = getComponentStateKeyframeId(
      checkbox.fragment,
      "CheckboxIndicator",
      '[data-state="checked"]'
    );
    const checkboxIndicatorOut = getComponentStateKeyframeId(
      checkbox.fragment,
      "CheckboxIndicator",
      '[data-state="unchecked"]'
    );
    expect(checkboxIndicatorIn).not.toBe(checkboxIndicatorOut);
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
      `@keyframes ${getComponentStateKeyframeId(radioGroup.fragment, "RadioGroupIndicator", '[data-state="checked"]')}`
    );
    expect(radioGroup.cssText).toContain(
      `@keyframes ${getComponentStateKeyframeId(radioGroup.fragment, "RadioGroupIndicator", '[data-state="unchecked"]')}`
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
