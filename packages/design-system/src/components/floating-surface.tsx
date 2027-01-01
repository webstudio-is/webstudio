import {
  createContext,
  forwardRef,
  useContext,
  type CSSProperties,
  type ForwardRefExoticComponent,
  type RefAttributes,
} from "react";
import { cssVar, declareCssVar } from "../css-var";

const SurfaceLevel = createContext(0);
const surfaceColor = declareCssVar("--floating-surface-color");
// Sticky panel content must paint the same surface as its surroundings.
export const panelBackground = cssVar(
  surfaceColor,
  cssVar("--background-primary")
);
export const floatingBackground = cssVar(
  surfaceColor,
  cssVar("--background-floating-raised")
);

const getBackground = (level: number) => {
  if (level === 1) {
    return cssVar("--background-floating");
  }
  if (level === 2) {
    return cssVar("--background-floating-raised");
  }
  const nested = cssVar("--background-floating-nested");
  if (level === 3) {
    return nested;
  }
  // Diminishing steps keep even very deep stacks close to the theme's
  // nested surface, without imposing a maximum depth.
  const weight = 2 * (1 - 1 / (level - 2));
  return `color-mix(in oklab, ${nested}, ${cssVar("--foreground-primary")} ${weight}%)`;
};

// Put the provider on the content alone. React preserves it across portals,
// while sibling triggers keep their parent's level.
export const withFloatingSurface = <Props extends { style?: CSSProperties }>(
  Content: ForwardRefExoticComponent<Props & RefAttributes<HTMLDivElement>>,
  initialLevel = 2
) => {
  const Surface = forwardRef<HTMLDivElement, Props>((props, ref) => {
    const parent = useContext(SurfaceLevel);
    const level = parent === 0 ? initialLevel : parent + 1;
    const style = { ...props.style, [surfaceColor]: getBackground(level) };
    return (
      <SurfaceLevel.Provider value={level}>
        <Content {...props} style={style} ref={ref} />
      </SurfaceLevel.Provider>
    );
  });
  Surface.displayName = Content.displayName;
  return Surface;
};
