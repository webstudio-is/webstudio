import { expect, test } from "vitest";
import {
  ROOT_FOLDER_ID,
  blockComponent,
  type Folder,
  type Instance,
  type Page,
  type Pages,
} from "@webstudio-is/sdk";
import { componentMetas } from "@webstudio-is/sdk-components-registry/metas";
import { migrateResourceFormInstancesMutable } from "@webstudio-is/project-migrations";
import {
  createTemplateComponentFixture,
  renderData,
  ws,
} from "@webstudio-is/template";
import {
  formatPrePublishAuditFinding,
  getProjectCustomCodeDiagnostics,
  getProjectCustomCodeFindings,
  getProjectCustomCodeValidation,
  limitPrePublishAuditFindings,
  runPrePublishAudit,
} from "./pre-publish-audit";

test("keeps the content warning within the shared 500-finding limit", () => {
  const contentWarning = {
    ruleId: "content-database-truncated",
    severity: "warning" as const,
    message: "Published content is incomplete.",
    location: {},
  };
  const existingWarnings = Array.from({ length: 499 }, (_, index) => ({
    ruleId: `warning-${index}`,
    severity: "warning" as const,
    message: "Existing warning",
    location: {},
  }));
  const previousTruncation = {
    ruleId: "audit-truncated",
    severity: "warning" as const,
    message: "Some earlier audit findings were omitted.",
    location: {},
  };

  const findings = limitPrePublishAuditFindings([
    contentWarning,
    ...existingWarnings,
    previousTruncation,
  ]);

  expect(findings).toHaveLength(500);
  expect(findings).toContainEqual(contentWarning);
  expect(findings).toContainEqual(previousTruncation);
  expect(findings.at(-1)?.ruleId).toBe("audit-truncated");
  expect(
    findings.filter(({ ruleId }) => ruleId === "audit-truncated")
  ).toHaveLength(2);
});
const Body = createTemplateComponentFixture("Body");
const Box = createTemplateComponentFixture("Box");
const CodeText = createTemplateComponentFixture("CodeText");
const Heading = createTemplateComponentFixture("Heading");
const Link = createTemplateComponentFixture("Link");
const Paragraph = createTemplateComponentFixture("Paragraph");
const Text = createTemplateComponentFixture("Text");
const Video = createTemplateComponentFixture("Video");

const createPages = (page: Page): Pages => {
  const rootFolder: Folder = {
    id: ROOT_FOLDER_ID,
    name: "Root",
    slug: "",
    children: [page.id],
  };
  return {
    homePageId: page.id,
    rootFolderId: rootFolder.id,
    pages: new Map([[page.id, page]]),
    folders: new Map([[rootFolder.id, rootFolder]]),
  };
};

const marketEdgePage: Page = {
  id: "marketedge",
  name: "MarketEdge",
  path: "/marketedge",
  title: "MarketEdge",
  rootInstanceId: "body",
  meta: {},
};

const runAudit = ({
  pages = createPages(marketEdgePage),
  ...data
}: {
  pages?: Pages;
  instances: Parameters<typeof runPrePublishAudit>[0]["instances"];
  props: Parameters<typeof runPrePublishAudit>[0]["props"];
}) =>
  runPrePublishAudit({
    pages,
    ...data,
    dataSources: new Map(),
    resources: new Map(),
    assets: new Map(),
    metas: componentMetas,
  });

test("warns without blocking legacy invalid HTML", () => {
  const { instances, props } = renderData(
    <Body ws:id="body">
      <ws.element ws:tag="button">
        <Heading ws:id="heading" ws:tag="h3">
          Legacy accordion trigger
        </Heading>
      </ws.element>
    </Body>
  );

  const findings = runAudit({ instances, props });

  expect(findings).toEqual([
    {
      ruleId: "html-content-model",
      severity: "warning",
      message: "Placing <h3> element inside a <button> violates HTML spec.",
      location: {
        pageId: "marketedge",
        pageName: "MarketEdge",
        pagePath: "/marketedge",
        instanceId: "heading",
      },
    },
  ]);
  expect(formatPrePublishAuditFinding(findings[0]!)).toBe(
    'Publish warning for "MarketEdge" (/marketedge): Placing <h3> element inside a <button> violates HTML spec.'
  );
});

test("reports invalid sibling and descendant HTML on each published page, not drafts", () => {
  const { instances, props } = renderData(
    <>
      <Body ws:id="body">
        <Paragraph>
          <Heading ws:id="first" ws:tag="h2">
            <Heading ws:id="nested" ws:tag="h3">
              Nested
            </Heading>
          </Heading>
          <Heading ws:id="second" ws:tag="h2">
            Second
          </Heading>
        </Paragraph>
      </Body>
      <Body ws:id="draft-body">
        <Paragraph>
          <Heading ws:id="draft-heading" ws:tag="h2">
            Draft
          </Heading>
        </Paragraph>
      </Body>
    </>
  );
  const pages = createPages(marketEdgePage);
  pages.pages.set("draft", {
    ...marketEdgePage,
    id: "draft",
    name: "Draft",
    path: "/draft",
    rootInstanceId: "draft-body",
    isDraft: true,
  });
  const findings = runAudit({ pages, instances, props }).filter(
    ({ ruleId }) => ruleId === "html-content-model"
  );

  expect(findings.map(({ location }) => location.instanceId)).toEqual([
    "first",
    "nested",
    "second",
  ]);
  expect(
    findings.every(({ location }) => location.pagePath === "/marketedge")
  ).toBe(true);
});

test("warns for nested and shared Webhook Forms on every published page", () => {
  const pages = createPages(marketEdgePage);
  pages.pages.set("other", {
    ...marketEdgePage,
    id: "other",
    name: "Other",
    path: "/other",
    rootInstanceId: "other-body",
  });
  pages.pages.set("draft", {
    ...marketEdgePage,
    id: "draft",
    name: "Draft",
    path: "/draft",
    rootInstanceId: "draft-body",
    isDraft: true,
  });
  pages.folders.get(ROOT_FOLDER_ID)!.children.push("other", "draft");

  const instance = (
    id: string,
    component: string,
    children: string[] = []
  ): Instance => ({
    type: "instance" as const,
    id,
    component,
    children: children.map((value) => ({ type: "id" as const, value })),
  });
  const instances = new Map<string, Instance>([
    ["body", instance("body", "Body", ["box", "modern", "native"])],
    ["box", instance("box", "Box", ["nested", "shared"])],
    ["nested", instance("nested", "WebhookForm")],
    ["shared", instance("shared", "WebhookForm")],
    ["modern", instance("modern", "ResourceForm")],
    ["native", { ...instance("native", "Element"), tag: "form" }],
    ["other-body", instance("other-body", "Body", ["shared"])],
    ["draft-body", instance("draft-body", "Body", ["draft-form"])],
    ["draft-form", instance("draft-form", "WebhookForm")],
    ["orphan", instance("orphan", "WebhookForm")],
  ]);
  const findings = runAudit({ pages, instances, props: new Map() }).filter(
    ({ ruleId }) => ruleId === "deprecated-webhook-form"
  );

  expect(findings).toEqual([
    {
      ruleId: "deprecated-webhook-form",
      severity: "warning",
      message:
        "Webhook Form is deprecated. Replace it with the Form component.",
      location: {
        pageId: "marketedge",
        pageName: "MarketEdge",
        pagePath: "/marketedge",
        instanceId: "nested",
        instanceSelector: ["nested", "box", "body"],
      },
    },
    {
      ruleId: "deprecated-webhook-form",
      severity: "warning",
      message:
        "Webhook Form is deprecated. Replace it with the Form component.",
      location: {
        pageId: "marketedge",
        pageName: "MarketEdge",
        pagePath: "/marketedge",
        instanceId: "shared",
        instanceSelector: ["shared", "box", "body"],
      },
    },
    {
      ruleId: "deprecated-webhook-form",
      severity: "warning",
      message:
        "Webhook Form is deprecated. Replace it with the Form component.",
      location: {
        pageId: "other",
        pageName: "Other",
        pagePath: "/other",
        instanceId: "shared",
        instanceSelector: ["shared", "other-body"],
      },
    },
  ]);
  expect(formatPrePublishAuditFinding(findings[0]!)).toBe(
    'Publish warning for "MarketEdge" (/marketedge): Webhook Form is deprecated. Replace it with the Form component.'
  );
});

test("historical unmarked Form becomes a warning while marked Form is modern", () => {
  const createData = () => {
    const instances = new Map([
      [
        "body",
        {
          type: "instance" as const,
          id: "body",
          component: "Body",
          children: [{ type: "id" as const, value: "form" }],
        },
      ],
      [
        "form",
        {
          type: "instance" as const,
          id: "form",
          component: "Form",
          children: [],
        },
      ],
    ]);
    return instances;
  };
  const legacyInstances = createData();
  migrateResourceFormInstancesMutable(legacyInstances.values(), false);
  expect(
    runAudit({ instances: legacyInstances, props: new Map() }).filter(
      ({ ruleId }) => ruleId === "deprecated-webhook-form"
    )
  ).toHaveLength(1);

  const modernInstances = createData();
  migrateResourceFormInstancesMutable(modernInstances.values(), true);
  expect(modernInstances.get("form")?.component).toBe("ResourceForm");
  expect(
    runAudit({ instances: modernInstances, props: new Map() }).filter(
      ({ ruleId }) => ruleId === "deprecated-webhook-form"
    )
  ).toEqual([]);
});

test("blocks publishing when a JSON prop has no value", () => {
  const { instances, props } = renderData(<Body ws:id="body" />);
  props.set("missing-value", {
    id: "missing-value",
    instanceId: "body",
    name: "data",
    type: "json",
    value: undefined,
  });

  expect(runAudit({ instances, props })).toContainEqual({
    ruleId: "json-prop-value",
    severity: "error",
    message:
      "JSON prop “data” on “Body” has no value. Set or reset it before publishing.",
    location: { instanceId: "body", propId: "missing-value" },
  });
});

test("allows valid publishable pages and ignores invalid drafts", () => {
  const { instances, props } = renderData(
    <>
      <Body ws:id="body">
        <Paragraph>Valid paragraph</Paragraph>
      </Body>
      <Body ws:id="draft-body">
        <Paragraph>
          <Heading ws:tag="h2">Invalid draft heading</Heading>
        </Paragraph>
      </Body>
    </>
  );
  const pages = createPages(marketEdgePage);
  const draftPage: Page = {
    ...marketEdgePage,
    id: "draft",
    name: "Draft",
    path: "/draft",
    rootInstanceId: "draft-body",
    isDraft: true,
  };
  pages.pages.set(draftPage.id, draftPage);

  expect(
    runAudit({
      pages,
      instances,
      props,
    })
  ).toEqual([]);
});

test("allows valid legacy CodeText children", () => {
  const { instances, props } = renderData(
    <Body ws:id="body">
      <CodeText>
        <Text ws:tag="span">Legacy code text</Text>
      </CodeText>
    </Body>
  );

  expect(runAudit({ instances, props })).toEqual([]);
});

test("allows Video inside a Div with valid children", () => {
  const { instances, props } = renderData(
    <Body ws:id="body">
      <Box>
        <Video>
          <ws.element ws:tag="source" />
          <ws.element ws:tag="track" />
        </Video>
      </Box>
    </Body>
  );

  expect(runAudit({ instances, props })).toEqual([]);
});

test("reports the Link constraint for Video inside a Div", () => {
  const { instances, props } = renderData(
    <Body ws:id="body">
      <Link>
        <Box>
          <Video ws:id="video" controls />
        </Box>
      </Link>
    </Body>
  );

  expect(runAudit({ instances, props })).toEqual([
    {
      ruleId: "html-content-model",
      severity: "warning",
      message: "Placing <video> element inside a <a> violates HTML spec.",
      location: {
        pageId: "marketedge",
        pageName: "MarketEdge",
        pagePath: "/marketedge",
        instanceId: "video",
      },
    },
  ]);
});

test("warns about unknown element tags without throwing", () => {
  const { instances, props } = renderData(
    <Body ws:id="body">
      <ws.element ws:id="custom" ws:tag="custom-element">
        <Paragraph>Custom element content</Paragraph>
      </ws.element>
    </Body>
  );

  expect(runAudit({ instances, props })).toEqual([
    {
      ruleId: "html-content-model",
      severity: "warning",
      message:
        "Placing <custom-element> element inside a <body> violates HTML spec.",
      location: {
        pageId: "marketedge",
        pageName: "MarketEdge",
        pagePath: "/marketedge",
        instanceId: "custom",
      },
    },
  ]);
});

test("allows legacy components with unknown tags", () => {
  const { instances, props } = renderData(
    <Body ws:id="body">
      <ws.element ws:id="legacy" ws:tag="legacy-element" />
    </Body>
  );
  const legacyInstance = instances.get("legacy");
  if (legacyInstance === undefined) {
    throw new Error("Expected legacy instance");
  }
  legacyInstance.component = "LegacyComponent";

  expect(runAudit({ instances, props })).toEqual([]);
});

test("blocks publishing when required audit input is unavailable", () => {
  const { instances, props } = renderData(<Body ws:id="body"></Body>);

  const findings = runPrePublishAudit({
    pages: undefined,
    instances,
    props,
    dataSources: new Map(),
    resources: new Map(),
    assets: new Map(),
    metas: componentMetas,
  });

  expect(findings[0]).toMatchObject({
    ruleId: "project-data",
    severity: "error",
    location: {},
  });
  expect(formatPrePublishAuditFinding(findings[0]!)).toBe(
    "Cannot publish: Project pages are unavailable. Reload the Builder and try again."
  );
});

test("includes existing resource integrity checks in the audit pipeline", () => {
  const { instances, props } = renderData(<Body ws:id="body"></Body>);
  props.set("resource-prop", {
    id: "resource-prop",
    instanceId: "body",
    name: "data",
    type: "resource",
    value: "missing-prop-resource",
  });
  const findings = runPrePublishAudit({
    pages: createPages(marketEdgePage),
    instances,
    props,
    dataSources: new Map([
      [
        "resource-variable",
        {
          id: "resource-variable",
          scopeInstanceId: "body",
          name: "Products",
          type: "resource",
          resourceId: "missing-resource",
        },
      ],
    ]),
    resources: new Map(),
    assets: new Map(),
    metas: componentMetas,
  });

  expect(findings).toEqual([
    {
      ruleId: "resource-integrity",
      severity: "error",
      message:
        'resource variable "Products" (resource-variable) references missing resource "missing-resource".',
      location: {
        dataSourceId: "resource-variable",
        instanceId: "body",
        resourceId: "missing-resource",
      },
    },
    {
      ruleId: "resource-integrity",
      severity: "error",
      message:
        'prop "data" (resource-prop) references missing resource "missing-prop-resource".',
      location: {
        propId: "resource-prop",
        resourceId: "missing-prop-resource",
        instanceId: "body",
      },
    },
  ]);
});

test("includes Content Block source integrity checks in the audit pipeline", () => {
  const { instances, props } = renderData(<Body ws:id="body"></Body>);
  instances.set("block", {
    type: "instance",
    id: "block",
    component: blockComponent,
    children: [],
  });
  props.set("source", {
    id: "source",
    instanceId: "block",
    name: "src",
    type: "asset",
    value: "missing-post",
  });

  expect(runAudit({ instances, props })).toContainEqual({
    ruleId: "content-block-source-integrity",
    severity: "error",
    message:
      'Content Block source prop "source" references missing Asset "missing-post".',
    location: {
      instanceId: "block",
      propId: "source",
      assetId: "missing-post",
    },
  });
});

test("accepts valid mixed HTML, CSS, and JavaScript in project custom code", () => {
  const { instances, props } = renderData(<Body ws:id="body"></Body>);
  const code = [
    "<!-- Analytics and metadata -->",
    '<base href="https://example.com/">',
    "<title>Example Site</title>",
    '<meta name="theme-color" content="#ffffff" />',
    '<link rel="stylesheet" href="https://example.com/theme.css">',
    "<style>:root { --accent: #00f; } @media (min-width: 600px) { body { color: var(--accent); } }</style>",
    '<script src="https://example.com/analytics.js" defer></script>',
    "<script>const ok = 1 < 2 && 3 > 2; console.log(ok);</script>",
    '<script language="JavaScript">const legacyOk = 1;</script>',
    '<script language="VBScript">Dim ignored</script>',
    '<script type="text/javascript; charset=utf-8">not executed by browsers {{{</script>',
    '<script type="module">import { init } from "https://example.com/mod.js"; await init();</script>',
    '<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite"}</script>',
    '<script type="importmap">{"imports":{"app":"/app.js"}}</script>',
    '<script type="speculationrules">{"prerender":[]}</script>',
    '<style type="text/css; charset=utf-8">invalid {</style>',
    '<style type=" text/css ">invalid {</style>',
    '<noscript><link rel="stylesheet" href="https://example.com/noscript.css"></noscript>',
    '<noscript><img src="/p"></noscript><meta name="description" content="Example">',
    '<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-XXXX"></iframe></noscript>',
    "<template><p>First paragraph<p>Second paragraph<ul><li>One<li>Two</ul></template>",
    "<template><table><tr><td>A<td>B</table></template>",
    "<template><pre>\nHello</pre></template>",
    "<template><pre>\n  hello\n</pre></template>",
    "<template><pre>\r\n  hello\r\n</pre></template>",
    "<template><pre>\n  <span>hello</span>\n</pre></template>",
    "<template><textarea>&#10;hello</textarea></template>",
    "<template><textarea>&#x0a;  hello</textarea></template>",
    "<template><textarea>\nhello</textarea></template>",
    "<template><svg><template></template></svg></template>",
    "<template><svg><path /></svg></template>",
    "<script><!-- const x = 1; --></script>",
    '<meta name="x" content="1">\r\n<style>body { color: red; }</style>\r\n',
    '<template><svg><script href="/app.js">invalid +</script></svg></template>',
    '<template><svg><script xlink:href="/app.js">invalid +</script></svg></template>',
  ].join("\n");

  const findings = runPrePublishAudit({
    pages: createPages(marketEdgePage),
    projectSettings: { meta: { code }, compiler: {} },
    instances,
    props,
    dataSources: new Map(),
    resources: new Map(),
    assets: new Map(),
    metas: componentMetas,
  });

  expect(findings).toEqual([]);
});

test.each([
  [
    "CSS nesting with &",
    "<style>.card { color: red; &:hover { color: blue; } }</style>",
  ],
  [
    "@supports selector()",
    "<style>@supports selector(:has(a)) { a { color: red; } }</style>",
  ],
  [
    "@supports (selector())",
    "<style>@supports (selector(:has(a))) { a { color: red; } }</style>",
  ],
  [
    "@import with semicolon",
    '<style>@import url("https://example.com/a.css");</style>',
  ],
  [
    "@layer statement with trailing comment",
    "<style>@layer base; /* credits */</style>",
  ],
  [
    "@media range syntax",
    "<style>@media (width >= 600px) { body { color: red; } }</style>",
  ],
])("accepts valid modern CSS inside style blocks (%s)", (_label, code) => {
  const { instances, props } = renderData(<Body ws:id="body"></Body>);

  const findings = runPrePublishAudit({
    pages: createPages(marketEdgePage),
    projectSettings: { meta: { code }, compiler: {} },
    instances,
    props,
    dataSources: new Map(),
    resources: new Map(),
    assets: new Map(),
    metas: componentMetas,
  });

  expect(findings).toEqual([]);
});

test.each([
  [
    "extra closing brace",
    "<style>body { color: red; }}</style>",
    "Selector is expected",
  ],
  ["missing colon", "<style>body { color }</style>", "Colon is expected"],
  [
    "invalid @import prelude",
    "<style>@import 123;</style>",
    "String or url() is expected",
  ],
  [
    "unclosed function",
    "<style>body { color: rgb(1, 2, 3 }</style>",
    '")" is expected',
  ],
  [
    "unclosed block",
    "<style>body { color: red;</style>",
    "Identifier is expected",
  ],
  [
    "unclosed media block",
    "<style>@media (min-width: 600px) { a { color: red; }</style>",
    "Unexpected end of input",
  ],
  [
    "unclosed comment",
    "<style>body { color: red /* }</style>",
    "Unexpected end of input",
  ],
  [
    "unclosed string",
    '<style>a { color: "unclosed }</style>',
    "Unexpected input",
  ],
  [
    "nested selector inside @font-face",
    "<style>@font-face { font-family: x; src: url(x.woff2); .child { color: red } }</style>",
    "Identifier is expected",
  ],
  [
    "uppercase TEXT/CSS style type validates CSS",
    '<style type="TEXT/CSS">body { color }</style>',
    "Colon is expected",
  ],
  [
    "empty style type validates CSS",
    '<style type="">body { color }</style>',
    "Colon is expected",
  ],
  [
    "invalid style inside noscript",
    "<noscript><style>body { color }</style></noscript>",
    "Colon is expected",
  ],
  [
    "CSS nesting without & (css-tree limitation)",
    "<style>.card { .title { color: red; } }</style>",
    "Identifier is expected",
  ],
  [
    "missing optional semicolon at EOF",
    '<style>@import url("https://example.com/a.css")</style>',
    "Semicolon or block is expected",
  ],
  [
    "typed @function syntax (css-tree limitation)",
    "<style>@function --negate(--x <number>) returns <number> { result: calc(-1 * var(--x)); }</style>",
    '")" is expected',
  ],
])(
  "warns without blocking on CSS syntax issues or parser limitations in style blocks (%s)",
  (_label, code, expectedMessage) => {
    const { instances, props } = renderData(<Body ws:id="body"></Body>);

    const findings = runPrePublishAudit({
      pages: createPages(marketEdgePage),
      projectSettings: { meta: { code }, compiler: {} },
      instances,
      props,
      dataSources: new Map(),
      resources: new Map(),
      assets: new Map(),
      metas: componentMetas,
    });

    expect(findings).toEqual([
      {
        ruleId: "project-custom-code",
        severity: "warning",
        message: expectedMessage,
        location: {},
      },
    ]);
  }
);

test.each([
  ["raw CSS rule", "body { color: red; }"],
  ["raw @import with semicolon", '@import url("https://example.com/app.css");'],
  ["raw @media rule", "@media (min-width: 600px) { body { color: red; } }"],
  [
    "raw @media range rule with <",
    "@media (width < 600px) { body { color: red } }",
  ],
  [
    "mixed metadata and bare @media range rule with <",
    '<meta name="a" content="b">\n@media (width < 600px) { body { color: red } }',
  ],
  [
    "raw CSS rule with < inside string content",
    'body::before { content: "<hello>"; }',
  ],
  [
    "raw CSS rule with balanced HTML tag inside string content",
    'body::before { content: "<b>hi</b>"; }',
  ],
  ["raw @layer with trailing comment", "@layer base; /* credits */"],
  [
    "vendor-prefixed @-webkit-keyframes",
    "@-webkit-keyframes spin { from { opacity: 0 } to { opacity: 1 } }",
  ],
  [
    "multiple bare CSS text nodes deduplicated",
    '<meta name="a" content="b">\nbody { color: red; }\n<link rel="preconnect" href="https://example.com">\n.card { padding: 8px; }',
  ],
])(
  "flags bare CSS in head custom code with wrap-in-style guidance (%s)",
  (_label, code) => {
    const { instances, props } = renderData(<Body ws:id="body"></Body>);

    const findings = runPrePublishAudit({
      pages: createPages(marketEdgePage),
      projectSettings: { meta: { code }, compiler: {} },
      instances,
      props,
      dataSources: new Map(),
      resources: new Map(),
      assets: new Map(),
      metas: componentMetas,
    });

    expect(findings).toEqual([
      {
        ruleId: "bare-css-in-custom-code",
        severity: "warning",
        message:
          "Custom code contains CSS outside a <style> tag. Wrap CSS in <style>...</style> so browsers apply it instead of rendering it as text.",
        location: {},
      },
    ]);
  }
);

test.each([
  ["raw invalid CSS rule", "body { color: red"],
  ["bare CSS declaration", "color: red;"],
  ["bare JS statement", "console.log(1);"],
  ["plain text with braces", "Hello {world}"],
  ["plain text with less-than sign", "1 < 2"],
  ["plain text with @ and semicolon", "@support; please contact"],
  [
    "leading nbsp entity ending head before metadata",
    '&nbsp;<meta name="description" content="Example">',
  ],
  [
    "leading nbsp character ending head before metadata",
    '\u00a0<meta name="description" content="Example">',
  ],
  [
    "multiple non-CSS top-level text nodes deduplicated",
    '<meta name="a" content="b">\nHello {world}\n<link rel="preconnect" href="https://example.com">\n@support; please contact',
  ],
])(
  "warns without blocking on non-CSS top-level text in head custom code (%s)",
  (_label, code) => {
    const { instances, props } = renderData(<Body ws:id="body"></Body>);

    const findings = runPrePublishAudit({
      pages: createPages(marketEdgePage),
      projectSettings: { meta: { code }, compiler: {} },
      instances,
      props,
      dataSources: new Map(),
      resources: new Map(),
      assets: new Map(),
      metas: componentMetas,
    });

    expect(findings.length).toBeGreaterThan(0);
    expect(findings.every(({ severity }) => severity === "warning")).toBe(true);
  }
);

test.each([
  ["div element", "<div><span>Not allowed in head</span></div>", "div"],
  [
    "custom element",
    '<custom-widget data-id="1"></custom-widget>',
    "custom-widget",
  ],
  ["misspelled style tag pair", "<styl>body { color: red; }</styl>", "styl"],
  ["misspelled script tag pair", "<scrip>console.log(1);</scrip>", "scrip"],
  [
    "bare tracking img outside noscript",
    '<img src="/pixel.gif" alt="" />',
    "img",
  ],
  [
    "duplicate non-head tag deduplicated",
    "<div>One</div><div>Two</div>",
    "div",
  ],
  [
    "top-level svg with external href script only reports non-head svg",
    '<svg><script href="/app.js">invalid +</script></svg>',
    "svg",
  ],
])(
  "warns without blocking on balanced unknown or non-head elements in custom code (%s)",
  (_label, code, tag) => {
    const { instances, props } = renderData(<Body ws:id="body"></Body>);

    const findings = runPrePublishAudit({
      pages: createPages(marketEdgePage),
      projectSettings: { meta: { code }, compiler: {} },
      instances,
      props,
      dataSources: new Map(),
      resources: new Map(),
      assets: new Map(),
      metas: componentMetas,
    });

    expect(findings).toEqual([
      {
        ruleId: "project-custom-code",
        severity: "warning",
        message: `Placing <${tag}> element inside a <head> violates HTML spec.`,
        location: {},
      },
    ]);
  }
);

test.each([
  [
    "duplicate attribute on metadata element",
    '<meta name="description" name="duplicate" content="Example">',
  ],
  [
    "balanced noscript with duplicate attribute",
    '<meta name="a" name="b"><noscript><img src="/p"></noscript>',
  ],
  [
    "missing whitespace between attributes",
    '<meta name="description"content="Example">',
  ],
  [
    "malformed attribute syntax on closed tag",
    '<meta name="description" ="bad">',
  ],
  ["unclosed HTML comment", "<!-- unclosed"],
  ["unclosed CDATA section in HTML", "<![CDATA[unclosed"],
  ["balanced foster-parented table markup", "<table><div>moved</div></table>"],
  ["self-closing solidus with matching closing tag", "<div /></div>"],
])(
  "warns without blocking on non-critical HTML validation issues (%s)",
  (_label, code) => {
    const { instances, props } = renderData(<Body ws:id="body"></Body>);

    const findings = runPrePublishAudit({
      pages: createPages(marketEdgePage),
      projectSettings: { meta: { code }, compiler: {} },
      instances,
      props,
      dataSources: new Map(),
      resources: new Map(),
      assets: new Map(),
      metas: componentMetas,
    });

    expect(findings.length).toBeGreaterThan(0);
    expect(findings.every(({ severity }) => severity === "warning")).toBe(true);
  }
);

test.each([
  ["unclosed style tag", "<style>body { color: red; }"],
  ["misspelled style closing tag", "<style>body { color: red; }</styl>"],
  ["stray style closing tag", "body { color: red; }</style>"],
  ["self-closing style tag", "<style />"],
  ["unclosed script tag", "<script>console.log(1);"],
  ["unclosed script with HTML comment", "<script><!-- const x = 1;"],
  ["misspelled script closing tag", "<script>console.log(1);</scrip>"],
  ["stray script closing tag", "</script>"],
  ["stray closing tag after comment", "<!-- ok --></script>"],
  ["self-closing script tag", '<script src="/app.js" />'],
  ["unclosed noscript tag", '<noscript><link rel="stylesheet" href="/a.css">'],
  ["unclosed noscript img tag", '<noscript><img src="/p">'],
  ["unclosed template tag", "<template><p>First"],
  [
    "unclosed inner span inside template",
    "<template><div><span>unclosed</div></template>",
  ],
  [
    "unclosed foreign SVG path inside template",
    "<template><svg><path></svg></template>",
  ],
  ["unclosed foreign SVG path at top level", "<svg><path></svg>"],
  ["unclosed inner span inside div", "<div><span>unclosed</div>"],
  ["unclosed foster-parented div in table", "<table><div>unclosed</table>"],
  [
    "pasted doctype before metadata",
    '<!doctype html><meta name="a" content="b">',
  ],
  ["unclosed div tag", "<div>unclosed"],
  ["self-closing non-void div tag", "<div />"],
  ["unclosed unknown element", "<styl>body { color: red; }"],
  ["stray void closing tag", "<meta></meta>"],
  ["malformed empty end tag", "</>"],
  ["premature closing head tag", "</head>"],
  ["premature closing head and body tags", "</head><body><div>hi</div>"],
  ["explicit body tag in head", "<body><div>hi</div></body>"],
  ["duplicate head tag", '<head><meta name="a" content="b"></head>'],
])("rejects malformed HTML, style, or script markup (%s)", (_label, code) => {
  const { instances, props } = renderData(<Body ws:id="body"></Body>);

  const findings = runPrePublishAudit({
    pages: createPages(marketEdgePage),
    projectSettings: { meta: { code }, compiler: {} },
    instances,
    props,
    dataSources: new Map(),
    resources: new Map(),
    assets: new Map(),
    metas: componentMetas,
  });

  expect(findings).toEqual([
    {
      ruleId: "project-custom-code",
      severity: "error",
      message: "Entered HTML has a validation error.",
      location: {},
    },
  ]);
});

test.each([
  ["classic script syntax error", "<script>const x = ;</script>"],
  [
    "unclosed classic script block",
    "<script>if (true) { console.log(1);</script>",
  ],
  ["import in classic script", '<script>import x from "./x.js";</script>'],
  [
    "module script syntax error",
    '<script type="module">import { x from "./x.js";</script>',
  ],
  [
    "legacy language=JavaScript syntax error",
    '<script language="JavaScript">function (</script>',
  ],
  [
    "empty type attribute classic script syntax error",
    '<script type="">const broken = ;</script>',
  ],
  [
    "HTML script with href still validates inline JS",
    '<script href="/app.js">const broken = ;</script>',
  ],
  [
    "SVG script with src still validates inline JS",
    '<template><svg><script src="/app.js">invalid +</script></svg></template>',
  ],
])(
  "warns without blocking on invalid JavaScript in script blocks (%s)",
  (_label, code) => {
    const { instances, props } = renderData(<Body ws:id="body"></Body>);

    const findings = runPrePublishAudit({
      pages: createPages(marketEdgePage),
      projectSettings: { meta: { code }, compiler: {} },
      instances,
      props,
      dataSources: new Map(),
      resources: new Map(),
      assets: new Map(),
      metas: componentMetas,
    });

    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      ruleId: "project-custom-code",
      severity: "warning",
      location: {},
    });
    expect(findings[0]?.message.length).toBeGreaterThan(0);
  }
);

test("validates legacy pages.meta.code when projectSettings is absent", () => {
  const { instances, props } = renderData(<Body ws:id="body"></Body>);
  const pages = createPages(marketEdgePage);
  pages.meta = { code: "<style>body { color: red; }" };

  const findings = runAudit({ pages, instances, props });

  expect(findings).toHaveLength(1);
  expect(findings[0]).toMatchObject({
    ruleId: "project-custom-code",
    severity: "error",
    location: {},
  });
});

test("handles SVG template inside HTML template without throwing, accepts unknown HTML attributes, and accepts ASCII whitespace before metadata", () => {
  expect(
    getProjectCustomCodeFindings(
      "<template><svg><template></template></svg></template>"
    )
  ).toEqual([]);
  expect(
    getProjectCustomCodeFindings(
      '<meta name="description" content="Example" data-custom="1" unknown-attr="ok">'
    )
  ).toEqual([]);
  expect(
    getProjectCustomCodeFindings(
      ' \t\n\f\r<meta name="description" content="Example">'
    )
  ).toEqual([]);
});

test("reports JS syntax warnings alongside balanced noscript, bare CSS, and unclosed comment warnings without blocking", () => {
  const noscriptFindings = getProjectCustomCodeFindings(
    '<noscript><img src="/p"></noscript><script>const x = ;</script>'
  );
  expect(noscriptFindings).toHaveLength(1);
  expect(noscriptFindings[0]).toMatchObject({
    ruleId: "project-custom-code",
    severity: "warning",
    location: {},
  });

  const bareCssFindings = getProjectCustomCodeFindings(
    "body { color: red; }<script>const x = ;</script>"
  );
  expect(bareCssFindings).toHaveLength(2);
  expect(bareCssFindings[0]).toEqual({
    ruleId: "bare-css-in-custom-code",
    severity: "warning",
    message:
      "Custom code contains CSS outside a <style> tag. Wrap CSS in <style>...</style> so browsers apply it instead of rendering it as text.",
    location: {},
  });
  expect(bareCssFindings[1]).toMatchObject({
    ruleId: "project-custom-code",
    severity: "warning",
    location: {},
  });

  const unclosedCommentWithJsWarning = getProjectCustomCodeFindings(
    "<script>const x = ;</script><!-- unclosed"
  );
  expect(unclosedCommentWithJsWarning).toHaveLength(2);
  expect(unclosedCommentWithJsWarning[0]).toEqual({
    ruleId: "project-custom-code",
    severity: "warning",
    message: "Entered HTML has a validation error.",
    location: {},
  });
  expect(unclosedCommentWithJsWarning[1]).toMatchObject({
    ruleId: "project-custom-code",
    severity: "warning",
    location: {},
  });
});

test("enforces the shared 50,000-character limit for project custom code before parsing", () => {
  const maxValidCode = `<!-- ${"a".repeat(50_000 - 9)} -->`;
  expect(maxValidCode).toHaveLength(50_000);
  expect(getProjectCustomCodeValidation(maxValidCode)).toEqual({
    findings: [],
    issues: [],
  });

  const oversizedCode = `<!-- ${"a".repeat(50_001 - 9)} -->`;
  expect(oversizedCode).toHaveLength(50_001);
  expect(getProjectCustomCodeValidation(oversizedCode)).toEqual({
    findings: [
      {
        ruleId: "project-custom-code",
        severity: "error",
        message: "Custom code exceeds 50,000 characters.",
        location: {},
      },
    ],
    issues: [
      {
        type: "projectCustomCode",
        code: "project-custom-code",
        id: "max-length",
        inputHash: expect.any(String),
      },
    ],
  });

  const oversizedWhitespace = " ".repeat(50_001);
  expect(getProjectCustomCodeValidation(oversizedWhitespace)).toEqual({
    findings: [
      {
        ruleId: "project-custom-code",
        severity: "error",
        message: "Custom code exceeds 50,000 characters.",
        location: {},
      },
    ],
    issues: [
      {
        type: "projectCustomCode",
        code: "project-custom-code",
        id: "max-length",
        inputHash: expect.any(String),
      },
    ],
  });
  expect(getProjectCustomCodeDiagnostics(oversizedWhitespace)).toEqual([
    {
      finding: {
        ruleId: "project-custom-code",
        severity: "error",
        message: "Custom code exceeds 50,000 characters.",
        location: {},
      },
      from: 0,
      to: oversizedWhitespace.length,
    },
  ]);
});

test("reports precise parser source ranges for local custom-code diagnostics and whole-snippet ranges for document-wide findings", () => {
  const unclosedTagCode = `<meta name="a">\n<div>unclosed`;
  const [unclosedDiagnostic] = getProjectCustomCodeDiagnostics(unclosedTagCode);
  expect(unclosedDiagnostic?.finding.severity).toBe("error");
  expect(
    unclosedTagCode.slice(unclosedDiagnostic.from, unclosedDiagnostic.to)
  ).toBe("<div>");

  const strayClosingCode = `<meta name="a"></script>`;
  const [strayDiagnostic] = getProjectCustomCodeDiagnostics(strayClosingCode);
  expect(strayDiagnostic?.finding.severity).toBe("error");
  expect(strayClosingCode.slice(strayDiagnostic.from, strayDiagnostic.to)).toBe(
    "</script>"
  );

  const nonHeadTagCode = `<meta name="a">\n<div class="banner">ok</div>`;
  const [nonHeadDiagnostic] = getProjectCustomCodeDiagnostics(nonHeadTagCode);
  expect(nonHeadDiagnostic?.finding.severity).toBe("warning");
  expect(
    nonHeadTagCode.slice(nonHeadDiagnostic.from, nonHeadDiagnostic.to)
  ).toBe('<div class="banner">');

  const styleCode = `<meta name="a">\n<style>\n  body { color: red; }\n  a { color red; }\n</style>`;
  const [styleDiagnostic] = getProjectCustomCodeDiagnostics(styleCode);
  expect(styleDiagnostic?.finding.severity).toBe("warning");
  expect(styleDiagnostic.from).toBeGreaterThan(styleCode.indexOf("<style>"));
  expect(styleDiagnostic.to).toBeLessThanOrEqual(styleCode.indexOf("</style>"));
  expect(styleDiagnostic.to - styleDiagnostic.from).toBeLessThan(
    styleCode.length
  );

  const scriptCode = `<meta name="a">\n<script>\n  const ok = 1;\n  const broken = ;\n</script>`;
  const [scriptDiagnostic] = getProjectCustomCodeDiagnostics(scriptCode);
  expect(scriptDiagnostic?.finding.severity).toBe("warning");
  expect(scriptCode.slice(scriptDiagnostic.from, scriptDiagnostic.to)).toBe(
    ";"
  );

  const bareCssCode = "body { color: red; }";
  const [bareCssDiagnostic] = getProjectCustomCodeDiagnostics(bareCssCode);
  expect(bareCssDiagnostic?.finding.severity).toBe("warning");
  expect({ from: bareCssDiagnostic.from, to: bareCssDiagnostic.to }).toEqual({
    from: 0,
    to: bareCssCode.length,
  });

  const oversizedCode = `<!-- ${"a".repeat(50_001 - 9)} -->`;
  const [oversizedDiagnostic] = getProjectCustomCodeDiagnostics(oversizedCode);
  expect(oversizedDiagnostic?.finding.severity).toBe("error");
  expect({
    from: oversizedDiagnostic.from,
    to: oversizedDiagnostic.to,
  }).toEqual({
    from: 0,
    to: oversizedCode.length,
  });
});

test("underlines the preceding visible code character for HTML, CSS, and JS EOF errors followed by trailing newlines", () => {
  const htmlEofCode = `<style>body { color: red; }\n`;
  const [htmlEofDiagnostic] = getProjectCustomCodeDiagnostics(htmlEofCode);
  expect(htmlEofDiagnostic?.finding.severity).toBe("error");
  expect(htmlEofCode.slice(htmlEofDiagnostic.from, htmlEofDiagnostic.to)).toBe(
    "}"
  );

  const cssEofCode = `<style>\n  body { color: red;\n</style>`;
  const [cssEofDiagnostic] = getProjectCustomCodeDiagnostics(cssEofCode);
  expect(cssEofDiagnostic?.finding.severity).toBe("warning");
  expect(cssEofCode.slice(cssEofDiagnostic.from, cssEofDiagnostic.to)).toBe(
    ";"
  );

  const jsEofCode = `<script>\n  function f() {\n    const a = 1;\n</script>`;
  const [jsEofDiagnostic] = getProjectCustomCodeDiagnostics(jsEofCode);
  expect(jsEofDiagnostic?.finding.severity).toBe("warning");
  expect(jsEofCode.slice(jsEofDiagnostic.from, jsEofDiagnostic.to)).toBe(";");
});
