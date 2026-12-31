// bun create ./debug.tsx
// rm -rf ./node_modules
// rm bun.lock
// rm package.json
// bun --port 4002 '**/*.html'

import * as React from "react";
import { useEffect, useRef, useState } from "react";
import { atom } from "nanostores";
import { TextAnimationProgress } from "../src/runtime/shared/text-animation-progress";
import { AnimateChildren } from "../src/runtime/animate-children";
import { AnimateProxy } from "../src/runtime/shared/animate-proxy";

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

const H1 = () => {
  const ref = useRef<HTMLHeadingElement>(null);

  return (
    <h1 style={{ display: "inline-block" }} ref={ref}>
      HELLO
    </h1>
  );
};

export const Perf = () => {
  const [show, setShow] = useState(true);

  const children = (
    <div>
      <h1 style={{ display: "inline-block" }}>ABCDEF</h1>
    </div>
  );

  return (
    <div>
      <FPSMeter />
      <button onClick={() => setShow((s) => !s)}>
        {show ? "Hide" : "Show"}
      </button>
      {show && (
        <>
          <p>
            Lorem ipsum dolor sit amet consectetur adipisicing elit. Repellat
            exercitationem dolore ad alias blanditiis sequi esse quidem optio
            ex, explicabo qui labore ipsam adipisci cupiditate. Explicabo
            perspiciatis consequatur quae saepe.
          </p>
          <p>
            Lorem ipsum dolor sit amet consectetur adipisicing elit. Repellat
            exercitationem dolore ad alias blanditiis sequi esse quidem optio
            ex, explicabo qui labore ipsam adipisci cupiditate. Explicabo
            perspiciatis consequatur quae saepe.
          </p>
          <p>
            Lorem ipsum dolor sit amet consectetur adipisicing elit. Repellat
            exercitationem dolore ad alias blanditiis sequi esse quidem optio
            ex, explicabo qui labore ipsam adipisci cupiditate. Explicabo
            perspiciatis consequatur quae saepe.
          </p>
          <p>
            Lorem ipsum dolor sit amet consectetur adipisicing elit. Repellat
            exercitationem dolore ad alias blanditiis sequi esse quidem optio
            ex, explicabo qui labore ipsam adipisci cupiditate. Explicabo
            perspiciatis consequatur quae saepe.
          </p>
          <p>
            Lorem ipsum dolor sit amet consectetur adipisicing elit. Repellat
            exercitationem dolore ad alias blanditiis sequi esse quidem optio
            ex, explicabo qui labore ipsam adipisci cupiditate. Explicabo
            perspiciatis consequatur quae saepe.
          </p>
          <p>
            Lorem ipsum dolor sit amet consectetur adipisicing elit. Repellat
            exercitationem dolore ad alias blanditiis sequi esse quidem optio
            ex, explicabo qui labore ipsam adipisci cupiditate. Explicabo
            perspiciatis consequatur quae saepe.
          </p>
          <p>
            Lorem ipsum dolor sit amet consectetur adipisicing elit. Repellat
            exercitationem dolore ad alias blanditiis sequi esse quidem optio
            ex, explicabo qui labore ipsam adipisci cupiditate. Explicabo
            perspiciatis consequatur quae saepe.
          </p>
          <p>
            Lorem ipsum dolor sit amet consectetur adipisicing elit. Repellat
            exercitationem dolore ad alias blanditiis sequi esse quidem optio
            ex, explicabo qui labore ipsam adipisci cupiditate. Explicabo
            perspiciatis consequatur quae saepe.
          </p>
          <p>
            Lorem ipsum dolor sit amet consectetur adipisicing elit. Repellat
            exercitationem dolore ad alias blanditiis sequi esse quidem optio
            ex, explicabo qui labore ipsam adipisci cupiditate. Explicabo
            perspiciatis consequatur quae saepe.
          </p>
          <p>
            Lorem ipsum dolor sit amet consectetur adipisicing elit. Repellat
            exercitationem dolore ad alias blanditiis sequi esse quidem optio
            ex, explicabo qui labore ipsam adipisci cupiditate. Explicabo
            perspiciatis consequatur quae saepe.
          </p>{" "}
          <p style={{ marginBottom: "200px" }}>
            Lorem ipsum dolor sit amet consectetur adipisicing elit. Repellat
            exercitationem dolore ad alias blanditiis sequi esse quidem optio
            ex, explicabo qui labore ipsam adipisci cupiditate. Explicabo
            perspiciatis consequatur quae saepe.
          </p>
          <AnimateChildren
            debug={false}
            action={{
              type: "view",
              animations: [
                {
                  name: "Fade In",
                  timing: {
                    fill: "backwards",
                    rangeStart: [
                      "contain",
                      { type: "unit", value: 20, unit: "%" },
                    ],
                    rangeEnd: [
                      "contain",
                      { type: "unit", value: 50, unit: "%" },
                    ],
                  },
                  keyframes: [
                    {
                      offset: 0,
                      styles: {
                        translate: { type: "unparsed", value: "0 100px" },
                      },
                    },
                  ],
                },
                {
                  name: "Fade Out",
                  timing: {
                    fill: "forwards",
                    rangeStart: [
                      "contain",
                      { type: "unit", value: 50, unit: "%" },
                    ],
                    rangeEnd: [
                      "contain",
                      { type: "unit", value: 80, unit: "%" },
                    ],
                  },
                  keyframes: [
                    {
                      offset: 1,
                      styles: {
                        translate: { type: "unparsed", value: "0 -100px" },
                      },
                    },
                  ],
                },
              ],
            }}
          >
            <H1 />
            <AnimateProxy>
              {($progress, _, getStylesAt) => (
                <TextAnimationProgress
                  $progress={$progress}
                  getStylesAt={getStylesAt}
                  slidingWindow={3}
                  splitBy={""}
                  easing="linear"
                >
                  {children}
                </TextAnimationProgress>
              )}
            </AnimateProxy>
          </AnimateChildren>
          <p style={{ marginTop: "200px" }}>
            Lorem ipsum dolor sit amet consectetur adipisicing elit. Repellat
            exercitationem dolore ad alias blanditiis sequi esse quidem optio
            ex, explicabo qui labore ipsam adipisci cupiditate. Explicabo
            perspiciatis consequatur quae saepe.
          </p>{" "}
          <p>
            Lorem ipsum dolor sit amet consectetur adipisicing elit. Repellat
            exercitationem dolore ad alias blanditiis sequi esse quidem optio
            ex, explicabo qui labore ipsam adipisci cupiditate. Explicabo
            perspiciatis consequatur quae saepe.
          </p>
          <p>
            Lorem ipsum dolor sit amet consectetur adipisicing elit. Repellat
            exercitationem dolore ad alias blanditiis sequi esse quidem optio
            ex, explicabo qui labore ipsam adipisci cupiditate. Explicabo
            perspiciatis consequatur quae saepe.
          </p>
          <p>
            Lorem ipsum dolor sit amet consectetur adipisicing elit. Repellat
            exercitationem dolore ad alias blanditiis sequi esse quidem optio
            ex, explicabo qui labore ipsam adipisci cupiditate. Explicabo
            perspiciatis consequatur quae saepe.
          </p>
          <p>
            Lorem ipsum dolor sit amet consectetur adipisicing elit. Repellat
            exercitationem dolore ad alias blanditiis sequi esse quidem optio
            ex, explicabo qui labore ipsam adipisci cupiditate. Explicabo
            perspiciatis consequatur quae saepe.
          </p>
          <p>
            Lorem ipsum dolor sit amet consectetur adipisicing elit. Repellat
            exercitationem dolore ad alias blanditiis sequi esse quidem optio
            ex, explicabo qui labore ipsam adipisci cupiditate. Explicabo
            perspiciatis consequatur quae saepe.
          </p>
          <p>
            Lorem ipsum dolor sit amet consectetur adipisicing elit. Repellat
            exercitationem dolore ad alias blanditiis sequi esse quidem optio
            ex, explicabo qui labore ipsam adipisci cupiditate. Explicabo
            perspiciatis consequatur quae saepe.
          </p>{" "}
          <p>
            Lorem ipsum dolor sit amet consectetur adipisicing elit. Repellat
            exercitationem dolore ad alias blanditiis sequi esse quidem optio
            ex, explicabo qui labore ipsam adipisci cupiditate. Explicabo
            perspiciatis consequatur quae saepe.
          </p>
          <p>
            Lorem ipsum dolor sit amet consectetur adipisicing elit. Repellat
            exercitationem dolore ad alias blanditiis sequi esse quidem optio
            ex, explicabo qui labore ipsam adipisci cupiditate. Explicabo
            perspiciatis consequatur quae saepe.
          </p>
          <p>
            Lorem ipsum dolor sit amet consectetur adipisicing elit. Repellat
            exercitationem dolore ad alias blanditiis sequi esse quidem optio
            ex, explicabo qui labore ipsam adipisci cupiditate. Explicabo
            perspiciatis consequatur quae saepe.
          </p>
          <p>
            Lorem ipsum dolor sit amet consectetur adipisicing elit. Repellat
            exercitationem dolore ad alias blanditiis sequi esse quidem optio
            ex, explicabo qui labore ipsam adipisci cupiditate. Explicabo
            perspiciatis consequatur quae saepe.
          </p>
          <p>
            Lorem ipsum dolor sit amet consectetur adipisicing elit. Repellat
            exercitationem dolore ad alias blanditiis sequi esse quidem optio
            ex, explicabo qui labore ipsam adipisci cupiditate. Explicabo
            perspiciatis consequatur quae saepe.
          </p>
        </>
      )}
    </div>
  );
};
