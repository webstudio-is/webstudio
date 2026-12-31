import { useStore } from "@nanostores/react";
import { type RefObject, useState, useRef, useId } from "react";
import { RefreshIcon } from "@webstudio-is/icons";
import {
  Button,
  Grid,
  Label,
  TextArea,
  DialogClose,
  DialogMaximize,
  DialogTitleActions,
  Tooltip,
} from "@webstudio-is/design-system";
import {
  type DataSource,
  SYSTEM_VARIABLE_ID,
  isAnimationVariableId,
  hasAssetsResourceUrl,
} from "@webstudio-is/sdk";
import { currentDateResourceUrl } from "@webstudio-is/sdk/runtime";
import {
  getVariableDescription,
  isManagedFormParameter,
  systemResourceDescriptions,
  variableDescriptionMaxLength,
} from "@webstudio-is/project-build/runtime";
import { formatValue } from "~/builder/shared/expression-editor";
import {
  $resources,
  $instances,
  $props,
  $pages,
} from "~/shared/sync/data-stores";
import { Row } from "../../shared";
import { canDeleteVariable, VariableMenu } from "../../variable-menu";
import type { PanelApi } from "../shared/variable-panel-api";
import type { VariableType } from "../shared/variable-types";
import type { RefreshStatus } from "../shared/editor-types";
import { prepareVariableEditorValue, variableEditors } from "../index";
import { NameField, TypeField } from "./fields";

export const VariableEditorDialog = ({
  formRef,
  variable,
  onClose,
  onSave,
}: {
  formRef: RefObject<HTMLFormElement>;
  variable?: DataSource;
  onClose: () => void;
  onSave: (saved: boolean) => void;
}) => {
  const editorRef = useRef<undefined | PanelApi>(undefined);
  const isSystemVariable =
    variable?.id === SYSTEM_VARIABLE_ID ||
    isAnimationVariableId(variable?.id) ||
    isManagedFormParameter(variable, $instances.get());
  const [value, setValue] = useState<unknown>(() => {
    if (variable?.type === "variable") {
      if (variable.value.type === "json") {
        return formatValue(variable.value.value);
      }
      return variable.value.value;
    }
  });
  const [name, setName] = useState(variable?.name ?? "");

  const descriptionId = useId();
  const [description, setDescription] = useState(variable?.description ?? "");
  const resources = useStore($resources);
  const [variableType, setVariableType] = useState<VariableType>(() => {
    if (variable?.type === "resource") {
      const resource = resources.get(variable.resourceId);
      if (resource?.control === "system") {
        if (resource.url === JSON.stringify(currentDateResourceUrl)) {
          return "current-date-resource";
        }
        if (hasAssetsResourceUrl(resource)) {
          return "assets-resource";
        }
        return "sitemap-resource";
      }
      if (resource?.control === "graphql") {
        return "graphql-resource";
      }
      if (resource?.control === "email") {
        return "email-resource";
      }
      return "resource";
    }
    if (variable?.type === "parameter") {
      return variable.type;
    }
    if (variable?.type === "variable") {
      const type = variable.value.type;
      if (type === "string" || type === "number" || type === "boolean") {
        return type;
      }
      return "json";
    }
    return "string";
  });

  const resourceDescriptions: Partial<Record<VariableType, string>> =
    systemResourceDescriptions;
  const defaultDescription =
    resourceDescriptions[variableType] ??
    (variable &&
      getVariableDescription({
        variable,
        instances: $instances.get(),
        pages: $pages.get(),
        props: $props.get(),
      }));

  const descriptionTooLong =
    description !== variable?.description &&
    description.length > variableDescriptionMaxLength;
  const updateVariableType = (variableType: VariableType) => {
    setVariableType(variableType);
    setValue((previous: unknown) =>
      prepareVariableEditorValue[variableType](previous)
    );
  };

  const handleSubmit = (formData: FormData) => {
    if (isSystemVariable) {
      return;
    }
    const nameElement = formRef.current?.elements.namedItem("name");
    // make sure only name is valid and allow to save everything else
    // to avoid loosing complex configuration when closed accidentally
    if (
      nameElement instanceof HTMLInputElement &&
      nameElement.checkValidity()
    ) {
      // Older projects can have longer descriptions. Keep the stored text
      // when the user edits another field.
      if (description === variable?.description) {
        formData.delete("description");
      } else if (descriptionTooLong) {
        formRef.current?.reportValidity();
        onSave(false);
        return;
      }
      const saved = editorRef.current?.save(formData);
      onSave(saved !== false);
      // close popover whenever new variable is created
      // to prevent creating duplicated variable
      if (variable === undefined && saved !== false) {
        onClose();
      }
    }
  };

  const Editor = variableEditors[variableType];
  const descriptionField = (
    <Row>
      <Grid gap={1}>
        <Label htmlFor={descriptionId}>Description</Label>
        <TextArea
          readOnly={isSystemVariable}
          id={descriptionId}
          name="description"
          maxLength={variableDescriptionMaxLength}
          autoGrow
          maxRows={isSystemVariable ? undefined : 5}
          value={
            isSystemVariable ? (defaultDescription ?? description) : description
          }
          placeholder={variable?.description ? undefined : defaultDescription}
          onInput={({ currentTarget }) => {
            if (currentTarget.validity.tooLong) {
              currentTarget.reportValidity();
            }
          }}
          onChange={setDescription}
        />
      </Grid>
    </Row>
  );
  const commonFields = (
    <>
      <Row>
        <NameField
          variable={variable}
          defaultValue={variable?.name ?? ""}
          value={name}
          onChange={setName}
        />
      </Row>
      {variable && descriptionField}
      {variableType !== "parameter" && (
        <Row>
          <TypeField
            value={variableType}
            onChange={updateVariableType}
            disabled={descriptionTooLong}
          />
        </Row>
      )}
    </>
  );
  const titleActions = ({
    onRefresh,
    refreshStatus = "idle",
  }: {
    onRefresh?: () => void;
    refreshStatus?: RefreshStatus;
  } = {}) => (
    <DialogTitleActions>
      {variable && (
        <VariableMenu
          variable={variable}
          size="header"
          includePaste={false}
          canDelete={!isSystemVariable && canDeleteVariable(variable)}
          onDelete={onClose}
          onRefresh={onRefresh}
        />
      )}
      {onRefresh && (
        <Tooltip content="Refresh resource data" side="bottom">
          <Button
            type="button"
            aria-label="Refresh resource data"
            prefix={<RefreshIcon />}
            color="ghost"
            disabled={refreshStatus === "refreshing"}
            onClick={onRefresh}
          />
        </Tooltip>
      )}
      <DialogMaximize />
      <DialogClose />
    </DialogTitleActions>
  );

  return (
    <Editor
      key={variableType}
      ref={editorRef}
      variable={variable}
      formRef={formRef}
      onSubmit={handleSubmit}
      disabled={isSystemVariable}
      commonFields={commonFields}
      trailingFields={variable === undefined && descriptionField}
      title={variable ? "Edit variable" : "New variable"}
      titleActions={titleActions}
      value={value}
      onValueChange={setValue}
      variableType={variableType}
    />
  );
};

export const __testing__ = {
  NameField,
  TypeField,
};
