import { useEffect, useRef, useState, type JSX, type ReactNode } from "react";
import { useStore } from "@nanostores/react";
import { $selectedInstanceKey } from "~/shared/nano-states";
import {
  theme,
  Box,
  EnhancedTooltip,
  Flex,
  Grid,
  SmallToggleButton,
  Tooltip,
} from "@webstudio-is/design-system";
import {
  camelCaseProperty,
  keywordValues,
  propertyDescriptions,
} from "@webstudio-is/css-data";
import type { CssProperty, StyleValue } from "@webstudio-is/css-engine";
import { toValue } from "@webstudio-is/css-engine";
import {
  Link2Icon,
  Link2UnlinkedIcon,
  GapHorizontalIcon,
  GapVerticalIcon,
  WrapIcon,
  NoWrapIcon,
  ArrowRightIcon,
  ArrowLeftIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  AlignCenterHorizontalIcon,
  AlignHorizontalJustifyCenterIcon,
  AlignContentCenterIcon,
  AlignStartHorizontalIcon,
  AlignEndHorizontalIcon,
  AlignBaselineIcon,
  StretchVerticalIcon,
  AlignHorizontalJustifyStartIcon,
  AlignHorizontalJustifyEndIcon,
  AlignHorizontalSpaceBetweenIcon,
  AlignHorizontalSpaceAroundIcon,
  AlignContentStartIcon,
  AlignContentEndIcon,
  AlignContentSpaceAroundIcon,
  AlignContentSpaceBetweenIcon,
  AlignContentStretchIcon,
  RepeatGridIcon,
} from "@webstudio-is/icons";
import { MenuControl, SelectControl } from "../../controls";
import { createBatchUpdate, deleteProperty } from "../../shared/use-style-data";
import { useReadonly } from "../../shared/readonly";
import { StyleSection } from "../../shared/style-section";
import {
  type IntermediateStyleValue,
  CssValueInput,
} from "../../shared/css-value-input";
import { ToggleControl } from "../../controls/toggle/toggle-control";
import { PropertyInfo, PropertyLabel } from "../../property-label";
import {
  useComputedStyles,
  useComputedStyleDecl,
  $availableUnitVariables,
} from "../../shared/model";
import type { ComputedStyleDecl } from "~/shared/style-object-model";
import { FlexAlignment } from "./shared/flex-alignment";
import { GridGenerator } from "./shared/grid-generator";
import { GridSettings } from "./shared/grid-settings";
import { GridAlignment } from "./shared/grid-alignment";
import { $isStylePanelGridVisible } from "~/builder/shared/nano-states";
import { humanizeString } from "~/shared/string-utils";
import { DEFAULT_GRID_TRACK_COUNT, DEFAULT_GRID_GAP } from "./shared/constants";

const GapLinked = ({
  isLinked,
  onChange,
  disabled,
}: {
  isLinked: boolean;
  onChange: (isLinked: boolean) => void;
  disabled?: boolean;
}) => (
  <EnhancedTooltip content={isLinked ? "Unlink gap values" : "Link gap values"}>
    <SmallToggleButton
      disabled={disabled}
      pressed={isLinked}
      onPressedChange={onChange}
      variant="normal"
      icon={isLinked ? <Link2Icon /> : <Link2UnlinkedIcon />}
    />
  </EnhancedTooltip>
);

const GapTooltip = ({
  label,
  styleDecl,
  onReset,
  children,
}: {
  label: string;
  styleDecl: ComputedStyleDecl;
  onReset: () => void;
  children: ReactNode;
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const description =
    propertyDescriptions[camelCaseProperty(styleDecl.property)];
  return (
    <Tooltip
      open={isOpen}
      onOpenChange={setIsOpen}
      // prevent closing tooltip on content click
      onPointerDown={(event) => event.preventDefault()}
      triggerProps={{
        onClick(event) {
          if (event.altKey) {
            event.preventDefault();
            onReset();
            return;
          }
          setIsOpen(true);
        },
      }}
      content={
        <PropertyInfo
          title={label}
          property={styleDecl.property}
          description={description}
          styles={[styleDecl]}
          onReset={() => {
            onReset();
            setIsOpen(false);
          }}
        />
      }
    >
      {children}
    </Tooltip>
  );
};

const GapInput = ({
  icon,
  property,
  styleDecl,
  intermediateValue,
  onIntermediateChange,
  onPreviewChange,
  onChange,
  onReset,
  disabled,
}: {
  icon: JSX.Element;
  property: CssProperty;
  styleDecl: ComputedStyleDecl;
  intermediateValue?: StyleValue | IntermediateStyleValue;
  onIntermediateChange: (value?: StyleValue | IntermediateStyleValue) => void;
  onPreviewChange: (value?: StyleValue) => void;
  onChange: (value: StyleValue) => void;
  onReset: () => void;
  disabled?: boolean;
}) => {
  return (
    <Box>
      <CssValueInput
        disabled={disabled}
        styleSource={styleDecl.source.name}
        icon={
          <GapTooltip
            label={humanizeString(property)}
            styleDecl={styleDecl}
            onReset={onReset}
          >
            {icon}
          </GapTooltip>
        }
        property={property}
        value={styleDecl.cascadedValue}
        intermediateValue={intermediateValue}
        getOptions={() => [
          ...(keywordValues[property] ?? []).map((value) => ({
            type: "keyword" as const,
            value,
          })),
          ...$availableUnitVariables.get(),
        ]}
        onChange={(styleValue) => {
          onIntermediateChange(styleValue);
          if (styleValue === undefined) {
            onPreviewChange();
            return;
          }
          if (styleValue.type !== "intermediate") {
            onPreviewChange(styleValue);
          }
        }}
        onHighlight={(styleValue) => {
          if (styleValue !== undefined) {
            onPreviewChange(styleValue);
          } else {
            onPreviewChange();
          }
        }}
        onChangeComplete={({ value }) => {
          onChange(value);
          onIntermediateChange(undefined);
        }}
        onAbort={() => {
          onPreviewChange();
        }}
        onReset={() => {
          onIntermediateChange(undefined);
          onReset();
        }}
      />
    </Box>
  );
};

const Gap = () => {
  const readonly = useReadonly();
  const [columnGap, rowGap] = useComputedStyles(["column-gap", "row-gap"]);
  const [isLinked, setIsLinked] = useState(
    () => toValue(columnGap.cascadedValue) === toValue(rowGap.cascadedValue)
  );

  const [intermediateColumnGap, setIntermediateColumnGap] = useState<
    StyleValue | IntermediateStyleValue
  >();
  const [intermediateRowGap, setIntermediateRowGap] = useState<
    StyleValue | IntermediateStyleValue
  >();

  return (
    <Grid
      css={{
        gridTemplateColumns: "4fr 1fr 4fr",
        gridTemplateRows: "auto",
        gridTemplateAreas: `
          "column-gap linked row-gap"
        `,
        alignItems: "center",
      }}
    >
      <Box css={{ gridArea: "column-gap" }}>
        <GapInput
          disabled={readonly}
          icon={
            <GapHorizontalIcon
              onClick={(event) => {
                if (event.altKey) {
                  event.preventDefault();
                  deleteProperty("column-gap");
                  if (isLinked) {
                    deleteProperty("row-gap");
                  }
                }
              }}
            />
          }
          property="column-gap"
          styleDecl={columnGap}
          intermediateValue={intermediateColumnGap}
          onIntermediateChange={(value) => {
            setIntermediateColumnGap(value);
            if (isLinked) {
              setIntermediateRowGap(value);
            }
          }}
          onReset={() => {
            const batch = createBatchUpdate();
            batch.deleteProperty("column-gap");
            if (isLinked) {
              batch.deleteProperty("row-gap");
            }
            batch.publish();
          }}
          onPreviewChange={(value) => {
            const batch = createBatchUpdate();
            if (value === undefined) {
              batch.deleteProperty("column-gap");
              if (isLinked) {
                batch.deleteProperty("row-gap");
              }
            } else {
              batch.setProperty("column-gap")(value);
              if (isLinked) {
                batch.setProperty("row-gap")(value);
              }
            }
            batch.publish({ isEphemeral: true });
          }}
          onChange={(value) => {
            const batch = createBatchUpdate();
            batch.setProperty("column-gap")(value);
            if (isLinked) {
              batch.setProperty("row-gap")(value);
            }
            batch.publish();
          }}
        />
      </Box>

      <Flex css={{ gridArea: "linked", px: theme.spacing[3] }} justify="center">
        <GapLinked
          disabled={readonly}
          isLinked={isLinked}
          onChange={(isLinked) => {
            setIsLinked(isLinked);
            if (isLinked === false) {
              return;
            }
            const isColumnGapDefined =
              columnGap.source.name === "local" ||
              columnGap.source.name === "overwritten";
            const isRowGapDefined =
              rowGap.source.name === "local" ||
              rowGap.source.name === "overwritten";
            if (isColumnGapDefined) {
              const batch = createBatchUpdate();
              batch.setProperty("row-gap")(columnGap.cascadedValue);
              batch.publish();
            } else if (isRowGapDefined) {
              const batch = createBatchUpdate();
              batch.setProperty("column-gap")(rowGap.cascadedValue);
              batch.publish();
            }
          }}
        />
      </Flex>

      <Box css={{ gridArea: "row-gap" }}>
        <GapInput
          disabled={readonly}
          icon={
            <GapVerticalIcon
              onClick={(event) => {
                if (event.altKey) {
                  event.preventDefault();
                  deleteProperty("row-gap");
                  if (isLinked) {
                    deleteProperty("column-gap");
                  }
                }
              }}
            />
          }
          property="row-gap"
          styleDecl={rowGap}
          intermediateValue={intermediateRowGap}
          onIntermediateChange={(value) => {
            setIntermediateRowGap(value);
            if (isLinked) {
              setIntermediateColumnGap(value);
            }
          }}
          onReset={() => {
            const batch = createBatchUpdate();
            batch.deleteProperty("row-gap");
            if (isLinked) {
              batch.deleteProperty("column-gap");
            }
            batch.publish();
          }}
          onPreviewChange={(value) => {
            const batch = createBatchUpdate();
            if (value === undefined) {
              batch.deleteProperty("row-gap");
              if (isLinked) {
                batch.deleteProperty("column-gap");
              }
            } else {
              batch.setProperty("row-gap")(value);
              if (isLinked) {
                batch.setProperty("column-gap")(value);
              }
            }
            batch.publish({ isEphemeral: true });
          }}
          onChange={(value) => {
            const batch = createBatchUpdate();
            batch.setProperty("row-gap")(value);
            if (isLinked) {
              batch.setProperty("column-gap")(value);
            }
            batch.publish();
          }}
        />
      </Box>
    </Grid>
  );
};

// Shared alignment controls for both Flex and Grid
const AlignmentControls = ({
  showAlignContent = true,
}: {
  showAlignContent?: boolean;
}) => {
  return (
    <Grid
      css={{
        gridTemplateColumns: "1fr 1fr 1fr",
        gap: theme.spacing[7],
      }}
    >
      <MenuControl
        property="align-items"
        items={[
          {
            name: "start",
            label: "Start",
            icon: AlignStartHorizontalIcon,
          },
          {
            name: "center",
            label: "Center",
            icon: AlignCenterHorizontalIcon,
          },
          { name: "end", label: "End", icon: AlignEndHorizontalIcon },
          {
            name: "stretch",
            label: "Stretch",
            icon: StretchVerticalIcon,
          },
          {
            name: "baseline",
            label: "Baseline",
            icon: AlignBaselineIcon,
          },
        ]}
      />
      <MenuControl
        property="justify-content"
        items={[
          {
            name: "start",
            label: "Start",
            icon: AlignHorizontalJustifyStartIcon,
          },
          {
            name: "center",
            label: "Center",
            icon: AlignHorizontalJustifyCenterIcon,
          },
          {
            name: "end",
            label: "End",
            icon: AlignHorizontalJustifyEndIcon,
          },
          {
            name: "space-between",
            label: "Space between",
            icon: AlignHorizontalSpaceBetweenIcon,
          },
          {
            name: "space-around",
            label: "Space around",
            icon: AlignHorizontalSpaceAroundIcon,
          },
        ]}
      />
      {showAlignContent && (
        <MenuControl
          property="align-content"
          items={[
            {
              name: "start",
              label: "Start",
              icon: AlignContentStartIcon,
            },
            {
              name: "center",
              label: "Center",
              icon: AlignContentCenterIcon,
            },
            { name: "end", label: "End", icon: AlignContentEndIcon },
            {
              name: "stretch",
              label: "Stretch",
              icon: AlignContentStretchIcon,
            },
            {
              name: "space-between",
              label: "Space between",
              icon: AlignContentSpaceBetweenIcon,
            },
            {
              name: "space-around",
              label: "Space around",
              icon: AlignContentSpaceAroundIcon,
            },
          ]}
        />
      )}
    </Grid>
  );
};

const LayoutSectionFlex = () => {
  const flexWrap = useComputedStyleDecl("flex-wrap");
  const flexWrapValue = toValue(flexWrap.cascadedValue);

  return (
    <Flex direction="column" gap="2">
      <Grid
        css={{
          gridTemplateColumns: `1fr 1fr 1fr`,
          gap: theme.spacing[7],
          alignItems: "start",
        }}
      >
        <FlexAlignment />
        <Grid
          css={{
            gridTemplateColumns: "1fr 1fr",
            gap: theme.spacing[7],
          }}
        >
          <MenuControl
            property="flex-direction"
            items={[
              { name: "row", label: "Row", icon: ArrowRightIcon },
              {
                name: "row-reverse",
                label: "Row reverse",
                icon: ArrowLeftIcon,
              },
              { name: "column", label: "Column", icon: ArrowDownIcon },
              {
                name: "column-reverse",
                label: "Column reverse",
                icon: ArrowUpIcon,
              },
            ]}
          />
          <ToggleControl
            property="flex-wrap"
            items={[
              { name: "nowrap", label: "No wrap", icon: NoWrapIcon },
              { name: "wrap", label: "Wrap", icon: WrapIcon },
            ]}
          />
          <Box css={{ gridColumn: "1 / -1" }}>
            <AlignmentControls
              showAlignContent={
                flexWrapValue === "wrap" || flexWrapValue === "wrap-reverse"
              }
            />
          </Box>
        </Grid>
      </Grid>
      <Gap />
    </Flex>
  );
};

const applyDefaultGridStyles = (columnsValue: string, rowsValue: string) => {
  const isColumnsEmpty = !columnsValue || columnsValue === "none";
  const isRowsEmpty = !rowsValue || rowsValue === "none";
  if (isColumnsEmpty === false || isRowsEmpty === false) {
    return;
  }
  const defaultColumns = Array(DEFAULT_GRID_TRACK_COUNT).fill("1fr").join(" ");
  const defaultRows = Array(DEFAULT_GRID_TRACK_COUNT).fill("auto").join(" ");
  const batch = createBatchUpdate();
  batch.setProperty("grid-template-columns")({
    type: "unparsed",
    value: defaultColumns,
  });
  batch.setProperty("grid-template-rows")({
    type: "unparsed",
    value: defaultRows,
  });
  batch.setProperty("grid-auto-columns")({
    type: "unit",
    value: 1,
    unit: "fr",
  });
  batch.setProperty("column-gap")({
    type: "unit",
    value: DEFAULT_GRID_GAP,
    unit: "px",
  });
  batch.setProperty("row-gap")({
    type: "unit",
    value: DEFAULT_GRID_GAP,
    unit: "px",
  });
  batch.publish();
};

const LayoutSectionGrid = () => {
  const [openPanel, setOpenPanel] = useState({
    generator: false,
    settings: false,
  });

  useEffect(() => {
    $isStylePanelGridVisible.set(true);
    return () => {
      $isStylePanelGridVisible.set(false);
    };
  }, []);

  return (
    <Flex direction="column" gap="2">
      <GridGenerator
        open={openPanel.generator}
        onOpenChange={(open) => setOpenPanel({ ...openPanel, generator: open })}
      />
      <GridSettings
        open={openPanel.settings}
        onOpenChange={(open) => setOpenPanel({ ...openPanel, settings: open })}
      />
      <Grid
        css={{
          gridTemplateColumns: "1fr 1fr 1fr",
          gap: theme.spacing[7],
          alignItems: "stretch",
        }}
      >
        <GridAlignment />
        <Flex direction="column" justify="between">
          <Flex css={{ gap: theme.spacing[7] }}>
            <MenuControl
              property="grid-auto-flow"
              items={[
                { name: "row", label: "Row", icon: ArrowRightIcon },
                { name: "column", label: "Column", icon: ArrowDownIcon },
                { name: "row dense", label: "Row dense", icon: RepeatGridIcon },
                {
                  name: "column dense",
                  label: "Column dense",
                  icon: RepeatGridIcon,
                },
              ]}
            />
            <MenuControl
              property="align-content"
              items={[
                {
                  name: "start",
                  label: "Start",
                  icon: AlignContentStartIcon,
                },
                {
                  name: "center",
                  label: "Center",
                  icon: AlignContentCenterIcon,
                },
                { name: "end", label: "End", icon: AlignContentEndIcon },
                {
                  name: "stretch",
                  label: "Stretch",
                  icon: AlignContentStretchIcon,
                },
                {
                  name: "space-between",
                  label: "Space between",
                  icon: AlignContentSpaceBetweenIcon,
                },
                {
                  name: "space-around",
                  label: "Space around",
                  icon: AlignContentSpaceAroundIcon,
                },
              ]}
            />
          </Flex>
          <Flex css={{ gap: theme.spacing[7] }}>
            <MenuControl
              property="align-items"
              items={[
                {
                  name: "start",
                  label: "Start",
                  icon: AlignStartHorizontalIcon,
                },
                {
                  name: "center",
                  label: "Center",
                  icon: AlignCenterHorizontalIcon,
                },
                { name: "end", label: "End", icon: AlignEndHorizontalIcon },
                {
                  name: "stretch",
                  label: "Stretch",
                  icon: StretchVerticalIcon,
                },
                {
                  name: "baseline",
                  label: "Baseline",
                  icon: AlignBaselineIcon,
                },
              ]}
            />
            <MenuControl
              property="justify-items"
              items={[
                {
                  name: "start",
                  label: "Start",
                  icon: AlignStartHorizontalIcon,
                },
                {
                  name: "center",
                  label: "Center",
                  icon: AlignCenterHorizontalIcon,
                },
                { name: "end", label: "End", icon: AlignEndHorizontalIcon },
                {
                  name: "stretch",
                  label: "Stretch",
                  icon: StretchVerticalIcon,
                },
                {
                  name: "baseline",
                  label: "Baseline",
                  icon: AlignBaselineIcon,
                },
              ]}
            />
            <MenuControl
              property="justify-content"
              items={[
                {
                  name: "start",
                  label: "Start",
                  icon: AlignHorizontalJustifyStartIcon,
                },
                {
                  name: "center",
                  label: "Center",
                  icon: AlignHorizontalJustifyCenterIcon,
                },
                {
                  name: "end",
                  label: "End",
                  icon: AlignHorizontalJustifyEndIcon,
                },
                {
                  name: "space-between",
                  label: "Space between",
                  icon: AlignHorizontalSpaceBetweenIcon,
                },
                {
                  name: "space-around",
                  label: "Space around",
                  icon: AlignHorizontalSpaceAroundIcon,
                },
              ]}
            />
          </Flex>
        </Flex>
      </Grid>

      <Gap />
    </Flex>
  );
};

const orderedDisplayValues = [
  "block",
  "flex",
  "grid",
  "inline-block",
  "inline-flex",
  "inline-grid",
  "inline",
  "none",
];

export const label = "Layout";

export const properties = [
  "display",
  "flex-direction",
  "flex-wrap",
  "align-items",
  "justify-items",
  "justify-content",
  "align-content",
  "row-gap",
  "column-gap",
  "grid-auto-flow",
  "grid-auto-columns",
  "grid-auto-rows",
  "grid-template-columns",
  "grid-template-rows",
] satisfies Array<CssProperty>;

const isGridDisplay = (value: string) =>
  value === "grid" || value === "inline-grid";

export const Section = () => {
  const display = useComputedStyleDecl("display");
  const displayValue = toValue(display.cascadedValue);
  const instanceKey = useStore($selectedInstanceKey);
  const gridTemplateColumns = useComputedStyleDecl("grid-template-columns");
  const gridTemplateRows = useComputedStyleDecl("grid-template-rows");
  const columnsValue = toValue(gridTemplateColumns.cascadedValue);
  const rowsValue = toValue(gridTemplateRows.cascadedValue);

  const prevRef = useRef<{
    displayValue: string;
    instanceKey: string | undefined;
  }>();

  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = { displayValue, instanceKey };
    // Apply defaults only when display transitions from non-grid to grid
    // on the same instance (not on initial render or instance switch)
    if (
      prev === undefined ||
      prev.instanceKey !== instanceKey ||
      isGridDisplay(prev.displayValue) ||
      isGridDisplay(displayValue) === false
    ) {
      return;
    }
    applyDefaultGridStyles(columnsValue, rowsValue);
  }, [displayValue, instanceKey, columnsValue, rowsValue]);

  return (
    <StyleSection label={label} properties={properties}>
      <Flex
        direction="column"
        gap="2"
        css={{ paddingInline: theme.panel.paddingInline }}
      >
        <Grid
          css={{
            gridTemplateColumns: `1fr 2fr`,
            gap: theme.spacing[4],
          }}
        >
          <PropertyLabel
            label="Display"
            description={propertyDescriptions.display}
            properties={["display"]}
          />
          <SelectControl
            property="display"
            items={orderedDisplayValues.map((name) => ({ name, label: name }))}
          />
        </Grid>
        {(displayValue === "flex" || displayValue === "inline-flex") && (
          <LayoutSectionFlex />
        )}
        {(displayValue === "grid" || displayValue === "inline-grid") && (
          <LayoutSectionGrid />
        )}
      </Flex>
    </StyleSection>
  );
};
