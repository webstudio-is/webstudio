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
      <ws.element ws:id="unknown" ws:tag="unknowntag">
        <Paragraph>Unknown element content</Paragraph>
      </ws.element>
    </Body>
  );

  expect(runAudit({ instances, props })).toEqual([
    {
      ruleId: "html-content-model",
      severity: "warning",
      message:
        "Placing <unknowntag> element inside a <body> violates HTML spec.",
      location: {
        pageId: "marketedge",
        pageName: "MarketEdge",
        pagePath: "/marketedge",
        instanceId: "unknown",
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

test("integrates projectSettings custom code into pre-publish audit (valid, warnings, blocking errors, ignored inline JS)", () => {
  const { instances, props } = renderData(<Body ws:id="body"></Body>);
  const auditWithCode = (code: string) =>
    runPrePublishAudit({
      pages: createPages(marketEdgePage),
      projectSettings: { meta: { code }, compiler: {} },
      instances,
      props,
      dataSources: new Map(),
      resources: new Map(),
      assets: new Map(),
      metas: componentMetas,
    });

  // Valid head markup and balanced <script> with invalid inline JS produce no findings.
  expect(
    auditWithCode(
      '<meta name="theme-color" content="#fff"><style>body { color: red; }</style><script>const x = ;</script>'
    )
  ).toEqual([]);

  // Non-blocking warnings (CSS syntax, bare CSS, non-head element) surface as warnings.
  expect(auditWithCode("<style>body { color }</style>")).toEqual([
    {
      ruleId: "project-custom-code",
      severity: "warning",
      message: "Colon is expected",
      location: {},
    },
  ]);
  expect(auditWithCode("body { color: red; }")).toEqual([
    {
      ruleId: "bare-css-in-custom-code",
      severity: "warning",
      message:
        "Custom code contains CSS outside a <style> tag. Wrap CSS in <style>...</style> so browsers apply it instead of rendering it as text.",
      location: {},
    },
  ]);
  expect(auditWithCode("<div><span>Not allowed in head</span></div>")).toEqual([
    {
      ruleId: "project-custom-code",
      severity: "warning",
      message: "Placing <div> element inside a <head> violates HTML spec.",
      location: {},
    },
  ]);

  // Structural HTML errors and >50,000 characters surface as blocking errors.
  expect(auditWithCode("<style>body { color: red; }")).toEqual([
    {
      ruleId: "project-custom-code",
      severity: "error",
      message: "Entered HTML has a validation error.",
      location: {},
    },
  ]);
  expect(auditWithCode("a".repeat(50_001))).toEqual([
    {
      ruleId: "project-custom-code",
      severity: "error",
      message: "Custom code exceeds 50,000 characters.",
      location: {},
    },
  ]);
});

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

test("allows valid autonomous custom elements and their children while flagging reserved or invalid names", () => {
  const { instances, props } = renderData(
    <Body ws:id="body">
      <ws.element ws:tag="form">
        <ws.element ws:tag="div">
          <ws.element ws:tag="nc-auswahl" ws:id="valid-custom">
            <ws.element ws:tag="button">Choose</ws.element>
            <ws.element ws:tag="div">Details</ws.element>
          </ws.element>
        </ws.element>
      </ws.element>
      <ws.element ws:tag="p">
        <ws.element ws:tag="my-badge" ws:id="phrasing-custom">
          <ws.element ws:tag="div">Inline host child</ws.element>
        </ws.element>
      </ws.element>
      <ws.element ws:tag="div">
        <ws.element ws:tag="font-face" ws:id="reserved-font-face" />
        <ws.element ws:tag="missing-glyph" ws:id="reserved-missing-glyph" />
        <ws.element ws:tag="annotation-xml" ws:id="reserved-annotation-xml" />
        <ws.element ws:tag="My-Element" ws:id="invalid-uppercase" />
        <ws.element ws:tag="notatag" ws:id="invalid-no-hyphen" />
      </ws.element>
    </Body>
  );

  const findings = runAudit({ instances, props }).filter(
    ({ ruleId }) => ruleId === "html-content-model"
  );

  expect(findings.map(({ location }) => location.instanceId)).toEqual([
    "reserved-font-face",
    "reserved-missing-glyph",
    "reserved-annotation-xml",
    "invalid-uppercase",
    "invalid-no-hyphen",
  ]);
});
