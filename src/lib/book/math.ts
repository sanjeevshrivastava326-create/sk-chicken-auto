import { Prisma } from "@/generated/prisma/client";

// Money rules for the delivery book, kept pure so they are easy to test.
export type Num = string | number | Prisma.Decimal;
const D = (v: Num) => new Prisma.Decimal(v);

/** kg × rate, rounded half-up to paise. */
export function receiptAmount(kg: string, rate: string) {
  return D(kg).times(rate).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

/** What the shop still owes on this receipt after cash and UPI. */
export function receiptDue(amount: Prisma.Decimal, cash: string, upi: string) {
  return amount.minus(cash).minus(upi);
}

export type PaymentMode = "CASH" | "UPI" | "SPLIT" | "LATER";
export function paymentMode(
  amount: Num,
  cash: Num,
  upi: Num,
): PaymentMode | "PART" {
  const c = D(cash),
    u = D(upi),
    a = D(amount);
  if (c.isZero() && u.isZero()) return "LATER";
  if (!c.plus(u).equals(a)) return "PART";
  if (u.isZero()) return "CASH";
  if (c.isZero()) return "UPI";
  return "SPLIT";
}

export const PAYMENT_LABEL: Record<PaymentMode | "PART", string> = {
  CASH: "Cash",
  UPI: "UPI",
  SPLIT: "Cash + UPI",
  LATER: "Pay later",
  PART: "Part paid",
};

/**
 * Cash a driver is holding: advances from the owner plus cash collected
 * (on receipts and later due payments), less cash expenses and handovers
 * the owner has confirmed.
 */
export function cashInHand(x: {
  advances: Num;
  collected: Num;
  expenses: Num;
  handedOver: Num;
}) {
  return D(x.advances).plus(x.collected).minus(x.expenses).minus(x.handedOver);
}
