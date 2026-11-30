// Starts a shareable SK Chicken demo from this machine:
//   1. a fresh demo database (skchicken_demo) with a realistic day of trading
//   2. the app on 127.0.0.1:3100 in demo mode (WhatsApp and payments simulated)
//   3. a public HTTPS link through a Cloudflare quick tunnel (no account needed)
// The link works while this command runs; Ctrl+C stops everything.
// Usage: npm run build (once), then npm run demo:share
import { spawn, spawnSync, execFileSync } from "node:child_process";
import {
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { homedir } from "node:os";
import { randomBytes } from "node:crypto";
import { parse } from "dotenv";

// The project needs Node 24. When started with another version, switch to the
// Node 24 installed by nvm (if any) and run again, so plain `npm run` works.
if (process.versions.node.split(".")[0] !== "24") {
  const nvm = homedir() + "/.nvm/versions/node";
  const v24 = existsSync(nvm)
    ? readdirSync(nvm)
        .filter((v) => v.startsWith("v24."))
        .sort()
        .pop()
    : undefined;
  if (!v24) {
    console.error(
      `✖ Node 24 is required (this is Node ${process.versions.node}). Install it with: nvm install 24`,
    );
    process.exit(1);
  }
  const bin = `${nvm}/${v24}/bin`;
  console.log(`• Switching to Node ${v24.slice(1)}…`);
  const again = spawnSync(`${bin}/node`, process.argv.slice(1), {
    stdio: "inherit",
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
  });
  process.exit(again.status ?? 1);
}

const PORT = "3100";
const base = parse(readFileSync(".env"));
const children = [];
const log = (...a) => console.log("•", ...a);
const fail = (msg) => {
  console.error("\n✖ " + msg);
  for (const c of children) c.kill("SIGTERM");
  process.exit(1);
};
function stop(code = 0) {
  for (const c of children) c.kill("SIGTERM");
  setTimeout(() => process.exit(code), 500);
}
process.on("SIGINT", () => {
  console.log("\nStopping demo…");
  stop(0);
});

const compose = ["compose", "--env-file", ".env.admin"];
const psql = (sql) =>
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
      "postgres",
      "-q",
      "-c",
      sql,
    ],
    { stdio: ["ignore", "ignore", "inherit"] },
  );

// 1. Database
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

// The demo copy is made from the main database, which must have no open connections.
for (const port of ["3000", PORT]) {
  const pids = spawnSync("lsof", ["-ti", "tcp:" + port], {
    encoding: "utf8",
  }).stdout.trim();
  if (pids) {
    log(`Stopping the app already running on port ${port}…`);
    spawnSync("kill", pids.split("\n"));
  }
}
await new Promise((r) => setTimeout(r, 1500));

// 2. Public link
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
  { stdio: ["ignore", "ignore", "pipe"] },
);
children.push(tunnel);
tunnel.on("error", () =>
  fail(
    "cloudflared not found. Download it from https://github.com/cloudflare/cloudflared/releases",
  ),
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
  fail(
    "Could not open the public link. Check the internet connection and try again.",
  );

// 3. Demo settings (kept in the ignored .local folder)
const db = new URL(base.DATABASE_URL);
db.pathname = "/skchicken_demo";
const secret = () => randomBytes(24).toString("hex");
const env = {
  DATABASE_URL: db.toString(),
  BETTER_AUTH_URL: url,
  PUBLIC_APP_URL: url,
  BETTER_AUTH_SECRET: base.BETTER_AUTH_SECRET,
  SEED_PASSWORD: base.SEED_PASSWORD,
  ALLOW_DEMO_SEED: "true",
  ALLOW_MOCK_PROVIDER: "true",
  // The owner sends WhatsApp himself ("Share on WhatsApp"); automatic
  // sending stays off, as in his live version. Set explicitly: Next.js would
  // otherwise read WHATSAPP_PROVIDER from the developer's .env.
  WHATSAPP_PROVIDER: "disabled",
  WHATSAPP_MODE: "test",
  WHATSAPP_APP_SECRET: secret(),
  WHATSAPP_VERIFY_TOKEN: secret(),
  PAYMENT_PROVIDER: "mock",
  RAZORPAY_KEY_ID: "rzp_test_demo",
  RAZORPAY_KEY_SECRET: secret(),
  RAZORPAY_WEBHOOK_SECRET: secret(),
  INTEGRATION_WORKER_TOKEN: secret(),
  DOCUMENT_LINK_SECRET: secret(),
  GEMINI_API_KEY: base.GEMINI_API_KEY ?? "",
  AI_PROVIDER: base.GEMINI_API_KEY ? "gemini" : "mock",
  APP_MODE: base.APP_MODE ?? "simple",
  ...(base.GEMINI_MODEL ? { GEMINI_MODEL: base.GEMINI_MODEL } : {}),
  ...(base.GEMINI_FALLBACK_MODEL
    ? { GEMINI_FALLBACK_MODEL: base.GEMINI_FALLBACK_MODEL }
    : {}),
};
mkdirSync(".local", { recursive: true });
writeFileSync(
  ".local/demo.env",
  Object.entries(env)
    .map(([k, v]) => `${k}=${v}`)
    .join("\n") + "\n",
  { mode: 0o600 },
);

// 4. Fresh demo data
log("Creating fresh demo data (about a minute)…");
psql("DROP DATABASE IF EXISTS skchicken_demo WITH (FORCE)");
psql("CREATE DATABASE skchicken_demo TEMPLATE skchicken");
// Drop shops left by automated browser tests so the demo shows only the
// sample business (scripts/demo-clean.sql).
execFileSync(
  "docker",
  [...compose, "exec", "-T", "db", "psql", "-U", "skchicken", "-d", "skchicken_demo", "-q", "-v", "ON_ERROR_STOP=1"],
  { input: readFileSync("scripts/demo-clean.sql"), stdio: ["pipe", "ignore", "inherit"] },
);
const runEnv = { ...process.env, ...env, NODE_ENV: "production" };
const seedEnv = { ...runEnv, NODE_OPTIONS: "--no-deprecation" };
delete seedEnv.WHATSAPP_PROVIDER; // history is created without sending messages
// Simple mode (default) shows the delivery book; APP_MODE=full also seeds the
// older order/stock/invoice history.
const full = base.APP_MODE === "full";
for (const script of full
  ? ["demo-video/seed.ts", "demo-video/seed-book.ts"]
  : ["demo-video/seed-book.ts"]) {
  const seed = spawnSync("node", ["demo-video/run.mjs", script], {
    env: seedEnv,
    stdio: ["ignore", "ignore", "inherit"],
  });
  if (seed.status !== 0)
    fail("Demo data could not be created (see the error above).");
}

// 5. App
// Rebuild when there is no build yet or the code changed since the last one,
// so the demo never serves an old version.
const newest = (dir) =>
  readdirSync(dir, { withFileTypes: true }).reduce((m, e) => {
    const p = dir + "/" + e.name;
    return Math.max(m, e.isDirectory() ? newest(p) : statSync(p).mtimeMs);
  }, 0);
const stale =
  !existsSync(".next/BUILD_ID") ||
  Math.max(newest("src"), newest("public")) > statSync(".next/BUILD_ID").mtimeMs;
if (stale) {
  log("Building the latest version of the app (a few minutes)…");
  if (spawnSync("npm", ["run", "build"], { stdio: "inherit" }).status !== 0)
    fail("Build failed.");
}
log("Starting the app…");
const app = spawn(
  "npx",
  ["next", "start", "--hostname", "127.0.0.1", "--port", PORT],
  { env: runEnv, stdio: ["ignore", "ignore", "inherit"] },
);
children.push(app);
app.on("exit", (c) => c && fail("The app stopped unexpectedly."));
for (let i = 0; ; i++) {
  const ok = await fetch(url + "/login")
    .then((r) => r.ok)
    .catch(() => false);
  if (ok) break;
  if (i > 60) fail("The public link did not come up. Try again.");
  await new Promise((r) => setTimeout(r, 2000));
}

// Delivers queued (simulated) WhatsApp messages and payment events every minute.
setInterval(() => {
  fetch(`http://127.0.0.1:${PORT}/api/integrations/worker`, {
    method: "POST",
    headers: { Authorization: "Bearer " + env.INTEGRATION_WORKER_TOKEN },
  }).catch(() => {});
}, 60_000);

console.log(`
──────────────────────────────────────────────────────────────
  SK Chicken demo is live

  Link:      ${url}

  Logins (password is SEED_PASSWORD in your .env):
    Owner      owner@skchicken.local
    Driver     driver@skchicken.local   (Ramesh, optional login)
    Suresh and Imran have no login: the owner enters their records.

  WhatsApp: "Share on WhatsApp" opens your own WhatsApp with the
  message ready; nothing is sent until you tap Send there.
  The link stops when you press Ctrl+C or close this window.
──────────────────────────────────────────────────────────────
`);
