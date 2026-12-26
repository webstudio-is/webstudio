import { forwardRef, type ElementRef, type ReactNode } from "react";

import { AnimationGroupContext } from "./player-progress";

type Props = {
  children?: ReactNode;
};

export const Slot = forwardRef<ElementRef<"div">, Props>((props, ref) => {
  return (
    <AnimationGroupContext.Provider value={undefined}>
      <div
        {...props}
        ref={ref}
        style={{ display: props.children ? "contents" : "block" }}
      />
    </AnimationGroupContext.Provider>
  );
});

Slot.displayName = "Slot";
