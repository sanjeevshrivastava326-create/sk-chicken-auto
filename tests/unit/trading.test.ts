import { describe, it, expect } from "vitest";
import {
  checkedQuantity,
  lineValue,
  businessDate,
  dayRange,
} from "../../src/lib/trading/math";
import {
  envelopeSchema,
  quantity,
  money,
} from "../../src/lib/trading/validation";
import { mayRead, commandRoles } from "../../src/lib/trading/service";
describe("Trading numerical and permission boundaries", () => {
  it("requires whole pieces and permits measured thousandths of kg", () => {
    expect(() => checkedQuantity("PIECE", "1.001")).toThrow();
    expect(checkedQuantity("KG", "1.001").toFixed(3)).toBe("1.001");
    expect(() => checkedQuantity("KG", "0")).toThrow();
  });
  it.each(["-1", "1e2", "Infinity", "NaN", "1.0001"])(
    "rejects unsupported quantity %s",
    (input) => expect(quantity.safeParse(input).success).toBe(false),
  );
  it.each(["-0.01", "1.001", "1e2"])("rejects unsupported rate %s", (input) =>
    expect(money.safeParse(input).success).toBe(false),
  );
  it("rounds each provisional line half up using exact decimals", () => {
    expect(lineValue("1.125", "12.35").toFixed(2)).toBe("13.89");
    expect(lineValue("3", "0.10").toFixed(2)).toBe("0.30");
  });
  it("uses Kolkata business-day boundaries", () => {
    expect(businessDate(new Date("2026-10-29T18:30:00Z"))).toBe("2026-10-30");
    expect(dayRange("2026-10-30").gte.toISOString()).toBe(
      "2026-10-29T18:30:00.000Z",
    );
  });
  it("requires a valid retry key and rejects unknown fields", () => {
    expect(
      envelopeSchema.safeParse({
        requestId: "bad",
        command: { type: "confirmDispatch", id: "x", bypass: true },
      }).success,
    ).toBe(false);
  });
  it("fails closed for unknown roles and keeps accountant mutations disabled", () => {
    expect(mayRead("ADMIN", "customers")).toBe(false);
    for (const roles of Object.values(commandRoles))
      expect(roles).not.toContain("ACCOUNTANT");
  });
});
