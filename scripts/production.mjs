// Runs SK Chicken in production on one machine (for example the office Mac):
//  - next start on 127.0.0.1:PORT (default 3000), restarted if it crashes
//  - the integration worker every 3 minutes (retries, WhatsApp sends)
//  - a database backup once a day after 01:00 IST
// Expose it to the internet with a tunnel (see docs/PRODUCTION-FREE.md).
// Usage: npm run build && npm run production
import { spawn, execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parse } from "dotenv";

const env = {
  ...parse(readFileSync(".env")),
  ...process.env,
  NODE_ENV: "production",
};
const port = env.PORT ?? "3000";
const base = `http://127.0.0.1:${port}`;
const log = (...a) => console.log(new Date().toISOString(), ...a);

for (const [k, ok] of [
  ["BETTER_AUTH_SECRET", (v) => v && v.length >= 32],
  ["BETTER_AUTH_URL", (v) => v && v.startsWith("https://")],
  ["ALLOW_DEMO_SEED", (v) => v !== "true"],
  ["INTEGRATION_WORKER_TOKEN", (v) => v && v.length >= 32],
])
  if (!ok(env[k])) {
    console.error(
      `Refusing to start: check ${k} in .env (see docs/PRODUCTION-FREE.md)`,
    );
    process.exit(1);
  }

let app,
  stopping = false;
function startApp() {
  app = spawn(
    "npx",
    ["next", "start", "--hostname", "127.0.0.1", "--port", port],
    { env, stdio: "inherit" },
  );
  app.on("exit", (code) => {
    if (stopping) return;
    log(`app exited (${code}); restarting in 5s`);
    setTimeout(startApp, 5000);
  });
}
startApp();

async function worker() {
  try {
    const r = await fetch(base + "/api/integrations/worker", {
      method: "POST",
      headers: { Authorization: "Bearer " + env.INTEGRATION_WORKER_TOKEN },
      signal: AbortSignal.timeout(120_000),
    });
    if (!r.ok) log("worker HTTP", r.status);
  } catch {
    /* app still starting */
  }
}
setInterval(worker, 3 * 60_000);

let lastBackup = "";
function maybeBackup() {
  const ist = new Date(Date.now() + 5.5 * 3600_000);
  const day = ist.toISOString().slice(0, 10);
  if (ist.getUTCHours() >= 1 && lastBackup !== day) {
    lastBackup = day;
    try {
      execFileSync("node", ["scripts/backup-db.mjs"], { stdio: "inherit" });
    } catch {
      log("BACKUP FAILED - check Docker/database");
      lastBackup = "";
    }
  }
}
setInterval(maybeBackup, 10 * 60_000);
setTimeout(maybeBackup, 60_000);

for (const sig of ["SIGINT", "SIGTERM"])
  process.on(sig, () => {
    stopping = true;
    app?.kill("SIGTERM");
    setTimeout(() => process.exit(0), 3000);
  });
log(`SK Chicken production running on ${base} -> ${env.BETTER_AUTH_URL}`);
