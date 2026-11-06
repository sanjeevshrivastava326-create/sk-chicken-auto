import { Prisma } from "@/generated/prisma/client";
import { check } from "./validation";
Prisma.Decimal.set({ precision: 40, rounding: Prisma.Decimal.ROUND_HALF_UP });
export const D = (value: string | number | Prisma.Decimal) =>
  new Prisma.Decimal(value);
export const sum = (values: (string | number | Prisma.Decimal)[]) =>
  values.reduce<Prisma.Decimal>((s, v) => s.plus(v), D(0));
export function checkedQuantity(unit: string, value: string, positive = true) {
  const n = D(value);
  check(
    positive ? n.gt(0) : n.gte(0),
    "Quantity must be " + (positive ? "positive" : "non-negative"),
    422,
  );
  check(unit !== "PIECE" || n.isInteger(), "Pieces must be whole numbers", 422);
  return n;
}
export function lineValue(
  qty: string | number | Prisma.Decimal,
  rate: string | number | Prisma.Decimal,
) {
  return D(qty).times(rate).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}
export function businessDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
export function dayRange(day: string) {
  const start = new Date(day + "T00:00:00+05:30");
  return { gte: start, lt: new Date(start.getTime() + 86400000) };
}
