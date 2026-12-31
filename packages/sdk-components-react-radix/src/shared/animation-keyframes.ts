import { css } from "@webstudio-is/template";

const motionPair = (
  [enterName, exitName]: readonly [string, string],
  from: string,
  to: string
) =>
  [
    css`
      @keyframes ${enterName} {
        from {
          ${from}
        }
        to {
          ${to}
        }
      }
    `,
    css`
      @keyframes ${exitName} {
        from {
          ${to}
        }
        to {
          ${from}
        }
      }
    `,
  ] as const;

export const [fadeInKeyframes, fadeOutKeyframes] = motionPair(
  ["fade-in", "fade-out"],
  "opacity: 0;",
  "opacity: 1;"
);

export const getFadeMotionStyles = (durationVar: string) => [
  ...fadeInKeyframes,
  ...fadeOutKeyframes,
  ...css`
    animation-duration: var(${durationVar}, 200ms);
    &[data-state="open"] {
      animation-name: fade-in;
    }
    &[data-state="closed"] {
      animation-name: fade-out;
      animation-fill-mode: forwards;
    }
  `,
];

export const [zoomInKeyframes, zoomOutKeyframes] = motionPair(
  ["zoom-in", "zoom-out"],
  "opacity: 0; transform: scale(0.95);",
  "opacity: 1; transform: scale(1);"
);

export const [slideInLeftKeyframes, slideOutLeftKeyframes] = motionPair(
  ["slide-in-left", "slide-out-left"],
  "transform: translateX(-100%);",
  "transform: translateX(0);"
);

export const [slideInRightKeyframes, slideOutRightKeyframes] = motionPair(
  ["slide-in-right", "slide-out-right"],
  "transform: translateX(100%);",
  "transform: translateX(0);"
);

export const expandDownKeyframes = css`
  @keyframes expand-down {
    from {
      grid-template-rows: 0fr;
      visibility: visible;
    }
    to {
      grid-template-rows: 1fr;
      visibility: visible;
    }
  }
`;

export const collapseUpKeyframes = css`
  @keyframes collapse-up {
    from {
      grid-template-rows: 1fr;
      visibility: visible;
    }
    to {
      grid-template-rows: 0fr;
      visibility: hidden;
    }
  }
`;

export const getDisclosureMotionStyles = (durationVar: `--${string}`) => [
  ...expandDownKeyframes,
  ...collapseUpKeyframes,
  ...css`
    display: grid;
    overflow: hidden;
    animation-duration: var(${durationVar}, 200ms);
    &[data-state="closed"] {
      grid-template-rows: 0fr;
      visibility: hidden;
      animation-name: collapse-up;
      animation-fill-mode: forwards;
    }
    &[data-state="open"] {
      grid-template-rows: 1fr;
      visibility: visible;
      animation-name: expand-down;
    }
  `,
];
