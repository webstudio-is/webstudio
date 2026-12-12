import { execFile } from "node:child_process";
import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { afterEach, expect, test } from "vitest";

const execFileAsync = promisify(execFile);
const backendLibrary = join(import.meta.dirname, "lib.sh");
const repositoryRoot = resolve(import.meta.dirname, "../../..");
const temporaryDirectories: string[] = [];

const createRepositoryFixture = async () => {
  const root = await mkdtemp(join(tmpdir(), "webstudio-builder-backend-"));
  temporaryDirectories.push(root);
  await mkdir(join(root, "packages/prisma-client/prisma/migrations/initial"), {
    recursive: true,
  });
  await mkdir(join(root, "apps/builder/backend"), { recursive: true });
  await writeFile(
    join(
      root,
      "packages/prisma-client/prisma/migrations/initial/migration.sql"
    ),
    "SELECT 1;"
  );
  await writeFile(join(root, "apps/builder/backend/compose.yaml"), "services:");
  await writeFile(
    join(root, "apps/builder/backend/compose.development.yaml"),
    "services:"
  );
  await writeFile(
    join(root, "apps/builder/backend/compose.test.yaml"),
    "services:"
  );
  return root;
};

const readSchemaFingerprint = async (root: string) => {
  const { stdout } = await execFileAsync(
    "bash",
    [
      "-c",
      'source "$1"; ROOT_DIR="$2"; builder_backend_schema_fingerprint',
      "bash",
      backendLibrary,
      root,
    ],
    { cwd: root }
  );
  return stdout.trim();
};

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true }))
  );
});

test("schema fingerprint includes new backend files", async () => {
  const root = await createRepositoryFixture();
  const before = await readSchemaFingerprint(root);

  await writeFile(join(root, "apps/builder/backend/init.sql"), "SELECT 2;");

  expect(await readSchemaFingerprint(root)).not.toBe(before);
});

test("schema fingerprint ignores generated migration clients", async () => {
  const root = await createRepositoryFixture();
  const before = await readSchemaFingerprint(root);
  const client = join(
    root,
    "packages/prisma-client/prisma/migrations/initial/client"
  );
  await mkdir(client, { recursive: true });
  await writeFile(join(client, "schema.prisma"), "generated");

  expect(await readSchemaFingerprint(root)).toBe(before);
});

test("schema snapshot lives in the repository at its source fingerprint", async () => {
  const root = await createRepositoryFixture();
  const fingerprint = await readSchemaFingerprint(root);
  const { stdout } = await execFileAsync(
    "bash",
    [
      "-c",
      'source "$1"; ROOT_DIR="$2"; builder_backend_init_schema_snapshot; printf "%s" "$SCHEMA_SNAPSHOT"',
      "bash",
      backendLibrary,
      root,
    ],
    { cwd: root }
  );

  expect(stdout).toBe(
    join(root, "apps/builder/e2e/schema", `schema-${fingerprint}.sql`)
  );
});

test("repository contains the E2E schema snapshot for the current schema fingerprint", async () => {
  const fingerprint = await readSchemaFingerprint(repositoryRoot);
  const snapshotPath = join(
    repositoryRoot,
    "apps/builder/e2e/schema",
    `schema-${fingerprint}.sql`
  );
  const snapshotStats = await stat(snapshotPath).catch(() => undefined);

  expect(
    snapshotStats?.isFile() ?? false,
    `Missing E2E schema snapshot at ${snapshotPath}; run "pnpm e2e:builder:refresh-schema-cache" to generate it.`
  ).toBe(true);
});

test.each([
  "packages/prisma-client/prisma/migrations/initial/schema.prisma",
  "packages/prisma-client/prisma/schema.prisma",
  "packages/prisma-client/migrations-cli/commands.ts",
  "packages/prisma-client/src/prisma.ts",
  "packages/prisma-client/package.json",
  "pnpm-lock.yaml",
])("schema fingerprint includes %s", async (file) => {
  const root = await createRepositoryFixture();
  const path = join(root, file);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, "before");
  const before = await readSchemaFingerprint(root);
  await writeFile(path, "after");

  expect(await readSchemaFingerprint(root)).not.toBe(before);
});

test("backend modes select safe Compose projects", async () => {
  const root = await createRepositoryFixture();
  const readProjectName = async (mode: "development" | "test") => {
    const { stdout } = await execFileAsync(
      "bash",
      [
        "-c",
        [
          "unset COMPOSE_PROJECT_NAME",
          'source "$1"',
          'ROOT_DIR="$2"',
          'builder_backend_init "$3"',
          'printf "%s" "$COMPOSE_PROJECT_NAME"',
        ].join("; "),
        "bash",
        backendLibrary,
        root,
        mode,
      ],
      { cwd: root }
    );
    return stdout;
  };

  expect(await readProjectName("development")).toBe("builder");
  expect(await readProjectName("test")).toBe("builder-e2e");
});

test("migration bootstrap requires the Builder schema", async () => {
  const root = await createRepositoryFixture();

  await expect(
    execFileAsync(
      "bash",
      [
        "-c",
        [
          'source "$1"',
          'ROOT_DIR="$2"',
          "pnpm() { :; }",
          "builder_backend_schema_exists() { return 1; }",
          "builder_backend_migrate",
        ].join("; "),
        "bash",
        backendLibrary,
        root,
      ],
      { cwd: root }
    )
  ).rejects.toThrow("Migrations completed without creating the Builder schema");
});

test("schema snapshot writer drops trailing blank lines at EOF while preserving internal blank lines", async () => {
  const root = await createRepositoryFixture();
  const snapshotPath = join(root, "apps/builder/e2e/schema/schema-test.sql");
  const rawDump = "SELECT '%s';\n\n\\unrestrict token\n\n";

  await execFileAsync(
    "bash",
    [
      "-c",
      [
        'source "$1"',
        'ROOT_DIR="$2"',
        'SCHEMA_SNAPSHOT="$3"',
        'RAW_DUMP="$4"',
        'builder_compose() { printf "%s" "$RAW_DUMP"; }',
        "builder_backend_write_schema_snapshot",
      ].join("; "),
      "bash",
      backendLibrary,
      root,
      snapshotPath,
      rawDump,
    ],
    { cwd: root }
  );

  expect(await readFile(snapshotPath, "utf8")).toBe(
    "SELECT '%s';\n\n\\unrestrict token\n"
  );
});
