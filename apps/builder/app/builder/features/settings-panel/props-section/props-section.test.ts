import { describe, expect, test } from "vitest";
import { blockComponent, rootComponent, type Prop } from "@webstudio-is/sdk";
import { __testing__ } from "./props-section";
import { componentMetas } from "@webstudio-is/sdk-components-registry/metas";

const {
  shouldShowPropertiesSection,
  shouldRenderPropsSectionContainer,
  findExpressionPropByStandardName,
  shouldWriteBoundValue,
  getStandaloneInitialProps,
} = __testing__;

test("hides legacy Rive timeline controls while retaining saved settings and playback controls", () => {
  const meta = componentMetas.get("Rive")!;
  const initialProps = meta.initialProps!.map((propName) => ({
    propName,
    meta: meta.props![propName],
  }));
  const visible = getStandaloneInitialProps({
    component: "Rive",
    addedProps: [],
    initialProps,
  }).map(({ propName }) => propName);
  expect(visible).toContain("group");
  expect(visible).toContain("animation");
  expect(visible).toContain("modelProperties");
  for (const name of [
    "timeline",
    "number",
    "value",
    "startValue",
    "endValue",
  ]) {
    expect(visible).not.toContain(name);
    const saved = initialProps.map((item) => ({
      ...item,
      prop:
        item.propName === name
          ? ({
              id: name,
              instanceId: "rive",
              name,
              type: "expression",
              value: name === "timeline" ? "false" : "0",
            } satisfies Prop)
          : undefined,
    }));
    expect(
      getStandaloneInitialProps({
        component: "Rive",
        addedProps: [],
        initialProps: saved,
      })
    ).toEqual(saved);
  }
});

test("keeps a standalone Form redirect when Content mode hides Action", () => {
  const redirect = {
    propName: "successRedirect",
    meta: { type: "string", control: "url", required: false },
  } as const;
  const action = {
    propName: "action",
    meta: { type: "json", control: "form-action", required: false },
  } as const;

  expect(
    getStandaloneInitialProps({
      component: "ResourceForm",
      addedProps: [],
      initialProps: [redirect],
    })
  ).toEqual([redirect]);
  expect(
    getStandaloneInitialProps({
      component: "ResourceForm",
      addedProps: [],
      initialProps: [action, redirect],
    })
  ).toEqual([action]);
  expect(
    getStandaloneInitialProps({
      component: "ResourceForm",
      addedProps: [action],
      initialProps: [redirect],
    })
  ).toEqual([]);
});

test("Form and generic components render their property sections", () => {
  for (const component of ["ResourceForm", "Box"]) {
    expect(
      shouldRenderPropsSectionContainer({
        component,
        propsMetasSize: 1,
        hasVisibleProps: false,
        isContentMode: false,
        isDesignMode: true,
      })
    ).toBe(true);
  }
});

test("finds a legacy React-named expression by its standard attribute name", () => {
  const className: Prop = {
    id: "class-name",
    instanceId: "heading",
    name: "className",
    type: "expression",
    value: "$ws$dataSource$document.frontmatter.className",
  };

  expect(
    findExpressionPropByStandardName({
      props: [className],
      instanceId: "heading",
      propName: "class",
    })
  ).toBe(className);
});

test("writes bound values only in Content mode", () => {
  expect(
    shouldWriteBoundValue(true, { type: "string", value: "New title" })
  ).toBe(true);
  expect(
    shouldWriteBoundValue(false, { type: "string", value: "New title" })
  ).toBe(false);
  expect(
    shouldWriteBoundValue(true, {
      type: "expression",
      value: "$ws$dataSource$document.frontmatter.subtitle",
      mode: "readwrite",
    })
  ).toBe(false);
});

describe("shouldShowPropertiesSection", () => {
  test("shows properties in design mode even when empty", () => {
    expect(
      shouldShowPropertiesSection({
        isDesignMode: true,
        isContentMode: false,
        hasProperties: false,
      })
    ).toBe(true);
  });

  test("shows content-mode properties when any visible item exists", () => {
    expect(
      shouldShowPropertiesSection({
        isDesignMode: false,
        isContentMode: true,
        hasProperties: true,
      })
    ).toBe(true);
  });

  test("hides properties outside design mode when there are no visible items", () => {
    expect(
      shouldShowPropertiesSection({
        isDesignMode: false,
        isContentMode: true,
        hasProperties: false,
      })
    ).toBe(false);
    expect(
      shouldShowPropertiesSection({
        isDesignMode: false,
        isContentMode: false,
        hasProperties: true,
      })
    ).toBe(false);
  });
});

describe("shouldRenderPropsSectionContainer", () => {
  test("renders when component metadata exists", () => {
    expect(
      shouldRenderPropsSectionContainer({
        component: "Box",
        propsMetasSize: 1,
        hasVisibleProps: false,
        isContentMode: false,
        isDesignMode: true,
      })
    ).toBe(true);
  });

  test("renders content-mode visible props without component metadata", () => {
    expect(
      shouldRenderPropsSectionContainer({
        component: "Box",
        propsMetasSize: 0,
        hasVisibleProps: true,
        isContentMode: true,
        isDesignMode: false,
      })
    ).toBe(true);
  });

  test("hides root and empty metadata without content-visible props", () => {
    expect(
      shouldRenderPropsSectionContainer({
        component: rootComponent,
        propsMetasSize: 1,
        hasVisibleProps: true,
        isContentMode: true,
        isDesignMode: true,
      })
    ).toBe(false);
    expect(
      shouldRenderPropsSectionContainer({
        component: "Box",
        propsMetasSize: 0,
        hasVisibleProps: true,
        isContentMode: false,
        isDesignMode: false,
      })
    ).toBe(false);
    expect(
      shouldRenderPropsSectionContainer({
        component: "Box",
        propsMetasSize: 0,
        hasVisibleProps: false,
        isContentMode: true,
        isDesignMode: false,
      })
    ).toBe(false);
  });

  test("renders an empty Content Block settings container only in Design mode", () => {
    expect(
      shouldRenderPropsSectionContainer({
        component: blockComponent,
        propsMetasSize: 0,
        hasVisibleProps: false,
        isContentMode: false,
        isDesignMode: true,
      })
    ).toBe(true);
    expect(
      shouldRenderPropsSectionContainer({
        component: blockComponent,
        propsMetasSize: 0,
        hasVisibleProps: false,
        isContentMode: true,
        isDesignMode: false,
      })
    ).toBe(false);
  });
});
