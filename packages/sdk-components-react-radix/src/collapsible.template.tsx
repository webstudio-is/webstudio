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
import { getDisclosureMotionStyles } from "./shared/animation-keyframes";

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
        ws:style={getDisclosureMotionStyles("--radix-collapsible-duration")}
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
