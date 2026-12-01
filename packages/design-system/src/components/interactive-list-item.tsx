import {
  type ComponentProps,
  type Ref,
  forwardRef,
  Children,
  useMemo,
  type ReactNode,
} from "react";
import { styled } from "../stitches.config";
import { Flex } from "./flex";
import { Box } from "./box";
import { theme } from "../stitches.config";
import { DragHandleIcon } from "@webstudio-is/icons";
import { ArrowFocus } from "./primitives/arrow-focus";
import { cssVar } from "../css-var";

const listItemAttribute = "data-list-item";
const listItemAttributes = { [listItemAttribute]: true };

const DragHandleIconStyled = styled(DragHandleIcon, {
  width: theme.spacing[7],
  visibility: "hidden",
  cursor: "grab",
  color: cssVar("--foreground-secondary"),
  flexShrink: 0,
});

const ThumbHolder = styled("div", {
  flexShrink: 0,
});

/**
 * We draw button above rela button positions, therefore we need to have same padding
 */
const sharedPaddingRight = theme.spacing[7];

const IconButtonsWrapper = styled(Flex, {
  position: "absolute",
  right: 0,
  top: 0,
  bottom: 0,
  paddingRight: sharedPaddingRight,
  display: "none",
});

const SuffixWrapper = styled(Flex, {
  position: "absolute",
  right: 0,
  top: 0,
  bottom: 0,
  paddingRight: sharedPaddingRight,
  pointerEvents: "none",
});

const FakeIconButtonsWrapper = styled(Flex, {
  paddingLeft: theme.spacing[5],
  display: "none",
  variants: {
    hasSuffix: {
      true: {
        display: "flex",
        visibility: "hidden",
      },
    },
  },
});

/**
 * Should be a button as otherwise radix trigger doesn't work with keyboard interactions
 */
const ItemButton = styled("button", {
  appearance: "none",
  width: "100%",
  border: "none",
  display: "flex",
  alignItems: "center",
  justifyContent: "start",
  userSelect: "none",
  backgroundColor: "inherit",
  padding: 0,

  paddingRight: sharedPaddingRight,

  height: theme.spacing[11],
  position: "relative",

  "&:focus-visible, &[data-focused=true], &[data-state=open]": {
    [`& ${FakeIconButtonsWrapper}`]: {
      display: "flex",
    },
    [`& ${SuffixWrapper}`]: {
      display: "none",
    },
    [`~ ${IconButtonsWrapper}`]: {
      display: "flex",
    },
    outline: "none",
    backgroundColor: cssVar("--overlay-interaction-hover"),
  },
  variants: {
    hidden: {
      true: {
        opacity: 0.2,
        [`& ${ThumbHolder}`]: {
          opacity: 0.2,
        },
      },
    },
  },
});

type Props = ComponentProps<typeof ItemButton> & {
  id: string;
  index: number;
  hidden?: boolean;
  draggable?: boolean;
  label: React.ReactElement;
  thumbnail?: React.ReactElement;
  suffix?: React.ReactElement;
  buttons?: React.ReactElement;
  // to support Radix trigger asChild
  "data-state"?: "open";
  // for Storybook purposes
  focused?: boolean;
  state?: "open";
  active?: boolean;
  buttonsOverlay?: boolean;
};

const ItemWrapper = styled("div", {
  position: "relative",
  width: "100%",
  "&:hover, &:focus-within, &[data-active=true]": {
    [`& ${ItemButton}`]: {
      backgroundColor: cssVar("--overlay-interaction-hover"),
      [`&[data-draggable=true] ${DragHandleIconStyled}`]: {
        visibility: "visible",
      },
    },
    [`& ${IconButtonsWrapper}`]: {
      display: "flex",
    },
    [`& ${FakeIconButtonsWrapper}`]: {
      display: "flex",
    },
    [`& ${SuffixWrapper}`]: {
      display: "none",
    },
  },
  variants: {
    buttonsOverlay: {
      true: {
        "&[data-active=true]:not(:hover):not(:focus-within)": {
          [`& ${IconButtonsWrapper}`]: {
            display: "none",
          },
          [`& ${SuffixWrapper}`]: {
            display: "flex",
          },
        },
      },
    },
  },
});

const FakeSmallButton = styled("div", {
  width: theme.spacing[9],
  height: theme.spacing[9],
});

export const InteractiveListItem = forwardRef(
  (
    {
      label,
      thumbnail,
      suffix,
      buttons,
      focused,
      state,
      active,
      buttonsOverlay,
      index,
      id,
      hidden,
      draggable,
      "data-state": dataState,
      ...rest
    }: Props,
    ref: Ref<HTMLButtonElement>
  ) => {
    const buttonsCount =
      buttons && buttonsOverlay !== true
        ? // When children is a single element, count results in 0
          Children.count(buttons.props.children) || 1
        : 0;

    const fakeButtonsCount = Math.max(buttonsCount, suffix ? 1 : 0);

    const fakeButtons = useMemo(
      () => (
        <>
          {Array.from(new Array(fakeButtonsCount), (_v, index) => (
            <FakeSmallButton key={index} />
          ))}
        </>
      ),
      [fakeButtonsCount]
    );

    return (
      <ArrowFocus
        render={({ handleKeyDown }) => (
          <ItemWrapper
            buttonsOverlay={buttonsOverlay}
            onKeyDown={(event) => {
              if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                handleKeyDown(event);
              }
            }}
            data-active={active}
          >
            <ItemButton
              ref={ref}
              data-id={id}
              data-draggable={draggable}
              data-focused={focused}
              data-state={state ?? dataState}
              data-active={active}
              tabIndex={index === 0 ? 0 : -1}
              {...listItemAttributes}
              {...rest}
              hidden={hidden}
              disabled={hidden === true || rest.disabled}
            >
              <DragHandleIconStyled
                data-drag-handle={draggable ? true : undefined}
              />

              <Flex shrink align="center" css={{ overflow: "hidden" }}>
                {thumbnail ? <ThumbHolder>{thumbnail}</ThumbHolder> : null}
                {label}
              </Flex>

              <Flex grow={true} />

              {
                // We place fake divs with same dimensions as small buttons here to avoid following warning:
                // Warning: validateDOMNesting(...): <button> cannot appear as a descendant of <button>
                // Real buttons will be placed on top of fake buttons
              }
              <FakeIconButtonsWrapper
                shrink={false}
                gap={2}
                hasSuffix={suffix !== undefined}
              >
                {fakeButtons}
              </FakeIconButtonsWrapper>
            </ItemButton>

            {suffix && (
              <SuffixWrapper gap={2} align="center">
                {suffix}
              </SuffixWrapper>
            )}

            {
              // Real buttons are placed above ItemButton to avoid <button> cannot appear as a descendant of <button> warning
            }
            <IconButtonsWrapper gap={2} align="center">
              {buttons}
            </IconButtonsWrapper>
          </ItemWrapper>
        )}
      />
    );
  }
);

InteractiveListItem.displayName = "InteractiveListItem";

export const InteractiveListArrowFocus = ({
  children,
  dragItemId,
}: {
  children: ReactNode;
  dragItemId?: string;
}) => {
  return (
    <ArrowFocus
      render={({ handleKeyDown }) => (
        <Box
          css={{
            display: "contents",
            pointerEvents: dragItemId ? "none" : "auto",
            // to make DnD work we have to disable scrolling using touch
            touchAction: "none",
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowUp" || event.key === "ArrowDown") {
              handleKeyDown(event, {
                accept: (element) =>
                  element.getAttribute(listItemAttribute) === "true",
              });
            }
          }}
        >
          {children}
        </Box>
      )}
    />
  );
};

export const __testing__ = {
  listItemAttributes,
};
