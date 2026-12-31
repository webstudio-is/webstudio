import { chain, mergeProps, mergeRefs } from "@react-aria/utils";
import {
  createJsonStringifyProxy,
  type getInitialAnimationValues,
} from "@webstudio-is/sdk/runtime";
import {
  cloneElement,
  Fragment,
  isValidElement,
  forwardRef,
  useMemo,
  createContext,
  createElement,
  useContext,
  useEffect,
  useState,
  type ReactNode,
  type ForwardedRef,
} from "react";
import { atom, type ReadableAtom } from "nanostores";

type PlaybackSource = {
  $progress: Pick<ReadableAtom<number | undefined>, "subscribe">;
  $visible: Pick<ReadableAtom<boolean>, "subscribe">;
};

export type AnimationValues = ReturnType<typeof getInitialAnimationValues>;

// Keep the store lifecycle in the binding consumer. Pages that only play
// animations don't need to load it or create a store per target.
const createAnimationStore = () => atom<AnimationValues | undefined>();

export type AnimationStoreFactory = typeof createAnimationStore;

type AnimationGroup = {
  subscribeValues?: (
    element: Element,
    listener: (values?: AnimationValues) => void,
    createStore: AnimationStoreFactory
  ) => () => void;
  parent?: AnimationGroup;
  instanceId?: string;
  initialValues?: AnimationValues;
};

export const AnimationGroupContext = createContext<AnimationGroup | undefined>(
  undefined
);

// A binding can hide its own element or render no DOM. Use the actual
// animated child as the anchor, independently for each repeated occurrence.
const AnimationTarget = /* @__PURE__ */ createContext<Element | null>(null);

export const AnimationBindings = /* @__PURE__ */ forwardRef<
  Element,
  {
    target?: boolean;
    conditional?: boolean;
    groups: string[];
    children: (values: (AnimationValues | undefined)[]) => ReactNode;
  }
>(({ target, conditional, groups, children, ...injected }, forwardedRef) => {
  const parent = useContext(AnimationTarget);
  const group = useContext(AnimationGroupContext);
  const [element, setElement] = useState<Element | null>(null);
  // Resolve from the consumer when possible. A structural parent can ignore
  // its ref, and a portal can place a consumer outside the group altogether.
  // Show can remove the consumer. Its visibility must be measured on the
  // same animated parent while the child is both mounted and absent.
  const anchor =
    conditional && !target && parent
      ? parent
      : (element ?? (target ? null : parent));
  const groupIds = JSON.stringify(groups);
  const sources = useMemo(() => {
    const ids: string[] = JSON.parse(groupIds);
    return ids.map((id) => {
      let source = group;
      while (source && source.instanceId !== id) {
        source = source.parent;
      }
      return source;
    });
  }, [group, groupIds]);
  const [snapshot, setSnapshot] = useState<{
    sources: typeof sources;
    values: (AnimationValues | undefined)[];
  }>();
  useEffect(() => {
    if (!anchor || !sources.length) {
      return;
    }
    const cleanups = sources.map((source, index) => {
      return source?.subscribeValues?.(
        anchor,
        (value) => {
          setSnapshot((previous) => {
            const current = previous?.sources === sources ? previous.values : [];
            if (current[index] === value) {
              return previous;
            }
            const next = current.slice();
            next[index] = value;
            return { sources, values: next };
          });
        },
        createAnimationStore
      );
    });
    return () => {
      cleanups.forEach((cleanup) => cleanup?.());
      if (!conditional || !target) {
        setSnapshot(undefined);
      }
    };
  }, [anchor, sources, conditional, target]);
  // Generated JSX uses a fragment for conditional rendering. Forward the
  // props and refs added by asChild triggers and playback wrappers to its child.
  const rendered = children(
    useMemo(
      () => {
        const values = snapshot?.sources === sources ? snapshot.values : [];
        return sources.map((source, index) => {
          const value = values[index] ?? source?.initialValues;
          return value && createJsonStringifyProxy(value, { readOnly: true });
        });
      },
      [sources, snapshot]
    )
  );
  const child =
    isValidElement(rendered) && rendered.type === Fragment
      ? rendered.props.children
      : rendered;
  const childRef = isValidElement(child)
    ? (child as { ref?: ForwardedRef<Element> }).ref
    : undefined;
  const ref = useMemo(
    () =>
      mergeRefs(
        setElement,
        forwardedRef,
        typeof childRef === "function" || typeof childRef === "object"
          ? childRef
          : undefined
      ),
    [forwardedRef, childRef]
  );
  let content = child;
  if (
    isValidElement<Record<string, unknown>>(child) &&
    child.type !== Fragment
  ) {
    // Match asChild precedence. The authored child owns attributes, styles
    // compose, and its handler runs before the one injected by the trigger.
    const parentProps: Record<string, unknown> = injected;
    const props = mergeProps(parentProps, child.props);
    for (const [name, value] of Object.entries(parentProps)) {
      if (
        name === "style" &&
        typeof value === "object" &&
        typeof child.props.style === "object"
      ) {
        props.style = { ...value, ...child.props.style };
      }
      if (
        /^on[A-Z]/.test(name) &&
        typeof value === "function" &&
        typeof child.props[name] === "function"
      ) {
        props[name] = chain(child.props[name], value);
      }
    }
    content = cloneElement(child, { ...props, ref });
  }
  return target
    ? createElement(AnimationTarget.Provider, { value: anchor }, content)
    : content;
});

export type PlayerProgressProps = Partial<PlaybackSource> & {
  $timeline?: boolean;
};
