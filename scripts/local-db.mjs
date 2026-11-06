import { mkdir, readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
// Development only: this single-process server has no network authentication.
if (process.env.NODE_ENV === "production")
  throw new Error("Embedded development database is forbidden in production");
await mkdir(".local", { recursive: true });
const db = await PGlite.create(".local/pglite");
await db.exec(
  "CREATE TABLE IF NOT EXISTS public._skc_local_migrations (name text PRIMARY KEY)",
);
for (const migration of (await readdir("prisma/migrations"))
  .filter((x) => /^\d/.test(x))
  .sort()) {
  const applied = await db.query(
    "SELECT name FROM public._skc_local_migrations WHERE name=$1",
    [migration],
  );
  if (!applied.rows.length)
    await db.transaction(async (tx) => {
      await tx.exec(
        await readFile(`prisma/migrations/${migration}/migration.sql`, "utf8"),
      );
      await tx.query(
        "INSERT INTO public._skc_local_migrations(name) VALUES ($1)",
        [migration],
      );
    });
}
const server = new PGLiteSocketServer({
  db,
  host: "127.0.0.1",
  port: 5433,
  maxConnections: 20,
});
await server.start();
console.log(
  "DEVELOPMENT ONLY: PGlite on 127.0.0.1:5433. Versioned SQL migrations applied. Not a native PostgreSQL validation.",
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, async () => {
    await server.stop();
    await db.close();
    process.exit(0);
  });
