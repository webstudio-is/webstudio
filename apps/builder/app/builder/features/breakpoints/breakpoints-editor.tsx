import { Fragment, useState, useMemo } from "react";
import { createId, type Breakpoint } from "@webstudio-is/sdk";
import {
  PanelContent,
  theme,
  Flex,
  PanelTitle,
  Select,
  IconButton,
  InputField,
  Text,
  PopoverSeparator,
  Separator,
  Box,
  Popover,
  PopoverTrigger,
  PopoverContent,
  ScrollAreaNative,
  toast,
} from "@webstudio-is/design-system";
import { PlusIcon, TrashIcon } from "@webstudio-is/icons";
import { useStore } from "@nanostores/react";
import { $breakpoints } from "~/shared/sync/data-stores";
import {
  breakpointLimitWarning,
  groupBreakpoints,
  hasReachedBreakpointLimit,
  isBaseWidthBreakpoint,
} from "@webstudio-is/project-build/runtime";
import { ConditionInput } from "./condition-input";
import { CssValueInput } from "~/builder/features/style-panel/shared/css-value-input";
import { useDraftValue } from "~/builder/shared/use-draft-value";
import { buildBreakpointFromEditorState } from "./breakpoint-editor-utils";
import { executeRuntimeMutation } from "~/shared/instance-utils/data";

type BreakpointEditorItemProps = {
  breakpoint: Breakpoint;
  autoFocus?: boolean;
  onChangeComplete: (breakpoint: Breakpoint) => void;
  onDelete: (breakpoint: Breakpoint) => void;
};

const BreakpointEditorItem = ({
  breakpoint,
  autoFocus,
  onChangeComplete,
  onDelete,
}: BreakpointEditorItemProps) => {
  const initialValue = useMemo(
    () => ({
      label: breakpoint.label,
      condition: breakpoint.condition ?? "",
      width: breakpoint.minWidth ?? breakpoint.maxWidth ?? 0,
      upperWidth:
        breakpoint.minWidth === undefined ? undefined : breakpoint.maxWidth,
      type: (breakpoint.minWidth === undefined &&
      breakpoint.maxWidth !== undefined
        ? "maxWidth"
        : "minWidth") as "minWidth" | "maxWidth",
    }),
    [
      breakpoint.label,
      breakpoint.condition,
      breakpoint.minWidth,
      breakpoint.maxWidth,
    ]
  );

  const localValue = useDraftValue(
    initialValue,
    (value) => {
      const next = buildBreakpointFromEditorState(breakpoint, value);
      if (next) {
        onChangeComplete(next);
      }
    },
    { autoSave: false }
  );

  const hasCondition = localValue.value.condition.trim() !== "";
  const draft = buildBreakpointFromEditorState(breakpoint, localValue.value);
  const invalid = localValue.value.label.trim() !== "" && !draft;

  return (
    <Flex
      direction="column"
      gap="2"
      css={{
        [`&:hover [data-breakpoint-delete], &:focus-within [data-breakpoint-delete]`]:
          {
            visibility: "visible",
          },
      }}
    >
      <Flex gap="2">
        <InputField
          variant="chromeless"
          type="text"
          value={localValue.value.label}
          onChange={(event) =>
            localValue.set({ ...localValue.value, label: event.target.value })
          }
          onBlur={localValue.save}
          placeholder="Breakpoint name"
          minLength={1}
          required
          autoFocus={autoFocus}
        />
        <IconButton
          aria-label={`Delete breakpoint ${localValue.value.label}`}
          data-breakpoint-delete
          disabled={!draft}
          css={{ visibility: "hidden" }}
          onClick={() => {
            if (draft) {
              onDelete(draft);
            }
          }}
        >
          <TrashIcon />
        </IconButton>
      </Flex>
      <Flex direction="column" gap="1">
        {(["width", "upperWidth"] as const).map((field) => {
          const width = localValue.value[field];
          if (width === undefined) {
            return null;
          }
          return (
            <Flex key={field} gap="2" css={{ width: theme.spacing[26] }}>
              <Select
                css={{ width: theme.spacing[28] }}
                options={["maxWidth", "minWidth"]}
                getLabel={(option) =>
                  option === "maxWidth" ? "Max width" : "Min width"
                }
                value={
                  field === "upperWidth" ? "maxWidth" : localValue.value.type
                }
                onChange={(value) => {
                  localValue.set({
                    ...localValue.value,
                    type: value as "minWidth" | "maxWidth",
                  });
                  localValue.save();
                }}
                disabled={
                  hasCondition || localValue.value.upperWidth !== undefined
                }
              />
              <Box css={{ flexShrink: 1 }}>
                <CssValueInput
                  aria-label="Breakpoint width"
                  styleSource="local"
                  property="width"
                  value={{
                    type: "unit",
                    value: width,
                    unit: "px",
                  }}
                  intermediateValue={
                    !hasCondition && invalid
                      ? { type: "invalid", value: String(width) }
                      : {
                          type: "unit",
                          value: width,
                          unit: "px",
                        }
                  }
                  disabled={hasCondition}
                  getOptions={() => []}
                  onChange={(value) => {
                    if (value?.type === "unit") {
                      localValue.set({
                        ...localValue.value,
                        [field]: Math.max(0, value.value),
                      });
                    } else if (value?.type === "intermediate") {
                      const parsed = parseFloat(value.value);
                      if (!isNaN(parsed)) {
                        localValue.set({
                          ...localValue.value,
                          [field]: Math.max(0, parsed),
                        });
                      }
                    }
                  }}
                  onChangeComplete={(event) => {
                    if (event.value.type === "unit") {
                      localValue.set({
                        ...localValue.value,
                        [field]: Math.max(0, event.value.value),
                      });
                      localValue.save();
                    }
                  }}
                  onHighlight={() => {}}
                  onAbort={() => {
                    localValue.set({
                      ...localValue.value,
                      [field]: initialValue[field],
                    });
                  }}
                  onReset={() => {
                    localValue.set({ ...localValue.value, [field]: 0 });
                    localValue.save();
                  }}
                />
              </Box>
            </Flex>
          );
        })}
        <ConditionInput
          invalid={hasCondition && invalid}
          value={localValue.value.condition}
          onChange={(value) => {
            localValue.set({ ...localValue.value, condition: value });
          }}
          onBlur={localValue.save}
        />
      </Flex>
    </Flex>
  );
};

type BreakpointsEditorProps = {
  onDelete: (breakpoint: Breakpoint) => void;
  children: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

export const BreakpointsEditor = ({
  onDelete,
  children,
  open,
  onOpenChange,
}: BreakpointsEditorProps) => {
  return (
    <Popover open={open} onOpenChange={onOpenChange} modal>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent>
        <EditorContent onDelete={onDelete} />
      </PopoverContent>
    </Popover>
  );
};

const EditorContent = ({
  onDelete,
}: Pick<BreakpointsEditorProps, "onDelete">) => {
  const breakpoints = useStore($breakpoints);
  const grouped = groupBreakpoints(Array.from(breakpoints.values()));
  const current = [...grouped.widthBased, ...grouped.custom].filter(
    (bp) => !isBaseWidthBreakpoint(bp)
  );
  // Keep the row order and React keys stable for this popover session.
  const [rows, setRows] = useState<{ key: string; id?: string }[]>(() =>
    current.map(({ id }) => ({ key: id, id }))
  );
  const allBreakpoints = rows.flatMap(({ key, id }) => {
    const breakpoint =
      id === undefined
        ? { id: key, label: "", minWidth: 0 }
        : breakpoints.get(id);
    return breakpoint ? [{ key, breakpoint }] : [];
  });
  for (const breakpoint of current) {
    if (!rows.some((row) => row.id === breakpoint.id)) {
      allBreakpoints.push({ key: breakpoint.id, breakpoint });
    }
  }

  const handleChangeComplete = (breakpoint: Breakpoint) => {
    if (breakpoints.has(breakpoint.id)) {
      executeRuntimeMutation({
        id: "breakpoints.update",
        input: {
          breakpointId: breakpoint.id,
          values: {
            label: breakpoint.label,
            condition: breakpoint.condition ?? null,
            minWidth: breakpoint.minWidth ?? null,
            maxWidth: breakpoint.maxWidth ?? null,
          },
        },
      });
      return;
    }

    const created = executeRuntimeMutation({
      id: "breakpoints.create",
      input: {
        label: breakpoint.label,
        condition: breakpoint.condition,
        minWidth: breakpoint.minWidth,
        maxWidth: breakpoint.maxWidth,
      },
    });
    if (created) {
      setRows((rows) =>
        rows.map((row) =>
          row.key === breakpoint.id
            ? { ...row, id: created.result.breakpointId }
            : row
        )
      );
    }
  };

  return (
    <Flex direction="column">
      <PanelTitle
        css={{ paddingInline: theme.panel.paddingInline }}
        suffix={
          <IconButton
            aria-label="Add breakpoint"
            onClick={() => {
              if (hasReachedBreakpointLimit(allBreakpoints.length)) {
                toast.warn(breakpointLimitWarning);
                return;
              }
              const key = createId("nano");
              setRows((rows) => [{ key }, ...rows]);
            }}
          >
            <PlusIcon />
          </IconButton>
        }
      >
        {"Breakpoints"}
      </PanelTitle>
      <Separator />
      <ScrollAreaNative css={{ maxHeight: "80vh" }}>
        <Fragment>
          {allBreakpoints.map(({ key, breakpoint }, index, all) => {
            return (
              <Fragment key={key}>
                <PanelContent as={Box}>
                  <BreakpointEditorItem
                    breakpoint={breakpoint}
                    onChangeComplete={handleChangeComplete}
                    onDelete={onDelete}
                    autoFocus={index === 0}
                  />
                </PanelContent>
                {index < all.length - 1 && <PopoverSeparator />}
              </Fragment>
            );
          })}
        </Fragment>
        {allBreakpoints.length === 0 && (
          <Text css={{ margin: theme.spacing[10] }}>No breakpoints found</Text>
        )}
      </ScrollAreaNative>
    </Flex>
  );
};

export const __testing__ = { BreakpointEditorItem };
