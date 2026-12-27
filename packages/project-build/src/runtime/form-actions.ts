import { isFormSubmission, maxFormActions } from "@webstudio-is/sdk";
import type { BuilderState } from "../state/builder-state";
import { applyBuilderPatchTransactions } from "../state/patch";
import {
  throwBuilderRuntimeError,
  throwBuilderValidationError,
} from "./errors";
import type { BuilderRuntimeMutation } from "./mutation";

export const formActionExample = [{ dataSourceId: "resource-data-source-id" }];

/** Check Form-owned props in a planned mutation, regardless of how they were authored. */
const validateFormActionMutation = (
  state: BuilderState,
  mutation: BuilderRuntimeMutation,
  operationId: string
) => {
  const propChanges = mutation.payload.filter(
    (change) => change.namespace === "props" && change.patches.length > 0
  );
  if (propChanges.length === 0) {
    return;
  }
  const changedPropIds = new Set<string>();
  let replacesAllProps = false;
  for (const change of propChanges) {
    for (const patch of change.patches) {
      const propId = patch.path[0];
      if (typeof propId === "string") {
        changedPropIds.add(propId);
      } else {
        replacesAllProps = true;
      }
    }
  }
  const nextState = applyBuilderPatchTransactions(state, [
    { id: "validate-form-actions", payload: mutation.payload },
  ]).state;
  const props = nextState.props;
  const instances = nextState.instances;
  if (props === undefined || instances === undefined) {
    return;
  }
  const changedProps = replacesAllProps
    ? props.values()
    : Array.from(changedPropIds, (id) => props.get(id)).filter(
        (prop) => prop !== undefined
      );
  for (const prop of changedProps) {
    if (
      (operationId === "instances.updateProps" ||
        operationId === "instances.bindProps") &&
      instances.get(prop.instanceId)?.component === "ResourceForm" &&
      prop.name === "action" &&
      (prop.type !== "json" || !isFormSubmission(prop.value))
    ) {
      return throwBuilderValidationError("Operation input is invalid.", [
        {
          code: "INVALID_FORM_ACTION",
          path: [
            operationId === "instances.updateProps" ? "updates" : "bindings",
          ],
          message: "Operation input is invalid.",
          constraint: "form_action_json_array",
          example: formActionExample,
        },
      ]);
    }
    if (
      instances.get(prop.instanceId)?.component === "ResourceForm" &&
      prop.name === "action" &&
      prop.type === "json" &&
      Array.isArray(prop.value) &&
      prop.value.length > maxFormActions
    ) {
      return throwBuilderRuntimeError(
        "BAD_REQUEST",
        `Select no more than ${maxFormActions} Resource actions`
      );
    }
  }
};

export const formActionMutationPolicy = {
  validate: validateFormActionMutation,
};
