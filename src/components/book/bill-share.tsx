"use client";
import { useState } from "react";
import { Download, FileText, Image as ImageIcon, MessageCircle } from "lucide-react";
import { jpegToPdf } from "@/lib/book/pdf-image";

export type Bill = {
  number: string;
  /** Shown in the dark pill: "Delivery bill", "Bill". */
  title?: string;
  business: string;
  /** Line under the name, e.g. "Wholesale and retail chicken supplier". */
  tagline?: string;
  /** Payment terms, one per line (every bill). */
  terms?: string;
  /** Delivery (challan) terms, one per line (delivery receipts only). */
  deliveryTerms?: string;
  address: string;
  phone: string;
  billDate: string;
  party: string;
  /** Weekly or trader bill: the dates it covers. */
  period?: { from: string; to: string };
  /** Trader bills: add a SHOP column (also when there are no rows). */
  shopColumn?: boolean;
  /** Heading of that column (default "SHOP"), e.g. "DELIVERED AT". */
  shopHead?: string;
  /** Trader receipts: the lines' total, shown before the old balance. */
  subtotal?: string;
  lines: {
    /** Trader bills: which of his shops got this delivery. */
    shop?: string;
    date: string;
    birds: number | null;
    kg: string;
    rate: string;
    amount: string;
  }[];
  previous: string;
  payments: { date: string; label: string; amount: string }[];
  total: string;
  upiId: string;
  /** Shop's WhatsApp number (digits) for the computer fallback. */
  phoneTo: string;
};

const d = (iso: string) =>
  `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** "Monday" for a YYYY-MM-DD business date. */
const weekday = (iso: string) => DAYS[new Date(iso.slice(0, 10) + "T00:00:00Z").getUTCDay()];
const money = (v: string | number) =>
  new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(v) || 0);

const C = {
  red: "#b4482f",
  redDeep: "#9c3a24",
  ochre: "#8a5a1f",
  ink: "#303024",
  cream: "#fcfcf0",
  zebra: "#faf6ec",
  rule: "#ddd6c5",
  grey: "#6b675c",
};
const LOGO = "/brand/sk-chicken-logo.jpg";
let logoP: Promise<HTMLImageElement | null> | null = null;
const loadLogo = () =>
  (logoP ??= new Promise((resolve) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => resolve(null);
    i.src = LOGO;
  }));

/**
 * Draws the bill in the owner's paper format (date, birds, kg, rate, amount;
 * old balance, payments, total), dressed in the SK Chicken brand: logo,
 * tagline, address band, phone numbers, a faint logo watermark and terms.
 */
async function drawBill(b: Bill): Promise<HTMLCanvasElement> {
  const logo = await loadLogo();
  const withShop = !!b.shopColumn || b.lines.some((l) => l.shop);
  const W = withShop ? 1240 : 1000;
  const pad = 30;
  const inner = W - 2 * pad;
  const rowH = 50;
  const bodyRows = Math.max(b.lines.length, 4);
  const payRows = Math.max(b.payments.length, 1);
  const c = document.createElement("canvas");
  const g = c.getContext("2d")!;
  const font = (px: number, weight = 400) =>
    (g.font = `${weight} ${px}px Arial, Helvetica, sans-serif`);
  // Terms: payment terms, then delivery terms, each numbered and wrapped
  // to the page width (measured before the canvas is sized).
  const lines = (s?: string) =>
    (s ?? "")
      .split(/\r?\n/)
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 8);
  const wrap = (s: string, w: number) => {
    const out: string[] = [];
    for (const word of s.split(/\s+/)) {
      const last = out[out.length - 1];
      if (last && g.measureText(last + " " + word).width <= w)
        out[out.length - 1] = last + " " + word;
      else out.push(word);
    }
    return out;
  };
  font(16);
  const termBlocks = [
    ["PAYMENT TERMS", lines(b.terms)],
    ["DELIVERY TERMS", lines(b.deliveryTerms)],
  ]
    .filter(([, l]) => l.length)
    .map(([title, l]) => ({
      title: title as string,
      items: (l as string[]).map((t, i) => wrap(`${i + 1}. ${t}`, W - 2 * pad - 60)),
    }));
  const termsH = termBlocks.length
    ? 16 +
      termBlocks.reduce(
        (h, blk) => h + 34 + blk.items.reduce((n, it) => n + it.length * 22, 0) + 6,
        0,
      )
    : 0;
  // The business name in the owner's chosen face (Ultra), once it has loaded.
  const brandFamily = getComputedStyle(document.documentElement)
    .getPropertyValue("--font-brand")
    .trim();
  if (brandFamily)
    await document.fonts.load(`400 60px ${brandFamily}`).catch(() => null);
  const brandFont = (px: number) =>
    (g.font = brandFamily
      ? `400 ${px}px ${brandFamily}, Georgia, serif`
      : `900 ${px}px Arial, Helvetica, sans-serif`);
  // Wrap the address into lines that fit the band.
  font(21, 700);
  const words = (b.address || "").toUpperCase().split(/\s+/).filter(Boolean);
  const addr: string[] = [];
  for (const w of words) {
    const last = addr[addr.length - 1];
    if (last && g.measureText(last + " " + w).width < inner - 60)
      addr[addr.length - 1] = last + " " + w;
    else addr.push(w);
  }
  const headH = 210;
  const bandH = addr.length ? 22 + addr.length * 28 : 0;
  const infoH = 130;
  const tableH =
    rowH * (1 + bodyRows) + rowH * (1 + payRows + (b.subtotal ? 1 : 0)) + 70;
  const upiH = b.upiId ? 56 : 16;
  const H = pad + headH + bandH + infoH + tableH + upiH + termsH + 80 + pad;
  const scale = 2;
  c.width = W * scale;
  c.height = H * scale;
  g.scale(scale, scale);
  g.textBaseline = "alphabetic";
  const text = (
    s: string,
    x: number,
    y: number,
    align: CanvasTextAlign = "left",
    color = C.ink,
  ) => {
    g.fillStyle = color;
    g.textAlign = align;
    g.fillText(s, x, y);
  };
  const rule = (x1: number, y1: number, x2: number, y2: number, color = C.rule, w = 1.5) => {
    g.strokeStyle = color;
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    g.stroke();
  };
  const round = (x: number, y: number, w: number, h: number, r: number) => {
    g.beginPath();
    g.roundRect(x, y, w, h, r);
  };
  const fit = (s: string, w: number) => {
    let t = s;
    while (t.length > 1 && g.measureText(t).width > w) t = t.slice(0, -1);
    return t === s ? s : t.slice(0, -1) + "…";
  };

  // Paper
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, W, H);
  round(pad, pad, inner, H - 2 * pad, 22);
  g.save();
  g.clip();
  // Header on the logo's cream, logo on the left, name block centred.
  g.fillStyle = C.cream;
  g.fillRect(pad, pad, inner, headH);
  let y = pad;
  const logoH = 176;
  const logoW = logo ? (logo.width / logo.height) * logoH : 0;
  if (logo) {
    // multiply drops the photo's own off-white background into the header
    g.save();
    g.globalCompositeOperation = "multiply";
    g.drawImage(logo, pad + 18, y + (headH - logoH) / 2, logoW, logoH);
    g.restore();
  }
  const mid = (pad + 18 + logoW + W - pad) / 2;
  brandFont(56);
  text(fit(b.business.toUpperCase(), W - pad - logoW - 80), mid, y + 92, "center");
  if (b.tagline) {
    font(20, 700);
    text(b.tagline.toUpperCase(), mid, y + 128, "center", C.red);
  }
  if (b.phone) {
    font(21, 700);
    const ph = "☎  " + b.phone;
    text(ph, mid, y + 170, "center", C.ink);
  }
  y += headH;
  // Address band in brand red
  if (addr.length) {
    g.fillStyle = C.red;
    g.fillRect(pad, y, inner, bandH);
    font(21, 700);
    addr.forEach((l, i) => text(l, W / 2, y + 36 + i * 28, "center", "#ffffff"));
    y += bandH;
  }
  // Party, bill title, number and dates
  font(15, 700);
  text("PARTY NAME", pad + 24, y + 40, "left", C.grey);
  font(34, 900);
  text(fit(b.party.toUpperCase(), inner * 0.55), pad + 24, y + 82, "left");
  const title = (b.title ?? "Bill").toUpperCase();
  font(16, 900);
  const tw = g.measureText(title).width + 36;
  round(W - pad - 24 - tw, y + 22, tw, 34, 17);
  g.fillStyle = C.ink;
  g.fill();
  text(title, W - pad - 24 - tw / 2, y + 45, "center", C.cream);
  font(19, 400);
  if (b.period) {
    text(`${d(b.period.from)}  to  ${d(b.period.to)}`, W - pad - 24, y + 88, "right");
    text(`Bill date ${d(b.billDate)}`, W - pad - 24, y + 114, "right", C.grey);
  } else {
    text(`No. ${b.number}`, W - pad - 24, y + 88, "right");
    text(`Date ${d(b.billDate)}`, W - pad - 24, y + 114, "right", C.grey);
  }
  y += infoH;

  // Table
  const cols = withShop
    ? [pad, 230, 530, 640, 800, 960, W - pad]
    : [pad, 250, 420, 590, 750, W - pad];
  const heads = withShop
    ? ["DATE", b.shopHead ?? "SHOP", "BIRDS", "KGS.", "RATE", "AMOUNT"]
    : ["DATE", "NO. OF BIRDS", "KGS.", "RATE", "AMOUNT"];
  const n = cols.length - 1;
  const tableTop = y;
  g.fillStyle = C.ink;
  g.fillRect(pad, y, inner, rowH);
  font(17, 700);
  heads.forEach((h, i) =>
    text(h, i === 0 || (withShop && i === 1) ? cols[i] + 18 : cols[i + 1] - 14, y + 32, i === 0 || (withShop && i === 1) ? "left" : "right", C.cream),
  );
  y += rowH;
  const bodyTop = y;
  for (let i = 0; i < bodyRows; i++)
    if (i % 2) {
      g.fillStyle = C.zebra;
      g.fillRect(pad, bodyTop + i * rowH, inner, rowH);
    }
  // Watermark: the logo, very faint, behind the figures.
  if (logo) {
    // Kept inside the delivery rows so the balance figures stay clear.
    const room = bodyRows * rowH - 16;
    const wmW = Math.min(inner * 0.62, 620, (logo.width / logo.height) * room);
    const wmH = (logo.height / logo.width) * wmW;
    g.save();
    g.globalAlpha = 0.1;
    g.globalCompositeOperation = "multiply";
    g.drawImage(logo, (W - wmW) / 2, bodyTop + (bodyRows * rowH - wmH) / 2, wmW, wmH);
    g.restore();
  }
  font(22);
  for (let i = 0; i < bodyRows; i++) {
    const l = b.lines[i];
    const ty = y + 33;
    if (l) {
      const cells = [
        // Statements show the weekday; the year is already in the header
        // when the narrow trader layout needs the room.
        b.period
          ? `${weekday(l.date).slice(0, 3)} ${withShop ? d(l.date).slice(0, 5) : d(l.date)}`
          : d(l.date),
        ...(withShop ? [l.shop ?? ""] : []),
        l.birds ? String(l.birds) : "",
        Number(l.kg).toFixed(2),
        money(l.rate),
        money(l.amount),
      ];
      cells.forEach((v, k) => {
        if (k === 0) text(fit(v, cols[1] - cols[0] - 24), cols[0] + 18, ty);
        else if (withShop && k === 1)
          text(fit(v.toUpperCase(), cols[2] - cols[1] - 28), cols[1] + 14, ty);
        else {
          font(22, k === cells.length - 1 ? 700 : 400);
          text(v, cols[k + 1] - 14, ty, "right");
          font(22);
        }
      });
    }
    y += rowH;
  }
  if (!b.lines.length) {
    font(22, 700);
    text(
      b.period ? "No chicken taken in these dates" : "No deliveries",
      W / 2,
      bodyTop + (bodyRows * rowH) / 2 + 8,
      "center",
      C.grey,
    );
  } else cols.slice(1, -1).forEach((x) => rule(x, bodyTop, x, y));
  rule(pad, y, W - pad, y, C.ink, 2);
  // Old balance and payments
  const footRow = (label: string, date: string, amount: string) => {
    font(17, 700);
    text(label, cols[n - 1] - 18, y + 32, "right", C.ink);
    font(20);
    if (date) text(d(date), cols[0] + 18, y + 32, "left", C.grey);
    text(amount, cols[n] - 14, y + 32, "right");
    rule(cols[n - 1], y, cols[n - 1], y + rowH);
    y += rowH;
    rule(pad, y, W - pad, y);
  };
  if (b.subtotal) footRow("TOTAL (ALL SHOPS)", "", money(b.subtotal));
  footRow("PREVIOUS BALANCE", "", money(b.previous));
  for (const p of b.payments)
    footRow(`PAYMENT RECEIVED (${p.label.toUpperCase()})  −`, p.date, money(p.amount));
  if (!b.payments.length) footRow("PAYMENT RECEIVED  −", "", "—");
  // Total in brand red
  g.fillStyle = C.red;
  g.fillRect(pad, y, inner, 70);
  font(26, 900);
  const advance = Number(b.total) < 0;
  text(advance ? "ADVANCE (PAID EXTRA)" : "TOTAL BALANCE", pad + 24, y + 45, "left", "#ffffff");
  font(32, 900);
  text("₹ " + money(Math.abs(Number(b.total))), W - pad - 18, y + 47, "right", "#ffffff");
  y += 70;
  rule(pad, tableTop, W - pad, tableTop, C.ink, 2);
  // UPI
  if (b.upiId) {
    font(20, 700);
    text("Pay by UPI:  " + b.upiId, W / 2, y + 38, "center", C.ochre);
  }
  y += upiH;
  // Terms
  if (termBlocks.length) {
    rule(pad + 24, y, W - pad - 24, y);
    let ty = y + 16;
    for (const blk of termBlocks) {
      font(15, 700);
      text(blk.title, pad + 24, ty + 22, "left", C.ink);
      ty += 34;
      font(16);
      for (const item of blk.items)
        item.forEach((ln, k) => {
          text(ln, pad + 24 + (k ? 20 : 0), ty + 14, "left", C.grey);
          ty += 22;
        });
      ty += 6;
    }
    y += termsH;
  }
  // Sign-off (no signature line, as the owner asked)
  font(17);
  text("Thank you for your business", pad + 24, H - pad - 30, "left", C.grey);
  brandFont(20);
  text("For " + b.business.toUpperCase(), W - pad - 24, H - pad - 30, "right", C.red);
  g.restore();
  // Border on top
  round(pad, pad, inner, H - 2 * pad, 22);
  g.strokeStyle = C.ink;
  g.lineWidth = 2.5;
  g.stroke();
  return c;
}

/** The bill as a WhatsApp message, for sending straight into the party's chat. */
export function billText(b: Bill) {
  const r = (v: string | number) => "₹" + money(v);
  const head = b.period
    ? `*${b.business} – ${b.title ?? "Statement"} ${d(b.period.from)} to ${d(b.period.to)}*`
    : `*${b.business} – ${b.title ?? "Bill"} ${b.number}*`;
  const r2 = (v: string | number) => "₹" + money(v).replace(/\.00$/, "");
  // Statements: one block per delivery, as the owner writes them by hand:
  // "Date: 14/12/2026 Monday / Qty: 40 birds / Weight: 100 kg / Rate: ₹97".
  const lines = b.period
    ? b.lines.map((l) =>
        [
          `*Date: ${d(l.date).replace(/-/g, "/")} ${weekday(l.date)}*`,
          l.shop ? `${b.shopHead === "DELIVERED AT" ? "Delivered at" : "Shop"}: ${l.shop}` : "",
          l.birds ? `Qty: ${l.birds} birds` : "",
          `Weight: ${Number(l.kg)} kg`,
          `Rate: ${r2(l.rate)}`,
          `Amount: ${r(l.amount)}`,
          "",
        ]
          .filter((x, k, all) => x !== "" || k === all.length - 1)
          .join("\n"),
      )
    : b.lines.map((l) =>
        [
          d(l.date),
          l.shop ? l.shop : "",
          l.birds ? `${l.birds} birds` : "",
          `${Number(l.kg)} kg × ${r(l.rate)} = *${r(l.amount)}*`,
        ]
          .filter(Boolean)
          .join(" · "),
      );
  const taken = b.lines.reduce((t, l) => t + Number(l.amount), 0);
  const total = Number(b.total);
  return [
    head,
    `Party: ${b.party}`,
    b.period ? "" : `Date: ${d(b.billDate)}`,
    "",
    ...(lines.length
      ? lines
      : [b.period ? "No chicken taken in these dates." : "No deliveries"]),
    b.period && lines.length && !b.subtotal ? `Chicken taken: *${r(taken)}*` : "",
    b.subtotal ? `Total (all shops): *${r(b.subtotal)}*` : "",
    `Previous balance: ${r(b.previous)}`,
    ...b.payments.map(
      (p) => `Received ${p.label === "UPI" ? "UPI" : "cash"} ${d(p.date)}: − ${r(p.amount)}`,
    ),
    total < 0
      ? `*Advance with us: ${r(-total)}* (comes off your next bill)`
      : `*Total balance: ${r(total)}*`,
    "",
    b.upiId ? `Pay by UPI: ${b.upiId}` : "",
    `— ${b.business}${b.phone ? ", " + b.phone : ""}`,
  ]
    .filter((l, i, a) => l !== "" || (i > 0 && a[i - 1] !== ""))
    .join("\n");
}

const blobOf = (c: HTMLCanvasElement, type: string, q?: number) =>
  new Promise<Blob>((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject()), type, q),
  );
/** The bill as a one-page PDF (what the owner sends by default). */
async function billPdf(b: Bill) {
  const c = await drawBill(b);
  const jpeg = new Uint8Array(await (await blobOf(c, "image/jpeg", 0.92)).arrayBuffer());
  return new Blob([jpegToPdf(jpeg, c.width, c.height)], { type: "application/pdf" });
}
const billPng = async (b: Bill) => blobOf(await drawBill(b), "image/png");

// Sends the bill: the phone's share sheet → WhatsApp Business → the shop's
// chat. As a PDF by default (the owner's choice); a picture is one tap away.
// On a computer it downloads the file and opens the chat.
export function BillShare({ bill, text }: { bill: Bill; text?: string }) {
  const chat = `https://wa.me/${bill.phoneTo}?text=${encodeURIComponent(text ?? billText(bill))}`;
  const [busy, setBusy] = useState<"pdf" | "png" | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const caption = bill.period
    ? `${bill.business} – ${bill.title ?? "Bill"} ${d(bill.period.from)} to ${d(bill.period.to)}`
    : `${bill.business} – Bill ${bill.number}`;
  const base = `Bill-${bill.number.replace(/[^A-Za-z0-9-]+/g, "-")}`;
  const download = (blob: Blob, name: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  async function send(kind: "pdf" | "png") {
    setBusy(kind);
    setNote(null);
    try {
      const blob = kind === "pdf" ? await billPdf(bill) : await billPng(bill);
      const name = `${base}.${kind}`;
      const file = new File([blob], name, { type: blob.type });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text: caption });
      } else {
        download(blob, name);
        window.open(
          `https://wa.me/${bill.phoneTo}?text=${encodeURIComponent(caption)}`,
          "_blank",
          "noopener",
        );
        setNote(
          `Bill ${kind === "pdf" ? "PDF" : "picture"} downloaded. In WhatsApp, attach it and send.`,
        );
      }
    } catch (e) {
      // Closing the share sheet is not an error.
      if (!(e instanceof DOMException && e.name === "AbortError"))
        setNote("Could not make the bill. Try again.");
    } finally {
      setBusy(null);
    }
  }
  return (
    <div className="wa-share">
      {/* Opens this party's own chat with the bill typed in: no searching. */}
      <a
        href={chat}
        target="_blank"
        rel="noreferrer"
        className="button primary wa-share-button"
      >
        <MessageCircle size={18} aria-hidden="true" />
        {bill.phoneTo
          ? `Send ${bill.period ? "statement" : "bill"} to ${bill.party} on WhatsApp`
          : "Send on WhatsApp"}
      </a>
      <div className="wa-share-more">
        <button
          type="button"
          className="bk-link-button"
          disabled={!!busy}
          aria-busy={busy === "pdf"}
          onClick={() => send("pdf")}
        >
          <FileText size={15} aria-hidden="true" /> Send as PDF
        </button>
        <button
          type="button"
          className="bk-link-button"
          disabled={!!busy}
          onClick={() => send("png")}
        >
          <ImageIcon size={15} aria-hidden="true" /> Send as picture
        </button>
        <button
          type="button"
          className="bk-link-button"
          disabled={!!busy}
          onClick={async () => download(await billPdf(bill), `${base}.pdf`)}
        >
          <Download size={15} aria-hidden="true" /> Download PDF
        </button>
      </div>
      {note && <p className="muted bk-bill-note">{note}</p>}
    </div>
  );
}
