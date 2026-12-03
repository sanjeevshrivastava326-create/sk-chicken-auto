// Builds SK Chicken for Cloudflare Workers in .local/cf (ignored by git).
// It builds from a copy holding only git-tracked files, because the adapter
// packs any .env file it finds into the upload: local keys must never go there.
// Usage: npm run cf:build        then: cd .local/cf && npx wrangler deploy
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const out = resolve(".local/cf");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const tracked = execFileSync("git", ["ls-files", "-z"], { maxBuffer: 1 << 26 })
  .toString()
  .split("\0")
  .filter((f) => f && !/^(\.env|docs\/|tests\/|demo-video\/)/.test(f));
for (const f of tracked) {
  mkdirSync(join(out, dirname(f)), { recursive: true });
  cpSync(f, join(out, f));
}
cpSync("node_modules", join(out, "node_modules"), { recursive: true, verbatimSymlinks: true });

// The Workers flavour of the database client.
const schema = join(out, "prisma/schema.prisma");
writeFileSync(
  schema,
  readFileSync(schema, "utf8").replace(
    'provider = "prisma-client"',
    'provider = "prisma-client"\n  runtime  = "workerd"',
  ),
);
// Only what the build tools need; none of this machine's keys.
const env = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  CI: "1",
  CF_BUILD: "1",
  DATABASE_URL: "postgresql://build:build@127.0.0.1:1/build",
  BETTER_AUTH_URL: "http://localhost",
  BETTER_AUTH_SECRET: "build-only-placeholder-never-used-at-runtime",
};
execFileSync("npx", ["opennextjs-cloudflare", "build"], { cwd: out, env, stdio: "inherit" });
if (readdirSync(out).some((f) => f.startsWith(".env")))
  throw Error("An .env file reached the Cloudflare build; not safe to deploy");
console.log("\nReady. Next: cd .local/cf && npx wrangler deploy");
