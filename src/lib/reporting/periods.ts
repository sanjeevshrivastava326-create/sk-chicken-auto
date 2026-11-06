import { businessDate } from "../trading/math";
import { date, check } from "../trading/validation";
export function shift(day: string, days: number) {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function reportPeriod(
  preset: string = "today",
  from?: string,
  to?: string,
  now = new Date(),
) {
  const today = businessDate(now);
  let a = from ?? today,
    b = to ?? today;
  if (preset === "today") a = b = today;
  else if (preset === "week") {
    b = today;
    const weekday = new Date(today + "T00:00:00Z").getUTCDay();
    a = shift(today, -((weekday + 6) % 7));
  } else if (preset === "month") {
    b = today;
    a = today.slice(0, 8) + "01";
  } else check(preset === "custom", "Unknown period", 422);
  date.parse(a);
  date.parse(b);
  check(a <= b && b <= today, "Invalid reporting dates", 422);
  const days = Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1;
  check(days <= 366, "Select at most366 days", 422);
  let previousFrom = shift(a, -days),
    previousTo = shift(a, -1);
  if (preset === "week") {
    previousFrom = shift(a, -7);
    previousTo = shift(b, -7);
  }
  if (preset === "month") {
    previousFrom = shift(a, -1).slice(0, 8) + "01";
    previousTo = shift(previousFrom, days - 1);
    if (previousTo >= a) previousTo = shift(a, -1);
  }
  return {
    from: a,
    to: b,
    previousFrom,
    previousTo,
    days,
    previousDays:
      Math.round(
        (Date.parse(previousTo) - Date.parse(previousFrom)) / 86400000,
      ) + 1,
    incompletePeriod: b === today,
    timezone: "Asia/Kolkata",
  };
}
