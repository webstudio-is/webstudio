import { expect, test } from "vitest";
import {
  parseQuery,
  getQueryCompletions,
  matchQuery,
} from "./query-input-utils";

const fields = [
  {
    name: "in",
    values: ["all", "token", "variable", "value"],
    exclusive: "all",
  },
  { name: "is", values: ["active"] },
];
const parse = (value: string) => parseQuery(value, fields);
const suggest = (value: string, cursor = value.length) =>
  getQueryCompletions(parse(value), cursor);

test("unqualified text suggests filter names, not values from other filters", () => {
  const searchFields = [
    { name: "in", values: ["all", "command"], exclusive: "all" },
    { name: "action", values: ["wrap", "convert"] },
  ];
  const query = "in:command a";
  expect(
    getQueryCompletions(parseQuery(query, searchFields), query.length)
  ).toEqual([
    {
      label: "action:",
      value: "in:command action:",
      cursor: 18,
      continue: true,
    },
  ]);
  const completed = "in:command action:";
  expect(
    getQueryCompletions(
      parseQuery(completed, searchFields),
      completed.length
    ).map(({ label }) => label)
  ).toEqual(["action:wrap", "action:convert"]);
  expect(parseQuery(query, searchFields).text).toBe("a");
});

test("operators can be inserted after an existing search term", () => {
  const booleanSuggest = (value: string) =>
    getQueryCompletions(
      parseQuery(value, fields, { boolean: true }),
      value.length
    );
  expect(booleanSuggest("in:token ").map(({ label }) => label)).toContain(
    "AND"
  );
  expect(booleanSuggest("in:token ").map(({ label }) => label)).toContain("OR");
  expect(booleanSuggest("in:token A").map(({ label }) => label)).not.toContain(
    "AND"
  );
});

test("only known qualifiers are separated from the literal search", () => {
  const query = parse("IN:token,variable is:active 1s, 2s :hover http://foo");
  expect(query.text).toBe("1s, 2s :hover http://foo");
  expect(
    query.filters.map(({ field, values }) => [field.name, values])
  ).toEqual([
    ["in", ["token", "variable"]],
    ["is", ["active"]],
  ]);
  expect(parse("in:va hello").text).toBe("hello");
  expect(parse("in:unknown hello").text).toBe("in:unknown hello");
  expect(parse("  in:all   ").text).toBe("");
  expect(parse('in:token "in:value"').text).toBe('"in:value"');
});

test("suggestions honor the cursor and preserve text to its right", () => {
  expect(suggest("in:val", 4)).toEqual([]);
  expect(suggest("in:v hello", 4).map(({ label }) => label)).toEqual([
    "in:variable",
    "in:value",
  ]);
  expect(suggest("in:v hello", 4)[1]).toMatchObject({
    value: "in:value hello",
    cursor: 9,
  });
  expect(
    suggest("red  blue", 4).find(({ label }) => label === "is:")
  ).toMatchObject({ value: "red is: blue", cursor: 7, continue: true });
  expect(suggest("in:token")).toEqual([]);
});

test("choosing a scope replaces an exclusive filter and preserves the other fields", () => {
  expect(suggest("in:all is:active in:val")[0]).toMatchObject({
    value: "is:active in:value ",
    cursor: 19,
  });
  expect(suggest("in:token in:variable is:active in:a")[0]).toMatchObject({
    value: "is:active in:all ",
  });
  expect(suggest("in:token ").map(({ label }) => label)).toEqual([
    "in:",
    "is:",
  ]);
  expect(suggest("in:token,va").map(({ value }) => value)).toEqual([
    "in:token,variable ",
    "in:token,value ",
  ]);
});

const references = [
  ...fields,
  {
    name: "token",
    identifiers: true,
    values: ["container", "containerWide", "Card, large", 'Say "Hi"'],
  },
  { name: "keyframe", identifiers: true, values: ["fadeIn", "slideUp"] },
];

test("identifiers are case sensitive and a comma inside a name stays literal", () => {
  const { filters, text } = parseQuery(
    String.raw`token:"Card, large",Say\ \"Hi\" keyframe:fadeIn,slideUp x:y`,
    references
  );
  expect(filters.map(({ values }) => values)).toEqual([
    ["Card, large", 'Say "Hi"'],
    ["fadeIn", "slideUp"],
  ]);
  expect(text).toBe("x:y");
  expect(parseQuery("keyframe:fadein", references).filters[0].values).toEqual([
    "fadein",
  ]);
  expect(
    parseQuery(String.raw`token:Card\,\ large`, references).filters[0].values
  ).toEqual(["Card, large"]);
});

test("spaces after commas continue the same field until the next qualifier", () => {
  const query = parseQuery(
    'token:container, "Card, large", keyframe:fadeIn,  slideUp 1s, 2s',
    references
  );
  expect(query.filters.map(({ values }) => values)).toEqual([
    ["container", "Card, large"],
    ["fadeIn", "slideUp"],
  ]);
  expect(query.text).toBe("1s, 2s");
  expect(suggest("in:token, ").map(({ label }) => label)).toEqual([
    "in:all",
    "in:variable",
    "in:value",
  ]);
  expect(suggest("in:token, va text", 12)[0]).toMatchObject({
    value: "in:token, variable text",
    cursor: 19,
  });
});

test("choosing a scope removes only all from a mixed list", () => {
  expect(suggest("in:all,token,v")[0]?.value).toBe("in:token,variable ");
  expect(suggest("in:token,all is:active in:v")[0]?.value).toBe(
    "in:token is:active in:variable "
  );
  expect(suggest("in:token,all in:")[0]?.value).toBe("in:all ");
});

test("nested CSS, apostrophes and quoted text keep their delimiters literal", () => {
  const css = 'var(--name, fn(1, in:token "A, B"))';
  const query = parse("don't " + css + " in:value");
  expect(query.filters.map(({ values }) => values)).toEqual([["value"]]);
  expect(query.terms).toEqual(["don't", css]);
  expect(query.text).toBe("don't " + css);
  expect(parse(css + " in:value").terms).toEqual([css]);
  expect(
    parseQuery("token:O'Neil,'Card, large' in:token", references).filters.map(
      ({ values }) => values
    )
  ).toEqual([["O'Neil", "Card, large"], ["token"]]);
});

test("a possessive ending does not open a quoted string", () => {
  const query = parse("Kids' clothes in:token");
  expect(query.terms).toEqual(["Kids'", "clothes"]);
  expect(query.filters[0]?.values).toEqual(["token"]);
});

test("unfinished identifiers preserve previous choices, even without suggestions", () => {
  const ids = [{ name: "token", identifiers: true, values: [] }];
  for (const value of ['token:one,"two', "token:one, ", "token:one,"]) {
    const query = parseQuery(value, ids);
    expect(query.filters.map(({ values }) => values)).toEqual([["one"]]);
    expect(query.text).toBe("");
  }
  const value = 'token:"Say \\"Hi\\"';
  expect(
    getQueryCompletions(parseQuery(value, references), value.length)[0]?.value
  ).toBe('token:"Say \\"Hi\\"" ');
});

test("field completion opens identifier choices without losing surrounding words", () => {
  const start = "in:token tok red";
  const field = getQueryCompletions(parseQuery(start, references), 12).find(
    ({ label }) => label === "token:"
  );
  expect(field).toMatchObject({
    value: "in:token token: red",
    cursor: 15,
    continue: true,
  });
  const choices = getQueryCompletions(
    parseQuery(field!.value, references),
    field!.cursor
  );
  expect(choices.map(({ label }) => label)).toContain('token:"Card, large"');
  for (const choice of choices) {
    const query = parseQuery(choice.value, references);
    expect(query.filters[1].values).toEqual([
      references[2].values[choices.indexOf(choice)],
    ]);
    expect(query.text).toBe("red");
  }
});

test("completing an unfinished name keeps only earlier comma choices", () => {
  const choose = (value: string) =>
    getQueryCompletions(parseQuery(value, references), value.length);
  expect(choose('token:container,"Car')[0]).toMatchObject({
    value: 'token:container,"Card, large" ',
  });
  expect(choose("token:container")[0]).toMatchObject({
    value: "token:containerWide ",
  });
  expect(choose("keyframe:fadeIn,s")[0]).toMatchObject({
    value: "keyframe:fadeIn,slideUp ",
  });
  expect(choose('token:"Card, large"')).toEqual([]);
  expect(choose('token:"Card, large')[0]).toMatchObject({
    value: 'token:"Card, large" ',
  });
  expect(
    getQueryCompletions(parseQuery('token:"Card, large"', references), 12)
  ).toEqual([]);
  expect(choose('in:token,"va')[0]).toMatchObject({
    value: "in:token,variable ",
  });
});

test("repeated fields form a union, different fields intersect, and only free text is fuzzy", () => {
  const rows = [
    { name: "Primary button", token: ["container"], keyframe: ["fadeIn"] },
    { name: "Primary banner", token: ["containerWide"], keyframe: ["slideUp"] },
    { name: "Secondary button", token: ["container"], keyframe: ["slideUp"] },
  ];
  const find = (value: string) =>
    matchQuery(parseQuery(value, references), rows, {
      text: (row) => row.name,
      values: (row, field) => (field === "token" ? row.token : row.keyframe),
    });
  expect(find("")).toEqual(rows);
  expect(find("in:all ")).toEqual(rows);
  expect(find("token:container keyframe:fadeIn,slideUp prmy btn")).toEqual([
    rows[0],
  ]);
  expect(find("token:container token:containerWide prmy")).toHaveLength(2);
  expect(find("keyframe:fadein")).toEqual([]);
  expect(find("token:cont")).toEqual([]);
});
