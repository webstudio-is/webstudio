export const screenshotReportHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Visual comparison</title>
    <link rel="stylesheet" href="report.css" />
    <script src="report.js" defer></script>
  </head>
  <body>
    <main>
      <button id="review" hidden>Manual review</button>
      <h1>Visual comparison</h1>
      <p id="revisions"></p>
      <div class="summary" id="summary"></div>
      <div id="errors"></div>
      <nav hidden>
        <button id="previous" aria-keyshortcuts="ArrowLeft">Previous</button>
        <select id="story" aria-label="Visual comparison"></select>
        <button id="next" aria-keyshortcuts="ArrowRight">Next</button>
        <select id="mode" aria-label="View"></select>
      </nav>
      <div id="comparisons"></div>
    </main>
    <script id="visual-report-data" type="application/json">
      __VISUAL_REPORT_DATA__
    </script>
  </body>
</html>
`;

export const screenshotReportClient = `const report = JSON.parse(
  document.querySelector("#visual-report-data").textContent
);

const createElement = (tag, options = {}) => {
  const element = document.createElement(tag);
  if (options.className !== undefined) {
    element.className = options.className;
  }
  if (options.text !== undefined) {
    element.textContent = options.text;
  }
  return element;
};

const revisions = document.querySelector("#revisions");
revisions.append(
  createElement("code", { text: report.baselineLabel }),
  " → ",
  createElement("code", { text: report.currentLabel }),
  \` in \${(report.durationMs / 1000).toFixed(1)}s\`
);

const statuses = ["changed", "added", "removed", "error", "unchanged"];
const counts = Object.fromEntries(statuses.map((status) => [status, 0]));
for (const comparison of report.comparisons) {
  counts[comparison.status] += 1;
}
const summary = document.querySelector("#summary");
for (const status of statuses) {
  summary.append(
    createElement("span", { text: \`\${status}: \${counts[status]}\` })
  );
}

const errors = document.querySelector("#errors");
for (const error of report.errors) {
  errors.append(createElement("pre", { text: error }));
}

const comparisonRoot = document.querySelector("#comparisons");
const important = report.comparisons.filter(
  ({ status }) => status !== "unchanged"
);
if (important.length === 0) {
  comparisonRoot.append(
    createElement("p", { text: "No visual differences detected." })
  );
}

const imageLabels = [
  ["baselinePath", "Baseline", "Baseline for"],
  ["currentPath", "Current", "Current rendering for"],
  ["diffPath", "Diff", "Visual difference for"],
  ["contextDiffPath", "Context diff", "Contextual visual difference for"],
];
const story = document.querySelector("#story");
const mode = document.querySelector("#mode");
const previous = document.querySelector("#previous");
const next = document.querySelector("#next");
const review = document.querySelector("#review");
const navigation = document.querySelector("nav");
let preferredMode = "pair";

const createComparison = (comparison, view) => {
  const article = createElement("article", {
    className: \`comparison \${comparison.status}\`,
  });
  const header = createElement("header");
  const identity = createElement("div");
  identity.append(
    createElement("h2", {
      text: \`\${comparison.title} › \${comparison.name}\`,
    }),
    createElement("code", { text: comparison.id })
  );
  const result = createElement("div");
  result.append(
    createElement("span", {
      className: "status",
      text: comparison.status,
    })
  );
  if (comparison.mismatchPercentage !== undefined) {
    result.append(
      createElement("span", {
        text: \`\${(comparison.differentPixels ?? 0).toLocaleString()} pixels · \${comparison.mismatchPercentage.toFixed(4)}%\`,
      })
    );
  }
  header.append(identity, result);
  article.append(header);
  if (comparison.error !== undefined) {
    article.append(createElement("pre", { text: comparison.error }));
  }

  const changes = comparison.textAnalysis?.changes ?? [];
  if (changes.length > 0) {
    const list = createElement("ul", { className: "text-changes" });
    for (const change of changes) {
      const item = createElement("li");
      const label = createElement("strong", {
        text: change.kind.replaceAll("_", " "),
      });
      const text =
        change.text ?? change.currentText ?? change.baselineText ?? "";
      item.append(label, text === "" ? "" : \`: \${text}\`);
      list.append(item);
    }
    article.append(list);
  }

  const images = createElement("div", { className: "images" });
  if (view) {
    images.classList.add(view);
  }
  const pair = view === "pair" || view === "slider";
  for (const [path, label, altPrefix] of imageLabels) {
    if (!comparison[path]) {
      continue;
    }
    const visible = pair ? path === "baselinePath" || path === "currentPath" : !view || path === view;
    if (!visible) {
      continue;
    }
    const figure = createElement("figure");
    const image = createElement("img");
    if (view === "slider") {
      image.onload = () => {
        // Fit both screenshots at the same scale even when their dimensions differ.
        const screenshots = Array.from(images.querySelectorAll("img"));
        const width = Math.max(...screenshots.map((item) => item.naturalWidth));
        const height = Math.max(...screenshots.map((item) => item.naturalHeight));
        images.style.setProperty("--ratio", width / height);
        for (const item of screenshots) {
          item.style.width = (item.naturalWidth / width) * 100 + "%";
        }
      };
    }
    image.src = comparison[path];
    image.alt = \`\${altPrefix} \${comparison.title} \${comparison.name}\`;
    figure.append(createElement("figcaption", { text: label }), image);
    images.append(figure);
  }
  article.insertBefore(images, view ? article.querySelector(".text-changes") : null);
  if (view === "slider") {
    const slider = createElement("input");
    slider.type = "range";
    slider.setAttribute("aria-label", "Baseline / Current");
    const updateSplit = () => {
      images.style.setProperty("--split", slider.value + "%");
      slider.setAttribute(
        "aria-valuetext",
        \`Baseline \${slider.value}%, Current \${100 - slider.value}%\`
      );
    };
    slider.oninput = updateSplit;
    updateSplit();
    images.append(slider);
  }
  return article;
};

const render = () => {
  const index = story.selectedIndex;
  const comparison = important[index];
  const focused = document.activeElement;
  previous.disabled = index === 0;
  next.disabled = index === important.length - 1;
  if ((focused === previous || focused === next) && focused.disabled) {
    story.focus();
  }
  mode.replaceChildren();
  if (comparison.baselinePath && comparison.currentPath) {
    mode.add(new Option("Side by side", "pair"));
    mode.add(new Option("Slider", "slider"));
  }
  for (const [path, label] of imageLabels) {
    if (comparison[path]) {
      mode.add(new Option(label, path));
    }
  }
  mode.hidden = mode.length < 2;
  mode.value = preferredMode;
  if (mode.selectedIndex < 0 && mode.length) {
    mode.selectedIndex = 0;
  }
  comparisonRoot.replaceChildren(createComparison(comparison, mode.value));
};

if (important.length) {
  review.hidden = false;
  const overview = important.map((comparison) => createComparison(comparison));
  comparisonRoot.append(...overview);
  review.onclick = () => {
    navigation.hidden = !navigation.hidden;
    document.body.classList.toggle("manual", !navigation.hidden);
    comparisonRoot.setAttribute("aria-live", navigation.hidden ? "off" : "polite");
    review.textContent = navigation.hidden ? "Manual review" : "Overview";
    if (navigation.hidden) {
      comparisonRoot.replaceChildren(...overview);
    } else {
      render();
    }
  };
  important.forEach(({ title, name }, index) => {
    story.add(new Option(\`\${index + 1} / \${important.length}   \${title} › \${name}\`));
  });
  story.onchange = render;
  mode.onchange = () => {
    preferredMode = mode.value;
    render();
  };
  previous.onclick = () => {
    story.selectedIndex--;
    render();
  };
  next.onclick = () => {
    story.selectedIndex++;
    render();
  };
  document.addEventListener("keydown", (event) => {
    if (
      navigation.hidden ||
      event.target.matches("input, select") ||
      event.altKey || event.metaKey || event.ctrlKey
    ) {
      return;
    }
    if (event.key === "ArrowLeft") {
      previous.click();
    }
    if (event.key === "ArrowRight") {
      next.click();
    }
  });
}
`;

export const screenshotReportCss = `:root {
  color-scheme: light;
  font-family: Inter, ui-sans-serif, system-ui, sans-serif;
  background: #f6f6f6;
  color: #181818;
}

body {
  margin: 0;
  padding: 32px;
}

main {
  max-width: 1600px;
  margin: auto;
}

h1 {
  margin: 0 0 8px;
}

.summary {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  margin: 24px 0;
}

.summary span,
.status {
  border-radius: 999px;
  background: #e7e7e7;
  padding: 4px 10px;
}

.comparison {
  background: white;
  border: 1px solid #ddd;
  border-radius: 12px;
  margin: 20px 0;
  overflow: hidden;
}

.comparison > header {
  align-items: flex-start;
  display: flex;
  justify-content: space-between;
  gap: 16px;
  padding: 18px;
}

.comparison h2 {
  font-size: 17px;
  margin: 0 0 5px;
}

.comparison header > div:last-child {
  align-items: flex-end;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.changed .status,
.added .status,
.removed .status {
  background: #ffe39c;
}

.error .status {
  background: #ffc4c4;
}

.images {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
  border-top: 1px solid #ddd;
}

figure {
  margin: 0;
  min-width: 0;
  padding: 12px;
  border-right: 1px solid #ddd;
}

figcaption {
  font-weight: 600;
  margin-bottom: 8px;
}

img {
  display: block;
  max-width: 100%;
  border: 1px solid #eee;
}

pre {
  overflow: auto;
  padding: 18px;
  color: #a40000;
}

.text-changes {
  margin: 0 18px 18px;
}

#review { float: right; }
button, select {
  font: inherit;
  font-weight: 500;
  color: #23314b;
  background: white;
  padding: 8px 12px;
  min-height: 38px;
  border: 1px solid #aeb9ca;
  border-radius: 8px;
  cursor: pointer;
}
button:disabled { color: #667085; background: #edf0f5; cursor: default; }
button:enabled:hover, select:hover { border-color: #2457de; }
:focus-visible { outline: 3px solid #2457de; outline-offset: 3px; }
#next:enabled, body:not(.manual) #review { background: #2457de; border-color: #2457de; color: white; }
#next:enabled:hover, body:not(.manual) #review:hover { background: #1842b3; }
.manual {
  --height: max(42vh, 100dvh - 264px);
  --caption: 34px;
  padding: 18px clamp(12px, 2vw, 36px);
  background: #f3f5f9;
  min-height: 100dvh;
  box-sizing: border-box;
  color: #152038;
  font-size: 14px;
  overflow-wrap: anywhere;
}
.manual main {
  max-width: 1800px;
  display: grid;
  grid-template-columns: auto 1fr auto;
  align-items: center;
  column-gap: 24px;
}
.manual #review { grid-column: 3; grid-row: 1 / 3; }
.manual h1 { margin: 0; font-size: 20px; letter-spacing: -0.02em; }
.manual #revisions {
  grid-column: 1 / 3;
  white-space: nowrap;
  min-width: 0;
  margin: 5px 0 0;
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: #54627a;
}
.manual #revisions code { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.manual .summary { grid-column: 2; grid-row: 1; margin: 0; gap: 12px; }
.manual .summary span { color: #475570; background: none; padding: 0; font-size: 13px; }
.manual #errors, nav, #comparisons { grid-column: 1 / -1; min-width: 0; }
nav:not([hidden]) { display: flex; gap: 8px; margin-block: 18px 14px; }
#story { flex: 1; min-width: 0; text-overflow: ellipsis; }
#mode { margin-left: 6px; }
.manual .comparison {
  margin: 0;
  border-color: #d3dae6;
  box-shadow: 0 2px 6px #15203808;
}
.manual header { padding: 14px 18px; align-items: center; gap: 8px 16px; }
.manual header code { font-size: 12px; color: #566580; }
.manual .comparison header > div:last-child {
  flex-direction: row;
  align-items: center;
  white-space: nowrap;
  font-size: 13px;
  color: #475570;
  font-variant-numeric: tabular-nums;
}
.manual .status { font-weight: 600; color: #703b00; background: #fff0cd; }
.manual .added .status { color: #076645; background: #d8f6e8; }
.manual .error .status { color: #9e1515; background: #ffe3e3; }
.manual .images { grid-template-columns: minmax(0, 1fr); position: relative; border-color: #dce1ea; }
.manual .pair { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1px; background: #dce1ea; }
.manual figure { padding: 0; border: 0; background: white; }
.manual figcaption {
  line-height: var(--caption);
  padding-inline: 18px;
  background: #eef2f8;
  color: #394b67;
  font-size: 13px;
  margin: 0;
}
.manual img { width: 100%; max-height: var(--height); object-fit: contain; object-position: center top; border: 0; }
.manual .text-changes {
  margin: 0;
  padding: 12px 32px;
  border-top: 1px solid #dce1ea;
  columns: 3 260px;
  color: #475570;
  font-size: 13px;
  line-height: 1.65;
}
.manual .text-changes li { break-inside: avoid; }
.slider { width: min(100%, calc(var(--height) * var(--ratio, 2))); margin: auto; }
.slider figure { grid-area: 1 / 1; background: transparent; }
.slider figure:nth-child(2) figcaption { text-align: right; background: transparent; }
.slider figure:first-child { clip-path: polygon(0 0, 100% 0, 100% var(--caption), var(--split, 50%) var(--caption), var(--split, 50%) 100%, 0 100%); }
.slider figure:nth-child(2) { clip-path: polygon(0 0, 100% 0, 100% 100%, var(--split, 50%) 100%, var(--split, 50%) var(--caption), 0 var(--caption)); }
.slider::after {
  content: "";
  position: absolute;
  inset: var(--caption) auto 0 var(--split, 50%);
  width: 2px;
  background: #2457de;
  box-shadow: 0 0 0 1px white;
  pointer-events: none;
}
input {
  appearance: none;
  position: absolute;
  top: var(--caption);
  width: calc(100% + 24px);
  height: calc(100% - var(--caption));
  margin: 0 -12px;
  background: transparent;
  cursor: ew-resize;
  z-index: 1;
}
input:focus-visible { outline: 3px solid #2457de; outline-offset: -4px; }
input::-webkit-slider-thumb {
  appearance: none;
  width: 24px;
  height: 36px;
  border-radius: 12px;
  border: 2px solid white;
  background: #2457de;
}
input::-moz-range-thumb { width: 20px; height: 32px; border: 2px solid white; border-radius: 12px; background: #2457de; }

@media (max-width: 900px) {
  .manual main { column-gap: 8px; grid-template-columns: minmax(0, 1fr) auto; }
  .manual #review { grid-column: 2; grid-row: 1; }
  .manual .summary { grid-column: 1 / -1; grid-row: 3; margin-top: 10px; gap: 6px 12px; }
  .manual header { flex-wrap: wrap; }
}
@media (max-width: 620px) {
  .manual { padding: 12px; }
  .manual h1 { font-size: 17px; }
  .manual header { padding: 12px; }
  .manual h2 { font-size: 15px; }
  .manual header code { font-size: 11px; }
  nav:not([hidden]) { flex-wrap: wrap; margin-block: 12px; }
  #story { order: -1; flex-basis: 100%; }
  #mode { flex: 1; min-width: 0; margin: 0; }
  button, select { padding-inline: 8px; min-height: 42px; }
}
`;
