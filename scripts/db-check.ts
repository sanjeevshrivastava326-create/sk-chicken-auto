import "dotenv/config";
import { db } from "../src/lib/db";
try {
  await db.$queryRaw`SELECT 1`;
  console.log("PostgreSQL connection OK");
} finally {
  await db.$disconnect();
}
