"use client";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { QrCode } from "lucide-react";
import { upiLink } from "@/lib/book/upi";
import { rupees } from "./client";

export type Payee = { upiId: string; name: string };

/**
 * A UPI QR with the amount filled in. The shop scans it with any UPI app and
 * the money goes straight to the owner's bank account (no gateway, no fee).
 * The driver still marks the receipt as UPI after the shop pays.
 */
export function UpiQr({
  payee,
  amount,
  note,
  caption = "Scan with any UPI app",
}: {
  payee: Payee;
  amount: number;
  note: string;
  caption?: string;
}) {
  const [svg, setSvg] = useState<string | null>(null);
  const link = upiLink({ ...payee, amount, note });
  useEffect(() => {
    let live = true;
    QRCode.toString(link, { type: "svg", margin: 1, errorCorrectionLevel: "M" })
      .then((s) => live && setSvg(s))
      .catch(() => live && setSvg(null));
    return () => {
      live = false;
    };
  }, [link]);
  return (
    <figure className="bk-upi">
      <div
        className="bk-upi-code"
        role="img"
        aria-label={`UPI QR code to pay ${rupees(amount)} to ${payee.name}`}
        // The SVG is generated locally by the qrcode library from our own link.
        dangerouslySetInnerHTML={svg ? { __html: svg } : undefined}
      />
      <figcaption>
        <strong>{rupees(amount)}</strong>
        <span>{caption}</span>
        <small>
          {payee.name} · {payee.upiId}
        </small>
        <a href={link} className="bk-upi-open">
          Open in UPI app
        </a>
      </figcaption>
    </figure>
  );
}

/** A button that shows the QR only when asked, for use inside forms. */
export function UpiQrButton(props: {
  payee: Payee | null;
  amount: number;
  note: string;
}) {
  const [open, setOpen] = useState(false);
  if (!props.payee || !(props.amount > 0)) return null;
  return (
    <div className="bk-upi-toggle">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <QrCode size={17} aria-hidden="true" />
        {open ? "Hide UPI QR" : "Show UPI QR to the shop"}
      </button>
      {open && (
        <UpiQr payee={props.payee} amount={props.amount} note={props.note} />
      )}
    </div>
  );
}
