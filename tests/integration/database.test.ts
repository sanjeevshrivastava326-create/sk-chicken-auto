import { afterAll, describe, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "../../src/lib/db";
afterAll(async () => db.$disconnect());
describe("PostgreSQL constraints and fixtures", () => {
  it("connects and has all four seeded roles", async () => {
    await db.$queryRaw`SELECT 1`;
    const users = await db.user.findMany({
      where: { email: { endsWith: "@skchicken.local" } },
    });
    expect(new Set(users.map((u) => u.role)).size).toBe(4);
  });
  it("stores fixture money and quantities at fixed precision", async () => {
    const demo = await db.demoSnapshot.findUniqueOrThrow({
      where: { id: "foundation-demo" },
    });
    expect(demo.sales.toFixed(2)).toBe("48650.00");
    expect(demo.stockKg.toFixed(3)).toBe("186.500");
  });
  it("rejects duplicate audit references and rolls back the transaction", async () => {
    const requestId = randomUUID();
    await expect(
      db.$transaction(async (tx) => {
        const data = {
          action: "TEST",
          entityType: "Test",
          entityId: "test",
          requestId,
        };
        await tx.auditLog.create({ data });
        await tx.auditLog.create({ data });
      }),
    ).rejects.toThrow();
    expect(await db.auditLog.count({ where: { requestId } })).toBe(0);
  });
  it("rejects audit updates and deletes at database level", async () => {
    const event = await db.auditLog.findFirstOrThrow();
    await expect(
      db.auditLog.update({
        where: { id: event.id },
        data: { action: "TAMPERED" },
      }),
    ).rejects.toThrow();
    await expect(
      db.auditLog.delete({ where: { id: event.id } }),
    ).rejects.toThrow();
  });
});
