// Pure helper shared by server pages and the browser (no database imports).

/**
 * upi:// payment link for a QR code. Any UPI app (GPay, PhonePe, Paytm, bank
 * apps) opens it with the payee and amount filled in.
 */
export function upiLink(p: {
  upiId: string;
  name: string;
  amount: number;
  note: string;
}) {
  const q = new URLSearchParams({
    pa: p.upiId,
    pn: p.name.slice(0, 50),
    am: (Math.round(p.amount * 100) / 100).toFixed(2),
    cu: "INR",
    tn: p.note.slice(0, 50),
  });
  return "upi://pay?" + q.toString().replace(/\+/g, "%20");
}
