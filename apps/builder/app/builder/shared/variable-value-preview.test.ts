import { describe, expect, test } from "vitest";
import { formatJsonValue } from "./variable-value-preview";

describe("formatJsonValue", () => {
  test("preserves exact JSON.stringify formatting for ordinary values", () => {
    const shared = { nested: true };
    const values: unknown[] = [
      undefined,
      null,
      true,
      false,
      0,
      -0,
      42,
      3.14,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      "hello",
      "",
      [],
      {},
      [1, "two", null, true, undefined, () => {}, Symbol("x")],
      {
        a: 1,
        b: "text",
        omittedUndefined: undefined,
        omittedFn: () => {},
        omittedSymbol: Symbol("s"),
        nested: { list: [1, 2, 3], empty: {} },
        first: shared,
        second: shared,
        date: new Date("2026-01-01T00:00:00.000Z"),
        invalidDate: new Date(Number.NaN),
      },
    ];

    for (const value of values) {
      expect(formatJsonValue(value)).toBe(JSON.stringify(value, null, 2) ?? "");
    }
  });

  test("bounds inspected indices and output size for sparse arrays with only a very high index populated", () => {
    const sparse: unknown[] = [];
    sparse[1_000_000] = { title: "High index" };
    let accessedIndices = 0;
    const proxy = new Proxy(sparse, {
      has(target, prop) {
        if (typeof prop === "string" && /^\d+$/.test(prop)) {
          accessedIndices += 1;
        }
        return Reflect.has(target, prop);
      },
      get(target, prop, receiver) {
        if (typeof prop === "string" && /^\d+$/.test(prop)) {
          accessedIndices += 1;
        }
        return Reflect.get(target, prop, receiver);
      },
    });

    const formatted = formatJsonValue(proxy);

    expect(accessedIndices).toBeLessThanOrEqual(100);
    expect(formatted.length).toBeLessThan(2_000);
    const parsed = JSON.parse(formatted) as unknown[];
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed.length).toBe(101);
    expect(parsed.at(-1)).toBe("…");
  });

  test("bounds large dense arrays and objects while keeping valid JSON", () => {
    const largeArray = Array.from({ length: 10_000 }, (_, index) => index);
    const formattedArray = formatJsonValue(largeArray);
    expect(formattedArray.length).toBeLessThan(2_000);
    const parsedArray = JSON.parse(formattedArray) as unknown[];
    expect(parsedArray.slice(0, 3)).toEqual([0, 1, 2]);
    expect(parsedArray.at(-1)).toBe("…");

    const largeObject = Object.fromEntries(
      Array.from({ length: 5_000 }, (_, index) => [`key${index}`, index])
    );
    const formattedObject = formatJsonValue(largeObject);
    expect(formattedObject.length).toBeLessThan(3_000);
    const parsedObject = JSON.parse(formattedObject) as Record<string, unknown>;
    expect(parsedObject.key0).toBe(0);
    expect(parsedObject["…"]).toBe("…");
  });

  test("bounds deeply nested and circular values", () => {
    let deep: Record<string, unknown> = { leaf: "done" };
    for (let index = 0; index < 30; index += 1) {
      deep = { child: deep };
    }
    const formattedDeep = formatJsonValue(deep);
    expect(formattedDeep).toContain('"{…}"');
    expect(() => JSON.parse(formattedDeep)).not.toThrow();

    const circular: Record<string, unknown> = { name: "root" };
    circular.self = circular;
    const circularArray: unknown[] = [1];
    circularArray.push(circularArray);

    const formattedCircular = formatJsonValue({ circular, circularArray });
    expect(formattedCircular).toContain('"[Circular]"');
    expect(() => JSON.parse(formattedCircular)).not.toThrow();
  });

  test("truncates long strings and handles unsupported values and throwing getters safely", () => {
    expect(formatJsonValue(() => {})).toBe("");
    expect(formatJsonValue(Symbol("top"))).toBe("");

    const longString = "a".repeat(2_000);
    const formattedString = formatJsonValue(longString);
    expect(formattedString.length).toBeLessThan(510);
    expect(JSON.parse(formattedString)).toBe(`${"a".repeat(500)}…`);

    const tricky: Record<string, unknown> = {
      big: 123n,
      ok: "value",
    };
    Object.defineProperty(tricky, "boom", {
      enumerable: true,
      get() {
        throw new Error("getter failed");
      },
    });

    const formattedTricky = formatJsonValue(tricky);
    expect(JSON.parse(formattedTricky)).toEqual({
      big: "123n",
      ok: "value",
      boom: "[Error]",
    });
  });

  test("truncates long object keys and bounds heavily escaped strings within output budget", () => {
    const longKey = "k".repeat(2_000);
    const formattedKeyObj = formatJsonValue({ [longKey]: 1 });
    expect(formattedKeyObj.length).toBeLessThan(600);
    expect(JSON.parse(formattedKeyObj)).toEqual({
      [`${"k".repeat(500)}…`]: 1,
    });

    const heavilyEscaped = Array.from({ length: 50 }, () =>
      "\u0000".repeat(500)
    );
    const formattedEscaped = formatJsonValue(heavilyEscaped);
    expect(formattedEscaped.length).toBeLessThan(25_000);
    const parsedEscaped = JSON.parse(formattedEscaped) as unknown[];
    expect(parsedEscaped.length).toBeLessThan(50);
    expect(parsedEscaped.at(-1)).toBe("…");
  });

  test("caps huge BigInts without stringifying them", () => {
    expect(JSON.parse(formatJsonValue(123n))).toBe("123n");
    expect(JSON.parse(formatJsonValue(10n ** 10_000n))).toBe("[BigInt]");
    expect(JSON.parse(formatJsonValue(-(10n ** 10_000n)))).toBe("[BigInt]");
  });

  test("handles cross-realm Dates, overridden toJSON, and hostile Symbol.toStringTag safely", () => {
    const iframe = document.createElement("iframe");
    document.body.appendChild(iframe);
    try {
      const CrossRealmDate = (
        iframe.contentWindow as Window & { Date: typeof Date }
      ).Date;
      const crossRealmValid = new CrossRealmDate("2026-01-01T00:00:00.000Z");
      const crossRealmInvalid = new CrossRealmDate(Number.NaN);

      expect(JSON.parse(formatJsonValue(crossRealmValid))).toBe(
        "2026-01-01T00:00:00.000Z"
      );
      expect(JSON.parse(formatJsonValue(crossRealmInvalid))).toBeNull();
    } finally {
      iframe.remove();
    }

    const throwingToJsonDate = new Date("2026-01-01T00:00:00.000Z");
    throwingToJsonDate.toJSON = () => {
      throw new Error("toJSON failed");
    };
    expect(JSON.parse(formatJsonValue(throwingToJsonDate))).toBe(
      "2026-01-01T00:00:00.000Z"
    );

    const oversizedToJsonDate = new Date("2026-01-01T00:00:00.000Z");
    oversizedToJsonDate.toJSON = () => "x".repeat(50_000);
    expect(JSON.parse(formatJsonValue(oversizedToJsonDate))).toBe(
      "2026-01-01T00:00:00.000Z"
    );

    const hostileTagObject: Record<string, unknown> = { ok: 1 };
    Object.defineProperty(hostileTagObject, Symbol.toStringTag, {
      get() {
        throw new Error("hostile toStringTag");
      },
    });
    expect(JSON.parse(formatJsonValue(hostileTagObject))).toEqual({ ok: 1 });
  });

  test("counts array holes and throwing getters toward MAX_NODES", () => {
    const nestedSparse = Array.from({ length: 20 }, () => new Array(100));
    const formattedSparse = formatJsonValue(nestedSparse);
    expect(formattedSparse.length).toBeLessThan(8_000);
    const parsedSparse = JSON.parse(formattedSparse) as unknown[];
    expect(parsedSparse.length).toBeLessThan(20);
    expect(parsedSparse.at(-1)).toBe("…");

    const manyThrowingGetters = Array.from({ length: 20 }, () => {
      const item: Record<string, unknown> = {};
      for (let index = 0; index < 50; index += 1) {
        Object.defineProperty(item, `bad${index}`, {
          enumerable: true,
          get() {
            throw new Error("boom");
          },
        });
      }
      return item;
    });
    const formattedGetters = formatJsonValue(manyThrowingGetters);
    expect(formattedGetters.length).toBeLessThan(20_000);
    const parsedGetters = JSON.parse(formattedGetters) as unknown[];
    expect(parsedGetters.length).toBeLessThan(20);
    expect(parsedGetters.at(-1)).toBe("…");
  });
});
