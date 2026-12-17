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
        ws:style={css`
          overflow: hidden;
          animation-duration: var(--collapsible-content-duration, 200ms);
          animation-timing-function: var(
            --collapsible-content-easing,
            ease-out
          );
          &[data-state="closed"] {
            animation-name: collapsible-up;
            animation-fill-mode: forwards;
          }
          &[data-state="open"] {
            animation-name: collapsible-down;
          }
          @keyframes collapsible-down {
            0% {
              height: 0;
            }
            100% {
              height: var(--radix-collapsible-content-height);
            }
          }
          @keyframes collapsible-up {
            0% {
              height: var(--radix-collapsible-content-height);
            }
            100% {
              height: 0;
            }
          }
        `}
      >
        <Text>{new PlaceholderValue("Collapsible Content")}</Text>
      </CollapsibleContent>
    </Collapsible>
  ),
};
