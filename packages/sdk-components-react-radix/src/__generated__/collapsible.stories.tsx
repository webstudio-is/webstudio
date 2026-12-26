import {
  Box as Box,
  Button as Button,
  Text as Text,
} from "@webstudio-is/sdk-components-react/components";
import {
  Collapsible as Collapsible,
  CollapsibleTrigger as CollapsibleTrigger,
  CollapsibleContent as CollapsibleContent,
} from "../components";

const Component = () => {
  return (
    <Box className={`w-box`}>
      <Collapsible className={`w-collapsible`}>
        <CollapsibleTrigger>
          <Button className={`w-button w-button-1`}>
            {"Click to toggle content"}
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent
          forceMount={true}
          className={`w-collapsible-content w-collapsible-content-1`}
        >
          <Box className={`w-box w-box-1`}>
            <Text className={`w-text`}>{"Collapsible Content"}</Text>
          </Box>
        </CollapsibleContent>
      </Collapsible>
    </Box>
  );
};

export default {
  title: "Components/Collapsible",
};

const Story = {
  render() {
    return (
      <>
        <style>
          {`
@layer presets {
  div.w-box {
    box-sizing: border-box
  }
  button.w-button {
    font-family: inherit;
    font-size: 100%;
    line-height: 1.15;
    box-sizing: border-box;
    border-top-style: solid;
    border-right-style: solid;
    border-bottom-style: solid;
    border-left-style: solid;
    text-transform: none;
    margin: 0
  }
  div.w-text {
    box-sizing: border-box;
    min-height: 1em
  }
  div.w-collapsible {
    box-sizing: border-box
  }
  div.w-collapsible-content {
    box-sizing: border-box
  }
}
@keyframes expand-down {
  0% {
    grid-template-rows: 0fr;
    visibility: visible
  }
  100% {
    grid-template-rows: 1fr;
    visibility: visible
  }
}
@keyframes collapse-up {
  0% {
    grid-template-rows: 1fr;
    visibility: visible
  }
  100% {
    grid-template-rows: 0fr;
    visibility: hidden
  }
}
@media all {
  .w-button-1 {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background-color: rgb(255 255 255 / 1);
    border-top-left-radius: 0.375rem;
    border-top-right-radius: 0.375rem;
    border-bottom-right-radius: 0.375rem;
    border-bottom-left-radius: 0.375rem;
    font-size: 0.875rem;
    line-height: 1.25rem;
    font-weight: 500;
    height: 2.5rem;
    padding-top: 0.5rem;
    padding-right: 1rem;
    padding-bottom: 0.5rem;
    padding-left: 1rem;
    border: 1px solid rgb(226 232 240 / 1)
  }
  .w-button-1:disabled {
    pointer-events: none;
    opacity: 0.5
  }
  .w-button-1:focus-visible {
    outline-offset: 2px;
    box-shadow: 0 0 0 2px rgb(255 255 255 / 1), 0 0 0 calc(2px + 2px) rgb(148,163,184);
    outline: 2px solid transparent
  }
  .w-button-1:hover {
    background-color: rgb(241 245 249 / 1);
    color: rgb(15 23 42 / 1)
  }
  .w-collapsible-content-1 {
    display: grid;
    overflow-x: hidden;
    overflow-y: hidden;
    animation-duration: var(--radix-collapsible-duration, 200ms)
  }
  .w-collapsible-content-1[data-state="closed"] {
    grid-template-rows: 0fr;
    visibility: hidden;
    animation-name: collapse-up;
    animation-fill-mode: forwards
  }
  .w-collapsible-content-1[data-state="open"] {
    grid-template-rows: 1fr;
    visibility: visible;
    animation-name: expand-down
  }
  .w-box-1 {
    min-height: 0;
    overflow-x: hidden;
    overflow-y: hidden
  }
}
@media (prefers-reduced-motion: reduce) {
  .w-collapsible-content-1[data-state="closed"] {
    animation-name: none
  }
  .w-collapsible-content-1[data-state="open"] {
    animation-name: none
  }
}
      `}
        </style>
        <Component />
      </>
    );
  },
};

export { Story as Collapsible };
