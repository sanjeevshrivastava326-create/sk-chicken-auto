// Fresh-database bootstrap: migrations grant privileges to skchicken_runtime
// (some only when the role already exists), so the role must exist before
// `prisma migrate deploy`. Order: ensure role -> migrate -> provision.
import { readFileSync, existsSync } from "node:fs";
import { execSync } from "node:child_process";
import { parse } from "dotenv";
import pg from "pg";
const admin = existsSync(".env.admin")
  ? parse(readFileSync(".env.admin")).MIGRATION_DATABASE_URL
  : undefined;
if (!admin) throw Error("MIGRATION_DATABASE_URL in .env.admin is required");
const c = new pg.Client({ connectionString: admin });
await c.connect();
try {
  await c.query(
    "DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='skchicken_runtime') THEN CREATE ROLE skchicken_runtime NOLOGIN; END IF; END$$",
  );
} finally {
  await c.end();
}
execSync("npx prisma migrate deploy", { stdio: "inherit" });
execSync("node scripts/provision-runtime.mjs", { stdio: "inherit" });
