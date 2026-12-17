import { Button, Text } from "@webstudio-is/sdk-components-react/components";
import { renderTemplate, type TemplateComponent } from "@webstudio-is/template";
import { expect, test } from "vitest";
import { propsCollapsibleContent } from "./__generated__/collapsible.props";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "./components";
import { meta } from "./collapsible.template";
import { getRadixComponentId } from "./shared/component-id";

const componentIds = new Map<TemplateComponent, string>([
  [Button, "Button"],
  [Text, "Text"],
  [Collapsible, getRadixComponentId("Collapsible")],
  [CollapsibleTrigger, getRadixComponentId("CollapsibleTrigger")],
  [CollapsibleContent, getRadixComponentId("CollapsibleContent")],
]);

test("omits Force Mount on the default Collapsible template while keeping the explicit prop", () => {
  const fragment = renderTemplate(meta.template, undefined, [], {
    componentIds,
  });
  const content = fragment.instances.find(
    ({ component }) =>
      component ===
      "@webstudio-is/sdk-components-react-radix:CollapsibleContent"
  );

  expect(content).toBeDefined();
  expect(
    fragment.props.find(
      ({ instanceId, name }) =>
        instanceId === content?.id && name === "forceMount"
    )
  ).toBeUndefined();
  expect(propsCollapsibleContent.forceMount).toMatchObject({
    control: "boolean",
    type: "boolean",
  });
});
