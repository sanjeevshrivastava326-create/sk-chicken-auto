import { describe, expect, it } from "vitest";
import {
  cashInHand,
  paymentMode,
  receiptAmount,
  receiptDue,
  salaryBalance,
  shrinkage,
} from "../../src/lib/book/math";
import { upiLink } from "../../src/lib/book/upi";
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
  it("BK-U5 a receipt needs kg above 0 and valid money; signature and signer are optional (owner's choice)", () => {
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
    // The owner removed the signature step: no signature and no signer is fine.
    const { signature: _s, signedBy: _b, ...unsigned } = base;
    void _s;
    void _b;
    expect(bookCommand.safeParse(unsigned).success).toBe(true);
    expect(bookCommand.safeParse({ ...base, signedBy: " " }).success).toBe(
      true,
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

describe("settings and payroll rules", () => {
  it("BK-U10 salary left = salary + bonus − taken − cut − paid", () => {
    expect(
      salaryBalance({
        salary: "15000",
        bonus: "500",
        advances: "2000",
        deductions: "300",
        paid: "10000",
      }).toFixed(2),
    ).toBe("3200.00");
    expect(
      salaryBalance({
        salary: "12000",
        bonus: "0",
        advances: "13000",
        deductions: "0",
        paid: "0",
      }).toFixed(2),
    ).toBe("-1000.00");
  });
  it("BK-U11 UPI link carries payee, exact amount and INR", () => {
    const link = upiLink({
      upiId: "sk.chicken@axis",
      name: "SK Chicken",
      amount: 1234.5,
      note: "Al Noor due R00012",
    });
    const q = new URLSearchParams(link.replace("upi://pay?", ""));
    expect(link.startsWith("upi://pay?")).toBe(true);
    expect(q.get("pa")).toBe("sk.chicken@axis");
    expect(q.get("pn")).toBe("SK Chicken");
    expect(q.get("am")).toBe("1234.50");
    expect(q.get("cu")).toBe("INR");
    expect(link).not.toContain("+");
  });
  it("BK-U12 settings reject a bad UPI ID, account number or IFSC", () => {
    const base = {
      type: "saveSettings",
      businessName: "SK Chicken",
      showBank: true,
      showUpiQr: true,
      theme: "green",
    };
    expect(bookCommand.safeParse({ ...base, upiId: "skchicken" }).success).toBe(
      false,
    );
    expect(
      bookCommand.safeParse({ ...base, accountNumber: "12AB" }).success,
    ).toBe(false);
    expect(
      bookCommand.safeParse({ ...base, ifsc: "UTIB1234567" }).success,
    ).toBe(false);
    const ok = bookCommand.parse({
      ...base,
      upiId: "sk.chicken@axisbank",
      ifsc: "utib0001234",
      accountNumber: "923010024700000",
    });
    expect(ok.type === "saveSettings" && ok.ifsc).toBe("UTIB0001234");
    expect(bookCommand.safeParse({ ...base, theme: "pink" }).success).toBe(
      false,
    );
  });
});

describe("purchases and shrinkage", () => {
  it("BK-U13 shrinkage = (kg sold − kg bought) ÷ kg bought × 100", () => {
    expect(shrinkage("970", "1000")!.toFixed(2)).toBe("-3.00");
    expect(shrinkage("1000", "1000")!.toFixed(2)).toBe("0.00");
    expect(shrinkage("101.5", "100")!.toFixed(2)).toBe("1.50");
    expect(shrinkage("50", "0")).toBeNull(); // nothing bought
  });
  it("BK-U14 a fixed amount is cut for each absent day", () => {
    expect(
      salaryBalance({
        salary: "15000",
        absentDays: 3,
        absentCut: "500",
        bonus: "0",
        advances: "1000",
        deductions: "0",
        paid: "0",
      }).toFixed(2),
    ).toBe("12500.00");
  });
});

describe("share on WhatsApp", () => {
  it("BK-U15 receipt message carries the figures, the link and the shop's number", async () => {
    const { receiptMessage, waLink, waNumber } =
      await import("../../src/lib/book/share");
    const text = receiptMessage(
      {
        number: "R00096",
        date: "2026-11-23",
        shop: "Sanjeev",
        kg: "12.500",
        rate: "180.00",
        amount: "2250.00",
        cash: "1000.00",
        upi: "250.00",
        due: "1000.00",
        vehicle: "MH02AB1234",
      },
      "1500.00",
      "https://example.test/r/abc",
      { businessName: "SK Chicken", upiId: "sk@axis" },
    );
    expect(text).toContain("Delivery receipt R00096");
    expect(text).toContain("12.5 kg × ₹180.00 = *₹2,250.00*");
    expect(text).toContain("Cash ₹1,000.00 + UPI ₹250.00");
    expect(text).toContain("On credit: ₹1,000.00");
    expect(text).toContain("Total due now: ₹1,500.00");
    expect(text).toContain("https://example.test/r/abc");
    expect(text).toContain("UPI: sk@axis");
    expect(waNumber("98460 12301")).toBe("919846012301");
    expect(waNumber("+91 98460 12301")).toBe("919846012301");
    expect(waNumber("123")).toBe("");
    const link = waLink("9846012301", text);
    expect(link.startsWith("https://wa.me/919846012301?text=")).toBe(true);
    expect(decodeURIComponent(link.split("text=")[1])).toBe(text);
  });
  it("BK-U16 pay-later receipt and reminder read correctly", async () => {
    const { receiptMessage, reminderMessage, paymentMessage } =
      await import("../../src/lib/book/share");
    const later = receiptMessage(
      {
        number: "R00001",
        date: "2026-11-23",
        shop: "A",
        kg: "1",
        rate: "100",
        amount: "100.00",
        cash: "0",
        upi: "0",
        due: "100.00",
      },
      "100.00",
      null,
      { businessName: "SK Chicken" },
    );
    expect(later).toContain("Nothing (pay later)");
    expect(later).not.toContain("Signed receipt");
    expect(
      reminderMessage({ name: "Bismi" }, "2500", "https://x.test/s/t", {
        businessName: "SK Chicken",
      }),
    ).toContain("total due with SK Chicken is *₹2,500.00*");
    expect(
      paymentMessage(
        {
          number: "P00003",
          date: "2026-11-24",
          shop: "A",
          cash: "500",
          upi: "0",
        },
        "0",
        { businessName: "SK Chicken" },
      ),
    ).toContain("Received: *₹500.00* (Cash ₹500.00)");
  });
});

describe("downloads", () => {
  it("BK-U17 Excel file opens with ₹ intact and never runs formulas", async () => {
    const { toCsv, periodFrom } = await import("../../src/lib/book/exports");
    const csv = toCsv(
      {
        title: "Expenses",
        period: "2026-11",
        columns: ["For", "Amount"],
        rows: [
          ['=HYPERLINK("x")', 100],
          ["Rent, shop", -50],
          ['Ice "big"', 25.5],
        ],
        totals: ["Total", 75.5],
      },
      "SK Chicken",
    );
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain('"Rent, shop",-50');
    expect(csv).toContain('"Ice ""big""",25.5');
    expect(periodFrom({ month: "2026-02" }, "2026-11-28")).toEqual({
      from: "2026-02-01",
      to: "2026-02-28",
    });
    expect(periodFrom({ month: "2026-11" }, "2026-11-28").to).toBe(
      "2026-11-28",
    );
    expect(periodFrom({}, "2026-11-28")).toEqual({
      from: "2026-11-01",
      to: "2026-11-28",
    });
  });
});
