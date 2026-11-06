import { describe, it, expect, vi } from "vitest";
vi.mock("../../src/lib/db", () => ({
  db: { demoSnapshot: { findUnique: vi.fn() } },
}));
import { db } from "../../src/lib/db";
import { getDashboard, permittedMetrics } from "../../src/lib/dashboard";
describe("dashboard data minimisation", () => {
  it("never sends business-wide metrics to drivers", () =>
    expect(permittedMetrics("DRIVER")).toEqual([]));
  it("hides costs and custody from sales", () => {
    expect(permittedMetrics("SALES")).not.toContain("purchases");
    expect(permittedMetrics("SALES")).not.toContain("driverCash");
  });
  it("labels an empty database explicitly", async () => {
    vi.mocked(db.demoSnapshot.findUnique).mockResolvedValue(null);
    expect(await getDashboard("OWNER")).toEqual({
      demo: true,
      businessDate: null,
      metrics: {},
    });
  });
  it("does not return a snapshot wholesale", async () => {
    vi.mocked(db.demoSnapshot.findUnique).mockResolvedValue({
      id: "demo",
      businessDate: "2026-10-29",
      sales: "48650.00",
      driverCash: "8200.00",
      stockKg: "186.500",
      stockPieces: 72,
      pendingOrders: 14,
    } as never);
    const result = await getDashboard("SALES");
    expect(result.metrics.driverCash).toBeUndefined();
    expect(result.metrics.sales).toBe("48650.00");
    expect(result.demo).toBe(true);
  });
});
