import { collectAnimationNamesInStyleValue } from "@webstudio-is/css-data";
import {
  getKeyframesName,
  isKeyframesProperty,
  isStatelessKeyframesState,
  isValidKeyframesName,
  styleValue,
  toValue,
} from "@webstudio-is/css-engine";
import {
  generateCss,
  getStyleDeclKey,
  ROOT_INSTANCE_ID,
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
import {
  collapseUpKeyframes,
  expandDownKeyframes,
  fadeInKeyframes,
  fadeOutKeyframes,
  slideInLeftKeyframes,
  slideInRightKeyframes,
  slideOutLeftKeyframes,
  slideOutRightKeyframes,
  zoomInKeyframes,
  zoomOutKeyframes,
} from "./shared/animation-keyframes";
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

const getComponentStateKeyframeName = (
  fragment: ReturnType<typeof renderTemplate>,
  componentName: RadixComponentName,
  state?: string,
  index = 0
): string => {
  const animationNames = getStylesForComponent(fragment, componentName)
    .filter(
      (style) => style.property === "animationName" && style.state === state
    )
    .flatMap((style) =>
      Array.from(
        collectAnimationNamesInStyleValue("animation-name", style.value)
      )
    );
  const name = animationNames[index];
  expect(
    name,
    `expected keyframe animation-name for ${componentName}${state ?? ""}[${index}]`
  ).toBeDefined();
  expect(isValidKeyframesName(name!)).toBe(true);
  return name!;
};

describe("Radix template motion", () => {
  test("shares common dash-separated keyframes across component templates", () => {
    const dialog = renderRadixTemplate("Dialog");
    const sheet = renderRadixTemplate("Sheet");
    const popover = renderRadixTemplate("Popover");
    const dialogKeyframeNames = dialog.fragment.styles
      .filter((style) => isKeyframesProperty(style.property))
      .map((style) => style.property);
    const sheetKeyframeNames = sheet.fragment.styles
      .filter((style) => isKeyframesProperty(style.property))
      .map((style) => style.property);
    const popoverKeyframeNames = popover.fragment.styles
      .filter((style) => isKeyframesProperty(style.property))
      .map((style) => style.property);

    expect(dialogKeyframeNames).toContain("@keyframes fade-in");
    expect(dialogKeyframeNames).toContain("@keyframes fade-out");
    expect(sheetKeyframeNames).toContain("@keyframes fade-in");
    expect(sheetKeyframeNames).toContain("@keyframes fade-out");
    expect(popoverKeyframeNames).toContain("@keyframes fade-in");
    expect(popoverKeyframeNames).toContain("@keyframes fade-out");
    expect(dialog.cssText).toContain("animation-name: fade-in");
    expect(dialog.cssText).toContain("animation-name: fade-out");
    expect(sheet.cssText).toContain("@keyframes slide-in-left");
    expect(sheet.cssText).toContain("@keyframes slide-out-left");
  });

  test("template keyframes use reusable Global Root definitions, shared timing variables, and exit-only fill-mode", () => {
    const keyframesByName = new Map<string, unknown>();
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
      const rootLocalStyleSourceIds = new Set(
        (
          fragment.styleSourceSelections.find(
            (selection) => selection.instanceId === ROOT_INSTANCE_ID
          )?.values ?? []
        ).filter(
          (id) =>
            fragment.styleSources.find((source) => source.id === id)?.type ===
            "local"
        )
      );
      const rootKeyframeNames = new Set<string>();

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
          expect(
            rootLocalStyleSourceIds.has(style.styleSourceId),
            `${templateName}: ${name} must live on Global Root local style source`
          ).toBe(true);
          expect(
            isValidKeyframesName(name),
            `${templateName}: ${name} must be a valid CSS keyframes name`
          ).toBe(true);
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
          const previousValue = keyframesByName.get(name);
          if (previousValue !== undefined) {
            expect(
              style.value,
              `${templateName}: shared @keyframes ${name} must have identical definitions`
            ).toEqual(previousValue);
          } else {
            keyframesByName.set(name, style.value);
          }
          expect(
            atomicCssText,
            `${templateName}: atomic CSS must include @keyframes ${name}`
          ).toContain(`@keyframes ${name}`);
          rootKeyframeNames.add(name);
        }
      }

      for (const style of fragment.styles) {
        if (style.property === "animationName") {
          const serializedValue = toValue(style.value);
          const referencedNames = Array.from(
            collectAnimationNamesInStyleValue("animation-name", style.value)
          );
          expect(
            referencedNames.length,
            `${templateName}: animation-name ${serializedValue} must reference at least one keyframe`
          ).toBeGreaterThan(0);
          for (const referencedName of referencedNames) {
            expect(
              rootKeyframeNames.has(referencedName),
              `${templateName}: animation-name ${referencedName} must match a Global Root keyframe`
            ).toBe(true);
          }
          expect(
            atomicCssText,
            `${templateName}: atomic CSS must reference animation-name ${serializedValue}`
          ).toContain(`animation-name: ${serializedValue}`);
        }
      }
    }
  });

  test("Accordion replaces content transition with global root keyframes, keeps template content mounted, and preserves the chevron transition", () => {
    const { fragment, cssText } = renderRadixTemplate("Accordion");
    const contentStyles = getStylesForComponent(fragment, "AccordionContent");

    expect(
      contentStyles.some((style) => style.property.startsWith("transition"))
    ).toBe(false);
    const accordionDown = getComponentStateKeyframeName(
      fragment,
      "AccordionContent",
      '[data-state="open"]'
    );
    const accordionUp = getComponentStateKeyframeName(
      fragment,
      "AccordionContent",
      '[data-state="closed"]'
    );
    expect(accordionDown).not.toBe(accordionUp);
    expect(cssText).toContain(`@keyframes ${accordionDown}`);
    expect(cssText).toContain(`@keyframes ${accordionUp}`);
    expect(cssText).toMatch(
      new RegExp(
        `\\[data-state="open"\\] \\{[^}]*visibility: visible[^}]*animation-name: ${accordionDown}`
      )
    );
    expect(cssText).toMatch(
      new RegExp(
        `\\[data-state="closed"\\] \\{[^}]*visibility: hidden[^}]*animation-name: ${accordionUp}`
      )
    );
    expect(cssText).toContain(
      "animation-duration: var(--radix-accordion-duration, 200ms)"
    );
    expect(cssText).toContain("grid-template-rows: 0fr");
    expect(cssText).toContain("grid-template-rows: 1fr");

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
    expect(defaultSsrHtml).not.toContain("animation-delay:-99999s");
    expect(defaultSsrHtml).not.toContain("inert=");
    expect(defaultSsrHtml).toMatch(
      /<div[^>]*data-state="open"[^>]*>Open<\/div>/
    );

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
    // Open panel is interactive in SSR HTML; closed force-mounted panel is inert.
    // Both suppress initial pre-hydration mount animation without setting animation-duration:0s.
    expect(forceMountSsrHtml).toMatch(
      /<div[^>]*data-state="open"[^>]*>Open<\/div>/
    );
    expect(forceMountSsrHtml).not.toMatch(
      /<div[^>]*data-state="open"[^>]*inert=""[^>]*>Open<\/div>/
    );
    expect(forceMountSsrHtml).toMatch(
      /<div(?=[^>]*data-state="open")(?=[^>]*animation-delay:-99999s)[^>]*>Open<\/div>/
    );
    expect(forceMountSsrHtml).toMatch(
      /<div(?=[^>]*data-state="closed")(?=[^>]*inert="")(?=[^>]*animation-delay:-99999s)[^>]*>Closed<\/div>/
    );

    const customAccordionStyleSsrHtml = renderToStaticMarkup(
      <radixComponents.Accordion collapsible={true} value="">
        <radixComponents.AccordionItem value="0">
          <radixComponents.AccordionContent
            forceMount={true}
            style={{ color: "rgb(1, 2, 3)" }}
          >
            CustomColor
          </radixComponents.AccordionContent>
        </radixComponents.AccordionItem>
        <radixComponents.AccordionItem value="1">
          <radixComponents.AccordionContent
            forceMount={true}
            style={{ animationDelay: "120ms" }}
          >
            CustomDelay
          </radixComponents.AccordionContent>
        </radixComponents.AccordionItem>
        <radixComponents.AccordionItem value="2">
          <radixComponents.AccordionContent
            forceMount={true}
            style={{ animation: "custom-exit 150ms linear" }}
          >
            CustomShorthand
          </radixComponents.AccordionContent>
        </radixComponents.AccordionItem>
      </radixComponents.Accordion>
    );
    expect(customAccordionStyleSsrHtml).toMatch(
      /<div(?=[^>]*color:rgb\(1, 2, 3\))(?=[^>]*animation-delay:-99999s)[^>]*>CustomColor<\/div>/
    );
    expect(customAccordionStyleSsrHtml).toMatch(
      /<div[^>]*animation-delay:120ms[^>]*>CustomDelay<\/div>/
    );
    expect(customAccordionStyleSsrHtml).toMatch(
      /<div[^>]*animation:custom-exit 150ms linear[^>]*>CustomShorthand<\/div>/
    );
    expect(customAccordionStyleSsrHtml).not.toMatch(
      /<div[^>]*animation-delay:-99999s[^>]*>Custom(?:Delay|Shorthand)<\/div>/
    );

    // Chevron transition is preserved
    expect(cssText).toContain(
      "rotate: var(--accordion-trigger-icon-transform)"
    );
    expect(cssText).toContain("transition-property: all");

    // Template AccordionContent keeps closed content mounted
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
      ).toMatchObject({ value: true });
    }
  });

  test("Collapsible animates open/closed with global root keyframes and keeps template content mounted", () => {
    const { fragment, cssText } = renderRadixTemplate("Collapsible");
    const collapsibleDown = getComponentStateKeyframeName(
      fragment,
      "CollapsibleContent",
      '[data-state="open"]'
    );
    const collapsibleUp = getComponentStateKeyframeName(
      fragment,
      "CollapsibleContent",
      '[data-state="closed"]'
    );
    expect(collapsibleDown).not.toBe(collapsibleUp);
    expect(cssText).toContain(`@keyframes ${collapsibleDown}`);
    expect(cssText).toContain(`@keyframes ${collapsibleUp}`);
    expect(cssText).toContain("grid-template-rows: 0fr");
    expect(cssText).toContain("grid-template-rows: 1fr");

    const defaultSsrHtml = renderToStaticMarkup(
      <radixComponents.Collapsible>
        <radixComponents.CollapsibleContent>
          Closed
        </radixComponents.CollapsibleContent>
      </radixComponents.Collapsible>
    );
    expect(defaultSsrHtml).not.toContain("Closed");
    expect(defaultSsrHtml).not.toContain("animation-duration:0s");
    expect(defaultSsrHtml).not.toContain("animation-delay:-99999s");
    expect(defaultSsrHtml).not.toContain("inert=");

    const forceMountSsrHtml = renderToStaticMarkup(
      <radixComponents.Collapsible>
        <radixComponents.CollapsibleContent forceMount={true}>
          Closed
        </radixComponents.CollapsibleContent>
      </radixComponents.Collapsible>
    );
    expect(forceMountSsrHtml).toContain("Closed");
    expect(forceMountSsrHtml).not.toContain("animation-duration:0s");
    expect(forceMountSsrHtml).toMatch(
      /<div(?=[^>]*data-state="closed")(?=[^>]*inert="")(?=[^>]*animation-delay:-99999s)[^>]*>Closed<\/div>/
    );

    const defaultOpenSsrHtml = renderToStaticMarkup(
      <radixComponents.Collapsible open={true}>
        <radixComponents.CollapsibleContent>
          Open
        </radixComponents.CollapsibleContent>
      </radixComponents.Collapsible>
    );
    expect(defaultOpenSsrHtml).toContain("Open");
    expect(defaultOpenSsrHtml).not.toContain("animation-delay:-99999s");
    expect(defaultOpenSsrHtml).not.toContain("inert=");

    const openForceMountSsrHtml = renderToStaticMarkup(
      <radixComponents.Collapsible open={true}>
        <radixComponents.CollapsibleContent forceMount={true}>
          Open
        </radixComponents.CollapsibleContent>
      </radixComponents.Collapsible>
    );
    expect(openForceMountSsrHtml).toContain("Open");
    expect(openForceMountSsrHtml).toMatch(
      /<div(?=[^>]*data-state="open")(?=[^>]*animation-delay:-99999s)[^>]*>Open<\/div>/
    );
    expect(openForceMountSsrHtml).not.toContain("inert=");

    const customCollapsibleStyleSsrHtml = renderToStaticMarkup(
      <radixComponents.Collapsible>
        <radixComponents.CollapsibleContent
          forceMount={true}
          style={{ color: "rgb(4, 5, 6)" }}
        >
          CustomColor
        </radixComponents.CollapsibleContent>
        <radixComponents.CollapsibleContent
          forceMount={true}
          style={{ animationDelay: "90ms" }}
        >
          CustomDelay
        </radixComponents.CollapsibleContent>
        <radixComponents.CollapsibleContent
          forceMount={true}
          style={{ animation: "custom-collapse 150ms ease" }}
        >
          CustomShorthand
        </radixComponents.CollapsibleContent>
      </radixComponents.Collapsible>
    );
    expect(customCollapsibleStyleSsrHtml).toMatch(
      /<div(?=[^>]*color:rgb\(4, 5, 6\))(?=[^>]*animation-delay:-99999s)[^>]*>CustomColor<\/div>/
    );
    expect(customCollapsibleStyleSsrHtml).toMatch(
      /<div[^>]*animation-delay:90ms[^>]*>CustomDelay<\/div>/
    );
    expect(customCollapsibleStyleSsrHtml).toMatch(
      /<div[^>]*animation:custom-collapse 150ms ease[^>]*>CustomShorthand<\/div>/
    );
    expect(customCollapsibleStyleSsrHtml).not.toMatch(
      /<div[^>]*animation-delay:-99999s[^>]*>Custom(?:Delay|Shorthand)<\/div>/
    );

    expect(cssText).toMatch(
      new RegExp(
        `\\[data-state="open"\\] \\{[^}]*visibility: visible[^}]*animation-name: ${collapsibleDown}`
      )
    );
    expect(cssText).toMatch(
      new RegExp(
        `\\[data-state="closed"\\] \\{[^}]*visibility: hidden[^}]*animation-name: ${collapsibleUp}`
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
    ).toMatchObject({ value: true });
  });

  test("Dialog and Sheet animate overlay and content entrance/exit", () => {
    const dialog = renderRadixTemplate("Dialog");
    const dialogOverlayStyles = getStylesForComponent(
      dialog.fragment,
      "DialogOverlay"
    );
    expect(
      toValue(
        dialogOverlayStyles.find(
          (style) =>
            style.property === "backgroundColor" && style.state === undefined
        )!.value
      )
    ).toBe("rgb(0 0 0 / 0.15)");
    expect(
      dialogOverlayStyles.some(
        (style) =>
          style.property === "backdropFilter" && style.state === undefined
      )
    ).toBe(true);
    expect(
      toValue(
        dialogOverlayStyles.find(
          (style) =>
            style.property === "animationName" &&
            style.state === '[data-state="open"]'
        )!.value
      )
    ).toBe("fade-in");
    expect(
      toValue(
        dialogOverlayStyles.find(
          (style) =>
            style.property === "animationName" &&
            style.state === '[data-state="closed"]'
        )!.value
      )
    ).toBe("fade-out");
    expect(
      toValue(
        dialogOverlayStyles.find(
          (style) =>
            style.property === "animationFillMode" &&
            style.state === '[data-state="closed"]'
        )!.value
      )
    ).toBe("forwards");
    expect(dialog.cssText).toContain(
      `@keyframes ${getComponentStateKeyframeName(dialog.fragment, "DialogOverlay", '[data-state="open"]')}`
    );
    expect(dialog.cssText).toContain(
      `@keyframes ${getComponentStateKeyframeName(dialog.fragment, "DialogOverlay", '[data-state="closed"]')}`
    );
    expect(dialog.cssText).toContain(
      `@keyframes ${getComponentStateKeyframeName(dialog.fragment, "DialogContent", '[data-state="open"]')}`
    );
    expect(dialog.cssText).toContain(
      `@keyframes ${getComponentStateKeyframeName(dialog.fragment, "DialogContent", '[data-state="closed"]')}`
    );
    expect(dialog.cssText).toContain("background-color: rgb(0 0 0 / 0.15)");

    expect(dialog.cssText).toContain(
      "animation-duration: var(--radix-dialog-duration, 200ms)"
    );

    const sheet = renderRadixTemplate("Sheet");
    const sheetOverlayStyles = getStylesForComponent(
      sheet.fragment,
      "DialogOverlay"
    );
    const sheetContentStyles = getStylesForComponent(
      sheet.fragment,
      "DialogContent"
    );
    expect(
      toValue(
        sheetOverlayStyles.find(
          (style) =>
            style.property === "backgroundColor" && style.state === undefined
        )!.value
      )
    ).toBe("rgb(0 0 0 / 0.15)");
    expect(
      sheetOverlayStyles.some(
        (style) =>
          style.property === "backdropFilter" && style.state === undefined
      )
    ).toBe(true);
    expect(
      toValue(
        sheetOverlayStyles.find(
          (style) =>
            style.property === "animationName" &&
            style.state === '[data-state="open"]'
        )!.value
      )
    ).toBe("fade-in");
    expect(
      toValue(
        sheetOverlayStyles.find(
          (style) =>
            style.property === "animationName" &&
            style.state === '[data-state="closed"]'
        )!.value
      )
    ).toBe("fade-out");
    expect(
      toValue(
        sheetOverlayStyles.find(
          (style) =>
            style.property === "animationFillMode" &&
            style.state === '[data-state="closed"]'
        )!.value
      )
    ).toBe("forwards");
    expect(
      Array.from(
        collectAnimationNamesInStyleValue(
          "animation-name",
          sheetContentStyles.find(
            (style) =>
              style.property === "animationName" &&
              style.state === '[data-state="open"]'
          )!.value
        )
      )
    ).toEqual(["fade-in", "slide-in-left"]);
    expect(
      Array.from(
        collectAnimationNamesInStyleValue(
          "animation-name",
          sheetContentStyles.find(
            (style) =>
              style.property === "animationName" &&
              style.state === '[data-state="closed"]'
          )!.value
        )
      )
    ).toEqual(["fade-out", "slide-out-left"]);
    expect(
      toValue(
        sheetContentStyles.find(
          (style) =>
            style.property === "animationFillMode" &&
            style.state === '[data-state="closed"]'
        )!.value
      )
    ).toBe("forwards");
    expect(sheet.cssText).toContain("@keyframes fade-in");
    expect(sheet.cssText).toContain("@keyframes fade-out");
    expect(sheet.cssText).toContain("@keyframes slide-in-left");
    expect(sheet.cssText).toContain("@keyframes slide-out-left");
    expect(sheet.cssText).toContain("background-color: rgb(0 0 0 / 0.15)");
    expect(sheet.cssText).toContain("animation-name: fade-in,slide-in-left");
    expect(sheet.cssText).toContain("animation-name: fade-out,slide-out-left");
    expect(sheet.cssText).toContain("translateX(-100%)");
    expect(sheet.cssText).toContain("overflow-x: hidden");
    expect(sheet.cssText).toContain(
      "animation-duration: var(--radix-sheet-duration, 200ms)"
    );
  });

  test("Popover, Tooltip, and Select emit state-specific global root keyframe animations without dead Select exit keyframes", () => {
    const popover = renderRadixTemplate("Popover");
    expect(popover.cssText).toContain(
      `@keyframes ${getComponentStateKeyframeName(popover.fragment, "PopoverContent", '[data-state="open"]')}`
    );
    expect(popover.cssText).toContain(
      `@keyframes ${getComponentStateKeyframeName(popover.fragment, "PopoverContent", '[data-state="closed"]')}`
    );

    const tooltip = renderRadixTemplate("Tooltip");
    const tooltipIn = getComponentStateKeyframeName(
      tooltip.fragment,
      "TooltipContent",
      '[data-state="delayed-open"]'
    );
    const tooltipOut = getComponentStateKeyframeName(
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
    const selectRootKeyframes = select.fragment.styles.filter((style) =>
      isKeyframesProperty(style.property)
    );
    expect(selectRootKeyframes.map((style) => style.property).sort()).toEqual([
      "@keyframes fade-in",
      "@keyframes zoom-in",
    ]);
    expect(select.cssText).toContain(
      `@keyframes ${getComponentStateKeyframeName(select.fragment, "SelectContent", '[data-state="open"]')}`
    );
    expect(select.cssText).not.toMatch(/\[data-state="closed"\]/);
    expect(select.cssText).toContain(
      `@keyframes ${getComponentStateKeyframeName(select.fragment, "SelectItemIndicator")}`
    );
  });

  test("NavigationMenu animates directional data-motion states without unsuppressed viewport transitions", () => {
    const { fragment, cssText } = renderRadixTemplate("NavigationMenu");
    expect(cssText).toContain(
      `@keyframes ${getComponentStateKeyframeName(fragment, "NavigationMenuViewport", '[data-state="open"]')}`
    );
    expect(cssText).toContain(
      `@keyframes ${getComponentStateKeyframeName(fragment, "NavigationMenuViewport", '[data-state="closed"]')}`
    );
    expect(cssText).not.toContain("transition-property: width, height");
    expect(cssText).not.toContain("--navigation-menu-viewport-duration");
    expect(cssText).not.toContain("--navigation-menu-viewport-easing");
    expect(cssText).toContain(
      "rotate: var(--navigation-menu-trigger-icon-transform)"
    );
    expect(cssText).toMatch(
      new RegExp(
        `\\[data-motion="from-start"\\] \\{[^}]*animation-name: ${getComponentStateKeyframeName(fragment, "NavigationMenuContent", '[data-motion="from-start"]')}`
      )
    );
    expect(cssText).toMatch(
      new RegExp(
        `\\[data-motion="from-end"\\] \\{[^}]*animation-name: ${getComponentStateKeyframeName(fragment, "NavigationMenuContent", '[data-motion="from-end"]')}`
      )
    );
    expect(cssText).toMatch(
      new RegExp(
        `\\[data-motion="to-start"\\] \\{[^}]*animation-name: ${getComponentStateKeyframeName(fragment, "NavigationMenuContent", '[data-motion="to-start"]')}`
      )
    );
    expect(cssText).toMatch(
      new RegExp(
        `\\[data-motion="to-end"\\] \\{[^}]*animation-name: ${getComponentStateKeyframeName(fragment, "NavigationMenuContent", '[data-motion="to-end"]')}`
      )
    );
  });

  test("Tabs, Checkbox, RadioGroup animate indicators/panels while Switch and Label preserve existing behavior", () => {
    const tabs = renderRadixTemplate("Tabs");
    const tabsContentIn = getComponentStateKeyframeName(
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
    const checkboxIndicatorIn = getComponentStateKeyframeName(
      checkbox.fragment,
      "CheckboxIndicator",
      '[data-state="checked"]'
    );
    const checkboxIndicatorOut = getComponentStateKeyframeName(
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
    expect(checkbox.cssText).toContain("color: rgb(15 23 42 / 1)");
    expect(checkbox.cssText).toMatch(
      /\[data-state="checked"\] \{[^}]*background-color: rgb\(15 23 42 \/ 1\)[^}]*color: hsl\(210 40% 98% \/ 1\)/
    );
    // Unchecked exit inherits dark foreground instead of forcing near-white primaryForeground
    // after the checked dark background is removed.
    expect(checkbox.cssText).not.toMatch(
      /\[data-state="unchecked"\] \{[^}]*color: hsl\(210 40% 98% \/ 1\)/
    );

    const radioGroup = renderRadixTemplate("RadioGroup");
    expect(radioGroup.cssText).toContain(
      `@keyframes ${getComponentStateKeyframeName(radioGroup.fragment, "RadioGroupIndicator", '[data-state="checked"]')}`
    );
    expect(radioGroup.cssText).toContain(
      `@keyframes ${getComponentStateKeyframeName(radioGroup.fragment, "RadioGroupIndicator", '[data-state="unchecked"]')}`
    );

    const switchTemplate = renderRadixTemplate("Switch");
    expect(switchTemplate.cssText).not.toContain("@keyframes");
    expect(switchTemplate.cssText).toContain("transition-property: all");
    expect(switchTemplate.cssText).toContain("transition-property: transform");

    const label = renderRadixTemplate("Label");
    expect(label.cssText).not.toContain("@keyframes");
    expect(label.cssText).not.toContain("animation-");
  });

  test("all animated Radix templates emit reduced-motion animation-name: none without synthetic project breakpoints", () => {
    const nonAnimatedTemplates = new Set(["Switch", "Label"]);

    for (const templateName of Object.keys(radixTemplates) as Array<
      keyof typeof radixTemplates
    >) {
      const { fragment, cssText } = renderRadixTemplate(templateName);
      const { cssText: atomicCssText } = renderRadixTemplate(templateName, {
        atomic: true,
      });

      // No synthetic prefers-reduced-motion breakpoints are created in template fragments
      expect(
        fragment.breakpoints.some((breakpoint) =>
          breakpoint.condition?.includes("prefers-reduced-motion")
        ),
        `${templateName} must not create synthetic prefers-reduced-motion breakpoints`
      ).toBe(false);

      if (nonAnimatedTemplates.has(templateName)) {
        expect(cssText).not.toContain(
          "@media (prefers-reduced-motion: reduce)"
        );
        expect(atomicCssText).not.toContain(
          "@media (prefers-reduced-motion: reduce)"
        );
        continue;
      }

      const reducedMotionIndex = cssText.indexOf(
        "@media (prefers-reduced-motion: reduce)"
      );
      expect(
        reducedMotionIndex,
        `${templateName} CSS must emit @media (prefers-reduced-motion: reduce)`
      ).toBeGreaterThan(-1);
      const reducedMotionCss = cssText.slice(reducedMotionIndex);
      expect(reducedMotionCss).toContain("animation-name: none");
      expect(atomicCssText).toContain(
        "@media (prefers-reduced-motion: reduce)"
      );
      expect(atomicCssText).toContain("animation-name: none");

      // Every state that defines animation-name (including exit states) must be
      // matched inside @media (prefers-reduced-motion: reduce)
      const animatedStates = new Set(
        fragment.styles
          .filter((style) => style.property === "animationName")
          .map((style) => style.state ?? "")
      );
      for (const state of animatedStates) {
        if (state !== "") {
          expect(
            reducedMotionCss,
            `${templateName} reduced-motion CSS must override ${state}`
          ).toContain(`${state} {\n    animation-name: none`);
        }
      }
    }
  });

  test("NavigationMenuContent metadata exposes all data-motion states used by the template", () => {
    const selectors = (radixMetas.NavigationMenuContent.states ?? []).map(
      (state) => state.selector
    );
    expect(selectors).toEqual(
      expect.arrayContaining([
        '[data-state="open"]',
        '[data-state="closed"]',
        '[data-motion="from-start"]',
        '[data-motion="from-end"]',
        '[data-motion="to-start"]',
        '[data-motion="to-end"]',
      ])
    );
  });

  test("reversible keyframe pairs mirror endpoints while expand-down/collapse-up preserve distinct visibility endpoints", () => {
    const serializeDecl = (decls: typeof fadeInKeyframes) => {
      expect(decls).toHaveLength(1);
      const [decl] = decls;
      return { property: decl.property, value: toValue(decl.value) };
    };

    expect(serializeDecl(fadeInKeyframes)).toEqual({
      property: "@keyframes fade-in",
      value: "0% { opacity: 0 } 100% { opacity: 1 }",
    });
    expect(serializeDecl(fadeOutKeyframes)).toEqual({
      property: "@keyframes fade-out",
      value: "0% { opacity: 1 } 100% { opacity: 0 }",
    });
    expect(serializeDecl(zoomInKeyframes)).toEqual({
      property: "@keyframes zoom-in",
      value:
        "0% { opacity: 0; transform: scale(0.95) } 100% { opacity: 1; transform: scale(1) }",
    });
    expect(serializeDecl(zoomOutKeyframes)).toEqual({
      property: "@keyframes zoom-out",
      value:
        "0% { opacity: 1; transform: scale(1) } 100% { opacity: 0; transform: scale(0.95) }",
    });
    expect(serializeDecl(slideInLeftKeyframes)).toEqual({
      property: "@keyframes slide-in-left",
      value:
        "0% { transform: translateX(-100%) } 100% { transform: translateX(0) }",
    });
    expect(serializeDecl(slideOutLeftKeyframes)).toEqual({
      property: "@keyframes slide-out-left",
      value:
        "0% { transform: translateX(0) } 100% { transform: translateX(-100%) }",
    });
    expect(serializeDecl(slideInRightKeyframes)).toEqual({
      property: "@keyframes slide-in-right",
      value:
        "0% { transform: translateX(100%) } 100% { transform: translateX(0) }",
    });
    expect(serializeDecl(slideOutRightKeyframes)).toEqual({
      property: "@keyframes slide-out-right",
      value:
        "0% { transform: translateX(0) } 100% { transform: translateX(100%) }",
    });
    expect(serializeDecl(expandDownKeyframes)).toEqual({
      property: "@keyframes expand-down",
      value:
        "0% { grid-template-rows: 0fr; visibility: visible } 100% { grid-template-rows: 1fr; visibility: visible }",
    });
    expect(serializeDecl(collapseUpKeyframes)).toEqual({
      property: "@keyframes collapse-up",
      value:
        "0% { grid-template-rows: 1fr; visibility: visible } 100% { grid-template-rows: 0fr; visibility: hidden }",
    });
  });
});
