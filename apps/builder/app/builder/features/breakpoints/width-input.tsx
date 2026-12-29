import { useEffect, useId } from "react";
import { useStore } from "@nanostores/react";
import { findApplicableMedia } from "@webstudio-is/css-engine";
import {
  theme,
  Text,
  Flex,
  Label,
  NumberField,
} from "@webstudio-is/design-system";
import { $breakpoints } from "~/shared/sync/data-stores";
import { $isResizingCanvas } from "~/shared/nano-states";
import {
  $selectedBreakpointId,
  $selectedBreakpoint,
} from "~/shared/nano-states";
import { $canvasWidth } from "~/builder/shared/nano-states";

export const WidthInput = ({ min }: { min: number }) => {
  const id = useId();
  const canvasWidth = useStore($canvasWidth);
  const selectedBreakpoint = useStore($selectedBreakpoint);
  const breakpoints = useStore($breakpoints);

  const onChange = (value: number) => {
    $canvasWidth.set(value);
    const applicableBreakpoint = findApplicableMedia(
      Array.from(breakpoints.values()),
      value
    );
    if (applicableBreakpoint) {
      $selectedBreakpointId.set(applicableBreakpoint.id);
    }
    if ($isResizingCanvas.get() === false) {
      $isResizingCanvas.set(true);
    }
  };

  const onChangeComplete = (value: number) => {
    onChange(value);
    $isResizingCanvas.set(false);
  };

  useEffect(() => {
    return () => {
      // Just in case we haven't received onChangeComplete, make sure we have set $isResizingCanvas to false,
      // otherwise the canvas will be stuck in a resizing state.
      if ($isResizingCanvas.get()) {
        $isResizingCanvas.set(false);
      }
    };
  }, []);

  if (canvasWidth === undefined || selectedBreakpoint === undefined) {
    return null;
  }

  return (
    <Flex gap="2" align="center">
      <Label htmlFor={id}>Width</Label>
      <NumberField
        value={canvasWidth}
        min={min}
        onValueChange={(value, source) => {
          if (source !== "input" && value !== "") {
            onChange(value);
          }
        }}
        onChangeComplete={(value) =>
          onChangeComplete(value === "" ? min : value)
        }
        id={id}
        suffix={
          <Text
            variant="unit"
            color="subtle"
            align="center"
            css={{ paddingInline: theme.spacing[3] }}
          >
            PX
          </Text>
        }
      />
    </Flex>
  );
};
