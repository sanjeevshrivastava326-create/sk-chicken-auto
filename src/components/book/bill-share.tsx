"use client";
import { useState } from "react";
import { Download, Share2 } from "lucide-react";

export type Bill = {
  number: string;
  business: string;
  address: string;
  phone: string;
  billDate: string;
  party: string;
  /** Weekly or trader bill: the dates it covers. */
  period?: { from: string; to: string };
  /** Trader bills: add a SHOP column (also when there are no rows). */
  shopColumn?: boolean;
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
const money = (v: string | number) =>
  new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(v) || 0);

/** Draws the bill like the owner's paper bill and returns a PNG. */
async function drawBill(b: Bill): Promise<Blob> {
  const withShop = !!b.shopColumn || b.lines.some((l) => l.shop);
  const W = withShop ? 1240 : 1000;
  const pad = 30;
  const rowH = 54;
  const minRows = 5;
  const bodyRows = Math.max(b.lines.length, minRows);
  const footRows = 2 + b.payments.length;
  // Room at the bottom only for the UPI line, when there is one.
  const H =
    300 + rowH * (bodyRows + 1) + rowH * footRows + 64 + (b.upiId ? 90 : 30);
  const c = document.createElement("canvas");
  const scale = 2;
  c.width = W * scale;
  c.height = H * scale;
  const g = c.getContext("2d")!;
  g.scale(scale, scale);
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, W, H);
  g.strokeStyle = "#111";
  g.fillStyle = "#111";
  g.lineWidth = 2;
  const font = (px: number, bold = false) =>
    (g.font = `${bold ? "700" : "400"} ${px}px Arial, Helvetica, sans-serif`);
  const text = (
    s: string,
    x: number,
    y: number,
    align: CanvasTextAlign = "left",
  ) => {
    g.textAlign = align;
    g.fillText(s, x, y);
  };
  const line = (x1: number, y1: number, x2: number, y2: number) => {
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    g.stroke();
  };
  // Outer box and header
  g.strokeRect(pad, pad, W - 2 * pad, H - 2 * pad);
  font(34, true);
  text(b.business.toUpperCase(), W / 2, pad + 52, "center");
  line(pad, pad + 78, W - pad, pad + 78);
  font(24);
  text(b.address.toUpperCase(), W / 2, pad + 118, "center");
  if (b.phone) {
    font(20);
    text("Ph: " + b.phone, W / 2, pad + 148, "center");
  }
  font(24);
  text("BILL DATE", pad + 12, pad + 190);
  text(d(b.billDate), pad + 230, pad + 190);
  font(24, true);
  text("PARTY NAME", pad + 12, pad + 232);
  text(b.party.toUpperCase(), pad + 230, pad + 232);
  font(18);
  if (b.period) {
    text("FROM " + d(b.period.from), W - pad - 12, pad + 182, "right");
    text("TO " + d(b.period.to), W - pad - 12, pad + 208, "right");
  } else text("Bill " + b.number, W - pad - 12, pad + 190, "right");
  // Table: DATE [SHOP] BIRDS KGS RATE AMOUNT. `cols` are the column edges.
  const cols = withShop
    ? [pad, 230, 530, 640, 800, 960, W - pad]
    : [pad, 250, 420, 590, 750, W - pad];
  const heads = withShop
    ? ["DATE", "SHOP", "BIRDS", "KGS.", "RATE", "AMOUNT"]
    : ["DATE", "NO. OF BIRDS", "KGS.", "RATE", "AMOUNT"];
  const n = cols.length - 1;
  const fit = (s: string, w: number) => {
    let t = s;
    while (t.length > 1 && g.measureText(t).width > w) t = t.slice(0, -1);
    return t === s ? s : t.slice(0, -1) + "…";
  };
  let y = pad + 262;
  line(pad, y, W - pad, y);
  font(22, true);
  heads.forEach((h, i) => text(h, cols[i] + 10, y + 34));
  y += rowH;
  line(pad, y, W - pad, y);
  const tableTop = y - rowH;
  font(24);
  for (let i = 0; i < bodyRows; i++) {
    const l = b.lines[i];
    if (l) {
      const cells = [
        d(l.date),
        ...(withShop ? [l.shop ?? ""] : []),
        l.birds ? String(l.birds) : "",
        Number(l.kg).toFixed(2),
        money(l.rate),
        money(l.amount),
      ];
      cells.forEach((v, i) => {
        if (withShop && i === 1)
          text(fit(v.toUpperCase(), cols[2] - cols[1] - 20), cols[1] + 10, y + 36);
        else text(v, cols[i + 1] - 10, y + 36, "right");
      });
    }
    y += rowH;
  }
  const tableBottom = y;
  cols.slice(1, -1).forEach((x) => line(x, tableTop, x, tableBottom));
  line(pad, y, W - pad, y);
  // Previous balance and payments
  const footRow = (label: string, date: string, amount: string) => {
    font(22, true);
    text(label, (cols[1] + cols[n - 1]) / 2, y + 36, "center");
    font(24);
    if (date) text(d(date), cols[1] - 10, y + 36, "right");
    text(amount, cols[n] - 10, y + 36, "right");
    line(cols[1], y, cols[1], y + rowH);
    line(cols[n - 1], y, cols[n - 1], y + rowH);
    y += rowH;
    line(pad, y, W - pad, y);
  };
  footRow("PREVIOUS BAL:", "", money(b.previous));
  for (const p of b.payments)
    footRow(`PAYMENT RCVD. (${p.label}): (-)`, p.date, money(p.amount));
  if (!b.payments.length) footRow("PAYMENT RCVD.: (-)", "", "");
  // Total
  font(28, true);
  text("TOTAL BALANCE:", (pad + cols[n - 1]) / 2, y + 44, "center");
  text("₹ " + money(b.total), cols[n] - 10, y + 44, "right");
  line(cols[n - 1], y, cols[n - 1], y + 64);
  y += 64;
  line(pad, y, W - pad, y);
  if (b.upiId) {
    font(20);
    text("Pay by UPI: " + b.upiId, W / 2, y + 40, "center");
  }
  return new Promise((resolve, reject) =>
    c.toBlob((blob) => (blob ? resolve(blob) : reject()), "image/png"),
  );
}

// Sends the bill picture: the phone's share sheet → WhatsApp Business →
// the shop's chat. On a computer it downloads the bill and opens the chat.
export function BillShare({ bill }: { bill: Bill }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // Just the bill: the owner wants the picture itself, no link.
  const caption = bill.period
    ? `${bill.business} – Bill ${d(bill.period.from)} to ${d(bill.period.to)}`
    : `${bill.business} – Bill ${bill.number}`;
  const fileName = `Bill-${bill.number.replace(/[^A-Za-z0-9-]+/g, "-")}.png`;
  const download = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  async function share() {
    setBusy(true);
    setNote(null);
    try {
      const blob = await drawBill(bill);
      const file = new File([blob], fileName, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text: caption });
      } else {
        download(blob);
        window.open(
          `https://wa.me/${bill.phoneTo}?text=${encodeURIComponent(caption)}`,
          "_blank",
          "noopener",
        );
        setNote(
          "Bill downloaded. In WhatsApp, attach the downloaded picture and send.",
        );
      }
    } catch (e) {
      // Closing the share sheet is not an error.
      if (!(e instanceof DOMException && e.name === "AbortError"))
        setNote("Could not make the bill picture. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="wa-share">
      <button
        type="button"
        className="button primary wa-share-button"
        disabled={busy}
        onClick={share}
      >
        <Share2 size={18} aria-hidden="true" />
        {busy ? "Making bill…" : "Send bill on WhatsApp"}
      </button>
      <button
        type="button"
        className="bk-link-button"
        onClick={async () => download(await drawBill(bill))}
      >
        <Download size={15} aria-hidden="true" /> Download bill
      </button>
      {note && <p className="muted bk-bill-note">{note}</p>}
    </div>
  );
}
