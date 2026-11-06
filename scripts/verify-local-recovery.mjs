import "dotenv/config";
import pg from "pg";
import { parse } from "dotenv";
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
const evidenceDir =
  process.env.VERIFICATION_EVIDENCE_DIR ?? "docs/evidence/phase2.2";
if (!/^docs\/evidence\/[a-zA-Z0-9._-]+$/.test(evidenceDir))
  throw Error("Evidence must stay under docs/evidence");
const admin = parse(await readFile(".env.admin")).MIGRATION_DATABASE_URL;
const source = new URL(admin);
if (source.hostname !== "127.0.0.1" || process.env.ALLOW_DEMO_SEED !== "true")
  throw Error("Local disposable data only");
const name = "skc_restore_" + Date.now();
const freshName = "skc_fresh_" + Date.now();
const c = new pg.Client({
  connectionString: admin,
  options: "-c timezone=UTC",
});
await c.connect();
const snapshotClient = new pg.Client({
  connectionString: admin,
  options: "-c timezone=UTC",
});
await snapshotClient.connect();
const pgBin = "C:/Program Files/PostgreSQL/16/bin";
const env = {
  ...process.env,
  PGHOST: source.hostname,
  PGPORT: source.port,
  PGUSER: decodeURIComponent(source.username),
  PGPASSWORD: decodeURIComponent(source.password),
};
const dump = resolve(".local/remediation-backup.dump");
function run(exe, args, extra = {}) {
  const r = spawnSync(exe, args, {
    env: { ...env, ...extra },
    windowsHide: true,
    encoding: "utf8",
  });
  if (r.status !== 0)
    throw Error(
      "Database verification command failed: " + (r.stderr || r.error?.message),
    );
  return r.stdout;
}
try {
  await snapshotClient.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const snapshot = (
    await snapshotClient.query("SELECT pg_export_snapshot() AS id")
  ).rows[0].id;
  run(join(pgBin, "pg_dump.exe"), [
    "--snapshot=" + snapshot,
    "--format=custom",
    "--no-owner",
    "--no-acl",
    "--file",
    dump,
    decodeURIComponent(source.pathname.slice(1)),
  ]);
  await c.query('CREATE DATABASE "' + name + '"');
  run(join(pgBin, "pg_restore.exe"), [
    "--no-owner",
    "--no-acl",
    "--exit-on-error",
    "--dbname",
    name,
    dump,
  ]);
  const target = new URL(admin);
  target.pathname = "/" + name;
  const restored = new pg.Client({
    connectionString: target.href,
    options: "-c timezone=UTC",
  });
  await restored.connect();
  const tables = (
    await snapshotClient.query(
      "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename",
    )
  ).rows;
  const results = [];
  for (const { tablename } of tables) {
    const quoted = '"' + tablename.replaceAll('"', '""') + '"';
    const sql = `SELECT count(*)::int AS count,md5(COALESCE(string_agg(row_to_json(t)::text,'' ORDER BY row_to_json(t)::text),'')) AS digest FROM ${quoted} t`;
    const original = (await snapshotClient.query(sql)).rows[0];
    const copy = (await restored.query(sql)).rows[0];
    results.push({
      table: tablename,
      rows: original.count,
      identical:
        original.count === copy.count && original.digest === copy.digest,
    });
  }
  await restored.end();
  await snapshotClient.query("ROLLBACK");
  await c.query('CREATE DATABASE "' + freshName + '"');
  target.pathname = "/" + freshName;
  run(
    process.execPath,
    ["node_modules/prisma/build/index.js", "migrate", "deploy"],
    { MIGRATION_DATABASE_URL: target.href },
  );
  const fresh = new pg.Client({
    connectionString: target.href,
    options: "-c timezone=UTC",
  });
  await fresh.connect();
  const applied = (
    await fresh.query(
      'SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL ORDER BY migration_name',
    )
  ).rows;
  await fresh.end();
  await mkdir(evidenceDir, { recursive: true });
  const result = {
    executedAt: new Date().toISOString(),
    restoreDatabase: name,
    freshDatabase: freshName,
    tableComparisons: results,
    allRestoredRowsIdentical: results.every((r) => r.identical),
    freshMigrations: applied,
    scope: "Synthetic local data; not a production recovery certification",
    comparison:
      "pg_dump and source row hashes share one exported repeatable-read snapshot",
  };
  await writeFile(
    evidenceDir + "/restore.json",
    JSON.stringify(result, null, 2),
  );
  console.log(
    JSON.stringify(
      {
        allRestoredRowsIdentical: result.allRestoredRowsIdentical,
        tables: results.length,
        freshMigrations: applied.length,
      },
      null,
      2,
    ),
  );
  if (
    !result.allRestoredRowsIdentical ||
    applied.length !==
      (await readdir("prisma/migrations", { withFileTypes: true })).filter(
        (d) => d.isDirectory(),
      ).length
  )
    process.exitCode = 1;
} finally {
  await snapshotClient.end();
  await c.end();
}
