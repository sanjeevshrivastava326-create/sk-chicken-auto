// Ready-made WhatsApp messages the owner sends himself from his own WhatsApp
// Business app ("Share on WhatsApp"): the app opens the shop's chat with the
// text filled in, and he taps Send. Pure functions, no database.

const money = (v: string | number) =>
  "₹" +
  new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(v) || 0);
const day = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(iso.slice(0, 10) + "T00:00:00Z"));
const kgText = (kg: string) => String(Number(kg));

/** Digits WhatsApp needs: 10-digit Indian mobiles get 91 in front. */
export function waNumber(phone: string | null | undefined) {
  const d = (phone ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (d.length === 10) return "91" + d;
  return /^\d{11,15}$/.test(d) ? d : "";
}
/** wa.me link that opens this number's chat with the text ready to send. */
export function waLink(phone: string, text: string) {
  const n = waNumber(phone);
  return "https://wa.me/" + (n ? n : "") + "?text=" + encodeURIComponent(text);
}

type Business = { businessName: string; phone?: string; upiId?: string };
const footer = (b: Business) =>
  [
    b.upiId ? `UPI: ${b.upiId}` : "",
    `— ${b.businessName}${b.phone ? ", " + b.phone : ""}`,
  ]
    .filter(Boolean)
    .join("\n");

export function receiptMessage(
  r: {
    number: string;
    date: string;
    shop: string;
    kg: string;
    rate: string;
    amount: string;
    cash: string;
    upi: string;
    due: string;
    vehicle?: string;
  },
  shopDueNow: string,
  link: string | null,
  b: Business,
) {
  const paid = [
    Number(r.cash) > 0 ? `Cash ${money(r.cash)}` : "",
    Number(r.upi) > 0 ? `UPI ${money(r.upi)}` : "",
  ].filter(Boolean);
  return [
    `*${b.businessName} – Delivery receipt ${r.number}*`,
    `Shop: ${r.shop}`,
    `Date: ${day(r.date)}${r.vehicle ? ` · Vehicle ${r.vehicle}` : ""}`,
    `Chicken: ${kgText(r.kg)} kg × ${money(r.rate)} = *${money(r.amount)}*`,
    `Paid: ${paid.length ? paid.join(" + ") : "Nothing (pay later)"}`,
    Number(r.due) > 0 ? `On credit: ${money(r.due)}` : "",
    Number(shopDueNow) < 0
      ? `*Advance with us: ${money(-Number(shopDueNow))}*`
      : `*Total due now: ${money(shopDueNow)}*`,
    link ? `\nSigned receipt (tap to confirm): ${link}` : "",
    "\n" + footer(b),
  ]
    .filter((l) => l !== "")
    .join("\n");
}

export function paymentMessage(
  p: {
    number: string;
    date: string;
    shop: string;
    cash: string;
    upi: string;
  },
  shopDueNow: string,
  b: Business,
) {
  const parts = [
    Number(p.cash) > 0 ? `Cash ${money(p.cash)}` : "",
    Number(p.upi) > 0 ? `UPI ${money(p.upi)}` : "",
  ].filter(Boolean);
  return [
    `*${b.businessName} – Payment received ${p.number}*`,
    `Party: ${p.shop}`,
    `Date: ${day(p.date)}`,
    `Received: *${money(Number(p.cash) + Number(p.upi))}* (${parts.join(" + ")})`,
    Number(shopDueNow) < 0
      ? `Advance with us: ${money(-Number(shopDueNow))} (comes off your next bill)`
      : `Due remaining: ${money(shopDueNow)}`,
    "Thank you!",
    "",
    footer(b),
  ].join("\n");
}

export function reminderMessage(
  shop: { name: string },
  due: string,
  statementLink: string | null,
  b: Business,
) {
  return [
    `Namaste ${shop.name},`,
    `Your total due with ${b.businessName} is *${money(due)}*.`,
    "Please pay at the earliest.",
    statementLink ? `\nFull statement: ${statementLink}` : "",
    "\n" + footer(b),
  ]
    .filter((l) => l !== "")
    .join("\n");
}
