// Daily database backup: custom-format pg_dump of the app database into
// .local/backups (ignored by git), keeping the newest BACKUP_KEEP (default 14).
// Uses the Docker "db" service when running, otherwise pg_dump on PATH with
// MIGRATION_DATABASE_URL from .env.admin.
// Usage: npm run db:backup
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  openSync,
  closeSync,
  readFileSync,
} from "node:fs";
import { join } from "node:path";
import { parse } from "dotenv";

const dir = process.env.BACKUP_DIR ?? ".local/backups";
const keep = Number(process.env.BACKUP_KEEP ?? 14);
const env = {
  ...parse(readFileSync(".env.admin")),
  ...parse(readFileSync(".env")),
};
const url = new URL(env.MIGRATION_DATABASE_URL ?? env.DATABASE_URL);
const database = url.pathname.slice(1);
mkdirSync(dir, { recursive: true });
const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 13);
const file = join(dir, `${database}-${stamp}.dump`);

const docker = spawnSync(
  "docker",
  [
    "compose",
    "--env-file",
    ".env.admin",
    "ps",
    "--status",
    "running",
    "-q",
    "db",
  ],
  { encoding: "utf8" },
);
const fd = openSync(file, "w");
try {
  if (docker.status === 0 && docker.stdout.trim())
    execFileSync(
      "docker",
      [
        "compose",
        "--env-file",
        ".env.admin",
        "exec",
        "-T",
        "db",
        "pg_dump",
        "-Fc",
        "-U",
        decodeURIComponent(url.username),
        database,
      ],
      { stdio: ["ignore", fd, "inherit"] },
    );
  else
    execFileSync("pg_dump", ["-Fc", "--dbname", url.toString()], {
      stdio: ["ignore", fd, "inherit"],
    });
} finally {
  closeSync(fd);
}
const size = statSync(file).size;
if (size < 1024) throw new Error("Backup looks empty: " + file);
const old = readdirSync(dir)
  .filter((f) => f.startsWith(database + "-") && f.endsWith(".dump"))
  .sort()
  .reverse()
  .slice(keep);
for (const f of old) rmSync(join(dir, f));
console.log(
  `Backup written: ${file} (${Math.round(size / 1024)} KB); removed ${old.length} old`,
);
