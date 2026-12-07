import { useEffect, useRef, useState } from "react";
import type { StoryObj } from "@storybook/react";
import {
  Box,
  InputField,
  StorySection,
  theme,
} from "@webstudio-is/design-system";
import { validatePrimitiveValue } from "@webstudio-is/project-build/runtime";
import { $builderMode } from "~/shared/nano-states";
import {
  BindingControl,
  BindingPopover,
  type BindingVariant,
} from "./binding-popover";

export default {
  title: "Builder/Binding popover",
  component: BindingPopover,
};

const BindingStory = ({
  variant,
  value,
  error = false,
  removable = true,
  expandLabels,
}: {
  variant: BindingVariant;
  value?: string;
  error?: boolean;
  removable?: boolean;
  expandLabels?: string[];
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const previousMode = $builderMode.get();
    $builderMode.set("design");
    setReady(true);
    return () => $builderMode.set(previousMode);
  }, []);

  useEffect(() => {
    if (ready === false) {
      return;
    }
    containerRef.current
      ?.querySelector<HTMLButtonElement>("button[data-variant]")
      ?.click();
    requestAnimationFrame(() => {
      const editor = document.querySelector<HTMLElement>(
        '[aria-label="Expression editor"]'
      );
      if (editor?.contains(document.activeElement)) {
        (document.activeElement as HTMLElement).blur();
      }
    });
    if (expandLabels === undefined || expandLabels.length === 0) {
      return;
    }
    let cancelled = false;
    let frameId = 0;
    let index = 0;
    const expandNext = () => {
      if (cancelled || index >= expandLabels.length) {
        return;
      }
      const label = expandLabels[index];
      const dialog = document.querySelector('[role="dialog"]');
      const variables = dialog?.querySelector('[data-panel="variables"]');
      const treeButton = variables
        ? Array.from(
            variables.querySelectorAll<HTMLButtonElement>("[data-tree-button]")
          ).find((button) => button.textContent?.startsWith(label))
        : undefined;
      const expandButton =
        treeButton?.parentElement?.querySelector<HTMLButtonElement>(
          'button[aria-label="Expand"]'
        );
      if (expandButton) {
        expandButton.click();
        index += 1;
        frameId = requestAnimationFrame(expandNext);
      } else {
        if (treeButton !== undefined) {
          index += 1;
        }
        frameId = requestAnimationFrame(expandNext);
      }
    };
    frameId = requestAnimationFrame(expandNext);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frameId);
    };
  }, [ready, expandLabels]);

  return (
    <StorySection title="Binding">
      <Box
        ref={containerRef}
        data-floating-panel-container
        css={{
          width: theme.sizes.sidebarWidth,
          height: 720,
          marginLeft: 360,
          marginTop: 100,
        }}
      >
        <BindingControl>
          <InputField aria-label="Value" value="Example" readOnly />
          <BindingPopover
            scope={{
              system: {
                search: {
                  query: "shoes",
                  page: "2",
                  tag: ["running", "trail"],
                },
                params: { slug: "summer-sale" },
                pathname: "/products/summer-sale",
                origin: "https://example.com",
              },
              title: "Example",
              collection: {
                data: { result: { name: "Example" } },
                items: [{ slug: "first" }, { slug: "second" }],
              },
            }}
            aliases={
              new Map([
                ["system", "system"],
                ["title", "title"],
                ["collection", "collection"],
              ])
            }
            variant={variant}
            autoFocus={false}
            value={value}
            validate={
              error
                ? (value) => validatePrimitiveValue(value, "Value")
                : undefined
            }
            onChange={() => {}}
            onRemove={removable ? () => {} : undefined}
          />
        </BindingControl>
      </Box>
    </StorySection>
  );
};

export const Default: StoryObj = {
  render: () => <BindingStory variant="default" />,
};
export const Bound = () => (
  <BindingStory
    variant="bound"
    value="system.search"
    expandLabels={["search", "tag"]}
  />
);
export const Error = () => <BindingStory variant="bound" value="({})" error />;
export const ExpressionSyntaxError = () => (
  <BindingStory variant="bound" value="system.search +" />
);
export const ResetDisabled = () => (
  <BindingStory variant="bound" value="title" removable={false} />
);
