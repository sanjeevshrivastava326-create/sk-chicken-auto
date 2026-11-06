import { it, expect } from "vitest";
import {
  invoiceAmounts,
  cumulativeAllocation,
} from "../../src/lib/finance/math";
import { financialEnvelope } from "../../src/lib/finance/validation";
import { csvCell } from "../../src/lib/finance/csv";
const rates = { cgst: "2.5", sgst: "2.5", igst: "0", cess: "0" };
it("FIN-U01 tax is calculated only from supplied rules and discounted net", () => {
  const x = invoiceAmounts("500", "38", "1000", rates);
  expect(x.net.toFixed(2)).toBe("18000.00");
  expect(x.total.toFixed(2)).toBe("18900.00");
});
it("FIN-U02 decimal rounding is half-up per component", () => {
  const x = invoiceAmounts("0.125", "10", "0", {
    ...rates,
    cgst: "2",
    sgst: "2",
  });
  expect(x.cgst.toFixed(2)).toBe("0.03");
  expect(x.total.toFixed(2)).toBe("1.31");
});
it("FIN-U03 invalid discounts cannot create a negative receivable", () =>
  expect(() => invoiceAmounts("1", "1", "2", rates)).toThrow("exceeds"));
it("FIN-U04 cumulative cost gives final allocation the paise residual", () => {
  expect(
    cumulativeAllocation("0.02", "0.003", "0", "0.001", "0").toFixed(2),
  ).toBe("0.01");
  expect(
    cumulativeAllocation("0.02", "0.003", "0.001", "0.001", "0.01").toFixed(2),
  ).toBe("0.00");
  expect(
    cumulativeAllocation("0.02", "0.003", "0.002", "0.001", "0.01").toFixed(2),
  ).toBe("0.01");
});
it("FIN-U05 financial requests reject client-supplied posting status", () => {
  expect(
    financialEnvelope.safeParse({
      requestId: "00000000-0000-4000-8000-000000000001",
      command: { type: "postInvoice", id: "test", status: "POSTED" },
    }).success,
  ).toBe(false);
});
it("FIN-U06 CSV prevents formulas and preserves numeric negative balances", () => {
  expect(csvCell('=HYPERLINK("http://invalid")')).toContain("'=HYPERLINK");
  expect(csvCell("-4.50")).toBe('"-4.50"');
  expect(csvCell('a,"b"')).toBe('"a,""b"""');
});
