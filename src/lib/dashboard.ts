import { db } from "./db";
import type { Role } from "./permissions";
export function permittedMetrics(role: Role) {
  switch (role) {
    case "OWNER":
      return [
        "sales",
        "purchases",
        "cashCollections",
        "digitalCollections",
        "outstanding",
        "driverCash",
        "expenses",
        "pendingOrders",
        "pendingDeliveries",
        "stockKg",
        "stockPieces",
        "unreconciled",
      ] as const;
    case "SALES":
      return ["sales", "pendingOrders", "stockKg", "stockPieces"] as const;
    case "DRIVER":
      return [];
    case "ACCOUNTANT":
      return [
        "cashCollections",
        "digitalCollections",
        "outstanding",
        "driverCash",
        "expenses",
        "unreconciled",
      ] as const;
  }
}
export async function getDashboard(role: Role) {
  const snapshot = await db.demoSnapshot.findUnique({
    where: { id: "foundation-demo" },
  });
  const metrics: Record<string, string> = {};
  if (snapshot)
    for (const key of permittedMetrics(role))
      metrics[key] = String(snapshot[key]);
  return { demo: true, businessDate: snapshot?.businessDate ?? null, metrics };
}
