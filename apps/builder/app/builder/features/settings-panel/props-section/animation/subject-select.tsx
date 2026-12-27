import { toast } from "@webstudio-is/design-system";
import { useState } from "react";
import { createId, type AnimationAction } from "@webstudio-is/sdk";
import { AncestorSelect, getAncestors } from "./ancestor-select";
import { $selectedInstanceSelector } from "~/shared/nano-states";
import { getInstanceStyleDecl } from "~/builder/features/style-panel/shared/model";
import { executeRuntimeMutation } from "~/shared/instance-utils/data";
import { toValue } from "@webstudio-is/css-engine";

const initSubjects = () => {
  const selectedInstanceSelector = $selectedInstanceSelector.get();
  if (
    selectedInstanceSelector === undefined ||
    selectedInstanceSelector.length === 0
  ) {
    return [];
  }

  const subjects = [
    {
      value: "self",
      label: "Self",
      isTimelineExists: true,
      instanceId: selectedInstanceSelector.at(0)!,
      selector: selectedInstanceSelector,
    },
  ];

  for (const { selector, instanceId, label } of getAncestors(
    selectedInstanceSelector
  )) {
    const styleDecl = getInstanceStyleDecl("view-timeline-name", selector);
    const viewTimelineName = toValue(styleDecl.computedValue);
    const isTimelineExists = viewTimelineName.startsWith("--");
    const value = isTimelineExists
      ? viewTimelineName
      : `--generated-timeline-${createId("nano")}`;

    subjects.push({
      value,
      label,
      isTimelineExists,
      instanceId,
      selector,
    });
  }

  return subjects;
};

export const SubjectSelect = ({
  value,
  onChange,
}: {
  value: AnimationAction;
  onChange: ((value: AnimationAction, isEphemeral: boolean) => void) &
    ((value: undefined, isEphemeral: true) => void);
}) => {
  const [subjects] = useState(() => initSubjects());

  if (value.type !== "view") {
    return;
  }

  return (
    <AncestorSelect
      options={subjects}
      value={value.subject ?? "self"}
      onItemHighlight={(subject) => {
        if (subject === undefined) {
          onChange(undefined, true);
          return;
        }

        const subjectItem = subjects.find((s) => s.value === subject);
        if (subjectItem === undefined) {
          onChange(undefined, true);
          return;
        }
        const newValue = {
          ...value,
          subject: subject === "self" ? undefined : subject,
        };

        onChange(newValue, true);
      }}
      onChange={(subject) => {
        const newValue = {
          ...value,
          subject: subject === "self" ? undefined : subject,
        };

        const subjectItem = subjects.find((s) => s.value === subject);

        if (subjectItem === undefined) {
          toast.error(`Subject "${newValue.subject}" not found`);
          return;
        }

        if (
          subjectItem.isTimelineExists === false &&
          newValue.subject !== undefined
        ) {
          executeRuntimeMutation({
            id: "styles.updateDeclarations",
            input: {
              updates: [
                {
                  instanceId: subjectItem.instanceId,
                  property: "viewTimelineName",
                  listed: true,
                  createLocalIfMissing: true,
                  value: {
                    type: "unparsed",
                    value: newValue.subject,
                  },
                },
              ],
            },
          });

          // Wait styles to be applied
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              onChange(newValue, false);
            });
          });
          return;
        }

        onChange(newValue, false);
      }}
    />
  );
};
