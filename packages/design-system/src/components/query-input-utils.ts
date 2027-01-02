import { ident, string, tokenize, tokenTypes } from "css-tree";
import { matchSorter } from "match-sorter";
import { parser as booleanParser } from "./__generated__/query-boolean";

type QueryField = {
  name: string;
  values: readonly string[];
  // Identifier values are case-sensitive. Suggestions need not list every ID.
  identifiers?: boolean;
  exclusive?: string;
  labels?: Record<string, string>;
};

type Filter = {
  field: QueryField;
  values: string[];
  previous: string[];
  from: number;
  to: number;
  partial: string;
  valueStart: number;
};

const encode = (option: string) =>
  ident.encode(option) === option ? option : string.encode(option);

const formatFilter = (name: string, values: string[]) =>
  name + ":" + values.map(encode).join(",");

const withoutFilters = (
  text: string,
  filters: Filter[],
  { offset = 0, omit }: { offset?: number; omit?: string } = {}
) => {
  for (const { from, to, field, values } of filters.toReversed()) {
    if (from >= offset && to <= offset + text.length) {
      const keep =
        omit === undefined ? [] : values.filter((value) => value !== omit);
      const tail = text.slice(to - offset);
      text =
        text.slice(0, from - offset) +
        (keep.length
          ? formatFilter(field.name, keep) + tail
          : tail.trimStart());
    }
  }
  return text;
};

// Keep contractions and names like O'Neil as words. The token offsets still
// refer to the original input, including its straight apostrophes.
const wordSegments = new Intl.Segmenter("en", { granularity: "word" });
const tokenizeQuery = (value: string, boolean: boolean) => {
  const source = value.includes("'")
    ? Array.from(wordSegments.segment(value), ({ segment, isWordLike }) =>
        isWordLike ? segment.replaceAll("'", "’") : segment
      ).join("")
    : value;
  const tokens: { type: number; index: number; end: number }[] = [];
  let depth = 0;
  const readToken = (type: number, index: number, end: number) => {
    if (
      type === tokenTypes.Function ||
      type === tokenTypes.LeftSquareBracket ||
      type === tokenTypes.LeftCurlyBracket
    ) {
      depth++;
    } else if (type === tokenTypes.LeftParenthesis) {
      if (depth === 0 && boolean) {
        tokens.push({ type, index, end });
      } else {
        depth++;
      }
    } else if (
      type === tokenTypes.RightParenthesis ||
      type === tokenTypes.RightSquareBracket ||
      type === tokenTypes.RightCurlyBracket
    ) {
      if (depth === 0 && boolean && type === tokenTypes.RightParenthesis) {
        tokens.push({ type, index, end });
      } else if (depth > 0) {
        depth--;
      }
    } else if (depth === 0) {
      // An unmatched apostrophe after a word belongs to that word. Recover
      // the rest of the line that CSS consumed as an unfinished string.
      if (
        type === tokenTypes.String &&
        end > value.length &&
        source[index] === "'" &&
        tokens.at(-1)?.type === tokenTypes.Ident
      ) {
        const offset = index + 1;
        tokenize(source.slice(offset) + " ", (type, start, end) =>
          readToken(type, offset + start, offset + end)
        );
        return;
      }
      tokens.push({ type, index, end });
    }
  };
  tokenize(source + " ", readToken);
  return tokens;
};

// CSS tokens keep quoted strings, escaped separators and URLs intact. Retain
// source offsets for highlighting and editing, and decode values for matching.
export const parseQuery = (
  value: string,
  fields: readonly QueryField[],
  { boolean = false }: { boolean?: boolean } = {}
) => {
  const filters: Filter[] = [];
  const words: { from: number; to: number }[] = [];
  const terms: string[] = [];
  const operators: { from: number; to: number }[] = [];
  const expression: Array<{ symbol: string; filter?: Filter; term?: string }> =
    [];
  const fieldAt = (from: number, to: number) => {
    const name = value.slice(from, to).toLowerCase();
    return fields.find((field) => field.name === name);
  };
  let from = 0;
  let field: QueryField | undefined;
  let parts: string[] = [];
  let start = 0;
  let openQuote = false;
  const readValue = (to: number) => {
    const decoded = openQuote
      ? ident.decode(value.slice(start + 1, to))
      : string.decode(value.slice(start, to));
    return field?.identifiers ? decoded : decoded.toLowerCase();
  };
  const finish = (to: number) => {
    if (from === to) {
      return;
    }
    words.push({ from, to });
    if (field) {
      const current = field;
      const valid = (part: string) =>
        part !== "" && (current.identifiers || current.values.includes(part));
      const last = readValue(to);
      const complete = !openQuote && valid(last);
      if (
        parts.every(valid) &&
        (complete ||
          field.identifiers ||
          field.values.some((option) => option.startsWith(last)))
      ) {
        const filter = {
          field,
          from,
          to,
          values: complete ? [...parts, last] : parts,
          previous: parts,
          partial: last,
          valueStart: start,
        };
        filters.push(filter);
        expression.push({ symbol: "x", filter });
        return;
      }
    }
    const term = string.decode(value.slice(from, to));
    if (term) {
      if (
        boolean &&
        value.slice(from, to) === term &&
        (term === "AND" || term === "OR")
      ) {
        operators.push({ from, to });
        expression.push({ symbol: term === "AND" ? "&" : "|" });
        return;
      }
      terms.push(term);
      expression.push({ symbol: "x", term });
    }
  };
  // An unclosed string consumes the trailing space. Keep suggesting its
  // closing quote even when the name already matches a complete option.
  const tokens = tokenizeQuery(value, boolean);
  for (const [i, { type, index, end }] of tokens.entries()) {
    if (type === tokenTypes.String && end > value.length) {
      openQuote = true;
    } else if (
      type === tokenTypes.LeftParenthesis ||
      type === tokenTypes.RightParenthesis
    ) {
      finish(index);
      expression.push({
        symbol: type === tokenTypes.LeftParenthesis ? "(" : ")",
      });
      from = end;
      field = undefined;
      parts = [];
      openQuote = false;
    } else if (type === tokenTypes.WhiteSpace) {
      if (field && parts.length && index === start) {
        const colon = tokens[i + 2];
        if (colon?.type !== tokenTypes.Colon || !fieldAt(end, colon.index)) {
          start = Math.min(end, value.length);
          continue;
        }
      }
      finish(index);
      from = Math.min(end, value.length);
      field = undefined;
      parts = [];
    } else if (type === tokenTypes.Colon && !field) {
      field = fieldAt(from, index);
      start = end;
    } else if (type === tokenTypes.Comma && field) {
      parts.push(readValue(index));
      start = end;
    }
  }
  finish(value.length);
  const text = withoutFilters(value, filters).trim();
  const booleanTree = expression.some(({ symbol }) => symbol !== "x")
    ? booleanParser.parse(expression.map(({ symbol }) => symbol).join(""))
    : undefined;
  return {
    value,
    fields,
    words,
    filters,
    text,
    terms,
    expression,
    boolean,
    operators,
    booleanTree,
  };
};

type Completion = {
  label: string;
  description?: string;
  value: string;
  cursor: number;
  continue?: boolean;
};

export const getQueryCompletions = (
  {
    value,
    fields,
    words,
    filters,
    expression,
    boolean,
  }: ReturnType<typeof parseQuery>,
  cursor: number
): Completion[] => {
  if (cursor < 0 || cursor > value.length || value[cursor]?.trim()) {
    return [];
  }
  const word = words.find((word) => word.from < cursor && word.to >= cursor);
  if (word && word.to !== cursor) {
    return [];
  }
  const from = word?.from ?? cursor;
  const current = filters.find((filter) => filter.to === cursor);
  const prefix = current?.partial ?? value.slice(from, cursor).toLowerCase();
  const completions = fields.flatMap<Completion>((field) => {
    if (current && current.field !== field) {
      return [];
    }
    if (!current) {
      const label = field.name + ":";
      return label.startsWith(prefix)
        ? [
            {
              label,
              value: value.slice(0, from) + label + value.slice(cursor),
              cursor: from + label.length,
              continue: true,
            },
          ]
        : [];
    }
    const selected = filters.filter((filter) => filter.field === field);
    const used = new Set(selected.flatMap((filter) => filter.values));
    if (field.exclusive && used.size > 1) {
      used.delete(field.exclusive);
    }
    return field.values.flatMap((option) => {
      if (used.has(option) || !option.startsWith(prefix)) {
        return [];
      }
      const label = formatFilter(field.name, [option]);
      const remove = selected.filter(
        ({ values }) =>
          option === field.exclusive ||
          (field.exclusive !== undefined && values.includes(field.exclusive))
      );
      const append = !remove.includes(current);
      const omit = option === field.exclusive ? undefined : field.exclusive;
      const before = withoutFilters(
        value.slice(0, append ? current.valueStart : from),
        remove,
        { omit }
      );
      const after = withoutFilters(value.slice(cursor), remove, {
        offset: cursor,
        omit,
      });
      const earlier = omit
        ? current.previous.filter((part) => part !== omit)
        : [];
      const completed =
        before +
        (append
          ? encode(option)
          : formatFilter(field.name, [...earlier, option]));
      return [
        {
          label,
          description: field.labels?.[option],
          value: completed + (after || " "),
          cursor: completed.length + 1,
        },
      ];
    });
  });
  if (
    boolean &&
    !prefix &&
    ["x", ")"].includes(expression.at(-1)?.symbol ?? "")
  ) {
    for (const operator of ["AND", "OR"]) {
      const before = value.slice(0, cursor) + operator + " ";
      completions.push({
        label: operator,
        value: before + value.slice(cursor),
        cursor: before.length,
      });
    }
  }
  return completions;
};

// A row must match each field, but any of that field's values will do.
// Resolve names and IDs at the call site so matching needs no project data.
export const matchQuery = <Item>(
  { filters, terms, expression, booleanTree }: ReturnType<typeof parseQuery>,
  items: Item[],
  {
    text,
    values,
  }: {
    text: (item: Item) => string | string[];
    values: (item: Item, field: string) => readonly string[];
  }
) => {
  if (booleanTree) {
    const tree = booleanTree;
    type Node = typeof tree.topNode;
    const intersect = (left: Set<Item>, right: Set<Item>) =>
      new Set([...left].filter((item) => right.has(item)));
    const union = (left: Set<Item>, right: Set<Item>) =>
      new Set([...left, ...right]);
    const matchFilters = (group: Filter[]) => {
      const { field } = group[0];
      const accepted = new Set(
        group.flatMap(({ values }) =>
          values.filter((value) => value !== field.exclusive)
        )
      );
      return accepted.size === 0
        ? new Set(items)
        : new Set(
            items.filter((item) =>
              values(item, field.name).some((option) => accepted.has(option))
            )
          );
    };
    const evaluate = (node: Node): Set<Item> => {
      if (node.type.isError) {
        return new Set();
      }
      if (node.name === "Atom" && !node.firstChild) {
        const atom = expression[node.from];
        if (atom?.filter) {
          return matchFilters([atom.filter]);
        }
        return new Set(
          atom?.term ? matchSorter(items, atom.term, { keys: [text] }) : []
        );
      }
      const children: Node[] = [];
      for (let child = node.firstChild; child; child = child.nextSibling) {
        children.push(child);
      }
      if (node.name === "Implicit") {
        const groups = new Map<string, Filter[]>();
        const others: Set<Item>[] = [];
        for (const child of children) {
          const filter =
            child.name === "Atom" && !child.firstChild
              ? expression[child.from]?.filter
              : undefined;
          if (filter) {
            const group = groups.get(filter.field.name) ?? [];
            group.push(filter);
            groups.set(filter.field.name, group);
          } else {
            others.push(evaluate(child));
          }
        }
        return [...Array.from(groups.values(), matchFilters), ...others].reduce(
          intersect,
          new Set(items)
        );
      }
      if (node.name === "Or") {
        return children.map(evaluate).reduce(union, new Set());
      }
      return children.map(evaluate).reduce(intersect, new Set(items));
    };
    const matches = evaluate(tree.topNode);
    return items.filter((item) => matches.has(item));
  }
  const constraints = new Map<string, Set<string>>();
  for (const filter of filters) {
    const { name, exclusive } = filter.field;
    for (const option of filter.values) {
      if (option !== exclusive) {
        const accepted = constraints.get(name) ?? new Set<string>();
        constraints.set(name, accepted.add(option));
      }
    }
  }
  let matches = items;
  for (const [field, accepted] of constraints) {
    matches = matches.filter((item) =>
      values(item, field).some((option) => accepted.has(option))
    );
  }
  for (const term of terms) {
    matches = matchSorter(matches, term, { keys: [text] });
  }
  return matches;
};
