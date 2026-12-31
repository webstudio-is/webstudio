import { afterEach, expect, test } from "vitest";
import { coreMetas, type WsComponentMeta } from "@webstudio-is/sdk";
import { Input as inputMeta } from "@webstudio-is/sdk-components-react/metas";
import { componentMetas } from "@webstudio-is/sdk-components-registry/metas";
import { ariaAttributes, attributesByTag } from "@webstudio-is/html-data";
import { showAttribute } from "@webstudio-is/react-sdk";
import { $selectedInstancePropsMetas } from "./shared";
import {
  $registeredComponentMetas,
  selectInstance,
} from "~/shared/nano-states";
import { $instances, $props } from "~/shared/sync/data-stores";

afterEach(() => {
  selectInstance(undefined);
  $instances.set(new Map());
  $props.set(new Map());
  $registeredComponentMetas.set(new Map());
});

test("does not expose rendered form attributes for the managed Form", () => {
  const form = {
    type: "instance" as const,
    id: "form",
    component: "ResourceForm",
    tag: "form",
    children: [],
  };
  $instances.set(new Map([[form.id, form]]));
  $props.set(new Map());
  const nativeFormMeta: WsComponentMeta = {
    label: "ResourceForm",
    htmlAttributes: "hide",
    props: {
      action: {
        type: "json",
        control: "form-action",
        required: false,
      },
      successRedirect: { type: "string", control: "url", required: false },
    },
  };
  $registeredComponentMetas.set(
    new Map([...Object.entries(coreMetas), ["ResourceForm", nativeFormMeta]])
  );
  selectInstance([form.id]);

  const propsMetas = $selectedInstancePropsMetas.get();

  expect(propsMetas.has("method")).toBe(false);
  expect(propsMetas.has("enctype")).toBe(false);
  expect(propsMetas.has("target")).toBe(false);
  expect(propsMetas.has("id")).toBe(false);
  expect(propsMetas.has("aria-label")).toBe(false);
  expect(propsMetas.has("action")).toBe(true);
  expect(propsMetas.get("action")?.description).toBeUndefined();
  expect(propsMetas.has("successRedirect")).toBe(true);
  expect(propsMetas.has(showAttribute)).toBe(true);
});

test("keeps rendered form attributes for components without the opt-out", () => {
  const form = {
    type: "instance" as const,
    id: "form",
    component: "ResourceForm",
    tag: "form",
    children: [],
  };
  $instances.set(new Map([[form.id, form]]));
  $props.set(new Map());
  $registeredComponentMetas.set(
    new Map([
      ...Object.entries(coreMetas),
      [
        "ResourceForm",
        {
          label: "ResourceForm",
          props: {
            custom: { type: "string", control: "text", required: false },
            className: { type: "string", control: "text", required: false },
            action: { type: "string", control: "url", required: false },
            "aria-hidden": {
              type: "string",
              control: "text",
              required: false,
              description: "",
            },
            title: {
              type: "string",
              control: "text",
              required: false,
              description: "Custom title",
            },
          },
        } satisfies WsComponentMeta,
      ],
    ])
  );
  selectInstance([form.id]);

  const propsMetas = $selectedInstancePropsMetas.get();

  expect(propsMetas.has("method")).toBe(true);
  expect(propsMetas.has("enctype")).toBe(true);
  expect(propsMetas.has("id")).toBe(true);
  expect(propsMetas.has("aria-label")).toBe(true);
  expect(propsMetas.has("class")).toBe(false);
  expect(propsMetas.get("className")?.description).toBe(
    attributesByTag["*"]?.find(({ name }) => name === "class")?.description
  );
  expect(propsMetas.get("action")).toMatchObject({
    control: "url",
    required: false,
    description: attributesByTag.form?.find(({ name }) => name === "action")
      ?.description,
  });
  expect(propsMetas.get("aria-hidden")?.description).toBe(
    ariaAttributes.find(({ name }) => name === "aria-hidden")?.description
  );
  expect(propsMetas.get("title")?.description).toBe("Custom title");
  expect(propsMetas.get("custom")?.description).toBeUndefined();
  const propNames = [...propsMetas.keys()];
  expect(propNames[0]).toBe(showAttribute);
  expect(propNames.indexOf("custom")).toBeLessThan(propNames.indexOf("method"));
  expect(propNames.indexOf("method")).toBeLessThan(propNames.indexOf("id"));
  expect(propNames.indexOf("id")).toBeLessThan(propNames.indexOf("aria-label"));
});

test("provides descriptions for initial and optional component settings", () => {
  const missing: string[] = [];
  $registeredComponentMetas.set(componentMetas);
  for (const component of componentMetas.keys()) {
    const instance = {
      type: "instance" as const,
      id: component,
      component,
      children: [],
    };
    $instances.set(new Map([[instance.id, instance]]));
    selectInstance([instance.id]);
    for (const [name, prop] of $selectedInstancePropsMetas.get()) {
      if (!prop.description?.trim()) {
        missing.push(`${component}.${name}`);
      }
    }
  }
  expect(missing).toEqual([]);
});

test("describes every generated attribute and keeps SVG meanings separate", () => {
  const missing = Object.entries(attributesByTag).flatMap(([tag, attributes]) =>
    (attributes ?? [])
      .filter(({ description }) => !description.trim())
      .map(({ name }) => `${tag}.${name}`)
  );
  expect(missing.slice(0, 10)).toEqual([]);
  const fill = (tag: string) =>
    attributesByTag[tag]?.find(({ name }) => name === "fill")?.description;
  expect(fill("animate")).toBe(fill("set"));
  expect(fill("circle")).toBe(fill("path"));
  expect(fill("animate")).not.toBe(fill("circle"));
});

test.each(["ws:element", "Input"])(
  "inherits the unset %s input type from HTML metadata",
  (component) => {
    const input = {
      type: "instance" as const,
      id: "input",
      component,
      tag: "input",
      children: [],
    };
    $instances.set(new Map([[input.id, input]]));
    $props.set(new Map());
    $registeredComponentMetas.set(
      new Map([...Object.entries(coreMetas), ["Input", inputMeta]])
    );
    selectInstance([input.id]);

    const typeMeta = $selectedInstancePropsMetas.get().get("type");

    expect(typeMeta).toMatchObject({
      control: "select",
      defaultValue: "text",
      options: expect.arrayContaining(["text", "email"]),
    });
    expect($props.get().size).toBe(0);
  }
);

test("keeps the implicit type default on the input attribute only", () => {
  expect(
    attributesByTag.input?.find(({ name }) => name === "type")
  ).toMatchObject({
    defaultValue: "text",
  });
  expect(
    attributesByTag.button?.find(({ name }) => name === "type")
  ).not.toHaveProperty("defaultValue");
});
