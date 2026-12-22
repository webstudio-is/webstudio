import { css } from "@webstudio-is/template";

export const fadeInKeyframes = css`
  @keyframes fade-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }
`;

export const fadeOutKeyframes = css`
  @keyframes fade-out {
    from {
      opacity: 1;
    }
    to {
      opacity: 0;
    }
  }
`;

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

export const zoomInKeyframes = css`
  @keyframes zoom-in {
    from {
      opacity: 0;
      transform: scale(0.95);
    }
    to {
      opacity: 1;
      transform: scale(1);
    }
  }
`;

export const zoomOutKeyframes = css`
  @keyframes zoom-out {
    from {
      opacity: 1;
      transform: scale(1);
    }
    to {
      opacity: 0;
      transform: scale(0.95);
    }
  }
`;

export const slideInLeftKeyframes = css`
  @keyframes slide-in-left {
    from {
      transform: translateX(-100%);
    }
    to {
      transform: translateX(0);
    }
  }
`;

export const slideOutLeftKeyframes = css`
  @keyframes slide-out-left {
    from {
      transform: translateX(0);
    }
    to {
      transform: translateX(-100%);
    }
  }
`;

export const slideInRightKeyframes = css`
  @keyframes slide-in-right {
    from {
      transform: translateX(100%);
    }
    to {
      transform: translateX(0);
    }
  }
`;

export const slideOutRightKeyframes = css`
  @keyframes slide-out-right {
    from {
      transform: translateX(0);
    }
    to {
      transform: translateX(100%);
    }
  }
`;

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
