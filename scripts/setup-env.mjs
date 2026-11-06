import { existsSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
if (existsSync(".env") || existsSync(".env.admin"))
  throw new Error(
    "Environment files already exist; refusing to overwrite secrets",
  );
const password = randomBytes(24).toString("hex");
writeFileSync(
  ".env.admin",
  `MIGRATION_DATABASE_URL=postgresql://skchicken:${password}@127.0.0.1:5433/skchicken\nPOSTGRES_PASSWORD=${password}\n`,
);
writeFileSync(
  ".env",
  `DATABASE_URL=postgresql://skchicken_runtime:PROVISION_RUNTIME_FIRST@127.0.0.1:5433/skchicken\nBETTER_AUTH_URL=http://127.0.0.1:3000\nBETTER_AUTH_SECRET=${randomBytes(48).toString("hex")}\nALLOW_DEMO_SEED=true\nSEED_PASSWORD=${randomBytes(18).toString("base64url")}\n`,
);
console.log(
  "Created ignored .env and .env.admin. Start PostgreSQL, run db:migrate, then node scripts/provision-runtime.mjs before running the application or seed. Read SEED_PASSWORD privately for local login.",
);
