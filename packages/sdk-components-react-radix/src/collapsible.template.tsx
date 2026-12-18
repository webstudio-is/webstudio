/** @jsxImportSource @webstudio-is/template */
import {
  css,
  PlaceholderValue,
  type TemplateMeta,
} from "@webstudio-is/template";
import {
  Box,
  Button,
  Text,
} from "@webstudio-is/sdk-components-react/components";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "./components";
import { getButtonStyle } from "./shared/styles";
import {
  collapseUpKeyframes,
  expandDownKeyframes,
} from "./shared/animation-keyframes";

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
          ...expandDownKeyframes,
          ...collapseUpKeyframes,
          ...css`
            display: grid;
            overflow: hidden;
            animation-duration: var(--radix-collapsible-duration, 200ms);
            &[data-state="closed"] {
              grid-template-rows: 0fr;
              visibility: hidden;
              animation-name: collapse-up;
              animation-fill-mode: forwards;
            }
            &[data-state="open"] {
              grid-template-rows: 1fr;
              visibility: visible;
              animation-name: expand-down;
            }
          `,
        ]}
      >
        <Box
          ws:style={css`
            min-height: 0;
            overflow: hidden;
          `}
        >
          <Text>{new PlaceholderValue("Collapsible Content")}</Text>
        </Box>
      </CollapsibleContent>
    </Collapsible>
  ),
};
