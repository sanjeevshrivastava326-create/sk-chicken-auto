// Runs an npm script against the separate <database>_test database so automated
// test records never appear in the demo/working database.
// Usage: npm run test:db -- <npm-script>   e.g. npm run test:db -- test:finance
//        npm run test:db -- --create       (re)create it from the main database
import "dotenv/config";
import { readFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { parse } from "dotenv";
import pg from "pg";
const arg = process.argv[2];
if (!arg)
  throw Error("Usage: npm run test:db -- <npm-script> [args...] | --create");
const extra = process.argv.slice(3).filter((a, i) => !(i === 0 && a === "--"));
const runtime = new URL(process.env.DATABASE_URL ?? "");
if (!["127.0.0.1", "localhost"].includes(runtime.hostname))
  throw Error("Test database helper is for local databases only");
const main = runtime.pathname.slice(1);
const test = main + "_test";
if (arg === "--create") {
  const adminUrl = existsSync(".env.admin")
    ? parse(readFileSync(".env.admin")).MIGRATION_DATABASE_URL
    : undefined;
  if (!adminUrl) throw Error("MIGRATION_DATABASE_URL in .env.admin required");
  const admin = new URL(adminUrl);
  admin.pathname = "/postgres";
  const c = new pg.Client({ connectionString: admin.href });
  await c.connect();
  try {
    await c.query(`DROP DATABASE IF EXISTS "${test}" WITH (FORCE)`);
    // Template copy keeps schema, migration history and runtime grants.
    await c.query(`CREATE DATABASE "${test}" TEMPLATE "${main}"`);
  } catch (e) {
    throw Error(
      `Could not copy ${main}: stop the app (npm run dev/start) first. ${e.message}`,
    );
  } finally {
    await c.end();
  }
  console.log(
    `Created ${test} from ${main}. Run tests with npm run test:db -- <script>.`,
  );
} else {
  runtime.pathname = "/" + test;
  const env = { ...process.env, DATABASE_URL: runtime.href };
  const adminUrl = existsSync(".env.admin")
    ? parse(readFileSync(".env.admin")).MIGRATION_DATABASE_URL
    : undefined;
  if (adminUrl) {
    const admin = new URL(adminUrl);
    admin.pathname = "/" + test;
    env.TEST_ADMIN_DATABASE_URL = admin.href;
  }
  const r = spawnSync(
    "npm",
    ["run", arg, ...(extra.length ? ["--", ...extra] : [])],
    { stdio: "inherit", env },
  );
  process.exit(r.status ?? 1);
}
