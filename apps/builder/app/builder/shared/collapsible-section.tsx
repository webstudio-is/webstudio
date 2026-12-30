import { atom } from "nanostores";
import { useStore } from "@nanostores/react";
import {
  Flex,
  Collapsible,
  SectionTitle,
  SectionTitleLabel,
  SectionTitleButton,
  Separator,
  css,
  cssVar,
  theme,
} from "@webstudio-is/design-system";
import {
  createContext,
  cloneElement,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { PlusIcon } from "@webstudio-is/icons";
import type { Simplify } from "type-fest";

type Label = string;

const sectionStyle = css({
  variants: {
    background: {
      true: {
        background: cssVar("--background-primary"),
        "[data-floating-panel] &": {
          background: cssVar("--background-floating"),
        },
      },
    },
    sticky: {
      true: { position: "sticky", bottom: 0, zIndex: 1 },
    },
    stickyHeader: {
      true: {
        "& > [data-focus-scope-start] + [data-state]": {
          position: "sticky",
          top: 0,
          zIndex: 1,
          background: cssVar("--background-primary"),
        },
        "[data-floating-panel] & > [data-focus-scope-start] + [data-state]": {
          background: cssVar("--background-floating"),
        },
      },
    },
  },
});

type State = {
  [label: string]: boolean;
};

// Preserves the open/close state even when component gets unmounted
const $state = atom<State>({});

type HandleOpenState = (
  label: Label,
  isOpenForced?: boolean
) => [boolean, (value: boolean) => void];

const CollapsibleSectionContext = createContext<
  | undefined
  | {
      handleOpenState: HandleOpenState;
      sectionBackground: boolean;
      stickyHeaders: boolean;
      collapsible: boolean;
    }
>(undefined);

export const CollapsibleProvider = ({
  children,
  accordion,
  initialOpen,
  sectionBackground = false,
  stickyHeaders = false,
  collapsible = true,
}: {
  children: ReactNode;
  accordion?: boolean;
  initialOpen?: Label;
  sectionBackground?: boolean;
  stickyHeaders?: boolean;
  collapsible?: boolean;
}) => {
  const state = useStore($state);
  useEffect(() => {
    const nextState = { ...$state.get() };

    if (initialOpen === "*") {
      for (const key in nextState) {
        nextState[key] = true;
      }
      $state.set(nextState);
      return;
    }

    if (accordion) {
      for (const key in nextState) {
        nextState[key] = false;
      }
    }

    if (initialOpen) {
      nextState[initialOpen] = true;
    }
    $state.set(nextState);
  }, [accordion, initialOpen]);

  const handleOpenState: HandleOpenState = useCallback(
    (label, isOpenForced) => {
      const nextState = { ...state };
      if (nextState[label] === undefined) {
        nextState[label] = accordion ? false : true;
      }

      const setIsOpen = (isOpen: boolean) => {
        if (accordion) {
          for (const key in nextState) {
            nextState[key] = false;
          }
        }
        nextState[label] = isOpen;
        $state.set(nextState);
      };

      return [isOpenForced ?? nextState[label], setIsOpen];
    },
    [state, accordion]
  );

  return (
    <CollapsibleSectionContext.Provider
      value={{ handleOpenState, sectionBackground, stickyHeaders, collapsible }}
    >
      {children}
    </CollapsibleSectionContext.Provider>
  );
};

export const useOpenState: HandleOpenState = (label, isOpen) => {
  const context = useContext(CollapsibleSectionContext);
  const localState = useState(isOpen ?? true);
  if (context === undefined) {
    return localState;
  }
  return context.handleOpenState(label, isOpen);
};

type CollapsibleSectionBaseProps = {
  trigger?: ReactNode;
  children: ReactNode;
  fullWidth?: boolean;
  showSeparator?: boolean;
  label?: string;
  isOpen?: boolean;
  onOpenChange?: (value: boolean) => void;
  sticky?: boolean;
  collapsible?: boolean;
};

const NestedSectionContext = createContext(false);

export const CollapsibleSectionRoot = ({
  label,
  trigger,
  children,
  fullWidth = false,
  showSeparator = true,
  isOpen,
  onOpenChange,
  sticky,
  collapsible,
}: CollapsibleSectionBaseProps) => {
  const {
    sectionBackground = false,
    stickyHeaders = false,
    collapsible: sectionsCollapsible = true,
  } = useContext(CollapsibleSectionContext) ?? {};
  const nested = useContext(NestedSectionContext);
  const canCollapse = collapsible ?? (nested || sectionsCollapsible);
  let title = trigger ?? (
    <SectionTitle>
      <SectionTitleLabel>{label ?? ""}</SectionTitleLabel>
    </SectionTitle>
  );
  if (
    !canCollapse &&
    isValidElement<ComponentProps<typeof SectionTitle>>(title) &&
    title.type === SectionTitle
  ) {
    title = cloneElement(title, { collapsible: false, "data-state": "open" });
  }
  return (
    <Collapsible.Root
      defaultOpen
      open={canCollapse ? isOpen : true}
      onOpenChange={onOpenChange}
      className={sectionStyle({
        background: sectionBackground,
        sticky,
        stickyHeader: stickyHeaders,
      })}
    >
      {canCollapse ? (
        <Collapsible.Trigger asChild>{title}</Collapsible.Trigger>
      ) : (
        title
      )}

      <Collapsible.Content asChild>
        <Flex
          gap="2"
          direction="column"
          css={{
            pb: theme.panel.paddingBlock,
            px: fullWidth ? 0 : theme.panel.paddingInline,
            paddingTop: 0,
            "&:empty": { display: "none" },
          }}
        >
          <NestedSectionContext.Provider value={true}>
            {children}
          </NestedSectionContext.Provider>
        </Flex>
      </Collapsible.Content>
      {showSeparator && <Separator />}
    </Collapsible.Root>
  );
};

type CollapsibleSectionProps = Simplify<
  Omit<CollapsibleSectionBaseProps, "onOpenChange"> & {
    label: Label;
  }
>;

export const CollapsibleSection = (props: CollapsibleSectionProps) => {
  const [isOpen, setIsOpen] = useOpenState(props.label, props.isOpen);
  return (
    <CollapsibleSectionRoot
      {...props}
      isOpen={isOpen}
      onOpenChange={setIsOpen}
    />
  );
};

export const CollapsibleSectionWithAddButton = ({
  onAdd,
  hasItems = true,
  ...props
}: Omit<CollapsibleSectionProps, "trigger" | "categoryProps"> & {
  onAdd?: () => void;

  /**
   * If set to `true`, dots aren't shown,
   * but still affects how isOpen is treated and whether onAdd is called on open.
   */
  hasItems?: boolean | ComponentProps<typeof SectionTitle>["dots"];
}) => {
  const [isOpen, setIsOpen] = useOpenState(props.label, props.isOpen);

  const isEmpty =
    hasItems === false || (Array.isArray(hasItems) && hasItems.length === 0);

  // If it's open but empty, we want it to look as closed
  const isOpenFinal = isOpen && isEmpty === false;

  return (
    <CollapsibleSectionRoot
      {...props}
      isOpen={isOpenFinal}
      onOpenChange={(nextIsOpen) => {
        setIsOpen(nextIsOpen);
        if (isEmpty) {
          onAdd?.();
        }
      }}
      trigger={
        <SectionTitle
          dots={Array.isArray(hasItems) ? hasItems : []}
          suffix={
            onAdd ? (
              <SectionTitleButton
                prefix={<PlusIcon />}
                onClick={() => {
                  if (isOpenFinal === false) {
                    setIsOpen(true);
                  }
                  onAdd();
                }}
              />
            ) : undefined
          }
        >
          <SectionTitleLabel>{props.label}</SectionTitleLabel>
        </SectionTitle>
      }
    />
  );
};
