/*
 * Adapted from Animate.css v4.1.1 by Daniel Eden.
 * Keyframe names use kebab case and are shared by the Radix templates.
 * See LICENSES/animate.css-4.1.1.txt.
 */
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

export const zoomInKeyframes = css`
  @keyframes zoom-in {
    from {
      opacity: 0;
      transform: scale3d(0.3, 0.3, 0.3);
    }
    50% {
      opacity: 1;
    }
  }
`;

export const zoomOutKeyframes = css`
  @keyframes zoom-out {
    from {
      opacity: 1;
    }
    50% {
      opacity: 0;
      transform: scale3d(0.3, 0.3, 0.3);
    }
    to {
      opacity: 0;
    }
  }
`;

export const slideInLeftKeyframes = css`
  @keyframes slide-in-left {
    from {
      transform: translate3d(-100%, 0, 0);
      visibility: visible;
    }
    to {
      transform: translate3d(0, 0, 0);
    }
  }
`;

export const slideOutLeftKeyframes = css`
  @keyframes slide-out-left {
    from {
      transform: translate3d(0, 0, 0);
    }
    to {
      visibility: hidden;
      transform: translate3d(-100%, 0, 0);
    }
  }
`;

export const slideInRightKeyframes = css`
  @keyframes slide-in-right {
    from {
      transform: translate3d(100%, 0, 0);
      visibility: visible;
    }
    to {
      transform: translate3d(0, 0, 0);
    }
  }
`;

export const slideOutRightKeyframes = css`
  @keyframes slide-out-right {
    from {
      transform: translate3d(0, 0, 0);
    }
    to {
      visibility: hidden;
      transform: translate3d(100%, 0, 0);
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
