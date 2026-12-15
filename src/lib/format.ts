// Display formatting shared by server and client components (Indian conventions).
const inrFormat = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const compactFormat = new Intl.NumberFormat("en-IN", {
  notation: "compact",
  maximumFractionDigits: 1,
});
const dateTimeFormat = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const dateFormat = new Intl.DateTimeFormat("en-IN", {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
  year: "numeric",
});

export const inr = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? "₹" + inrFormat.format(n) : "—";
};
export const inrCompact = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? "₹" + compactFormat.format(n) : "—";
};
export const quantity = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n)
    ? new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 }).format(n)
    : String(v ?? "—");
};
const ISO_TIME =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export const isTimestamp = (v: unknown) =>
  typeof v === "string" && ISO_TIME.test(v);
// Timestamps are shown in India time; plain business dates are left as recorded.
export function when(v: unknown) {
  if (isTimestamp(v)) return dateTimeFormat.format(new Date(v as string));
  if (typeof v === "string" && ISO_DATE.test(v))
    return dateFormat.format(new Date(v + "T00:00:00Z"));
  return String(v ?? "—");
}
export function greeting(now = new Date()) {
  const h = Number(
    new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      hour: "numeric",
      hourCycle: "h23",
    }).format(now),
  );
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}
/** "1 receipt", "3 receipts". */
export const count = (n: number, one: string, many = one + "s") =>
  `${n} ${n === 1 ? one : many}`;

/** "Due ₹500", "Advance ₹10" (paid extra, comes off the next bill) or "No due". */
export const dueLabel = (v: unknown) => {
  const n = Number(v) || 0;
  return n > 0.004 ? `Due ${inr(n)}` : n < -0.004 ? `Advance ${inr(-n)}` : "No due";
};
