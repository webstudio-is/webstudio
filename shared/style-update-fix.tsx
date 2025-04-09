import { use, useState } from "react";

/**
 * This is a workaround for the issue that the style is not applied immediately
 * after dragging a component.
 *
 * To reproduce the issue:
 * Create following tree structure
 * Box label="A" css={{--easing: linear}}
 *  Animation Group runOnCanvas={true} animation={{ easing: "var(--easing)" }}
 *    Header
 * Box label="B"
 *
 * then drag A to B, see empty easing cause error
 */
export const StyleUpdateFix = () => {
  const [wait] = useState(() => {
    return new Promise((resolve) => {
      requestAnimationFrame(() => {
        resolve(true);
      });
    });
  });
  use(wait);

  return undefined;
};
