const open =
  "Show or hide the content of this component on the canvas. This will not affect the initial state of the component.";

const alignOffset =
  "The offset in pixels from the “start“ or “end“ alignment options.";

const sideOffset =
  "The distance in pixels between the Content and the Trigger.";

const side =
  "The preferred alignment against the Trigger. May change when collisions occur.";

const floatingContent = {
  align: "Align the content with the start, center or end of the trigger.",
  alignOffset,
  sideOffset,
  side,
  updatePositionStrategy:
    "Choose whether to update the position as needed or on every animation frame.",
  sticky:
    "Choose whether the content can move away from the trigger to stay in view.",
  hideWhenDetached: "Hide the content when the trigger is out of view.",
  avoidCollisions: "Adjust the position to keep the content in view.",
  arrowPadding:
    "This setting has no effect because the component has no arrow.",
};

const defaultValue = "Set the value of the option selected initially.";
const value = "Current value of the element";

const forceMount =
  "When true, closed content stays mounted. Keep an explicit closed-state CSS rule such as height: 0; Radix's animation-only example assumes unmounted content. Radix suppresses CSS transitions and animations while measuring height, so the first open may not animate.";

export const propsDescriptions = {
  Dialog: {
    open,
  },
  DialogTitle: {
    tag: "Choose the heading level for the dialog title.",
  },
  NavigationMenu: {
    value,
    defaultValue: "Set the value of the menu item to open initially.",
  },
  NavigationMenuItem: { value },
  NavigationMenuLink: {
    active: "Mark this link as the current page.",
  },
  RadioGroup: {
    value,
    defaultValue,
    loop: "Let the arrow keys move from the last option to the first and from the first to the last.",
    orientation:
      "Choose whether the arrow keys move between options horizontally or vertically.",
  },
  RadioGroupItem: { value },
  Select: { defaultValue, value, open: "Open or close the list of options." },
  SelectContent: floatingContent,
  SelectItem: {
    value,
    textValue: "Set the text visitors can type to find this option.",
  },
  Sheet: {
    open,
  },
  Collapsible: {
    open,
  },
  AccordionContent: {
    forceMount,
  },
  CollapsibleContent: {
    forceMount,
  },
  Popover: {
    open,
  },
  PopoverContent: {
    ...floatingContent,
    align:
      "The popover stays centered on the trigger. Changing this setting has no effect.",
    alignOffset: "This offset has no effect because the popover is centered.",
  },
  Tooltip: {
    open,
    delayDuration:
      "The delay before the Tooltip shows after the Trigger is hovered, in milliseconds. If no value is specified, the default is 700ms",
    disableHoverableContent:
      "When toggled, prevents the Tooltip content from showing when the Trigger is hovered.",
  },
  TooltipContent: floatingContent,
};
