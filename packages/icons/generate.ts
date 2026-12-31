import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { basename, extname } from "node:path";
import { createHash } from "node:crypto";
import { type Config, optimize } from "svgo";
import { convertSvgToJsx } from "@svgo/jsx";
import { pascalCase } from "change-case";

const prefixCache = new Map<string, string>();
const getHashedPrefix = (path?: string) => {
  if (path === undefined) {
    return "svg";
  }
  const cached = prefixCache.get(path);
  if (cached !== undefined) {
    return cached;
  }
  const hash = createHash("sha256").update(path).digest("hex").slice(0, 8);
  prefixCache.set(path, hash);
  return hash;
};

const sharedPlugins: Config["plugins"] = [
  {
    name: "preset-default",
    params: {
      overrides: {
        // preserve viewBox
        removeViewBox: false,
        convertTransform: false,
        inlineStyles: false,
        cleanupIds: false,
      },
    },
  },
  // convert width/height to viewBox if missing
  { name: "removeDimensions" },
  {
    name: "prefixIds",
    params: {
      prefix: (_node: unknown, info: { path?: string }) =>
        `c${getHashedPrefix(info.path)}`,
      prefixClassNames: false,
    },
  },
];

type GenerateOptions = {
  exportName: string;
  file: string;
  content: string;
  scoped: boolean;
};

// SVGO rewrites both the definitions and the references, including url() and href.
const scopeIds: NonNullable<Config["plugins"]> = [
  { name: "prefixIds", params: { prefix: "${id}", prefixClassNames: false } },
];

const componentDefaults = new Map<string, { strokeWidth?: number }>([
  ["./icons/folder.svg", { strokeWidth: 1 }],
]);

export const generateStringExport = (options: GenerateOptions): string => {
  const { data: optimized } = optimize(options.content, {
    path: options.file,
    plugins: [
      ...sharedPlugins,
      ...(options.scoped ? scopeIds : []),
      {
        name: "addAttributesToSVGElement",
        params: {
          attributes: [
            {
              fill: "currentColor",
              width: "100%",
              height: "100%",
              style: "display: block;",
            },
          ],
        },
      },
    ],
  });
  if (options.scoped) {
    return `const render${options.exportName} = (id: string) => \`${optimized.trim()}\`;
export const ${options.exportName}: string = /* @__PURE__ */ render${options.exportName}("icon");`;
  }
  return `export const ${options.exportName} = \`${optimized.trim()}\`;`;
};

const generateComponentExport = (options: GenerateOptions) => {
  const defaults = componentDefaults.get(options.file);
  if (options.scoped) {
    let viewBox;
    const { data } = optimize(options.content, {
      path: options.file,
      plugins: [
        ...sharedPlugins,
        ...scopeIds,
        {
          name: "extract-icon-contents",
          fn(root) {
            const svg = root.children[0];
            if (svg.type !== "element" || svg.name !== "svg") {
              throw new Error("Expected an SVG root");
            }
            viewBox = svg.attributes.viewBox;
            root.children = svg.children;
            return {};
          },
        },
      ],
    });
    return `
export const ${options.exportName}: IconComponent = /* @__PURE__ */ (() => {
const Icon: IconComponent = forwardRef(
  ({ fill = "none", size = 16, ...props }, forwardedRef) => {
    const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
    return <svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width={size} height={size} fill={fill} {...props} ref={forwardedRef} dangerouslySetInnerHTML={{__html: \`${data}\`}} />;
  }
);
Icon.displayName = "${options.exportName}";
return Icon;
})();
`.trim();
  }
  const { jsx } = convertSvgToJsx({
    target: "react-dom",
    file: options.file,
    svg: options.content,
    svgProps: {
      width: "{size}",
      height: "{size}",
      fill: "{fill}",
      ...(defaults?.strokeWidth === undefined
        ? {}
        : { strokeWidth: "{strokeWidth}" }),
      "{...props}": null,
      ref: "{forwardedRef}",
    },
    plugins: sharedPlugins,
  });
  return `
export const ${options.exportName}: IconComponent = forwardRef(
  ({ fill = "none", size = 16${defaults?.strokeWidth === undefined ? "" : `, strokeWidth = ${defaults.strokeWidth}`}, ...props }, forwardedRef) => {
    return (
      ${jsx}
    );
  }
);
${options.exportName}.displayName = "${options.exportName}";
`.trim();
};

const transformComponentName = (filename: string) => {
  const name = basename(filename, extname(filename));
  // digits cannot start variable name
  return `${pascalCase(name, { mergeAmbiguousCharacters: true }).replace(/^[0-9]/, (char) => `_${char}`)}Icon`;
};

let stringContent = "";
const scopedIcons: string[] = [];
let componentsContent = `
import { forwardRef, useId } from "react";
import type { IconComponent } from "../types";

`.trimStart();

const start = process.hrtime.bigint();
let count = 0;

for (const name of await readdir("./icons")) {
  if (name.endsWith(".svg")) {
    count += 1;
    const exportName = transformComponentName(name);
    const file = `./icons/${name}`;
    const content = await readFile(file, "utf-8");
    const scoped = name === "shader.svg";
    if (scoped) {
      scopedIcons.push(exportName);
      const license = await readFile("./LICENSE-3RD-PARTY", "utf8");
      const notice = `/*! ${license} */\n`;
      stringContent += notice;
      componentsContent += notice;
    }
    stringContent +=
      generateStringExport({ exportName, file, content, scoped }) + "\n\n";
    componentsContent +=
      generateComponentExport({ exportName, file, content, scoped }) + "\n\n";
  }
}

stringContent += `export const getIconMarkup = (icon: string, id: string): string => {
  ${scopedIcons.map((name) => `if (icon === ${name}) { return render${name}(id.replace(/[^a-zA-Z0-9_-]/g, "")); }`).join("\n")}
  return icon;
};`;

await mkdir("./src/__generated__", { recursive: true });
await writeFile("./src/__generated__/svg.ts", stringContent);
await writeFile("./src/__generated__/components.tsx", componentsContent);

const end = process.hrtime.bigint();

console.info(`Compiled ${count} icons in ${(end - start) / BigInt(1e6)}ms`);
