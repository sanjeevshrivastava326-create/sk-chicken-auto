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

/**
 * Salary still to pay for a month: salary − (absent days × fixed cut per day)
 * + bonus, less advances taken,
 * deductions (theft, damage) and what was already paid. Negative means the
 * person has taken more than the month's salary.
 */
export function salaryBalance(x: {
  salary: Num;
  absentDays?: number;
  absentCut?: Num;
  bonus: Num;
  advances: Num;
  deductions: Num;
  paid: Num;
}) {
  return D(x.salary)
    .minus(D(x.absentCut ?? 0).times(x.absentDays ?? 0))
    .plus(x.bonus)
    .minus(x.advances)
    .minus(x.deductions)
    .minus(x.paid);
}

/**
 * Shrinkage as the owner calculates it:
 * (kg sold − kg bought) ÷ kg bought × 100. Negative means weight was lost
 * (birds dying, drying, cutting loss). Null when nothing was bought.
 */
export function shrinkage(soldKg: Num, boughtKg: Num) {
  const bought = D(boughtKg);
  if (bought.lte(0)) return null;
  return D(soldKg)
    .minus(bought)
    .dividedBy(bought)
    .times(100)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}
