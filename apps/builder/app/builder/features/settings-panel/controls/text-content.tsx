import { useMemo } from "react";
import { useStore } from "@nanostores/react";
import { computed } from "nanostores";
import {
  cssVar,
  DialogClose,
  DialogMaximize,
  DialogTitle,
  DialogTitleActions,
  Flex,
  Text,
  Tooltip,
  toast,
} from "@webstudio-is/design-system";
import {
  codeTextDefaultLanguage,
  type ExpressionBindingMode,
  type Instance,
} from "@webstudio-is/sdk";
import { AlertIcon } from "@webstudio-is/icons";
import { $instances } from "~/shared/sync/data-stores";
import {
  getEditableTextTarget,
  validatePrimitiveValue,
} from "@webstudio-is/project-build/runtime";
import { useDraftValue } from "~/builder/shared/use-draft-value";
import { BindableExpressionControl } from "~/builder/shared/bindable-expression";
import { executeRuntimeMutation } from "~/shared/instance-utils/data";
import { CodeEditor } from "~/shared/code-editor";
import { type ControlProps, VerticalLayout } from "../shared";
import { FieldLabel, useIsBindingResetForbidden } from "../property-label";
import { useBindableControl } from "./use-bindable-control";
import { evaluateExpressionWithinScope } from "~/builder/shared/evaluate-expression";
import { getTextContentUpdateOperation } from "./text-content-utils";
import { useCodeTextLanguageSupport } from "./code";
import { parseError } from "~/shared/error/error-parse";
import { useAsyncValue } from "~/shared/use-async-value";

const useInstance = (instanceId: Instance["id"]) => {
  const $store = useMemo(() => {
    return computed($instances, (instances) => instances.get(instanceId));
  }, [instanceId]);
  return useStore($store);
};

export const TextContent = ({
  instanceId,
  meta,
  computedValue,
  computedProps,
}: ControlProps<"textContent">) => {
  const instance = useInstance(instanceId);
  const languageProp = meta.editor?.languageProp;
  const languageSupport = useCodeTextLanguageSupport(
    languageProp === undefined
      ? undefined
      : (computedProps?.get(languageProp) ?? codeTextDefaultLanguage)
  );
  const childrenCount = instance?.children.length ?? 0;
  const hasChildren = childrenCount > 0;
  const hasMixedContent = childrenCount > 1;
  const target = instance && getEditableTextTarget(instance);
  const child = target?.child ?? { type: "text" as const, value: "" };
  const updateChild = (
    type: "text" | "expression",
    value: string,
    expressionBindingMode?: ExpressionBindingMode
  ) => {
    const operation = getTextContentUpdateOperation({
      instance,
      type,
      value,
      expressionBindingMode,
    });
    if (operation !== undefined) {
      executeRuntimeMutation(operation);
    }
  };
  const resetBindings = async (evaluatedValue: unknown) => {
    if (instance === undefined || target === undefined) {
      return;
    }
    const replacements = (
      await Promise.all(
        instance.children.map(async (child, childIndex) => {
          if (child.type !== "expression") {
            return;
          }
          const value =
            childIndex === target.childIndex
              ? evaluatedValue
              : await evaluateExpressionWithinScope(child.value, binding.scope);
          return { childIndex, expression: child.value, text: String(value) };
        })
      )
    ).filter(
      (replacement): replacement is NonNullable<typeof replacement> =>
        replacement !== undefined
    );
    executeRuntimeMutation({
      id: "instances.setTextContent",
      input: {
        operation: "inlineExpressions",
        instanceId: instance.id,
        replacements,
      },
    });
  };

  const expression =
    child.type === "text" ? JSON.stringify(child.value) : child.value;

  const binding = useBindableControl({
    boundExpression: child.type === "expression" ? child : undefined,
    fallbackExpression: expression,
  });
  const evaluatedChildValue = useAsyncValue(
    () =>
      child.type === "expression"
        ? evaluateExpressionWithinScope(child.value, binding.scope)
        : Promise.resolve(undefined),
    [binding.scope, child],
    undefined
  );
  let displayedValue = computedValue;
  if (hasMixedContent && child.type === "expression") {
    try {
      displayedValue = evaluatedChildValue;
    } catch {
      displayedValue = undefined;
    }
  }
  const localValue = useDraftValue(String(displayedValue ?? ""), (value) => {
    if (child.type === "expression") {
      void binding.writeBoundValue?.(value).catch((error) => {
        toast.error(parseError(error).message);
      });
      return;
    }
    updateChild("text", value);
  });

  const isBindingResetForbidden = useIsBindingResetForbidden();
  const isResetDisabled =
    child.type === "expression" && isBindingResetForbidden;

  return (
    <VerticalLayout
      label={
        <FieldLabel
          description={
            <>
              Plain text content that can be bound to either a variable or a
              resource value.
              {binding.bindingState.overwritable === false && (
                <Flex gap="1">
                  <AlertIcon
                    color={cssVar("--foreground-warning")}
                    style={{ flexShrink: 0 }}
                  />
                  <Text>
                    The value is controlled by an expression and cannot be
                    changed.
                  </Text>
                </Flex>
              )}
            </>
          }
          resettable={hasChildren}
          resetDisabled={isResetDisabled || hasMixedContent}
          onReset={() => {
            executeRuntimeMutation({
              id: "instances.setTextContent",
              input: {
                operation: "reset",
                instanceId,
              },
            });
          }}
        >
          Text Content
        </FieldLabel>
      }
    >
      <BindableExpressionControl
        {...binding}
        value={localValue.value}
        validate={(value) => validatePrimitiveValue(value, "Text content")}
        onChangeValue={(value) => updateChild("text", value)}
        onChangeExpression={(value) =>
          updateChild("expression", value, binding.getExpressionMode(value))
        }
        onRemove={resetBindings}
        renderControl={({ readOnly }) => (
          <Tooltip
            content={binding.fieldError ?? ""}
            open={binding.fieldError === undefined ? false : undefined}
          >
            <CodeEditor
              aria-invalid={binding.fieldError !== undefined || undefined}
              color={binding.fieldError === undefined ? undefined : "error"}
              title={
                <DialogTitle
                  maximizable
                  suffix={
                    <DialogTitleActions>
                      <DialogMaximize />
                      <DialogClose />
                    </DialogTitleActions>
                  }
                >
                  <Text variant="labels">Text content</Text>
                </DialogTitle>
              }
              size="small"
              languageSupport={languageSupport}
              readOnly={readOnly}
              value={localValue.value}
              onChange={localValue.set}
              onChangeComplete={localValue.save}
            />
          </Tooltip>
        )}
      />
    </VerticalLayout>
  );
};
