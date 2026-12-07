// One-time (and re-runnable) setup of a hosted database such as Neon:
//   - the limited app login skchicken_runtime (new random password each run)
//   - all migrations, run as the database owner
//   - the app login's table rights, copied from the local main database
//   - the owner's login (first run only)
// Input: the owner connection string in .local/neon.txt (never committed).
// Output: .local/render-database-url.txt (paste into Render as DATABASE_URL)
//         .local/render-login.txt        (the owner's sign-in)
// Needs the local Docker database running (for the rights to copy).
// Usage: node scripts/setup-remote-db.mjs
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { randomBytes, randomInt } from "node:crypto";
import pg from "pg";

const OWNER_EMAIL = process.env.OWNER_EMAIL ?? "uk9594491@gmail.com";
const raw = readFileSync(".local/neon.txt", "utf8").match(/postgres(ql)?:\/\/\S+/)?.[0];
if (!raw) throw Error("No postgres:// address found in .local/neon.txt");
const adminUrl = new URL(raw.replace(/^['"]|['"]$/g, ""));
// The owner login must not go through Neon's pooler for migrations.
adminUrl.hostname = adminUrl.hostname.replace("-pooler.", ".");
adminUrl.searchParams.set("sslmode", "require");
adminUrl.searchParams.delete("channel_binding");
const admin = adminUrl.toString();
const log = (...a) => console.log("•", ...a);

const c = new pg.Client({ connectionString: admin });
await c.connect();
const password = randomBytes(24).toString("hex");
const exists = (await c.query("SELECT 1 FROM pg_roles WHERE rolname='skchicken_runtime'")).rowCount;
await c.query(
  exists
    ? `ALTER ROLE skchicken_runtime WITH PASSWORD '${password}'`
    : `CREATE ROLE skchicken_runtime WITH LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE`,
);
log(exists ? "App login updated" : "App login created");

log("Running migrations…");
const m = spawnSync("npx", ["prisma", "migrate", "deploy"], {
  env: { ...process.env, MIGRATION_DATABASE_URL: admin, DATABASE_URL: admin },
  stdio: ["ignore", "inherit", "inherit"],
});
if (m.status !== 0) throw Error("Migrations failed");

log("Copying the app login's rights from the local database…");
const grants = execFileSync(
  "docker",
  ["compose", "--env-file", ".env.admin", "exec", "-T", "db", "psql", "-U", "skchicken", "-d", "skchicken", "-At", "-c",
   `SELECT format('GRANT %s ON %I TO skchicken_runtime;', a.privilege_type, c.relname)
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace, aclexplode(c.relacl) a
     WHERE n.nspname='public' AND a.grantee='skchicken_runtime'::regrole
    UNION ALL
    SELECT format('GRANT %s(%I) ON %I TO skchicken_runtime;', a.privilege_type, t.attname, c.relname)
      FROM pg_attribute t JOIN pg_class c ON c.oid=t.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace,
           aclexplode(t.attacl) a
     WHERE n.nspname='public' AND a.grantee='skchicken_runtime'::regrole`],
  { encoding: "utf8" },
);
const database = (await c.query("SELECT current_database() AS d")).rows[0].d;
await c.query("BEGIN");
await c.query(`GRANT CONNECT ON DATABASE "${database}" TO skchicken_runtime`);
await c.query("GRANT USAGE ON SCHEMA public TO skchicken_runtime");
for (const g of grants.split("\n").filter(Boolean)) await c.query(g);
await c.query("COMMIT");
await c.query(`ALTER DATABASE "${database}" SET timezone TO 'UTC'`);

const runtime = new URL(admin);
runtime.username = "skchicken_runtime";
runtime.password = password;
writeFileSync(".local/render-database-url.txt", runtime.toString() + "\n", { mode: 0o600 });

const logins = (await c.query(`SELECT count(*)::int AS n FROM "Account" WHERE "providerId"='credential'`)).rows[0].n;
await c.end();
if (logins === 0) {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  const pw = Array.from({ length: 4 }, () =>
    Array.from({ length: 4 }, () => abc[randomInt(abc.length)]).join(""),
  ).join("-");
  const r = spawnSync("node", ["scripts/run-admin.mjs", "create-user"], {
    env: {
      ...process.env,
      DATABASE_URL: runtime.toString(),
      NEW_USER_NAME: "Owner",
      NEW_USER_EMAIL: OWNER_EMAIL,
      NEW_USER_ROLE: "OWNER",
      NEW_USER_PASSWORD: pw,
    },
    stdio: ["ignore", "inherit", "inherit"],
  });
  if (r.status !== 0) throw Error("Owner login failed");
  writeFileSync(".local/render-login.txt", `Email:    ${OWNER_EMAIL}\nPassword: ${pw}\n`, { mode: 0o600 });
  log("Owner login created");
} else if (!existsSync(".local/render-login.txt")) log("Owner login already existed");

// Check the app login really works (as the app will connect).
const t = new pg.Client({ connectionString: runtime.toString(), options: "-c timezone=UTC" });
await t.connect();
const ok = await t.query(`SELECT count(*) FROM "User"`);
await t.end();
log("App login check passed:", ok.rows[0].count, "users");
log("Done. DATABASE_URL for Render is in .local/render-database-url.txt");
