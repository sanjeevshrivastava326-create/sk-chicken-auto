import "dotenv/config";
import { db } from "../src/lib/db";
import { createUser } from "./create-user";
import { roles } from "../src/lib/permissions";
try {
  if (
    process.env.NODE_ENV === "production" ||
    process.env.ALLOW_DEMO_SEED !== "true"
  )
    throw new Error(
      "Demo seed requires non-production environment and ALLOW_DEMO_SEED=true",
    );
  if (!process.env.SEED_PASSWORD || process.env.SEED_PASSWORD.length < 12)
    throw new Error(
      "Set a development-only SEED_PASSWORD of at least 12 characters",
    );
  for (const role of roles) {
    const email = `${role.toLowerCase()}@skchicken.local`;
    if (!(await db.user.findUnique({ where: { email } })))
      await createUser({
        email,
        name: {
          OWNER: "SK Owner",
          SALES: "Sales Team",
          DRIVER: "Delivery Team",
          ACCOUNTANT: "Accounts Team",
        }[role],
        role,
        password: process.env.SEED_PASSWORD,
      });
  }
  await db.demoSnapshot.upsert({
    where: { id: "foundation-demo" },
    update: {},
    create: {
      id: "foundation-demo",
      businessDate: "2026-10-29",
      sales: "48650.00",
      purchases: "32100.00",
      cashCollections: "18500.00",
      digitalCollections: "12200.00",
      outstanding: "76400.00",
      expenses: "2450.00",
      driverCash: "8200.00",
      stockKg: "186.500",
      stockPieces: 72,
      pendingOrders: 14,
      pendingDeliveries: 6,
      unreconciled: 3,
    },
  });
  console.log(
    "Development seed ready: owner/sales/driver/accountant@skchicken.local. Password is SEED_PASSWORD from .env. Existing accounts were not overwritten.",
  );
} finally {
  await db.$disconnect();
}
