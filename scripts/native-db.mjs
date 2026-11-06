import "dotenv/config";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve, join } from "node:path";
if (process.env.NODE_ENV === "production")
  throw Error("Local development helper cannot start in production");
const url = new URL(process.env.DATABASE_URL ?? "");
if (url.hostname !== "127.0.0.1")
  throw Error("This helper requires loopback DATABASE_URL");
const pgBin = process.env.PG_BIN ?? "C:/Program Files/PostgreSQL/16/bin";
const data = resolve(".local/native-pgdata");
if (!existsSync(join(data, "PG_VERSION")))
  throw Error("Initialise a local cluster first. See docs/deployment.md");
const child = spawn(
  join(pgBin, "postgres.exe"),
  ["-D", data, "-h", "127.0.0.1", "-p", url.port || "5434"],
  { stdio: "inherit", windowsHide: true },
);
child.on("error", () => {
  console.error("Cannot start PostgreSQL. Check PG_BIN and port availability.");
  process.exitCode = 1;
});
child.on("exit", (code) => {
  process.exitCode = code ?? 0;
});
