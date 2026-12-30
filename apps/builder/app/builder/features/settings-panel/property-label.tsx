import { micromark } from "micromark";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { computed } from "nanostores";
import { useStore } from "@nanostores/react";
import {
  cssVar,
  Flex,
  ResettableLabel,
  Text,
} from "@webstudio-is/design-system";
import { AlertIcon } from "@webstudio-is/icons";
import type { Prop, PropMeta } from "@webstudio-is/sdk";
import { executeRuntimeMutation } from "~/shared/instance-utils/data";
import {
  $authPermit,
  $isContentMode,
  $selectedInstance,
  $selectedInstanceSelector,
  $instancePropOptions,
} from "~/shared/nano-states";
import { getPropIdsToDelete } from "@webstudio-is/project-build/runtime";
import { $props } from "~/shared/sync/data-stores";
import { $selectedInstancePropsMetas, humanizeAttribute } from "./shared";

export const useIsBindingResetForbidden = () => {
  const isContentMode = useStore($isContentMode);
  const authPermit = useStore($authPermit);
  return isContentMode || authPermit === "edit";
};

const usePropMeta = (name: string) => {
  const store = useMemo(() => {
    return computed($selectedInstancePropsMetas, (propsMetas) =>
      propsMetas.get(name)
    );
  }, [name]);
  return useStore(store);
};

const $selectedInstanceProps = computed(
  [$selectedInstance, $props],
  (instance, props) => {
    const instanceProps = new Map<Prop["name"], Prop>();
    for (const prop of props.values()) {
      if (prop.instanceId === instance?.id) {
        instanceProps.set(prop.name, prop);
      }
    }
    return instanceProps;
  }
);

const useProp = (name: string) => {
  const store = useMemo(() => {
    return computed([$selectedInstanceProps], (selectedInstanceProps) =>
      selectedInstanceProps.get(name)
    );
  }, [name]);
  return useStore(store);
};

export const __testing__ = {
  getPropIdsToDelete,
};

const deleteProp = (name: string) => {
  const instance = $selectedInstance.get();
  if (instance === undefined) {
    return;
  }
  executeRuntimeMutation({
    id: "instances.deleteProps",
    input: {
      deletions: [{ instanceId: instance.id, name }],
    },
  });
};

const hasDefault = (meta: PropMeta): boolean =>
  meta.defaultValue !== undefined ||
  (meta.control === "object" &&
    Object.values(meta.properties).some(hasDefault));

const useIsResettable = (name: string) => {
  const store = useMemo(() => {
    return computed(
      [
        $selectedInstancePropsMetas,
        $selectedInstanceSelector,
        $instancePropOptions,
      ],
      (metas, selector, options) => {
        const meta = metas.get(name);
        const discovered = selector && options.get(selector.join(","))?.[name];
        return (
          (meta !== undefined && hasDefault(meta)) ||
          discovered?.value !== undefined ||
          discovered?.properties !== undefined
        );
      }
    );
  }, [name]);
  return useStore(store);
};

export const PropertyLabelContext = createContext<
  { label: string; description?: string; hasDefault?: boolean } | undefined
>(undefined);

export const PropertyLabel = ({
  id,
  name,
  metaName = name,
  readOnly,
  deletable = true,
  onDelete,
}: {
  id?: string;
  name: string;
  metaName?: string;
  readOnly?: boolean;
  deletable?: boolean;
  onDelete?: () => void;
}) => {
  const propMeta = usePropMeta(metaName);
  const prop = useProp(name);
  const descriptionStore = useMemo(
    () =>
      computed(
        [$selectedInstanceSelector, $instancePropOptions],
        (selector, options) =>
          selector
            ? options.get(selector.join(","))?.[metaName]?.description
            : undefined
      ),
    [metaName]
  );
  const description = useStore(descriptionStore);
  const context = useContext(PropertyLabelContext);
  const label = context?.label ?? propMeta?.label ?? humanizeAttribute(name);
  // not existing properties cannot be deleted
  const isDeletable = prop !== undefined;
  const isResettable = useIsResettable(metaName) || context?.hasDefault;
  const isBindingResetForbidden = useIsBindingResetForbidden();
  const canDelete =
    deletable &&
    isDeletable &&
    !(prop?.type === "expression" && isBindingResetForbidden);
  const handleDelete = () => {
    if (onDelete === undefined) {
      deleteProp(name);
      return;
    }
    onDelete();
  };
  return (
    <ResettableLabel
      id={id}
      color={prop ? "local" : "default"}
      onReset={canDelete ? handleDelete : undefined}
      resetLabel={isResettable ? "Reset value" : "Delete property"}
      content={
        <>
          <Text variant="titles">{label}</Text>
          {(context?.description ?? propMeta?.description) && (
            <Text>{context?.description ?? propMeta?.description}</Text>
          )}
          {description && <Text>{description}</Text>}
          {readOnly && (
            <Flex gap="1">
              <AlertIcon
                color={cssVar("--foreground-warning")}
                style={{ flexShrink: 0 }}
              />
              <Text>
                The value is controlled by an expression and cannot be changed.
              </Text>
            </Flex>
          )}
        </>
      }
    >
      {label}
    </ResettableLabel>
  );
};

export const FieldLabel = ({
  htmlFor,
  description,
  resettable = false,
  resetDisabled = false,
  resetLabel,
  onReset,
  children,
}: {
  htmlFor?: string;
  description?: string | ReactNode;
  resettable?: boolean;
  resetDisabled?: boolean;
  resetLabel?: string;
  onReset?: () => void;
  children: string;
}) => (
  <ResettableLabel
    htmlFor={htmlFor}
    color={resettable ? "local" : "default"}
    onReset={resettable ? onReset : undefined}
    resetDisabled={resetDisabled}
    resetLabel={resetLabel}
    description={
      typeof description === "string" ? (
        <Text
          css={{ "> *": { marginTop: 0 } }}
          dangerouslySetInnerHTML={{ __html: micromark(description) }}
        />
      ) : (
        description
      )
    }
  >
    {children}
  </ResettableLabel>
);
