import * as React from "react";
import { useEffect, useRef, useState } from "react";
import { StorySection } from "@webstudio-is/design-system";
import { observe } from "./observe";

const getDistanceToViewportEdge = (element: HTMLDivElement) => {
  const rect = element.getBoundingClientRect();
  const viewportHeight = window.innerHeight;

  if (rect.top > viewportHeight) {
    return `Element is ${rect.top - viewportHeight}px below the viewport.`;
  } else if (rect.bottom < 0) {
    return `Element is ${-rect.bottom}px above the viewport.`;
  } else {
    return "Element is inside the viewport.";
  }
};

export const Observe: React.FC = () => {
  // Ref for the target element to observe
  const targetRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [distance, setDistance] = useState("");

  useEffect(() => {
    if (targetRef.current) {
      // Use a scrollable parent by wrapping the component in a scrollable div.

      const cleanup = observe(
        (isVisible) => {
          setVisible(isVisible);

          setDistance(getDistanceToViewportEdge(targetRef.current!));
        },
        targetRef.current,
        "100px"
      );
      return cleanup;
    }
  }, []);

  return (
    <StorySection title="Observe">
      <div
        style={{
          position: "fixed",
          right: 0,
          top: 0,
          padding: "20px",
          background: visible ? "green" : "red",
        }}
      >
        <div>{visible ? "VISIBLE" : "INVISIBLE"}</div>
        <div>{distance}</div>
      </div>

      <div style={{ height: "1500px" }}>
        <h1>Observer Fixture</h1>
        <h3>Verifying that observation works correctly with rootMargin</h3>
        <p>
          Scroll down and observe that the element’s visibility is detected at
          least 100px before it enters the viewport.
        </p>
      </div>

      <div
        style={{
          height: "150px",
          overflow: "scroll",
          border: "1px solid #ccc",
          padding: "10px",
        }}
      >
        <div style={{ height: "500px" }}></div>

        <div
          ref={targetRef}
          style={{
            height: "50px",
            background: visible ? "lightgreen" : "lightcoral",
            padding: "10px",
          }}
        >
          {visible ? "Visible" : "Not visible"}
        </div>
        <div style={{ height: "500px" }}></div>
      </div>
    </StorySection>
  );
};

export default {
  title: "Animate/Observe",
};
