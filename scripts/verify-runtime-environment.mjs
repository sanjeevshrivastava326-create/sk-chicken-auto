import "dotenv/config";
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { parse } from "dotenv";
import { spawnSync } from "node:child_process";
import { resolve, join } from "node:path";
const target = resolve(".local/env-smoke-" + Date.now());
await mkdir(target);
const setup = resolve("scripts/setup-env.mjs");
const first = spawnSync(process.execPath, [setup], {
  cwd: target,
  encoding: "utf8",
  windowsHide: true,
});
const before = await readFile(join(target, ".env"), "utf8");
const env = parse(before);
const admin = parse(await readFile(join(target, ".env.admin")));
const second = spawnSync(process.execPath, [setup], {
  cwd: target,
  encoding: "utf8",
  windowsHide: true,
});
const checks = [
  {
    name: "Fresh setup separates admin/runtime secrets",
    pass:
      first.status === 0 &&
      !env.POSTGRES_PASSWORD &&
      !env.MIGRATION_DATABASE_URL &&
      new URL(env.DATABASE_URL).username === "skchicken_runtime" &&
      !!admin.MIGRATION_DATABASE_URL,
  },
  {
    name: "Setup refuses to overwrite either environment file",
    pass:
      second.status !== 0 &&
      before === (await readFile(join(target, ".env"), "utf8")),
  },
];
const runtime = parse(await readFile(".env"));
checks.push({
  name: "Current runtime environment excludes administrative credentials",
  pass:
    !runtime.POSTGRES_PASSWORD &&
    !runtime.MIGRATION_DATABASE_URL &&
    new URL(runtime.DATABASE_URL).username === "skchicken_runtime",
});
const secretKeys = ["BETTER_AUTH_SECRET", "SEED_PASSWORD", "DATABASE_URL"];
let exposed = false;
async function scan(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name);
    if (entry.isDirectory()) await scan(file);
    else if (file.endsWith(".js")) {
      const text = await readFile(file, "utf8");
      if (secretKeys.some((k) => runtime[k] && text.includes(runtime[k])))
        exposed = true;
    }
  }
}
await scan(".next/static");
checks.push({
  name: "Built browser JavaScript excludes configured private values",
  pass: !exposed,
});
await writeFile(
  "docs/evidence/remediation/environment.json",
  JSON.stringify({ executedAt: new Date().toISOString(), checks }, null, 2),
);
console.log(JSON.stringify(checks, null, 2));
if (checks.some((c) => !c.pass)) process.exitCode = 1;
