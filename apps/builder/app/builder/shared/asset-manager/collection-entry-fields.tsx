import {
  collectionEntryFieldClearValue,
  getCollectionNumberBounds,
  type CollectionField,
  type ContentCollectionConfig,
} from "@webstudio-is/content-engine";
import {
  Grid,
  InputField,
  NumberField,
  ResettableLabel,
  ToggleGroup,
  ToggleGroupButton,
  Text,
  TextArea,
  theme,
} from "@webstudio-is/design-system";

const optionalBooleanOptions = [
  { value: "unset", label: "Not set" },
  { value: "true", label: "Yes" },
  { value: "false", label: "No" },
] as const;

/** The same field controls for creation and editing; callers own persistence. */
export const CollectionEntryFields = ({
  config,
  values,
  errors = [],
  disabled = false,
  onChange,
  onReset,
  readOnlySlug = false,
}: {
  config: ContentCollectionConfig;
  values: Readonly<Record<string, unknown>>;
  errors?: readonly { fieldKey?: string; message: string }[];
  disabled?: boolean;
  readOnlySlug?: boolean;
  onChange: (field: CollectionField, value: unknown) => void;
  onReset: (field: CollectionField) => void;
}) => (
  <>
    {config.fields.map((field) => {
      const value = values[field.key];
      const hasValue =
        value !== "" &&
        value !== undefined &&
        value !== collectionEntryFieldClearValue;
      const id = `collection-entry-${field.key}`;
      const error = errors.find((issue) => issue.fieldKey === field.key);
      const hasFieldError = error !== undefined;
      const errorId = hasFieldError ? `${id}-error` : undefined;
      const booleanField = field.type === "boolean";
      const inputProps = {
        id,
        required: field.required,
        "aria-required": field.required,
        "aria-describedby": errorId,
        "aria-invalid": hasFieldError || undefined,
        disabled: disabled || (readOnlySlug && field.key === config.slugField),
      };
      return (
        <Grid
          key={field.key}
          gap={1}
          css={{
            gridTemplateColumns: booleanField ? "1fr auto" : undefined,
            alignItems: "center",
          }}
        >
          <ResettableLabel
            htmlFor={id}
            color={hasValue ? "local" : "default"}
            disabled={
              disabled || (readOnlySlug && field.key === config.slugField)
            }
            onReset={hasValue ? () => onReset(field) : undefined}
            description={field.description}
          >
            {field.label}
            {field.required ? " *" : ""}
          </ResettableLabel>
          {booleanField ? (
            <ToggleGroup
              id={id}
              type="single"
              aria-label={field.label}
              aria-describedby={errorId}
              aria-invalid={hasFieldError || undefined}
              value={
                value === true ? "true" : value === false ? "false" : "unset"
              }
              disabled={
                disabled || (readOnlySlug && field.key === config.slugField)
              }
              onValueChange={(value) =>
                value === "unset"
                  ? onReset(field)
                  : onChange(field, value === "true")
              }
            >
              {optionalBooleanOptions
                .filter(({ value }) => !field.required || value !== "unset")
                .map(({ value, label }) => (
                  <ToggleGroupButton
                    key={value}
                    value={value}
                    css={{
                      width: "auto",
                      paddingInline: theme.spacing[3],
                    }}
                  >
                    {label}
                  </ToggleGroupButton>
                ))}
            </ToggleGroup>
          ) : field.control === "textarea" ? (
            <TextArea
              {...inputProps}
              value={typeof value === "string" ? value : ""}
              onChange={(value) => onChange(field, value)}
            />
          ) : field.type === "number" || field.type === "integer" ? (
            <NumberField
              {...inputProps}
              {...getCollectionNumberBounds(field)}
              step={field.type === "integer" ? 1 : "any"}
              clampOnCommit={false}
              color={hasFieldError ? "error" : undefined}
              value={hasValue ? Number(value) : ""}
              onValueChange={(value) =>
                value === "" ? onReset(field) : onChange(field, String(value))
              }
            />
          ) : (
            <InputField
              {...inputProps}
              color={hasFieldError ? "error" : undefined}
              value={String(value ?? "")}
              onChange={(event) => onChange(field, event.target.value)}
            />
          )}
          {hasFieldError && (
            <Text
              id={errorId}
              role="alert"
              color="destructive"
              css={{ gridColumn: "1 / -1" }}
            >
              {error.message}
            </Text>
          )}
        </Grid>
      );
    })}
  </>
);
