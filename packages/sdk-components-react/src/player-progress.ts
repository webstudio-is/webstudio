import { chain, mergeProps, mergeRefs } from "@react-aria/utils";
import {
  createJsonStringifyProxy,
  getPropRowField,
  getObjectPropPath,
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
import { atom, onStart, onStop, type ReadableAtom } from "nanostores";
import { playerPropertyFields } from "./player-meta";
import { numberRange } from "./player-range";

type PlaybackSource = {
  $progress: Pick<ReadableAtom<number | undefined>, "subscribe">;
  $visible: Pick<ReadableAtom<boolean>, "subscribe">;
};

export type AnimationValues = Record<
  string,
  {
    progress: number | undefined;
    currentIteration: number | undefined;
    overallProgress: number | undefined;
    playState: AnimationPlayState | undefined;
  }
>;

// Keep the store lifecycle in the binding consumer. Pages that only play
// animations don't need to load it or create a store per target.
const createAnimationStore = (
  element: Element,
  observe: (visibleTarget: Element, reset: () => void) => () => void
) => {
  const $values = atom<AnimationValues | undefined>();
  const reset = () => $values.set(undefined);
  let unobserve: (() => void) | undefined;
  onStart($values, () => {
    // A display: contents wrapper has no box for IntersectionObserver.
    let visibleTarget = element;
    while (
      visibleTarget.parentElement &&
      getComputedStyle(visibleTarget).display === "contents"
    ) {
      visibleTarget = visibleTarget.parentElement;
    }
    unobserve = observe(visibleTarget, reset);
  });
  onStop($values, () => {
    unobserve?.();
    reset();
  });
  return $values;
};

export type AnimationStoreFactory = typeof createAnimationStore;

type AnimationGroup = {
  subscribeValues?: (
    element: Element,
    listener: (values?: AnimationValues) => void,
    createStore: AnimationStoreFactory
  ) => () => void;
  parent?: AnimationGroup;
  instanceId?: string;
  empty?: boolean;
  connect: (element: Element, entryName?: string) => PlaybackSource;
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
    groups: string[];
    children: (values: (AnimationValues | undefined)[]) => ReactNode;
  }
>(({ target, groups, children, ...injected }, forwardedRef) => {
  const parent = useContext(AnimationTarget);
  const group = useContext(AnimationGroupContext);
  const [element, setElement] = useState<Element | null>(null);
  // Resolve from the consumer when possible. A structural parent can ignore
  // its ref, and a portal can place a consumer outside the group altogether.
  const anchor = element ?? (target ? null : parent);
  const [values, setValues] = useState<(AnimationValues | undefined)[]>([]);
  const groupIds = JSON.stringify(groups);
  useEffect(() => {
    const ids: string[] = JSON.parse(groupIds);
    if (!anchor || !group || !ids.length) {
      return;
    }
    const cleanups = ids.map((id, index) => {
      const source = resolveGroup(group, id);
      return source?.subscribeValues?.(
        anchor,
        (value) => {
          setValues((previous) => {
            if (previous[index] === value) {
              return previous;
            }
            const next = previous.slice();
            next[index] = value;
            return next;
          });
        },
        createAnimationStore
      );
    });
    return () => {
      cleanups.forEach((cleanup) => cleanup?.());
      setValues([]);
    };
  }, [anchor, group, groupIds]);
  // Generated JSX uses a fragment for conditional rendering. Forward the
  // props and refs added by asChild triggers and playback wrappers to its child.
  const rendered = children(
    useMemo(
      () =>
        values.map(
          (value) =>
            value && createJsonStringifyProxy(value, { readOnly: true })
        ),
      [values]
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

export type PlayerSettings = {
  group?: string;
  animation?: string;
  timeline?: boolean;
};

export const resolveGroup = (
  group: AnimationGroup | undefined,
  selection: string | undefined
) => {
  if (!selection || selection === "none") {
    return;
  }
  while (group && selection !== "nearest" && group.instanceId !== selection) {
    group = group.parent;
  }
  return group?.empty ? undefined : group;
};

export type PlayerProgressProps = Partial<PlaybackSource> & {
  $timeline?: boolean;
};

export const subscribeToTimeline = ({
  $progress,
  start,
  end,
  update,
}: Pick<PlaybackSource, "$progress"> & {
  start: unknown;
  end: unknown;
  update: (value: number) => void;
}) => {
  const apply = numberRange(start, end, update);
  if (!apply) {
    return;
  }
  return $progress.subscribe((progress) => {
    apply(Math.min(1, Math.max(0, progress ?? 0)));
  });
};

export const subscribeToPlayback = ({
  $progress,
  $visible,
  legacy = false,
  play,
  pause,
  reset,
}: PlaybackSource & {
  legacy?: boolean;
  play: () => void;
  pause: () => void;
  reset?: () => void;
}) => {
  let playing = false;
  let visible = false;
  const resetIfHidden = () => {
    if (!playing && !visible) {
      reset?.();
    }
  };
  const unobserve =
    reset &&
    $visible.subscribe((value) => {
      visible = value;
      resetIfHidden();
    });
  const unsubscribe = $progress.subscribe((progress) => {
    // Saved Video Animation wrappers start on their first notification,
    // including the initial undefined progress, and allow easing overshoot.
    const active = legacy
      ? !playing || (progress !== undefined && progress !== 0 && progress !== 1)
      : progress !== undefined && progress > 0 && progress < 1;
    if (active === playing) {
      return;
    }
    playing = active;
    if (playing) {
      play();
    } else {
      pause();
      resetIfHidden();
    }
  });
  return () => {
    unsubscribe();
    unobserve?.();
  };
};

export type PlayerProperty = {
  name?: string;
  group?: string;
  animation?: string;
  start?: unknown;
  end?: unknown;
  value?: unknown;
};

// Connection fields are passed next to the projected property object.
// Consume only declared fields so other attributes reach the wrapper.
export const takePlayerProperties = (
  props: object,
  namespace: string,
  {
    includeValue = false,
    nameFromPath = (path) => (path.length === 1 ? path[0] : undefined),
  }: {
    includeValue?: boolean;
    nameFromPath?: (path: string[]) => string | undefined;
  } = {}
) => {
  const meta = { rowFields: playerPropertyFields };
  const rows = new Map<string, PlayerProperty>();
  for (const [key, value] of Object.entries(props)) {
    const field = getPropRowField(key, namespace, meta);
    if (!field || (!includeValue && field.field === "value")) {
      continue;
    }
    Reflect.deleteProperty(props, key);
    if (field.field === "object") {
      continue;
    }
    const property = rows.get(field.prefix) ?? {};
    if (field.field === "path") {
      const path = getObjectPropPath(value);
      if (path) {
        property.name = nameFromPath(path);
      }
    } else if (
      ["value", "start", "end"].includes(field.field) ||
      typeof value === "string"
    ) {
      Object.assign(property, { [field.field]: value });
    }
    rows.set(field.prefix, property);
  }
  return [...rows.values()];
};
