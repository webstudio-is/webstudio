import { useState } from "react";
import {
  Button,
  cssVar,
  DialogClose,
  DialogMaximize,
  DialogTitle,
  DialogTitleActions,
  Flex,
  SmallIconButton,
  Text,
  Tooltip,
  theme,
} from "@webstudio-is/design-system";
import { InfoCircleIcon } from "@webstudio-is/icons";
import { codeTextDefaultLanguage } from "@webstudio-is/sdk";
import { CodeEditor } from "~/shared/code-editor";
import { useCodeEditorLanguageSupport } from "~/shared/code-editor-base";
import { HtmlCodeEditor } from "~/shared/html-code-editor";
import { BindableExpressionControl } from "~/builder/shared/bindable-expression";
import {
  validateHtmlEmbedCode,
  validatePrimitiveValue,
  type HtmlEmbedCodeError,
} from "@webstudio-is/project-build/runtime";
import { useDraftValue } from "~/builder/shared/use-draft-value";
import {
  type ControlProps,
  VerticalLayout,
  humanizeAttribute,
} from "../shared";
import { PropertyLabel } from "../property-label";
import { useBindableControl } from "./use-bindable-control";
export type CodeIssue = HtmlEmbedCodeError & {
  severity?: "error" | "warning";
};

export type CodeControlBehavior = {
  autoSave?: boolean;
  formatValue: (value: unknown) => string;
  processValue: (
    value: string
  ) =>
    | { success: false; issue: CodeIssue }
    | { success: true; commit: () => void; issue?: CodeIssue }
    | { success: true; value: string; issue?: CodeIssue };
  validateBinding: (value: unknown, label: string) => string | undefined;
  getFixedValue: (
    value: unknown,
    label: string
  ) => { success: true; value: string } | { success: false; message: string };
};

const ErrorInfo = ({
  error,
  onAutoFix,
}: {
  error?: CodeIssue;
  onAutoFix: () => void;
}) => {
  if (error === undefined) {
    return;
  }
  const errorContent = error.expected ? (
    <Flex direction="column" gap="2" css={{ width: theme.spacing[28] }}>
      <Text>{error.message} Do you want us to fix it?</Text>
      <Button
        color="neutral-destructive"
        onClick={() => {
          onAutoFix();
        }}
      >
        Fix automatically
      </Button>
    </Flex>
  ) : (
    <Flex direction="column" gap="2" css={{ width: theme.spacing[28] }}>
      <Text>{error.message}</Text>
    </Flex>
  );

  return (
    <Tooltip content={errorContent} delayDuration={0}>
      <SmallIconButton
        icon={
          <InfoCircleIcon
            color={
              error.severity === "warning"
                ? cssVar("--foreground-warning")
                : cssVar("--foreground-negative")
            }
          />
        }
      />
    </Tooltip>
  );
};

export const CodeControl = ({
  meta,
  prop,
  propName,
  computedValue,
  computedProps,
  onChange,
  behavior,
  allowReplace = true,
}: (ControlProps<"code"> | ControlProps<"codetext">) & {
  allowReplace?: boolean;
  behavior?: CodeControlBehavior;
}) => {
  const [error, setError] = useState<CodeIssue>();
  const metaOverride = {
    ...meta,
    control: "text" as const,
  };
  const lang = meta.control === "code" ? meta.language : undefined;
  const isHtmlCode =
    behavior === undefined && meta.control === "code" && lang === "html";
  const codeTextLanguageSupport = useCodeEditorLanguageSupport(
    meta.control === "codetext"
      ? (computedProps?.get("language") ?? codeTextDefaultLanguage)
      : undefined
  );
  const label = humanizeAttribute(metaOverride.label || propName);
  const editorValue = behavior
    ? behavior.formatValue(computedValue)
    : String(computedValue ?? "");
  const binding = useBindableControl({
    boundExpression: prop?.type === "expression" ? prop : undefined,
    fallbackExpression: JSON.stringify(computedValue),
  });
  const localValue = useDraftValue(
    editorValue,
    (value) => {
      if (binding.bindingState.overwritable === false) {
        return;
      }
      let storedValue = value;

      if (behavior) {
        const result = behavior.processValue(value);
        setError(result.issue);
        if (result.success === false) {
          return;
        }
        if ("commit" in result) {
          result.commit();
          return;
        }
        storedValue = result.value;
      }

      if (isHtmlCode && validateHtmlEmbedCode(value) !== undefined) {
        return;
      }

      onChange({ type: "string", value: storedValue });
    },
    { autoSave: behavior?.autoSave ?? true }
  );

  const errorInfo = isHtmlCode ? undefined : (
    <ErrorInfo
      error={error}
      onAutoFix={() => {
        if (error?.expected) {
          setError(undefined);
          localValue.set(error.expected);
        }
      }}
    />
  );

  const dialogTitle = (
    <DialogTitle
      maximizable
      suffix={
        <DialogTitleActions>
          <DialogMaximize />
          <DialogClose />
        </DialogTitleActions>
      }
    >
      <Flex gap="1" align="center">
        <Text variant="labels">Code editor</Text>
        {errorInfo}
      </Flex>
    </DialogTitle>
  );

  return (
    <VerticalLayout
      label={
        <Flex gap="1" align="center">
          <PropertyLabel
            name={propName}
            deletable={allowReplace}
            readOnly={binding.bindingState.overwritable === false}
          />
          {errorInfo}
        </Flex>
      }
    >
      <BindableExpressionControl
        {...binding}
        showBinding={(allowReplace || binding.bound) && binding.showBinding}
        value={localValue.value}
        validate={(value) =>
          behavior
            ? behavior.validateBinding(value, label)
            : validatePrimitiveValue(value, label)
        }
        onChangeValue={(value) => onChange({ type: "string", value })}
        onChangeExpression={(value) => onChange({ type: "expression", value })}
        onRemove={(value) => {
          if (behavior) {
            const fixedValue = behavior.getFixedValue(value, label);
            if (fixedValue.success === false) {
              setError({
                message: fixedValue.message,
                value: String(value),
              });
              return;
            }
            onChange({ type: "string", value: fixedValue.value });
            return;
          }
          onChange({ type: "string", value: String(value) });
        }}
        renderControl={({ readOnly }) =>
          isHtmlCode ? (
            <HtmlCodeEditor
              context="body"
              title={dialogTitle}
              readOnly={readOnly}
              value={localValue.value}
              onChange={localValue.set}
              onChangeComplete={localValue.save}
            />
          ) : (
            <CodeEditor
              lang={lang}
              languageSupport={codeTextLanguageSupport}
              title={dialogTitle}
              readOnly={readOnly}
              invalid={error !== undefined && error.severity !== "warning"}
              value={localValue.value}
              onChange={(value) => {
                setError(undefined);
                localValue.set(value);
              }}
              onChangeComplete={localValue.save}
            />
          )
        }
      />
    </VerticalLayout>
  );
};
