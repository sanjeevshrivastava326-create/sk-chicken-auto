import { it, expect } from "vitest";
import { countedCash } from "../../src/lib/payments/math";
import { paymentCommand } from "../../src/lib/payments/validation";
it("CASH-UNIT-01 exact 500x10 + 200x25 denomination total", () =>
  expect(
    countedCash([
      { value: "500", count: 10 },
      { value: "200", count: 25 },
    ]),
  ).toBe("10000.00"));
it("CASH-UNIT-02 fractional, negative, duplicate and unsafe note counts reject", () => {
  for (const count of [-1, 0.5, Infinity, 10000000])
    expect(() => countedCash([{ value: "500", count }])).toThrow();
  expect(() =>
    countedCash([
      { value: "500", count: 1 },
      { value: "500.00", count: 1 },
    ]),
  ).toThrow();
});
it("CASH-UNIT-03 optional fractional denomination arithmetic preserves paise", () =>
  expect(
    countedCash([
      { value: "0.50", count: 3 },
      { value: "10", count: 1 },
    ]),
  ).toBe("11.50"));
it("CASH-UNIT-04 role/state injection and malformed dates rejected by strict command", () =>
  expect(
    paymentCommand.safeParse({
      type: "recordPayment",
      customerId: "x",
      reference: "abc",
      date: "bad",
      evidence: "evidence",
      status: "VERIFIED",
      legs: [],
    }).success,
  ).toBe(false));
