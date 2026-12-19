import {
  type ComponentPropsWithoutRef,
  type ForwardRefExoticComponent,
  createContext,
  forwardRef,
  type ComponentProps,
  type RefAttributes,
  useContext,
  useState,
  useEffect,
} from "react";
import {
  Root,
  Item,
  Header,
  Trigger,
  Content,
} from "@radix-ui/react-accordion";
import { getIndexWithinAncestorFromProps } from "@webstudio-is/sdk/runtime";

const AccordionValueContext = createContext<string | undefined>(undefined);
const AccordionItemOpenContext = createContext<boolean | undefined>(undefined);

export const Accordion = forwardRef<
  HTMLDivElement,
  Omit<
    Extract<ComponentPropsWithoutRef<typeof Root>, { type: "single" }>,
    "type" | "asChild"
  >
>(({ defaultValue, ...props }, ref) => {
  const currentValue = props.value ?? defaultValue ?? "";
  const [value, setValue] = useState(currentValue);
  // synchronize external value with local one when changed
  useEffect(() => setValue(currentValue), [currentValue]);
  return (
    <AccordionValueContext.Provider value={value}>
      <Root
        {...props}
        ref={ref}
        type="single"
        value={value}
        onValueChange={setValue}
      />
    </AccordionValueContext.Provider>
  );
});

export const AccordionItem = forwardRef<
  HTMLDivElement,
  Omit<ComponentPropsWithoutRef<typeof Item>, "value"> & { value?: string }
>(({ value, ...props }, ref) => {
  const index = getIndexWithinAncestorFromProps(props);
  const itemValue = value ?? index ?? "";
  const accordionValue = useContext(AccordionValueContext);
  const isOpen =
    accordionValue === undefined
      ? undefined
      : Boolean(itemValue) && accordionValue === itemValue;
  return (
    <AccordionItemOpenContext.Provider value={isOpen}>
      <Item ref={ref} value={itemValue} {...props} />
    </AccordionItemOpenContext.Provider>
  );
});

export const AccordionHeader: ForwardRefExoticComponent<
  Omit<ComponentProps<typeof Header>, "asChild"> &
    RefAttributes<HTMLHeadingElement>
> = Header;

export const AccordionTrigger: ForwardRefExoticComponent<
  Omit<ComponentProps<typeof Trigger>, "asChild"> &
    RefAttributes<HTMLButtonElement>
> = Trigger;

export const AccordionContent: ForwardRefExoticComponent<
  Omit<ComponentPropsWithoutRef<typeof Content>, "asChild" | "forceMount"> & {
    forceMount?: boolean;
  } & RefAttributes<HTMLDivElement>
> = forwardRef(({ forceMount, style, ...props }, ref) => {
  const isOpen = useContext(AccordionItemOpenContext);
  const [initialIsOpen] = useState(isOpen);
  const [hasStateChanged, setHasStateChanged] = useState(false);
  if (hasStateChanged === false && isOpen !== initialIsOpen) {
    setHasStateChanged(true);
  }
  // React 18 serializes inert="" to the HTML boolean attribute without warnings.
  const inertProps =
    forceMount && isOpen === false
      ? ({ inert: "" } as Record<string, unknown>)
      : {};
  // Fast-forward initial mount animation past completion so force-mounted SSR markup starts at rest.
  const resolvedStyle =
    forceMount &&
    isOpen !== undefined &&
    hasStateChanged === false &&
    style?.animation === undefined &&
    style?.animationDelay === undefined
      ? { ...style, animationDelay: "-99999s" }
      : style;
  return (
    <Content
      ref={ref}
      forceMount={forceMount ? true : undefined}
      {...inertProps}
      {...props}
      style={resolvedStyle}
    />
  );
});
