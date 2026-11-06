import "dotenv/config";
import { db } from "../src/lib/db";
import { executeTrading } from "../src/lib/trading/service";
import { randomUUID } from "node:crypto";
try {
  if (
    process.env.NODE_ENV === "production" ||
    process.env.ALLOW_DEMO_SEED !== "true"
  )
    throw Error(
      "Trading sample masters require disposable development configuration",
    );
  const owner = await db.user.findUniqueOrThrow({
    where: { email: "owner@skchicken.local" },
  });
  const run = async (command: unknown) =>
    executeTrading(owner.id, { requestId: randomUUID(), command });
  if (!(await db.product.findUnique({ where: { code: "BROILER-PCS" } })))
    await run({
      type: "saveProduct",
      code: "BROILER-PCS",
      name: "Whole broiler (pieces)",
      description: "Sold by actual piece count",
      category: "Chicken",
      unit: "PIECE",
      sellingRate: "120.00",
      purchaseRate: "80.00",
      active: true,
      reason: "Development sample master",
    });
  if (!(await db.product.findUnique({ where: { code: "DRESSED-KG" } })))
    await run({
      type: "saveProduct",
      code: "DRESSED-KG",
      name: "Dressed chicken (kg)",
      description: "Sold by actual measured kilograms",
      category: "Chicken",
      unit: "KG",
      sellingRate: "220.50",
      purchaseRate: "160.25",
      active: true,
      reason: "Development sample master",
    });
  if (!(await db.customer.findUnique({ where: { code: "DEV-HOTEL" } })))
    await run({
      type: "saveCustomer",
      code: "DEV-HOTEL",
      name: "Sample Market Hotel",
      contact: "Kitchen manager",
      mobile: "9876543210",
      whatsapp: "9876543210",
      billingAddress: "Sample Market Road",
      creditLimit: "0.00",
      paymentTermsDays: 0,
      active: true,
      addresses: [
        { label: "Kitchen", address: "Sample kitchen receiving door" },
        { label: "Store", address: "Sample store receiving door" },
      ],
    });
  const product = await db.product.findUniqueOrThrow({
    where: { code: "BROILER-PCS" },
  });
  if (!(await db.supplier.findUnique({ where: { code: "DEV-FARM" } })))
    await run({
      type: "saveSupplier",
      code: "DEV-FARM",
      name: "Sample Poultry Farm",
      contact: "Farm manager",
      mobile: "9876543211",
      address: "Sample Farm Road",
      paymentTermsDays: 0,
      active: true,
      products: [{ productId: product.id, purchaseRate: "80.00" }],
    });
  console.log(
    "Repeat-safe sample trading masters ready. No stock, orders, ledger balances or payments were posted.",
  );
} finally {
  await db.$disconnect();
}
