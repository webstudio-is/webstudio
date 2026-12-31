// bun create ./perf.tsx
// rm -rf ./node_modules
// rm bun.lock
// rm package.json
// bun --port 4002 '**/*.html'
import * as React from "react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { rafInterval } from "../src/runtime/shared/raf-interval";
import { atom } from "nanostores";
import { TextAnimationProgress } from "../src/runtime/shared/text-animation-progress";

const $count = atom(0);

const FPSMeter = () => {
  const [currentFps, setCurrentFps] = useState(0);
  const [overallFps, setOverallFps] = useState(0);
  const [fpsHistory, setFpsHistory] = useState<number[]>([]);

  const lastSecondTime = useRef(performance.now());
  const lastMinuteTime = useRef(performance.now());
  const frameCount = useRef(0); // Frames in the current second
  const minuteFrameCount = useRef(0); // Frames in the current minute
  const totalFrames = useRef(0); // All frames since mount
  const startTime = useRef(performance.now());

  useEffect(() => {
    const update = () => {
      const now = performance.now();
      frameCount.current++;
      minuteFrameCount.current++;
      totalFrames.current++;

      // Update current FPS every second
      if (now - lastSecondTime.current >= 1000) {
        const elapsedSec = now - lastSecondTime.current;
        const fpsSec = Math.round((frameCount.current * 1000) / elapsedSec);
        setCurrentFps(fpsSec);

        // Calculate overall FPS since mount
        const overallElapsed = now - startTime.current;
        const overall = Math.round(
          (totalFrames.current * 1000) / overallElapsed
        );
        setOverallFps(overall);

        frameCount.current = 0;
        lastSecondTime.current = now;
      }

      // Update FPS history every minute
      if (now - lastMinuteTime.current >= 60000) {
        const elapsedMin = now - lastMinuteTime.current;
        const minuteFps = Math.round(
          (minuteFrameCount.current * 1000) / elapsedMin
        );
        setFpsHistory((history) => [...history, minuteFps]);
        minuteFrameCount.current = 0;
        lastMinuteTime.current = now;
      }
    };

    const unsubscribe = $count.subscribe(update);

    return () => {
      unsubscribe();
    };
  }, []);

  return (
    <div
      style={{
        backgroundColor: "black",
        color: "lime",
        padding: "5px",
        fontFamily: "monospace",
        fontSize: "12px",
        border: "1px solid lime",
      }}
    >
      <div>Current FPS: {currentFps}</div>
      <div>Overall FPS: {overallFps}</div>
      <div>
        FPS History (per minute):{" "}
        {fpsHistory.length > 0 ? fpsHistory.join(", ") : "N/A"}
      </div>
    </div>
  );
};

export const Perf = () => {
  return (
    <div>
      <FPSMeter />
      <DoWorkProgress>
        <div style={{ maxWidth: "90%", margin: "0 auto", fontSize: "12px" }}>
          {Array.from(Array(15)).map((_, i) => (
            <p key={i}>
              Lorem ipsum dolor, sit amet consectetur adipisicing elit. Dicta
              perspiciatis quis delectus modi nulla vitae blanditiis dolores
              explicabo error omnis fugiat dolor, velit quod voluptates
              veritatis id. Ipsum, fugiat delectus!{" "}
            </p>
          ))}
        </div>
      </DoWorkProgress>
    </div>
  );
};

const defaultGetStylesAt = (
  t: (number | undefined)[]
): Record<string, string> =>
  t[0] === undefined
    ? {}
    : {
        opacity: `${0.2 + t[0]}`,
        translate: `${(1 - t[0]) * 5}px`,
        scale: `${1 * t[0] + 2 * (1 - t[0])}`,
      };

const handleRender = () => {
  $count.set($count.get() + 1);
};

const slidingWindow = 1500;

const DoWorkProgress = ({ children }: { children: ReactNode }) => {
  const [$progress] = useState(() => atom([0]));

  useEffect(() => {
    let p = 0;

    return rafInterval(() => {
      p += 0.05;

      $progress.set([0.5 + 0.3 * Math.sin(p)]);
    });
  }, [$progress]);

  return (
    <TextAnimationProgress
      $progress={$progress}
      slidingWindow={slidingWindow}
      splitBy={""}
      easing={"linear"}
      getStylesAt={defaultGetStylesAt}
      onRender={handleRender}
    >
      {children}
    </TextAnimationProgress>
  );
};
