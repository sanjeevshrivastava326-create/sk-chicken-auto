// Free trial of SK Chicken for the owner, with his own data kept between runs:
//   1. its own database (skchicken_trial). Created empty the first time, with
//      one owner login; never reset afterwards (new migrations are applied).
//   2. a backup at start and every 24 hours in .local/backups/trial (newest 30)
//   3. the app on 127.0.0.1:3200, with WhatsApp sending off and payments simulated
//   4. a public HTTPS link through a Cloudflare quick tunnel (no account, no card)
// The link changes each time this starts and works only while it runs.
// Usage: npm run trial:share      (Ctrl+C stops it)
import { spawn, spawnSync, execFileSync } from "node:child_process";
import {
  existsSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
  mkdirSync,
  openSync,
  closeSync,
} from "node:fs";
import { homedir } from "node:os";
import { randomBytes, randomInt } from "node:crypto";
import { parse } from "dotenv";

if (process.versions.node.split(".")[0] !== "24") {
  const nvm = homedir() + "/.nvm/versions/node";
  const v24 = existsSync(nvm)
    ? readdirSync(nvm)
        .filter((v) => v.startsWith("v24."))
        .sort()
        .pop()
    : undefined;
  if (!v24) {
    console.error(`✖ Node 24 is required. Install it with: nvm install 24`);
    process.exit(1);
  }
  const bin = `${nvm}/${v24}/bin`;
  const again = spawnSync(`${bin}/node`, process.argv.slice(1), {
    stdio: "inherit",
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
  });
  process.exit(again.status ?? 1);
}

const PORT = "3200";
const DB = "skchicken_trial";
const OWNER_EMAIL = process.env.TRIAL_OWNER_EMAIL ?? "uk9594491@gmail.com";
const base = parse(readFileSync(".env"));
const admin = parse(readFileSync(".env.admin"));
const children = [];
const log = (...a) =>
  console.log(new Date().toLocaleTimeString("en-IN"), "•", ...a);
const fail = (msg) => {
  console.error("\n✖ " + msg);
  for (const c of children) c.kill("SIGTERM");
  process.exit(1);
};
process.on("SIGINT", () => {
  console.log("\nStopping trial…");
  for (const c of children) c.kill("SIGTERM");
  setTimeout(() => process.exit(0), 500);
});
process.on("SIGTERM", () => process.emit("SIGINT"));

const compose = ["compose", "--env-file", ".env.admin"];
const psql = (db, sql, opts = {}) =>
  execFileSync(
    "docker",
    [
      ...compose,
      "exec",
      "-T",
      "db",
      "psql",
      "-U",
      "skchicken",
      "-d",
      db,
      "-q",
      "-At",
      "-v",
      "ON_ERROR_STOP=1",
      ...(sql ? ["-c", sql] : []),
    ],
    {
      encoding: "utf8",
      stdio: [opts.input ? "pipe" : "ignore", "pipe", "inherit"],
      input: opts.input,
    },
  );
const withDb = (u, name) => {
  const x = new URL(u);
  x.pathname = "/" + name;
  return x.toString();
};

// 1. Database server
log("Starting the database (Docker)…");
if (spawnSync("docker", ["info"], { stdio: "ignore" }).status !== 0) {
  spawnSync("open", ["-a", "Docker"]);
  for (
    let i = 0;
    i < 60 && spawnSync("docker", ["info"], { stdio: "ignore" }).status !== 0;
    i++
  )
    await new Promise((r) => setTimeout(r, 2000));
}
execFileSync("docker", [...compose, "up", "-d", "db"], { stdio: "ignore" });
for (
  let i = 0;
  spawnSync("docker", [...compose, "exec", "-T", "db", "pg_isready", "-q"])
    .status !== 0;
  i++
) {
  if (i > 30) fail("Database did not start. Is Docker Desktop running?");
  await new Promise((r) => setTimeout(r, 1000));
}

// 2. The trial database: created once, never reset
const adminUrl = withDb(admin.MIGRATION_DATABASE_URL, DB);
const runtimeUrl = withDb(base.DATABASE_URL, DB);
const fresh =
  psql("postgres", `SELECT 1 FROM pg_database WHERE datname='${DB}'`).trim() !==
  "1";
if (fresh) {
  log("Creating his own empty database (first run only)…");
  psql("postgres", `CREATE DATABASE ${DB}`);
}
log("Applying database updates…");
const migrate = spawnSync("npx", ["prisma", "migrate", "deploy"], {
  env: {
    ...process.env,
    MIGRATION_DATABASE_URL: adminUrl,
    DATABASE_URL: adminUrl,
  },
  stdio: ["ignore", "ignore", "inherit"],
});
if (migrate.status !== 0) fail("Database update failed (see above).");
// The app's limited database role gets the same rights here as in the main
// database (copied from it), plus any rights new migrations added.
const grants = psql(
  "skchicken",
  `SELECT format('GRANT %s ON %I TO skchicken_runtime;', a.privilege_type, c.relname)
     FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace, aclexplode(c.relacl) a
    WHERE n.nspname='public' AND a.grantee='skchicken_runtime'::regrole
   UNION ALL
   SELECT format('GRANT %s(%I) ON %I TO skchicken_runtime;', a.privilege_type, t.attname, c.relname)
     FROM pg_attribute t JOIN pg_class c ON c.oid=t.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace,
          aclexplode(t.attacl) a
    WHERE n.nspname='public' AND a.grantee='skchicken_runtime'::regrole`,
);
psql(DB, null, {
  input:
    `REVOKE CREATE, TEMPORARY ON DATABASE ${DB} FROM PUBLIC;
     REVOKE CREATE ON SCHEMA public FROM PUBLIC;
     GRANT CONNECT ON DATABASE ${DB} TO skchicken_runtime;
     GRANT USAGE ON SCHEMA public TO skchicken_runtime;\n` + grants,
});

mkdirSync(".local", { recursive: true });
const loginFile = ".local/trial-login.txt";
const users = Number(
  psql(
    DB,
    `SELECT count(*) FROM "Account" WHERE "providerId"='credential'`,
  ).trim(),
);
if (users === 0) {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  const password = Array.from({ length: 4 }, () =>
    Array.from({ length: 4 }, () => abc[randomInt(abc.length)]).join(""),
  ).join("-");
  log("Creating the owner login…");
  const made = spawnSync("node", ["scripts/run-admin.mjs", "create-user"], {
    env: {
      ...process.env,
      DATABASE_URL: runtimeUrl,
      NEW_USER_NAME: "Owner",
      NEW_USER_EMAIL: OWNER_EMAIL,
      NEW_USER_ROLE: "OWNER",
      NEW_USER_PASSWORD: password,
    },
    stdio: ["ignore", "ignore", "inherit"],
  });
  if (made.status !== 0) fail("Owner login could not be created (see above).");
  writeFileSync(
    loginFile,
    `Email:    ${OWNER_EMAIL}\nPassword: ${password}\n`,
    { mode: 0o600 },
  );
}

// 3. Backups: now and every 24 hours, newest 30 kept
const backupDir = ".local/backups/trial";
function backup() {
  mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 13);
  const file = `${backupDir}/${DB}-${stamp}.dump`;
  const fd = openSync(file, "w");
  const r = spawnSync(
    "docker",
    [...compose, "exec", "-T", "db", "pg_dump", "-U", "skchicken", "-Fc", DB],
    {
      stdio: ["ignore", fd, "inherit"],
    },
  );
  closeSync(fd);
  if (r.status !== 0) {
    rmSync(file, { force: true });
    return log("✖ Backup failed");
  }
  const old = readdirSync(backupDir)
    .filter((f) => f.endsWith(".dump"))
    .sort();
  for (const f of old.slice(0, Math.max(0, old.length - 30)))
    rmSync(`${backupDir}/${f}`);
  log("Backup saved:", file);
}
backup();
setInterval(backup, 24 * 60 * 60 * 1000);

// 4. Free the port, open the public link
const pids = spawnSync("lsof", ["-ti", "tcp:" + PORT], {
  encoding: "utf8",
}).stdout.trim();
if (pids) spawnSync("kill", pids.split("\n"));
const cloudflared =
  [
    homedir() + "/.local/bin/cloudflared",
    "/opt/homebrew/bin/cloudflared",
    "/usr/local/bin/cloudflared",
  ].find(existsSync) ?? "cloudflared";
log("Opening a public link (Cloudflare quick tunnel)…");
const tunnel = spawn(
  cloudflared,
  ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${PORT}`],
  {
    stdio: ["ignore", "ignore", "pipe"],
  },
);
children.push(tunnel);
tunnel.on("error", () => fail("cloudflared not found."));
tunnel.on("exit", () =>
  fail("The public link closed. Start this again for a new link."),
);
const url = await new Promise((resolve) => {
  const t = setTimeout(() => resolve(null), 45000);
  tunnel.stderr.on("data", (d) => {
    const m = String(d).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
    if (m) {
      clearTimeout(t);
      resolve(m[0]);
    }
  });
});
if (!url)
  fail("Could not open the public link. Check the internet connection.");

// 5. App settings: his database; WhatsApp sending off, payments simulated
const secret = () => randomBytes(24).toString("hex");
const env = {
  DATABASE_URL: runtimeUrl,
  BETTER_AUTH_URL: url,
  PUBLIC_APP_URL: url,
  BETTER_AUTH_SECRET: base.BETTER_AUTH_SECRET,
  ALLOW_DEMO_SEED: "false",
  SEED_PASSWORD: "",
  ALLOW_MOCK_PROVIDER: "true",
  WHATSAPP_PROVIDER: "disabled",
  WHATSAPP_MODE: "test",
  WHATSAPP_APP_SECRET: secret(),
  WHATSAPP_VERIFY_TOKEN: secret(),
  PAYMENT_PROVIDER: "mock",
  RAZORPAY_KEY_ID: "rzp_test_trial",
  RAZORPAY_KEY_SECRET: secret(),
  RAZORPAY_WEBHOOK_SECRET: secret(),
  INTEGRATION_WORKER_TOKEN: secret(),
  DOCUMENT_LINK_SECRET: base.DOCUMENT_LINK_SECRET ?? secret(),
  GEMINI_API_KEY: base.GEMINI_API_KEY ?? "",
  AI_PROVIDER: base.GEMINI_API_KEY ? "gemini" : "mock",
  APP_MODE: base.APP_MODE ?? "simple",
  ...(base.GEMINI_MODEL ? { GEMINI_MODEL: base.GEMINI_MODEL } : {}),
  ...(base.GEMINI_FALLBACK_MODEL
    ? { GEMINI_FALLBACK_MODEL: base.GEMINI_FALLBACK_MODEL }
    : {}),
};

// 6. App (rebuilt when the code is newer than the last build)
const newest = (dir) =>
  readdirSync(dir, { withFileTypes: true }).reduce((m, e) => {
    const p = dir + "/" + e.name;
    return Math.max(m, e.isDirectory() ? newest(p) : statSync(p).mtimeMs);
  }, 0);
if (
  !existsSync(".next/BUILD_ID") ||
  Math.max(newest("src"), newest("public")) > statSync(".next/BUILD_ID").mtimeMs
) {
  log("Building the latest version of the app (a few minutes)…");
  if (spawnSync("npm", ["run", "build"], { stdio: "inherit" }).status !== 0)
    fail("Build failed.");
}
log("Starting the app…");
const app = spawn(
  "npx",
  ["next", "start", "--hostname", "127.0.0.1", "--port", PORT],
  {
    env: { ...process.env, ...env, NODE_ENV: "production" },
    stdio: ["ignore", "ignore", "inherit"],
  },
);
children.push(app);
app.on("exit", (c) => c && fail("The app stopped unexpectedly."));
// Keep the Mac awake while the trial runs.
children.push(
  spawn("caffeinate", ["-ims", "-w", String(process.pid)], { stdio: "ignore" }),
);
for (let i = 0; ; i++) {
  if (
    await fetch(url + "/login")
      .then((r) => r.ok)
      .catch(() => false)
  )
    break;
  if (i > 60) fail("The public link did not come up. Try again.");
  await new Promise((r) => setTimeout(r, 2000));
}
setInterval(() => {
  fetch(`http://127.0.0.1:${PORT}/api/integrations/worker`, {
    method: "POST",
    headers: { Authorization: "Bearer " + env.INTEGRATION_WORKER_TOKEN },
  }).catch(() => {});
}, 60_000);
writeFileSync(".local/trial-link.txt", url + "\n");

console.log(`
──────────────────────────────────────────────────────────────
  SK Chicken trial is live (his own data, kept between runs)

  Link:   ${url}
  Login:  see ${loginFile}

  Backups: ${backupDir}  (at start and every 24 hours)
  The link changes each time this starts. Ctrl+C stops it.
──────────────────────────────────────────────────────────────
`);
