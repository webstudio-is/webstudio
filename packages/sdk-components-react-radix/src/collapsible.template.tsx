/** @jsxImportSource @webstudio-is/template */
import {
  css,
  PlaceholderValue,
  type TemplateMeta,
} from "@webstudio-is/template";
import { Button, Text } from "@webstudio-is/sdk-components-react/components";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "./components";
import { getButtonStyle } from "./shared/styles";
import { createLocalKeyframes } from "./shared/keyframes";

const collapsibleDown = createLocalKeyframes("cold0001", "collapsible-down", [
  {
    offset: 0,
    styles: css`
      height: 0;
    `,
  },
  {
    offset: 1,
    styles: css`
      height: var(--radix-collapsible-content-height);
    `,
  },
]);

const collapsibleUp = createLocalKeyframes("colu0001", "collapsible-up", [
  {
    offset: 0,
    styles: css`
      height: var(--radix-collapsible-content-height, 0);
    `,
  },
  {
    offset: 1,
    styles: css`
      height: 0;
    `,
  },
]);

export const meta: TemplateMeta = {
  category: "radix",
  description:
    "An interactive component which expands and collapses some content, triggered by a button.",
  order: 5,
  template: (
    <Collapsible>
      <CollapsibleTrigger>
        <Button ws:style={getButtonStyle("outline")}>
          {new PlaceholderValue("Click to toggle content")}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent
        forceMount={true}
        ws:style={[
          ...css`
            overflow: hidden;
            animation-duration: var(--collapsible-content-duration, 200ms);
            animation-timing-function: var(
              --collapsible-content-easing,
              ease-out
            );
            &[data-state="closed"] {
              height: 0;
              animation-name: ${collapsibleUp.name};
            }
            &[data-state="open"] {
              animation-name: ${collapsibleDown.name};
            }
          `,
          collapsibleDown.declaration,
          collapsibleUp.declaration,
        ]}
      >
        <Text>{new PlaceholderValue("Collapsible Content")}</Text>
      </CollapsibleContent>
    </Collapsible>
  ),
};
