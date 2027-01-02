import { matchQuery, parseQuery } from "./query-input-utils";

// Small, read-only search results for the story. References use IDs, since
// names need not be unique. Audit flags are examples, not a project analysis.
type Example = [
  kind: string,
  id: string,
  name: string,
  context: string,
  filters?: Record<string, string[]>,
];

const rows: Example[] = [
  ["command", "open-styles", "Style manager", "Open panel"],
  ["command", "add-page", "New page", "Pages"],
  ["component", "box", "Box", "Layout", { action: ["wrap"] }],
  ["component", "link", "Link", "Navigation", { action: ["wrap", "convert"] }],
  ["component", "heading", "Heading", "Typography", { action: ["convert"] }],
  ["page", "home-page", "Home", "/"],
  ["page", "shop-page", "Shop", "/shop"],
  ["breakpoint", "base", "Base", "All widths"],
  ["breakpoint", "mobile", "Mobile", "Up to 480px"],
  ["tag", "nav", "nav", "Navigation"],
  ["tag", "section", "section", "Section"],
  [
    "token",
    "layout-container",
    "container",
    "Layout · max-width: 72rem",
    {
      is: ["duplicate"],
      "duplicate-of": ["wrapper"],
    },
  ],
  ["token", "shop-container", "container", "Shop · display: grid"],
  [
    "token",
    "wrapper",
    "wrapper",
    "Imported · max-width: 72rem",
    {
      is: ["duplicate", "unused"],
      "duplicate-of": ["layout-container"],
    },
  ],
  ["token", "card-lg", "Card, large", "Shop · padding: 2rem"],
  [
    "token",
    "legacy",
    "Old button",
    "Archive · border: none",
    { is: ["unused"] },
  ],
  ["data-variable", "unit-price", "price", "Shop · 49"],
  ["data-variable", "total-price", "price", "Cart · 98"],
  ["css-variable", "css-brand", "--brand", "Global root · #7055ff"],
  [
    "css-variable",
    "css-accent",
    "--accent",
    "Local styles · var(--brand)",
    {
      "css-variable": ["css-brand"],
    },
  ],
  [
    "css-variable",
    "css-muted",
    "--muted",
    "Global root · #aaa",
    { is: ["unused"] },
  ],
  ["keyframe", "kf-fade", "fadeIn", "Opacity"],
  ["keyframe", "kf-slide", "slideUp", "Transform"],
  [
    "instance",
    "hero",
    "Hero",
    "Home / Main",
    {
      token: ["layout-container"],
      "css-variable": ["css-brand"],
      keyframe: ["kf-fade"],
    },
  ],
  [
    "instance",
    "price-card",
    "Price card",
    "Shop / Products",
    {
      token: ["shop-container"],
      variable: ["unit-price"],
      "css-variable": ["css-brand"],
      keyframe: ["kf-slide"],
    },
  ],
  [
    "instance",
    "footer",
    "Footer",
    "Home / Shared",
    { token: ["layout-container"] },
  ],
  [
    "instance",
    "promo",
    "Promo card",
    "Shop / Featured",
    { token: ["card-lg"], keyframe: ["kf-fade"] },
  ],
  [
    "instance",
    "subtotal",
    "Subtotal",
    "Cart / Summary",
    { variable: ["total-price"] },
  ],
  ["local-styles", "hero-local", "Hero", "Home / Main · color: var(--brand)"],
  [
    "local-styles",
    "card-local",
    "Price card",
    "Shop / Products · margin: 2rem",
  ],
  [
    "property",
    "color",
    "color",
    "Hero · var(--brand)",
    { "css-variable": ["css-brand"] },
  ],
  ["property", "margin", "margin", "Price card · 2rem"],
  [
    "value",
    "brand-ref",
    "var(--brand)",
    "Hero · color",
    { "css-variable": ["css-brand"] },
  ],
  ["value", "gap", "2rem", "Price card · margin"],
  ["value", "hover", ":hover", "Link · state"],
];

export const examples = rows.map(([kind, id, name, context, filters]) => ({
  kind,
  id,
  name,
  context,
  filters,
}));

const byId = new Map(examples.map((item) => [item.id, item]));
const references = [
  "token",
  "variable",
  "css-variable",
  "keyframe",
  "duplicate-of",
];

export const fields = [
  {
    name: "in",
    values: ["all", ...new Set(examples.map(({ kind }) => kind)), "variable"],
    exclusive: "all",
  },
  { name: "is", values: ["duplicate", "unused"] },
  { name: "action", values: ["wrap", "convert"] },
  ...references.map((name) => {
    const kind =
      name === "duplicate-of"
        ? "token"
        : name === "variable"
          ? "data-variable"
          : name;
    const items = examples.filter((row) => row.kind === kind);
    return {
      name,
      identifiers: true,
      values: [...new Set(items.flatMap((row) => [row.name, row.id]))],
      labels: Object.fromEntries(
        items
          .filter((row) => row.name !== row.id)
          .map((row) => [row.id, row.name])
      ),
    };
  }),
];

export const presets = [
  "in:all",
  "in:all prc crd",
  "in:instance token:container",
  "in:instance token:shop-container",
  'in:instance token:"Card, large"',
  String.raw`in:instance token:Card\,\ large`,
  "in:instance variable:price",
  "in:instance css-variable:--brand",
  "in:instance keyframe:fadeIn,slideUp",
  "in:instance token:container variable:price",
  "in:instance AND (token:shop-container OR variable:total-price)",
  "in:instance AND (Hero OR Footer)",
  "in:token is:duplicate",
  "in:token duplicate-of:container",
  "in:token,css-variable is:unused",
  "in:component action:wrap",
  "in:component action:convert",
  "in:local-styles hero",
  "in:property,value margin",
  "in:variable --brand",
  "in:value :hover",
];

export const findExamples = (value: string) => {
  const query = parseQuery(value, fields, { boolean: true });
  const matches = matchQuery(query, examples, {
    text: (row) => [row.name, row.context],
    values: ({ kind, filters }, field) => {
      if (field === "in") {
        return kind === "css-variable" ? [kind, "variable"] : [kind];
      }
      const ids = filters?.[field] ?? [];
      return ids.flatMap((id) => [id, byId.get(id)?.name ?? id]);
    },
  });
  return { query, matches };
};
