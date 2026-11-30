import type { Settings } from "@/lib/book/queries";
import { upiPayee } from "@/lib/book/queries";
import { UpiQr } from "./upi-qr";

// Business name, address and phone at the top of a receipt (from Settings).
export function ReceiptBrand({ s }: { s: Settings }) {
  return (
    <div className="bk-brand">
      <strong>{s.businessName}</strong>
      {s.address && <span>{s.address}</span>}
      {s.phone && <span>Phone {s.phone}</span>}
    </div>
  );
}

// Bank details, a UPI QR for what the shop owes, and the owner's own lines.
export function ReceiptFooter({
  s,
  due,
  note,
}: {
  s: Settings;
  /** Amount the shop owes now; the QR is shown only when above zero. */
  due: number;
  note: string;
}) {
  const payee = upiPayee(s);
  const bank =
    s.showBank && (s.accountNumber || s.ifsc || s.bankName || s.upiId);
  if (!bank && !(payee && due > 0) && !s.footer && !s.paymentTerms)
    return null;
  return (
    <section className="bk-pay-info" aria-label="How to pay">
      {payee && due > 0 && (
        <UpiQr
          payee={payee}
          amount={due}
          note={note}
          caption="Pay the due by UPI"
        />
      )}
      {bank && (
        <dl className="bk-bank">
          {s.accountName && (
            <div>
              <dt>Account name</dt>
              <dd>{s.accountName}</dd>
            </div>
          )}
          {s.bankName && (
            <div>
              <dt>Bank</dt>
              <dd>{s.bankName}</dd>
            </div>
          )}
          {s.accountNumber && (
            <div>
              <dt>Account no.</dt>
              <dd>{s.accountNumber}</dd>
            </div>
          )}
          {s.ifsc && (
            <div>
              <dt>IFSC</dt>
              <dd>{s.ifsc}</dd>
            </div>
          )}
          {s.upiId && (
            <div>
              <dt>UPI ID</dt>
              <dd>{s.upiId}</dd>
            </div>
          )}
        </dl>
      )}
      {s.paymentTerms && (
        <div className="bk-footer-note">
          <strong>Payment terms</strong>
          {s.paymentTerms.split(/\r?\n/).filter((l) => l.trim()).map((l, i) => (
            <p key={i}>{l}</p>
          ))}
        </div>
      )}
      {s.footer && (
        <div className="bk-footer-note">
          <strong>Delivery terms</strong>
          {s.footer.split(/\r?\n/).filter((l) => l.trim()).map((l, i) => (
            <p key={i}>{l}</p>
          ))}
        </div>
      )}
    </section>
  );
}
