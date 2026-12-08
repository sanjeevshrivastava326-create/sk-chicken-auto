"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { cleanNumber, newRequestId, rupees, total, useBook } from "./client";
import { todayIst } from "./owner-entry";

// Chicken bought from a supplier: kg × rate, paid now in cash / UPI or later.
export type PurchaseEdit = {
  id: string;
  date: string;
  supplier: string;
  kg: string;
  birds: number | null;
  rate: string;
  cash: string;
  upi: string;
  note: string;
};
const blank0 = (v: string) => (Number(v) > 0 ? v : "");

export function PurchaseForm({
  suppliers,
  edit,
}: {
  suppliers: string[];
  /** Editing: the purchase to correct (saved as a new one, old kept as "Edited"). */
  edit?: PurchaseEdit;
}) {
  const router = useRouter();
  const { send, busy, error } = useBook();
  const requestId = useRef(newRequestId());
  const [date, setDate] = useState(edit?.date ?? todayIst());
  const [supplier, setSupplier] = useState(edit?.supplier ?? suppliers[0] ?? "");
  const [kg, setKg] = useState(edit?.kg ?? "");
  const [birds, setBirds] = useState(edit?.birds ? String(edit.birds) : "");
  const [rate, setRate] = useState(edit?.rate ?? "");
  const [cash, setCash] = useState(blank0(edit?.cash ?? ""));
  const [upi, setUpi] = useState(blank0(edit?.upi ?? ""));
  const [note, setNote] = useState(edit?.note ?? "");
  const amount = total(kg, rate);
  const paid = Number(cash || 0) + Number(upi || 0);
  const due = Math.round((amount - paid) * 100) / 100;
  const earliest = (() => {
    const d = new Date(todayIst() + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() - 60);
    return d.toISOString().slice(0, 10);
  })();
  return (
    <form
      className="bk-form"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await send(
          {
            type: "createPurchase",
            requestId: requestId.current,
            ...(edit ? { replaces: edit.id } : {}),
            date,
            supplier,
            kg,
            ...(birds ? { birds: Number(birds) } : {}),
            rate: Number(rate || 0).toFixed(2),
            cash: Number(cash || 0).toFixed(2),
            upi: Number(upi || 0).toFixed(2),
            note,
          },
          edit ? "Purchase updated" : "Purchase saved",
        );
        if (r && edit) return router.push("/buy");
        if (r) {
          requestId.current = newRequestId();
          setKg("");
          setBirds("");
          setCash("");
          setUpi("");
          setNote("");
        }
      }}
    >
      <div className="bk-grid2">
        <label>
          Supplier
          <input
            value={supplier}
            maxLength={100}
            list="bk-suppliers"
            onChange={(e) => setSupplier(e.target.value)}
            placeholder="Farm or trader name"
          />
          <datalist id="bk-suppliers">
            {suppliers.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </label>
        <label>
          Date
          <input
            type="date"
            value={date}
            min={earliest}
            max={todayIst()}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        <label>
          Weight bought (kg)
          <input
            inputMode="decimal"
            className="bk-big-input"
            value={kg}
            onChange={(e) => setKg(cleanNumber(e.target.value, 3))}
            placeholder="0.000"
          />
        </label>
        <label>
          Rate (₹ per kg)
          <input
            inputMode="decimal"
            className="bk-big-input"
            value={rate}
            onChange={(e) => setRate(cleanNumber(e.target.value))}
            placeholder="0.00"
          />
        </label>
        <label>
          Birds (optional)
          <input
            inputMode="numeric"
            value={birds}
            onChange={(e) =>
              setBirds(e.target.value.replace(/[^0-9]/g, "").slice(0, 7))
            }
          />
        </label>
      </div>
      <div className="bk-total" aria-live="polite">
        <span>Total</span>
        <strong>{rupees(amount)}</strong>
      </div>
      <div className="bk-grid2">
        <label>
          Paid in cash (₹)
          <input
            inputMode="decimal"
            value={cash}
            onChange={(e) => setCash(cleanNumber(e.target.value))}
            placeholder="0.00"
          />
        </label>
        <label>
          Paid by UPI / bank (₹)
          <input
            inputMode="decimal"
            value={upi}
            onChange={(e) => setUpi(cleanNumber(e.target.value))}
            placeholder="0.00"
          />
        </label>
      </div>
      {amount > 0 && (
        <p className={due > 0 ? "bk-shop-due" : "muted"}>
          {due > 0
            ? `${rupees(due)} still to pay the supplier`
            : due < 0
              ? "Paid more than the total"
              : "Fully paid"}
        </p>
      )}
      <label>
        Note (optional)
        <input
          value={note}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <button className="primary" disabled={busy}>
        {busy
          ? "Saving…"
          : `${edit ? "Save changes" : "Save purchase"} · ${rupees(amount)}`}
      </button>
    </form>
  );
}
