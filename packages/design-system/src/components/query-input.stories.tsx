import { useEffect, useRef, useState } from "react";
import { cssVar } from "../css-var";
import { theme } from "../stitches.config";
import { Box } from "./box";
import { Button } from "./button";
import { Flex } from "./flex";
import { Grid } from "./grid";
import { QueryInput } from "./query-input";
import { fields, findExamples, presets } from "./query-input.story-data";
import { parseQuery } from "./query-input-utils";
import { StoryGrid } from "./storybook";
import { Text } from "./text";

export default { title: "Query Input", component: QueryInput };

const initialQuery = "in:all ";

export const Playground = () => {
  const [value, setValue] = useState(initialQuery);
  const input = useRef<HTMLInputElement>(null);
  const { query, matches } = findExamples(value);
  return (
    <Grid
      gap={3}
      css={{
        maxWidth: `calc(${theme.spacing[35]} * 2)`,
        gridTemplateColumns: "minmax(0, 1fr)",
        "@tablet": {
          gridTemplateColumns: `${theme.spacing[33]} minmax(0, 1fr)`,
        },
      }}
    >
      <Grid
        gap={2}
        css={{
          alignContent: "start",
          "@tablet": { gridColumn: 2, gridRow: 1 },
        }}
      >
        <Flex justify="between" align="baseline" gap={2}>
          <Text variant="titles">Sample project · read-only</Text>
          <Text role="status" color="subtle">
            {matches.length} results
          </Text>
        </Flex>
        <QueryInput
          inputRef={input}
          query={query}
          onChange={setValue}
          resetValue={initialQuery}
          aria-label="Search..."
          placeholder="Search..."
        />
        <Text color="subtle">
          Type or press Space for suggestions. Use ↑ ↓ to move, Enter to insert
          and Escape to dismiss.
        </Text>
        <Box
          key={value}
          css={{ maxHeight: theme.spacing[35], overflow: "auto" }}
        >
          {matches.length === 0 && <Text color="subtle">No results</Text>}
          {matches.map(({ id, kind, name, context, filters }) => (
            <Grid
              key={id}
              css={{
                py: theme.spacing[5],
                borderTop: `1px solid ${cssVar("--border-default")}`,
                overflowWrap: "anywhere",
              }}
            >
              <Flex justify="between" gap={2}>
                <Text variant="labels" userSelect="text">
                  {name}
                </Text>
                <Text color="subtle" userSelect="text">
                  {kind} · {id}
                </Text>
              </Flex>
              <Text color="subtle" userSelect="text">
                {context}
              </Text>
              {filters && (
                <Text variant="mono" userSelect="text">
                  {Object.entries(filters)
                    .map(([field, ids]) => field + ":" + ids.join(","))
                    .join(" ")}
                </Text>
              )}
            </Grid>
          ))}
        </Box>
      </Grid>
      <Grid gap={1} css={{ alignContent: "start", minWidth: 0 }}>
        <Text variant="titles">Try a query</Text>
        {[...presets, "in:instance token:missing"].map((preset) => (
          <Button
            key={preset}
            title={preset}
            color="ghost"
            aria-pressed={value.trim() === preset}
            css={{ justifyContent: "start", maxWidth: "100%" }}
            onClick={() => {
              const next = preset + " ";
              setValue(next);
              input.current?.focus();
              requestAnimationFrame(() =>
                input.current?.setSelectionRange(next.length, next.length)
              );
            }}
          >
            {preset}
          </Button>
        ))}
      </Grid>
    </Grid>
  );
};

const Example = ({
  initial,
  open = false,
}: {
  initial: string;
  open?: boolean;
}) => {
  const [value, setValue] = useState(initial);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) {
      input.current?.focus();
      input.current?.setSelectionRange(initial.length, initial.length);
      input.current?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })
      );
    }
  }, [open, initial]);
  return (
    <QueryInput
      inputRef={input}
      query={parseQuery(value, fields, { boolean: true })}
      onChange={setValue}
      resetValue={initialQuery}
      aria-label="Search..."
      placeholder="Search..."
    />
  );
};

export const States = () => (
  <StoryGrid css={{ width: theme.spacing[31] }}>
    <Example initial="" />
    <Example initial={initialQuery} />
    <Example initial="in:property,value margin" />
    <Example initial="in:instance token:container variable:price" />
    <Example initial="in:instance token:" open />
  </StoryGrid>
);

export const Dark = { render: States, globals: { colorScheme: "dark" } };

export const Narrow = () => (
  <Box css={{ width: theme.spacing[25] }}>
    <Example initial="in:instance variable:price" />
  </Box>
);
