import { useState, useRef, type FocusEvent, type KeyboardEvent } from "react";
import { useDebouncedCallback } from "use-debounce";

const movementKeys = ["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft"];

export const useKeyboardNavigation = <P extends string>({
  onOpen,
  movementMap,
}: {
  onOpen: (property: P) => void;
  movementMap: Record<P, readonly [up: P, right: P, down: P, left: P]>;
}) => {
  const [activeProperty, setActiveProperty] = useState<P>();
  const lastHovered = useRef(Object.keys(movementMap)[0] as P);
  const isMouseInside = useRef(false);
  const focused = useRef(false);

  // Moving focus into and out of a popover shouldn't restart navigation.
  const handleFocusChange = useDebouncedCallback((element?: Element) => {
    const next = element !== undefined;
    if (focused.current === next) {
      return;
    }
    focused.current = next;
    if (!element) {
      setActiveProperty(undefined);
    } else if (element.matches(":focus-visible")) {
      setActiveProperty((current) => current ?? lastHovered.current);
    }
  }, 100);

  return {
    activeProperty,
    handleHover(property: P | undefined) {
      if (property !== undefined) {
        lastHovered.current = property;
      }
    },
    handlers: {
      onFocus: (event: FocusEvent<Element>) =>
        handleFocusChange(event.currentTarget),
      onBlur: () => handleFocusChange(),
      onMouseMove() {
        setActiveProperty(undefined);
        isMouseInside.current = true;
      },
      onMouseLeave() {
        isMouseInside.current = false;
      },
      onKeyDown(event: KeyboardEvent<HTMLElement>) {
        if (event.target !== event.currentTarget) {
          return;
        }
        const property = activeProperty ?? lastHovered.current;
        const direction = movementKeys.indexOf(event.key);
        if (direction !== -1) {
          event.preventDefault();
          setActiveProperty(
            activeProperty !== undefined || isMouseInside.current
              ? movementMap[property][direction]
              : property
          );
        }
        if (event.key === "Enter") {
          event.preventDefault();
          setActiveProperty(property);
          onOpen(property);
        }
      },
    },
  };
};
