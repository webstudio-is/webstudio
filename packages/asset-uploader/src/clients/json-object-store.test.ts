import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, test } from "vitest";
import {
  ImmutableObjectConflictError,
  ObjectStoreUnavailableError,
  createFsJsonObjectStore,
  createMemoryJsonObjectStore,
  createS3JsonObjectStore,
} from "./json-object-store";

describe("createS3JsonObjectStore", () => {
  const createMockS3 = () => {
    const objects = new Map<string, string>();
    const requests: Array<{ method: string; url: string; headers: Headers }> =
      [];

    const fetchImpl: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";
      const headers = new Headers(init?.headers);
      requests.push({ method, url, headers });

      const key = new URL(url).pathname.replace(/^\/test-bucket\//, "");

      if (method === "PUT") {
        const body =
          init?.body instanceof Uint8Array
            ? new TextDecoder().decode(init.body)
            : String(init?.body ?? "");
        if (headers.get("if-none-match") === "*" && objects.has(key)) {
          return new Response("PreconditionFailed", { status: 412 });
        }
        objects.set(key, body);
        return new Response("", { status: 200 });
      }

      if (method === "GET") {
        const value = objects.get(key);
        if (value === undefined) {
          return new Response("NotFound", { status: 404 });
        }
        return new Response(value, { status: 200 });
      }

      if (method === "DELETE") {
        if (!objects.has(key)) {
          return new Response("NotFound", { status: 404 });
        }
        objects.delete(key);
        return new Response("", { status: 204 });
      }

      return new Response("MethodNotAllowed", { status: 405 });
    };

    const store = createS3JsonObjectStore({
      endpoint: "https://r2.example.com",
      region: "auto",
      accessKeyId: "test-key",
      secretAccessKey: "test-secret",
      bucket: "test-bucket",
      fetchImpl,
    });

    return { store, objects, requests };
  };

  test("writes immutable objects with If-None-Match: * and preserves path segments", async () => {
    const { store, requests } = createMockS3();
    const key = "builds/build-1/v1/tx%3A1.json";
    await store.putIfAbsent(key, '{"ok":true}');

    expect(requests[0].method).toBe("PUT");
    expect(requests[0].headers.get("if-none-match")).toBe("*");
    expect(new URL(requests[0].url).pathname).toBe(
      "/test-bucket/builds/build-1/v1/tx%253A1.json"
    );
    expect(await store.get(key)).toBe('{"ok":true}');
  });

  test("treats identical 412 retry as idempotent and rejects different content", async () => {
    const { store } = createMockS3();
    const key = "builds/build-1/v2/tx-2.json";
    await store.putIfAbsent(key, '{"v":2}');
    await expect(store.putIfAbsent(key, '{"v":2}')).resolves.toBeUndefined();
    await expect(store.putIfAbsent(key, '{"v":999}')).rejects.toThrow(
      ImmutableObjectConflictError
    );
  });

  test("returns undefined on 404 and throws ObjectStoreUnavailableError on 5xx", async () => {
    const store = createS3JsonObjectStore({
      endpoint: "https://r2.example.com",
      region: "auto",
      accessKeyId: "test-key",
      secretAccessKey: "test-secret",
      bucket: "test-bucket",
      fetchImpl: async (input) => {
        const url = input.toString();
        if (url.includes("missing")) {
          return new Response("NotFound", { status: 404 });
        }
        return new Response("Unavailable", { status: 503 });
      },
    });

    expect(await store.get("builds/b1/v1/missing.json")).toBeUndefined();
    await expect(store.get("builds/b1/v1/broken.json")).rejects.toThrow(
      ObjectStoreUnavailableError
    );
  });

  test("lists objects via ListObjectsV2 with prefix, maxKeys, startAfter pagination, and XML unescaping", async () => {
    const requests: Array<{ url: string; headers: Headers }> = [];
    const allEntries = [
      {
        key: "builds/proj-1/build-1/000000000001/aaaaaaaa.json",
        lastModified: "2026-12-18T10:00:00.000Z",
      },
      {
        key: "builds/proj-1/build-1/000000000002/bbbbbbbb.json",
        lastModified: "2026-12-18T11:00:00.000Z",
      },
      {
        key: "builds/proj-1/build-1/000000000003/c&d.json",
        lastModified: "2026-12-19T12:00:00.000Z",
      },
      {
        key: "builds/proj-2/build-9/000000000001/dddddddd.json",
        lastModified: "2026-12-18T00:00:00.000Z",
      },
    ];

    const escape = (v: string) => v.replace(/&/g, "&amp;");
    const store = createS3JsonObjectStore({
      endpoint: "https://r2.example.com",
      region: "auto",
      accessKeyId: "test-key",
      secretAccessKey: "test-secret",
      bucket: "test-bucket",
      fetchImpl: async (input, init) => {
        const url = new URL(input.toString());
        requests.push({
          url: url.toString(),
          headers: new Headers(init?.headers),
        });
        expect(url.pathname).toBe("/test-bucket");
        expect(url.searchParams.get("list-type")).toBe("2");
        const prefix = url.searchParams.get("prefix") ?? "";
        const maxKeys = Number(url.searchParams.get("max-keys") ?? "1000");
        const startAfter = url.searchParams.get("start-after") ?? undefined;

        const matched = allEntries.filter(
          (entry) =>
            entry.key.startsWith(prefix) &&
            (startAfter === undefined || entry.key > startAfter)
        );
        const isTruncated = matched.length > maxKeys;
        const page = matched.slice(0, maxKeys);
        const xml =
          '<?xml version="1.0" encoding="UTF-8"?>' +
          "<ListBucketResult>" +
          `<IsTruncated>${isTruncated}</IsTruncated>` +
          page
            .map(
              (entry) =>
                `<Contents><Key>${escape(entry.key)}</Key><LastModified>${entry.lastModified}</LastModified></Contents>`
            )
            .join("") +
          "</ListBucketResult>";
        return new Response(xml, { status: 200 });
      },
    });

    const page1 = await store.list!({
      prefix: "builds/proj-1/",
      maxKeys: 2,
    });
    expect(page1.isTruncated).toBe(true);
    expect(page1.entries.map((entry) => entry.key)).toEqual([
      "builds/proj-1/build-1/000000000001/aaaaaaaa.json",
      "builds/proj-1/build-1/000000000002/bbbbbbbb.json",
    ]);
    expect(page1.lastKey).toBe(
      "builds/proj-1/build-1/000000000002/bbbbbbbb.json"
    );
    expect(page1.entries[0].lastModified.toISOString()).toBe(
      "2026-12-18T10:00:00.000Z"
    );

    const page2 = await store.list!({
      prefix: "builds/proj-1/",
      maxKeys: 2,
      startAfter: page1.lastKey,
    });
    expect(page2.isTruncated).toBe(false);
    expect(page2.entries.map((entry) => entry.key)).toEqual([
      "builds/proj-1/build-1/000000000003/c&d.json",
    ]);
    expect(requests).toHaveLength(2);
    expect(requests[0].headers.get("authorization")).toContain(
      "AWS4-HMAC-SHA256"
    );
  });

  test("deletes objects via S3 DeleteObjects with Content-MD5, 1000-key chunking, and XML error checks", async () => {
    const batches: Array<{ keys: string[]; md5: string; url: string }> = [];
    const store = createS3JsonObjectStore({
      endpoint: "https://r2.example.com",
      region: "auto",
      accessKeyId: "test-key",
      secretAccessKey: "test-secret",
      bucket: "test-bucket",
      fetchImpl: async (input, init) => {
        const bytes =
          init?.body instanceof Uint8Array
            ? init.body
            : new TextEncoder().encode(String(init?.body ?? ""));
        const headers = new Headers(init?.headers);
        const expectedMd5 = createHash("md5").update(bytes).digest("base64");
        expect(headers.get("content-md5")).toBe(expectedMd5);
        expect(headers.get("authorization")).toContain("AWS4-HMAC-SHA256");

        const xml = new TextDecoder().decode(bytes);
        const keys = [...xml.matchAll(/<Key>([\s\S]*?)<\/Key>/g)].map(
          (match) => match[1]
        );
        batches.push({ keys, md5: expectedMd5, url: input.toString() });
        return new Response(
          '<?xml version="1.0" encoding="UTF-8"?><DeleteResult></DeleteResult>',
          { status: 200 }
        );
      },
    });

    const keys = Array.from(
      { length: 1005 },
      (_, idx) =>
        `builds/proj-1/build-1/${String(idx).padStart(12, "0")}/a1b2c3d4.json`
    );
    await store.deleteMany!(keys);
    expect(batches).toHaveLength(2);
    expect(batches[0].keys).toHaveLength(1000);
    expect(batches[1].keys).toHaveLength(5);
    expect(new URL(batches[0].url).search).toBe("?delete=");

    // Partial error inside HTTP 200 DeleteResult XML must throw ObjectStoreUnavailableError
    const failingDeleteStore = createS3JsonObjectStore({
      endpoint: "https://r2.example.com",
      region: "auto",
      accessKeyId: "test-key",
      secretAccessKey: "test-secret",
      bucket: "test-bucket",
      fetchImpl: async () =>
        new Response(
          "<DeleteResult><Error><Key>builds/p/b/000000000001/deadbeef.json</Key><Code>AccessDenied</Code><Message>Denied</Message></Error></DeleteResult>",
          { status: 200 }
        ),
    });
    await expect(
      failingDeleteStore.deleteMany!(["builds/p/b/000000000001/deadbeef.json"])
    ).rejects.toThrow(ObjectStoreUnavailableError);
  });

  test("retries transient 503/429/500 and network errors across idempotent operations and preserves putIfAbsent 412 idempotency", async () => {
    const delays: number[] = [];
    const sleepImpl = async (ms: number) => {
      delays.push(ms);
    };
    const objects = new Map<string, string>();

    // 1. putIfAbsent: 503 -> 429 (with Retry-After) -> 200
    let putAttempts = 0;
    const putStore = createS3JsonObjectStore({
      endpoint: "https://r2.example.com",
      region: "auto",
      accessKeyId: "test-key",
      secretAccessKey: "test-secret",
      bucket: "test-bucket",
      sleepImpl,
      randomImpl: () => 0,
      fetchImpl: async (input, init) => {
        putAttempts += 1;
        if (putAttempts === 1) {
          return new Response("SlowDown", { status: 503 });
        }
        if (putAttempts === 2) {
          return new Response("TooManyRequests", {
            status: 429,
            headers: { "Retry-After": "1" },
          });
        }
        const key = new URL(input.toString()).pathname.replace(
          /^\/test-bucket\//,
          ""
        );
        const body =
          init?.body instanceof Uint8Array
            ? new TextDecoder().decode(init.body)
            : String(init?.body ?? "");
        objects.set(key, body);
        return new Response("", { status: 200 });
      },
    });
    await putStore.putIfAbsent(
      "builds/p1/b1/000000000001/a1b2c3d4.json",
      '{"v":1}'
    );
    expect(putAttempts).toBe(3);
    expect(delays).toEqual([100, 1000]);

    // 2. putIfAbsent: attempt 1 stores object then returns 500 -> retry gets 412 -> get verifies identical body
    let storedBefore500Attempts = 0;
    const body = '{"v":2}';
    const storedKey = "builds/p1/b1/000000000002/b2c3d4e5.json";
    const storedAfter500Store = createS3JsonObjectStore({
      endpoint: "https://r2.example.com",
      region: "auto",
      accessKeyId: "test-key",
      secretAccessKey: "test-secret",
      bucket: "test-bucket",
      sleepImpl,
      randomImpl: () => 0,
      fetchImpl: async (_input, init) => {
        const method = init?.method ?? "GET";
        if (method === "PUT") {
          storedBefore500Attempts += 1;
          if (storedBefore500Attempts === 1) {
            objects.set(storedKey, body);
            return new Response("InternalError", { status: 500 });
          }
          return new Response("PreconditionFailed", { status: 412 });
        }
        if (method === "GET") {
          return new Response(objects.get(storedKey) ?? "", { status: 200 });
        }
        return new Response("", { status: 405 });
      },
    });
    await expect(
      storedAfter500Store.putIfAbsent(storedKey, body)
    ).resolves.toBeUndefined();
    expect(storedBefore500Attempts).toBe(2);

    // 3. get, delete, list, deleteMany retry transient network/503 errors and succeed
    let getAttempts = 0;
    let delAttempts = 0;
    let listAttempts = 0;
    let deleteManyAttempts = 0;
    const opsStore = createS3JsonObjectStore({
      endpoint: "https://r2.example.com",
      region: "auto",
      accessKeyId: "test-key",
      secretAccessKey: "test-secret",
      bucket: "test-bucket",
      sleepImpl,
      randomImpl: () => 0,
      fetchImpl: async (input, init) => {
        const url = new URL(input.toString());
        const method = init?.method ?? "GET";
        if (method === "GET" && url.searchParams.get("list-type") === "2") {
          listAttempts += 1;
          if (listAttempts === 1) {
            return new Response("ServiceUnavailable", { status: 503 });
          }
          return new Response(
            "<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>",
            { status: 200 }
          );
        }
        if (method === "GET") {
          getAttempts += 1;
          if (getAttempts === 1) {
            throw new TypeError("socket hang up");
          }
          return new Response('{"ok":true}', { status: 200 });
        }
        if (method === "DELETE") {
          delAttempts += 1;
          if (delAttempts === 1) {
            return new Response("ServiceUnavailable", { status: 503 });
          }
          return new Response(null, { status: 204 });
        }
        if (method === "POST" && url.searchParams.has("delete")) {
          deleteManyAttempts += 1;
          if (deleteManyAttempts === 1) {
            return new Response("ServiceUnavailable", { status: 503 });
          }
          if (deleteManyAttempts === 2) {
            return new Response(
              "<DeleteResult><Error><Key>builds/p1/b1/000000000001/a1b2c3d4.json</Key><Code>SlowDown</Code><Message>Slow down</Message></Error></DeleteResult>",
              { status: 200 }
            );
          }
          return new Response("<DeleteResult></DeleteResult>", { status: 200 });
        }
        return new Response("", { status: 405 });
      },
    });
    expect(await opsStore.get("builds/p1/b1/000000000001/a1b2c3d4.json")).toBe(
      '{"ok":true}'
    );
    await opsStore.delete("builds/p1/b1/000000000001/a1b2c3d4.json");
    expect((await opsStore.list!({ prefix: "builds/p1/" })).entries).toEqual(
      []
    );
    await opsStore.deleteMany!(["builds/p1/b1/000000000001/a1b2c3d4.json"]);
    expect(getAttempts).toBe(2);
    expect(delAttempts).toBe(2);
    expect(listAttempts).toBe(2);
    expect(deleteManyAttempts).toBe(3);
  });

  test("does not retry permanent 4xx errors or mismatched 412 conflicts and caps transient retries", async () => {
    const delays: number[] = [];
    const sleepImpl = async (ms: number) => {
      delays.push(ms);
    };

    let forbiddenAttempts = 0;
    const forbiddenStore = createS3JsonObjectStore({
      endpoint: "https://r2.example.com",
      region: "auto",
      accessKeyId: "test-key",
      secretAccessKey: "test-secret",
      bucket: "test-bucket",
      sleepImpl,
      fetchImpl: async () => {
        forbiddenAttempts += 1;
        return new Response("Forbidden", { status: 403 });
      },
    });
    await expect(
      forbiddenStore.putIfAbsent(
        "builds/p1/b1/000000000001/a1b2c3d4.json",
        "{}"
      )
    ).rejects.toThrow(ObjectStoreUnavailableError);
    expect(forbiddenAttempts).toBe(1);
    expect(delays).toEqual([]);

    let persistent503Attempts = 0;
    const persistent503Store = createS3JsonObjectStore({
      endpoint: "https://r2.example.com",
      region: "auto",
      accessKeyId: "test-key",
      secretAccessKey: "test-secret",
      bucket: "test-bucket",
      maxAttempts: 4,
      baseRetryDelayMs: 50,
      sleepImpl,
      randomImpl: () => 0,
      fetchImpl: async () => {
        persistent503Attempts += 1;
        return new Response("ServiceUnavailable", { status: 503 });
      },
    });
    await expect(
      persistent503Store.putIfAbsent(
        "builds/p1/b1/000000000001/a1b2c3d4.json",
        "{}"
      )
    ).rejects.toThrow(ObjectStoreUnavailableError);
    expect(persistent503Attempts).toBe(4);
    expect(delays).toEqual([50, 100, 200]);
  });
});

describe("createFsJsonObjectStore", () => {
  test("supports atomic putIfAbsent, idempotent retry, conflict error, and delete", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ws-build-store-"));
    try {
      const store = createFsJsonObjectStore({ directory: dir });
      const key = "builds/build-1/v0/init.json";

      expect(await store.get(key)).toBeUndefined();
      await store.putIfAbsent(key, '{"version":0}');
      expect(await store.get(key)).toBe('{"version":0}');

      // Idempotent retry
      await expect(
        store.putIfAbsent(key, '{"version":0}')
      ).resolves.toBeUndefined();

      // Conflict on different body
      await expect(store.putIfAbsent(key, '{"version":1}')).rejects.toThrow(
        ImmutableObjectConflictError
      );

      // Delete & idempotent delete
      await store.delete(key);
      expect(await store.get(key)).toBeUndefined();
      await expect(store.delete(key)).resolves.toBeUndefined();
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  test("rejects path traversal keys", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ws-build-store-"));
    try {
      const store = createFsJsonObjectStore({ directory: dir });
      await expect(store.get("../escape.json")).rejects.toThrow(
        /Invalid object storage key/
      );
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  test("lists local files in UTF-8 lexicographic order with prefix/startAfter pagination and deleteMany", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ws-build-store-"));
    try {
      const store = createFsJsonObjectStore({ directory: dir });
      const keys = [
        "builds/proj-1/build-1/000000000010/aaaaaaaa.json",
        "builds/proj-1/build-1/000000000002/bbbbbbbb.json",
        "builds/proj-1/build-1/000000000001/cccccccc.json",
        "builds/proj-2/build-1/000000000001/dddddddd.json",
      ];
      for (const key of keys) {
        await store.putIfAbsent(key, "{}");
      }

      const page1 = await store.list!({
        prefix: "builds/proj-1/",
        maxKeys: 2,
      });
      expect(page1.isTruncated).toBe(true);
      expect(page1.entries.map((entry) => entry.key)).toEqual([
        "builds/proj-1/build-1/000000000001/cccccccc.json",
        "builds/proj-1/build-1/000000000002/bbbbbbbb.json",
      ]);

      const page2 = await store.list!({
        prefix: "builds/proj-1/",
        maxKeys: 2,
        startAfter: page1.lastKey,
      });
      expect(page2.isTruncated).toBe(false);
      expect(page2.entries.map((entry) => entry.key)).toEqual([
        "builds/proj-1/build-1/000000000010/aaaaaaaa.json",
      ]);

      await store.deleteMany!([
        "builds/proj-1/build-1/000000000001/cccccccc.json",
        "builds/proj-1/build-1/000000000002/bbbbbbbb.json",
      ]);
      const remaining = await store.list!({ prefix: "builds/proj-1/" });
      expect(remaining.entries.map((entry) => entry.key)).toEqual([
        "builds/proj-1/build-1/000000000010/aaaaaaaa.json",
      ]);
      // Sibling project untouched
      expect(
        await store.get("builds/proj-2/build-1/000000000001/dddddddd.json")
      ).toBe("{}");
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe("createMemoryJsonObjectStore", () => {
  test("lists in UTF-8 order with startAfter, tracks lastModified, and supports deleteMany", async () => {
    const store = createMemoryJsonObjectStore();
    const k1 = "builds/proj-1/build-1/000000000001/11111111.json";
    const k2 = "builds/proj-1/build-1/000000000002/22222222.json";
    const k3 = "builds/proj-1/build-1/000000000003/33333333.json";
    await store.putIfAbsent(k3, "{}");
    await store.putIfAbsent(k1, "{}");
    await store.putIfAbsent(k2, "{}");
    const oldDate = new Date("2026-12-01T00:00:00.000Z");
    store.lastModified.set(k1, oldDate);

    const p1 = await store.list!({ prefix: "builds/proj-1/", maxKeys: 2 });
    expect(p1.isTruncated).toBe(true);
    expect(p1.entries.map((entry) => entry.key)).toEqual([k1, k2]);
    expect(p1.entries[0].lastModified).toEqual(oldDate);

    const p2 = await store.list!({
      prefix: "builds/proj-1/",
      maxKeys: 2,
      startAfter: p1.lastKey,
    });
    expect(p2.isTruncated).toBe(false);
    expect(p2.entries.map((entry) => entry.key)).toEqual([k3]);

    await store.deleteMany!([k1, k3]);
    expect([...store.objects.keys()]).toEqual([k2]);
    expect(store.lastModified.has(k1)).toBe(false);
  });
});
