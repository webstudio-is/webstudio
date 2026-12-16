import {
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
    const valid = createLocalKeyframes("test0001", "fade-in", [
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
    expect(valid.name).toBe("ws-kf-fade-in-test0001");
    expect(valid.declaration.property).toBe(
      "@keyframes ws-kf-fade-in-test0001"
    );
    expect(styleValue.safeParse(valid.declaration.value).success).toBe(true);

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

  test("all template keyframes use globally unique local ws-kf-* names, stateless declarations, non-radix timing variables, and exit-only fill-mode", () => {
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
    expect(cssText).toContain("@keyframes ws-kf-accordion-down-accd0001");
    expect(cssText).toContain("@keyframes ws-kf-accordion-up-accu0001");
    expect(cssText).toMatch(
      /\[data-state="open"\] \{[^}]*animation-name: ws-kf-accordion-down-accd0001/
    );
    expect(cssText).toMatch(
      /\[data-state="closed"\] \{[^}]*animation-name: ws-kf-accordion-up-accu0001/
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
    expect(cssText).toContain("@keyframes ws-kf-collapsible-down-cold0001");
    expect(cssText).toContain("@keyframes ws-kf-collapsible-up-colu0001");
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
      /\[data-state="open"\] \{[^}]*animation-name: ws-kf-collapsible-down-cold0001/
    );
    expect(cssText).toMatch(
      /\[data-state="closed"\] \{[^}]*animation-name: ws-kf-collapsible-up-colu0001/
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
      "@keyframes ws-kf-dialog-overlay-in-dlgoi001"
    );
    expect(dialog.cssText).toContain(
      "@keyframes ws-kf-dialog-overlay-out-dlgoo001"
    );
    expect(dialog.cssText).toContain(
      "@keyframes ws-kf-dialog-content-in-dlgci001"
    );
    expect(dialog.cssText).toContain(
      "@keyframes ws-kf-dialog-content-out-dlgco001"
    );

    expect(dialog.cssText).toContain(
      "animation-duration: max(var(--dialog-overlay-duration, 200ms),var(--dialog-content-duration, 200ms))"
    );

    const sheet = renderRadixTemplate("Sheet");
    expect(sheet.cssText).toContain(
      "@keyframes ws-kf-sheet-overlay-in-shtoi001"
    );
    expect(sheet.cssText).toContain(
      "@keyframes ws-kf-sheet-overlay-out-shtoo001"
    );
    expect(sheet.cssText).toContain(
      "@keyframes ws-kf-sheet-content-in-shtci001"
    );
    expect(sheet.cssText).toContain(
      "@keyframes ws-kf-sheet-content-out-shtco001"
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
    expect(popover.cssText).toContain("@keyframes ws-kf-popover-in-popi0001");
    expect(popover.cssText).toContain("@keyframes ws-kf-popover-out-popo0001");

    const tooltip = renderRadixTemplate("Tooltip");
    expect(tooltip.cssText).toContain("@keyframes ws-kf-tooltip-in-ttpi0001");
    expect(tooltip.cssText).toContain("@keyframes ws-kf-tooltip-out-ttpo0001");
    expect(tooltip.cssText).toMatch(
      /\[data-state="delayed-open"\] \{[^}]*animation-name: ws-kf-tooltip-in-ttpi0001/
    );
    expect(tooltip.cssText).toMatch(
      /\[data-state="instant-open"\] \{[^}]*animation-name: ws-kf-tooltip-in-ttpi0001/
    );
    expect(tooltip.cssText).toMatch(
      /\[data-state="closed"\] \{[^}]*animation-name: ws-kf-tooltip-out-ttpo0001/
    );

    const select = renderRadixTemplate("Select");
    expect(select.cssText).toContain("@keyframes ws-kf-select-in-seli0001");
    expect(select.cssText).not.toContain("@keyframes ws-kf-select-out-");
    expect(select.cssText).not.toMatch(/\[data-state="closed"\]/);
    expect(select.cssText).toContain(
      "@keyframes ws-kf-select-indicator-in-slii0001"
    );
  });

  test("NavigationMenu animates directional data-motion states and keeps dimension and chevron transitions", () => {
    const { cssText } = renderRadixTemplate("NavigationMenu");
    expect(cssText).toContain(
      "@keyframes ws-kf-navigation-menu-viewport-in-nmvi0001"
    );
    expect(cssText).toContain(
      "@keyframes ws-kf-navigation-menu-viewport-out-nmvo0001"
    );
    expect(cssText).toContain("transition-property: width, height");
    expect(cssText).toContain(
      "rotate: var(--navigation-menu-trigger-icon-transform)"
    );
    expect(cssText).toMatch(
      /\[data-motion="from-start"\] \{[^}]*animation-name: ws-kf-navigation-menu-enter-from-start-nmfs0001/
    );
    expect(cssText).toMatch(
      /\[data-motion="from-end"\] \{[^}]*animation-name: ws-kf-navigation-menu-enter-from-end-nmfe0001/
    );
    expect(cssText).toMatch(
      /\[data-motion="to-start"\] \{[^}]*animation-name: ws-kf-navigation-menu-exit-to-start-nmts0001/
    );
    expect(cssText).toMatch(
      /\[data-motion="to-end"\] \{[^}]*animation-name: ws-kf-navigation-menu-exit-to-end-nmte0001/
    );
  });

  test("Tabs, Checkbox, RadioGroup animate indicators/panels while Switch and Label preserve existing behavior", () => {
    const tabs = renderRadixTemplate("Tabs");
    expect(tabs.cssText).toContain("@keyframes ws-kf-tabs-content-in-tabi0001");
    expect(tabs.cssText).toMatch(
      /\[data-state="active"\] \{[^}]*animation-name: ws-kf-tabs-content-in-tabi0001/
    );
    // TabsTrigger transition is preserved
    expect(tabs.cssText).toContain("transition-property: all");

    const checkbox = renderRadixTemplate("Checkbox");
    expect(checkbox.cssText).toContain(
      "@keyframes ws-kf-checkbox-indicator-in-chki0001"
    );
    expect(checkbox.cssText).toContain(
      "@keyframes ws-kf-checkbox-indicator-out-chko0001"
    );
    expect(checkbox.cssText).toMatch(
      /\[data-state="indeterminate"\] \{[^}]*animation-name: ws-kf-checkbox-indicator-in-chki0001/
    );
    expect(checkbox.cssText).toMatch(
      /\[data-state="unchecked"\] \{[^}]*color: hsl\(210 40% 98% \/ 1\)/
    );

    const radioGroup = renderRadixTemplate("RadioGroup");
    expect(radioGroup.cssText).toContain(
      "@keyframes ws-kf-radio-indicator-in-radi0001"
    );
    expect(radioGroup.cssText).toContain(
      "@keyframes ws-kf-radio-indicator-out-rado0001"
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
