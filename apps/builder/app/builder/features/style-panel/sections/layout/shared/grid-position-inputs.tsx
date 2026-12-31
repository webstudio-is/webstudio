import {
  Flex,
  Grid,
  NumberField,
  Text,
  theme,
} from "@webstudio-is/design-system";

export type GridPosition = {
  columnStart: number;
  columnEnd: number;
  rowStart: number;
  rowEnd: number;
};

export type GridPositionValidation = {
  isColumnStartValid: boolean;
  isColumnEndValid: boolean;
  isRowStartValid: boolean;
  isRowEndValid: boolean;
};

export const validateGridPosition = (
  position: GridPosition,
  gridColumns: number,
  gridRows: number,
  options: { checkBounds?: boolean; inclusiveEnd?: boolean } = {}
): GridPositionValidation => {
  const { checkBounds = false, inclusiveEnd = false } = options;
  // With inclusiveEnd, end is a track index (end >= start is valid).
  // Without, end is a grid-line number (end > start is required).
  const endOp = inclusiveEnd
    ? (end: number, start: number) => end >= start
    : (end: number, start: number) => end > start;
  const maxCol = inclusiveEnd ? gridColumns : gridColumns + 1;
  const maxRow = inclusiveEnd ? gridRows : gridRows + 1;
  const result = {
    isColumnStartValid:
      Number.isInteger(position.columnStart) &&
      position.columnStart >= 1 &&
      endOp(position.columnEnd, position.columnStart),
    isColumnEndValid:
      Number.isInteger(position.columnEnd) &&
      endOp(position.columnEnd, position.columnStart) &&
      (!checkBounds || position.columnEnd <= maxCol),
    isRowStartValid:
      Number.isInteger(position.rowStart) &&
      position.rowStart >= 1 &&
      endOp(position.rowEnd, position.rowStart),
    isRowEndValid:
      Number.isInteger(position.rowEnd) &&
      endOp(position.rowEnd, position.rowStart) &&
      (!checkBounds || position.rowEnd <= maxRow),
  };
  return result;
};

type GridPositionInputsProps = {
  value: GridPosition;
  onChange: (value: GridPosition) => void;
  onBlur?: () => void;
  onKeyDown?: (event: React.KeyboardEvent) => void;
  gridColumns: number;
  gridRows: number;
  checkBounds?: boolean;
  disabled?: boolean;
  /**
   * When true, "end" values are inclusive track indices (1-based)
   * instead of exclusive grid-line numbers.
   * Validation uses end >= start instead of end > start.
   */
  inclusiveEnd?: boolean;
};

const PositionInputGroup = ({
  startValue,
  endValue,
  onStartChange,
  onEndChange,
  onBlur,
  onKeyDown,
  isStartValid,
  isEndValid,
  minStart,
  maxStart,
  minEnd,
  maxEnd,
  label,
  disabled,
}: {
  startValue: number;
  endValue: number;
  onStartChange: (value: number) => void;
  onEndChange: (value: number) => void;
  onBlur?: () => void;
  isStartValid: boolean;
  isEndValid: boolean;
  minStart: number;
  maxStart?: number;
  minEnd: number;
  maxEnd?: number;
  label: string;
  disabled?: boolean;
  onKeyDown?: (event: React.KeyboardEvent) => void;
}) => (
  <Flex direction="column" gap="1" css={{ flex: 1 }}>
    <Grid css={{ gridTemplateColumns: "1fr 1fr", gap: theme.spacing[3] }}>
      <NumberField
        disabled={disabled}
        step={1}
        clampOnCommit={false}
        value={startValue}
        onValueChange={(value) => onStartChange(Number(value))}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
        aria-invalid={!isStartValid || undefined}
        color={isStartValid ? undefined : "error"}
        min={minStart}
        max={maxStart}
      />
      <NumberField
        disabled={disabled}
        step={1}
        clampOnCommit={false}
        value={endValue}
        onValueChange={(value) => onEndChange(Number(value))}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
        aria-invalid={!isEndValid || undefined}
        color={isEndValid ? undefined : "error"}
        min={minEnd}
        max={maxEnd}
      />
    </Grid>
    <Text variant="small" color="subtle">
      {label}
    </Text>
  </Flex>
);

export const GridPositionInputs = ({
  value,
  onChange,
  onBlur,
  onKeyDown,
  gridColumns,
  gridRows,
  checkBounds = false,
  inclusiveEnd = false,
  disabled,
}: GridPositionInputsProps) => {
  const validation = validateGridPosition(value, gridColumns, gridRows, {
    checkBounds,
    inclusiveEnd,
  });

  const colMaxEnd = inclusiveEnd ? gridColumns : gridColumns + 1;
  const rowMaxEnd = inclusiveEnd ? gridRows : gridRows + 1;
  const minEnd = inclusiveEnd ? 1 : 2;

  return (
    <Flex gap="2">
      <PositionInputGroup
        disabled={disabled}
        startValue={value.columnStart}
        endValue={value.columnEnd}
        onStartChange={(columnStart) => onChange({ ...value, columnStart })}
        onEndChange={(columnEnd) => onChange({ ...value, columnEnd })}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
        isStartValid={validation.isColumnStartValid}
        isEndValid={validation.isColumnEndValid}
        minStart={1}
        maxStart={checkBounds ? gridColumns : undefined}
        minEnd={minEnd}
        maxEnd={checkBounds ? colMaxEnd : undefined}
        label="Column: start/end"
      />
      <PositionInputGroup
        disabled={disabled}
        startValue={value.rowStart}
        endValue={value.rowEnd}
        onStartChange={(rowStart) => onChange({ ...value, rowStart })}
        onEndChange={(rowEnd) => onChange({ ...value, rowEnd })}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
        isStartValid={validation.isRowStartValid}
        isEndValid={validation.isRowEndValid}
        minStart={1}
        maxStart={checkBounds ? gridRows : undefined}
        minEnd={minEnd}
        maxEnd={checkBounds ? rowMaxEnd : undefined}
        label="Row: start/end"
      />
    </Flex>
  );
};
