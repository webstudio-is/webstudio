import {
  type ReactNode,
  createContext,
  forwardRef,
  Children,
  type ComponentProps,
  type ComponentPropsWithoutRef,
  useContext,
  useState,
  useEffect,
} from "react";
import { Root, Trigger, Content } from "@radix-ui/react-collapsible";

const CollapsibleOpenContext = createContext<boolean | undefined>(undefined);

export const Collapsible = forwardRef<
  HTMLDivElement,
  Omit<ComponentProps<typeof Root>, "defaultOpen" | "asChild">
>((props, ref) => {
  const currentOpen = props.open ?? false;
  const [open, setOpen] = useState(currentOpen);
  // synchronize external value with local one when changed
  useEffect(() => setOpen(currentOpen), [currentOpen]);
  return (
    <CollapsibleOpenContext.Provider value={open}>
      <Root {...props} ref={ref} open={open} onOpenChange={setOpen} />
    </CollapsibleOpenContext.Provider>
  );
});

/**
 * We're not exposing the 'asChild' property for the Trigger.
 * Instead, we're enforcing 'asChild=true' for the Trigger and making it style-less.
 * This avoids situations where the Trigger inadvertently passes all styles to its child,
 * which would prevent us from displaying styles properly in the builder.
 */
export const CollapsibleTrigger = forwardRef<
  HTMLButtonElement,
  { children: ReactNode }
>(({ children, ...props }, ref) => {
  const firstChild = Children.toArray(children)[0];
  return (
    <Trigger asChild={true} ref={ref} {...props}>
      {firstChild ?? <button>Add button</button>}
    </Trigger>
  );
});

export const CollapsibleContent = forwardRef<
  HTMLDivElement,
  Omit<ComponentPropsWithoutRef<typeof Content>, "asChild" | "forceMount"> & {
    /** Used to force mounting when more control is needed. Useful when controlling animation with React animation libraries or keeping content available in the DOM. */
    forceMount?: boolean;
  }
>(({ forceMount, style, ...props }, ref) => {
  const isOpen = useContext(CollapsibleOpenContext);
  const [initialIsOpen] = useState(isOpen);
  const [hasStateChanged, setHasStateChanged] = useState(false);
  if (hasStateChanged === false && isOpen !== initialIsOpen) {
    setHasStateChanged(true);
  }
  const contentProps = forceMount ? { forceMount: true as const } : {};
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
      {...contentProps}
      {...inertProps}
      {...props}
      style={resolvedStyle}
    />
  );
});
