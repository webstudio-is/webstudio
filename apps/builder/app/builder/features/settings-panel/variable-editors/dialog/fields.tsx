import { useStore } from "@nanostores/react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { AlertIcon } from "@webstudio-is/icons";
import {
  Combobox,
  cssVar,
  Flex,
  Grid,
  InputErrorsTooltip,
  Label,
  ProChip,
  Select,
  Tooltip,
} from "@webstudio-is/design-system";
import { type DataSource } from "@webstudio-is/sdk";
import {
  findAvailableVariables,
  systemResourceDescriptions,
  findUnsetVariableNames,
} from "@webstudio-is/project-build/runtime";
import { validateDataVariableName } from "~/builder/shared/data-variable-utils";
import { $permissions, $selectedInstance } from "~/shared/nano-states";
import {
  $dataSources,
  $instances,
  $props,
  $resources,
} from "~/shared/sync/data-stores";
import type { VariableType } from "../shared/variable-types";

export const VariableShadowWarning = ({
  scopeInstanceId,
  name,
  editing,
}: {
  scopeInstanceId?: string;
  name: string;
  editing?: boolean;
}) => {
  const instances = useStore($instances);
  const dataSources = useStore($dataSources);
  if (!scopeInstanceId) {
    return null;
  }
  const shadowed = findAvailableVariables({
    startingInstanceId: scopeInstanceId,
    instances,
    dataSources: new Map(
      [...dataSources].filter(
        ([, source]) => source.scopeInstanceId !== scopeInstanceId
      )
    ),
  }).find(
    (source) =>
      source.scopeInstanceId !== scopeInstanceId && source.name === name
  );
  if (!shadowed) {
    return null;
  }
  const instance = instances.get(shadowed.scopeInstanceId ?? "");
  const ancestor = instance?.label ?? instance?.component ?? "an ancestor";
  return (
    <Tooltip
      content={
        editing
          ? `This name shadows a variable from ${ancestor}. Both variables are allowed.`
          : `This variable shadows ${name} from ${ancestor}. Delete the local variable to reveal it.`
      }
    >
      <AlertIcon color={cssVar("--foreground-warning")} />
    </Tooltip>
  );
};

export const NameField = ({
  variable,
  defaultValue,
  value: controlledValue,
  onChange: onControlledChange,
}: {
  variable: undefined | DataSource;
  defaultValue: string;
  value?: string;
  onChange?: (value: string) => void;
}) => {
  const ref = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const nameId = useId();
  const scopeInstanceId =
    variable?.scopeInstanceId ?? $selectedInstance.get()?.id;
  const validateName = useCallback(
    (value: string) => {
      const error = validateDataVariableName(
        value,
        variable?.id,
        scopeInstanceId
      );
      return error?.message ?? "";
    },
    [variable, scopeInstanceId]
  );
  const [localValue, setLocalValue] = useState(defaultValue);
  const value = controlledValue ?? localValue;
  const setValue = (newValue = "") => {
    ref.current?.setCustomValidity(validateName(newValue));
    setLocalValue(newValue);
    onControlledChange?.(newValue);
    setError("");
  };
  useEffect(() => {
    ref.current?.setCustomValidity(validateName(value));
  }, [value, validateName]);
  return (
    <Grid gap={1}>
      <Flex gap="1" align="center">
        <Label htmlFor={nameId}>Name</Label>
        <VariableShadowWarning
          scopeInstanceId={scopeInstanceId}
          name={value}
          editing
        />
      </Flex>
      <InputErrorsTooltip errors={error ? [error] : undefined}>
        <Combobox<string>
          inputRef={ref}
          name="name"
          id={nameId}
          color={error ? "error" : undefined}
          itemToString={(item) => item ?? ""}
          getDescription={() => (
            <>
              Enter a new variable or select
              <br />
              a variable that has been used
              <br />
              in expressions but not yet created
            </>
          )}
          getItems={() => {
            // find unset variables for variable instance
            // and fallback to selected instance for new variables
            const scopeInstanceId =
              variable?.scopeInstanceId ?? $selectedInstance.get()?.id;
            if (scopeInstanceId === undefined) {
              return [];
            }
            return findUnsetVariableNames({
              startingInstanceId: scopeInstanceId,
              instances: $instances.get(),
              props: $props.get(),
              dataSources: $dataSources.get(),
              resources: $resources.get(),
            });
          }}
          value={value}
          onItemSelect={setValue}
          onChange={setValue}
          onBlur={() => ref.current?.checkValidity()}
          onInvalid={(event) => setError(event.currentTarget.validationMessage)}
        />
      </InputErrorsTooltip>
    </Grid>
  );
};

export const TypeField = ({
  value,
  onChange,
  disabled,
}: {
  value: VariableType;
  disabled?: boolean;
  onChange: (value: VariableType) => void;
}) => {
  const { allowDynamicData } = useStore($permissions);
  const getResourceTypeLabel = (label: string) => (
    <Flex direction="row" gap="2" align="center">
      {label}
      {allowDynamicData === false && <ProChip>Pro</ProChip>}
    </Flex>
  );
  const optionsList: Array<{
    value: VariableType;
    label: ReactNode;
    description: string;
  }> = [
    {
      value: "string",
      label: "String",
      description: "Any alphanumeric text.",
    },
    {
      value: "number",
      label: "Number",
      description: "Any number, can be used in math expressions.",
    },
    {
      value: "boolean",
      label: "Boolean",
      description: "A boolean is a true/false switch.",
    },
    {
      value: "json",
      label: "JSON",
      description: "Any JSON value",
    },
    {
      value: "resource",
      label: getResourceTypeLabel("REST resource"),
      description:
        "A REST resource is a configuration for secure data fetching. You can safely use secrets in any field.",
    },
    {
      value: "graphql-resource",
      label: getResourceTypeLabel("GraphQL resource"),
      description:
        "A GraphQL resource is a configuration for secure data fetching with GraphQL. You can safely use secrets in any field.",
    },
    {
      value: "assets-resource",
      label: getResourceTypeLabel("Assets resource"),
      description: systemResourceDescriptions["assets-resource"],
    },
    {
      value: "email-resource",
      label: getResourceTypeLabel("Email resource"),
      description:
        "Send a plain-text email through Webstudio Cloud when a Form is submitted.",
    },
    {
      value: "sitemap-resource",
      label: getResourceTypeLabel("Sitemap resource"),
      description: systemResourceDescriptions["sitemap-resource"],
    },
    {
      value: "current-date-resource",
      label: getResourceTypeLabel("Current date resource"),
      description: systemResourceDescriptions["current-date-resource"],
    },
  ];
  const options = new Map(optionsList.map((option) => [option.value, option]));

  return (
    <Grid gap="1">
      <Label>Type</Label>
      <Select
        options={Array.from(options.keys())}
        getLabel={(option: VariableType) => options.get(option)?.label}
        getDescription={(option) => options.get(option)?.description}
        value={value}
        name="type"
        disabled={disabled}
        onChange={onChange}
      />
    </Grid>
  );
};
