import { describe, expect, it } from "vitest";
import {
  cashInHand,
  paymentMode,
  receiptAmount,
  receiptDue,
} from "../../src/lib/book/math";
import { bookCommand } from "../../src/lib/book/validation";

const sig = "data:image/png;base64," + "A".repeat(300);

describe("delivery book money rules", () => {
  it("BK-U1 total is kg × rate rounded half-up to paise", () => {
    expect(receiptAmount("12.5", "185").toFixed(2)).toBe("2312.50");
    expect(receiptAmount("1.333", "10.01").toFixed(2)).toBe("13.34");
    expect(receiptAmount("0.005", "1").toFixed(2)).toBe("0.01");
  });
  it("BK-U2 due is what cash and UPI leave unpaid", () => {
    const a = receiptAmount("10", "200");
    expect(receiptDue(a, "500", "1000").toFixed(2)).toBe("500.00");
    expect(receiptDue(a, "2000", "0").toFixed(2)).toBe("0.00");
  });
  it("BK-U3 payment mode is named from the amounts", () => {
    expect(paymentMode("100", "100", "0")).toBe("CASH");
    expect(paymentMode("100", "0", "100")).toBe("UPI");
    expect(paymentMode("100", "40", "60")).toBe("SPLIT");
    expect(paymentMode("100", "0", "0")).toBe("LATER");
    expect(paymentMode("100", "40", "0")).toBe("PART");
  });
  it("BK-U4 cash in hand = advances + collected − expenses − handed over", () => {
    expect(
      cashInHand({
        advances: "1000",
        collected: "2812.5",
        expenses: "300",
        handedOver: "2000",
      }).toFixed(2),
    ).toBe("1512.50");
  });
  it("BK-U5 a receipt needs a signature, a signer, kg above 0 and valid money", () => {
    const base = {
      type: "createReceipt",
      requestId: crypto.randomUUID(),
      customerId: "c1",
      kg: "12.5",
      rate: "185",
      cash: "0",
      upi: "0",
      signature: sig,
      signedBy: "Owner",
    };
    expect(bookCommand.safeParse(base).success).toBe(true);
    expect(bookCommand.safeParse({ ...base, signature: "" }).success).toBe(
      false,
    );
    expect(bookCommand.safeParse({ ...base, signedBy: " " }).success).toBe(
      false,
    );
    expect(bookCommand.safeParse({ ...base, kg: "0" }).success).toBe(false);
    expect(bookCommand.safeParse({ ...base, kg: "1.2345" }).success).toBe(
      false,
    );
    expect(bookCommand.safeParse({ ...base, cash: "-5" }).success).toBe(false);
    expect(bookCommand.safeParse({ ...base, extra: 1 }).success).toBe(false);
  });
  it("BK-U6 expense photo is optional but must be an image", () => {
    const base = {
      type: "addExpense",
      requestId: crypto.randomUUID(),
      category: "PETROL",
      amount: "300",
    };
    expect(bookCommand.safeParse(base).success).toBe(true);
    expect(
      bookCommand.safeParse({ ...base, photo: "data:image/jpeg;base64,AAAA" })
        .success,
    ).toBe(true);
    expect(
      bookCommand.safeParse({ ...base, photo: "data:text/html;base64,AAAA" })
        .success,
    ).toBe(false);
    expect(bookCommand.safeParse({ ...base, category: "PARTY" }).success).toBe(
      false,
    );
  });
});
