"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { cleanNumber, newRequestId, rupees, total, useBook } from "./client";
import { todayIst } from "./owner-entry";

const ErrorLine = ({ error }: { error: string | null }) =>
  error ? (
    <p className="form-error" role="alert">
      {error}
    </p>
  ) : null;

export type TraderFormValue = {
  id?: string;
  name: string;
  mobile: string;
  whatsapp: string;
  weeklyBill: boolean;
  active: boolean;
  /** Old due from before the app. */
  openingDue: string;
};

// ---------- Add or edit a trader ----------
export function TraderForm({ initial }: { initial?: TraderFormValue }) {
  const router = useRouter();
  const { send, busy, error } = useBook();
  const [v, setV] = useState<TraderFormValue>(
    initial ?? {
      name: "",
      mobile: "",
      whatsapp: "",
      weeklyBill: true,
      active: true,
      openingDue: "",
    },
  );
  const set = (k: keyof TraderFormValue, val: string | boolean) =>
    setV((s) => ({ ...s, [k]: val }));
  const editing = !!initial?.id;
  const digits = (s: string) => s.replace(/[^0-9+]/g, "");
  return (
    <form
      className="bk-form"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        const base = {
          name: v.name,
          mobile: v.mobile,
          whatsapp: v.whatsapp,
          weeklyBill: v.weeklyBill,
          openingDue: Number(v.openingDue || 0).toFixed(2),
        };
        const r = await send<{ id: string }>(
          editing
            ? { type: "updateTrader", id: initial!.id, ...base, active: v.active }
            : { type: "createTrader", ...base },
          editing ? "Trader updated" : "Trader added",
        );
        if (r && !editing) router.push(`/traders/${r.id}`);
      }}
    >
      <div className="bk-grid2">
        <label>
          Trader name
          <input
            value={v.name}
            maxLength={100}
            onChange={(e) => set("name", e.target.value)}
            autoFocus={!editing}
          />
        </label>
        <label>
          Mobile
          <input
            inputMode="tel"
            value={v.mobile}
            maxLength={16}
            onChange={(e) => set("mobile", digits(e.target.value))}
            placeholder="10-digit number"
          />
        </label>
        <label>
          WhatsApp number (if different)
          <input
            inputMode="tel"
            value={v.whatsapp}
            maxLength={16}
            onChange={(e) => set("whatsapp", digits(e.target.value))}
            placeholder="Same as mobile"
          />
        </label>
        <label>
          Old due (₹)
          <input
            inputMode="decimal"
            value={v.openingDue}
            onChange={(e) => set("openingDue", cleanNumber(e.target.value))}
            placeholder="0.00"
          />
        </label>
      </div>
      <label className="bk-check">
        <input
          type="checkbox"
          checked={v.weeklyBill}
          onChange={(e) => set("weeklyBill", e.target.checked)}
        />
        Pays weekly (show in Weekly bills)
      </label>
      {editing && (
        <label className="bk-check">
          <input
            type="checkbox"
            checked={v.active}
            onChange={(e) => set("active", e.target.checked)}
          />
          Trader is active
        </label>
      )}
      <ErrorLine error={error} />
      <button className="primary bk-save" disabled={busy}>
        {busy ? "Saving…" : editing ? "Save changes" : "Add trader"}
      </button>
    </form>
  );
}

// ---------- Put an existing shop under this trader, or take it out ----------
export function TraderShopPicker({
  traderId,
  shops,
}: {
  traderId: string;
  /** Shops not under this trader. */
  shops: { id: string; name: string; trader: string | null }[];
}) {
  const { send, busy, error } = useBook();
  const [shopId, setShopId] = useState("");
  return (
    <form
      className="bk-form"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        if (!shopId) return;
        const r = await send(
          { type: "setShopTrader", customerId: shopId, traderId },
          "Shop added to trader",
        );
        if (r) setShopId("");
      }}
    >
      <label>
        Existing shop
        <select value={shopId} onChange={(e) => setShopId(e.target.value)}>
          <option value="">Choose a shop…</option>
          {shops.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
              {s.trader ? ` (now under ${s.trader})` : ""}
            </option>
          ))}
        </select>
      </label>
      <ErrorLine error={error} />
      <button className="bk-save" disabled={busy || !shopId}>
        {busy ? "Saving…" : "Add this shop"}
      </button>
    </form>
  );
}

export function RemoveFromTrader({ shopId }: { shopId: string }) {
  const { send, busy } = useBook();
  return (
    <button
      type="button"
      className="bk-link-button"
      disabled={busy}
      onClick={() =>
        send(
          { type: "setShopTrader", customerId: shopId, traderId: null },
          "Shop removed from trader",
        )
      }
    >
      Remove
    </button>
  );
}

// ---------- One payment from the trader for all his shops ----------
export function TraderCollectForm({
  traderId,
  due: dueNow,
  edit,
}: {
  traderId: string;
  due: number;
  /** Editing one saved payment (old one kept as "Edited"). */
  edit?: {
    id: string;
    number: string;
    customerId: string;
    collectorId: string;
    date: string;
    cash: string;
    upi: string;
    upiRef: string;
    note: string;
  };
}) {
  const router = useRouter();
  const { send, busy, error } = useBook();
  const requestId = useRef(newRequestId());
  const [date, setDate] = useState(edit?.date ?? todayIst());
  const [cash, setCash] = useState(Number(edit?.cash) > 0 ? edit!.cash : "");
  const [upi, setUpi] = useState(Number(edit?.upi) > 0 ? edit!.upi : "");
  const [upiRef, setUpiRef] = useState(edit?.upiRef ?? "");
  const paid = Number(cash || 0) + Number(upi || 0);
  // While editing, the old amount is given back to the due.
  const due = dueNow + (edit ? Number(edit.cash) + Number(edit.upi) : 0);
  return (
    <form
      className="bk-form"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        if (edit) {
          const r = await send<{ number: string }>(
            {
              type: "collectDue",
              requestId: requestId.current,
              replaces: edit.id,
              customerId: edit.customerId,
              collectorId: edit.collectorId,
              date,
              cash: Number(cash || 0).toFixed(2),
              upi: Number(upi || 0).toFixed(2),
              upiRef: Number(upi) > 0 ? upiRef : "",
              note: edit.note,
            },
            "Payment updated",
          );
          if (r) router.push(`/traders/${traderId}?paid=${r.number}`);
          return;
        }
        const r = await send<{ numbers: string[] }>(
          {
            type: "collectTrader",
            requestId: requestId.current,
            traderId,
            date,
            cash: Number(cash || 0).toFixed(2),
            upi: Number(upi || 0).toFixed(2),
            upiRef: Number(upi) > 0 ? upiRef : "",
            note: "",
          },
          "Payment saved",
        );
        if (r) {
          requestId.current = newRequestId();
          setCash("");
          setUpi("");
          setUpiRef("");
          router.push(`/traders/${traderId}?paid=${r.numbers.join(",")}`);
        }
      }}
    >
      <div className="bk-grid2">
        <label>
          Cash (₹)
          <input
            inputMode="decimal"
            className="bk-big-input"
            value={cash}
            onChange={(e) => setCash(cleanNumber(e.target.value))}
            placeholder="0.00"
          />
        </label>
        <label>
          UPI (₹)
          <input
            inputMode="decimal"
            className="bk-big-input"
            value={upi}
            onChange={(e) => setUpi(cleanNumber(e.target.value))}
            placeholder="0.00"
          />
        </label>
        {Number(upi) > 0 && (
          <label>
            UPI ref (optional)
            <input
              value={upiRef}
              maxLength={60}
              onChange={(e) => setUpiRef(e.target.value)}
            />
          </label>
        )}
        <label>
          Date
          <input
            type="date"
            value={date}
            max={todayIst()}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
      </div>
      <button
        type="button"
        className="bk-link-button"
        onClick={() => {
          setCash(due.toFixed(2));
          setUpi("");
        }}
      >
        Full due in cash ({rupees(due)})
      </button>
      <p className="muted">
        {edit
          ? "Change the amount or date of this payment."
          : "If he has shops under him, the money is shared across them, the one that owes most first."}
      </p>
      {paid > due + 0.001 && (
        <p className="bk-advance-note">
          {rupees(paid - Math.max(due, 0))} extra will be kept as advance and
          taken off his next bill.
        </p>
      )}
      <ErrorLine error={error} />
      <button
        className="primary bk-save"
        disabled={busy || !(paid > 0)}
      >
        {busy
          ? "Saving…"
          : `${edit ? "Save changes" : "Save payment"} · ${rupees(paid)}`}
      </button>
    </form>
  );
}

// ---------- Trader receipt: a line per drop at his shops ----------
type TraderLine = { deliveredAt: string; birds: string; kg: string; rate: string };
const emptyLine = (rate = ""): TraderLine => ({ deliveredAt: "", birds: "", kg: "", rate });

export type TraderReceiptEdit = {
  batch: string;
  date: string;
  lines: { deliveredAt: string; birds: number | null; kg: string; rate: string }[];
  cash: string;
  upi: string;
  upiRef: string;
  note: string;
};

export function TraderReceiptForm({
  traderId,
  traderName,
  due,
  lastRate,
  edit,
}: {
  traderId: string;
  traderName: string;
  /** Editing: corrected copy keeps the bill number; the old one is kept as "Edited". */
  edit?: TraderReceiptEdit;
  /** What he owes before this receipt. */
  due: number;
  lastRate: string | null;
}) {
  const router = useRouter();
  const { send, busy, error } = useBook();
  const requestId = useRef(newRequestId());
  const [date, setDate] = useState(edit?.date ?? todayIst());
  const [lines, setLines] = useState<TraderLine[]>(
    edit
      ? edit.lines.map((l) => ({
          deliveredAt: l.deliveredAt,
          birds: l.birds ? String(l.birds) : "",
          kg: String(Number(l.kg)),
          rate: l.rate,
        }))
      : [emptyLine(lastRate ?? "")],
  );
  const [cash, setCash] = useState(Number(edit?.cash) > 0 ? edit!.cash : "");
  const [upi, setUpi] = useState(Number(edit?.upi) > 0 ? edit!.upi : "");
  const [upiRef, setUpiRef] = useState(edit?.upiRef ?? "");
  const [note, setNote] = useState(edit?.note ?? "");
  const setLine = (i: number, k: keyof TraderLine, v: string) =>
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const amounts = lines.map((l) => Number(total(l.kg, l.rate)) || 0);
  const sum = Math.round(amounts.reduce((a, b) => a + b, 0) * 100) / 100;
  const paid = Number(cash || 0) + Number(upi || 0);
  const balance = Math.round((due + sum - paid) * 100) / 100;
  const ready =
    lines.length > 0 &&
    lines.every((l) => l.deliveredAt.trim() && Number(l.kg) > 0 && Number(l.rate) > 0);
  return (
    <form
      className="bk-form"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await send<{ batch: string }>(
          {
            type: "createTraderReceipt",
            requestId: requestId.current,
            ...(edit ? { replacesBatch: edit.batch } : {}),
            traderId,
            date,
            lines: lines.map((l) => ({
              deliveredAt: l.deliveredAt.trim(),
              ...(Number(l.birds) > 0 ? { birds: Number(l.birds) } : {}),
              kg: l.kg,
              rate: Number(l.rate).toFixed(2),
            })),
            cash: Number(cash || 0).toFixed(2),
            upi: Number(upi || 0).toFixed(2),
            upiRef: Number(upi) > 0 ? upiRef : "",
            note,
          },
          edit ? "Trader receipt updated" : "Trader receipt saved",
        );
        if (r) router.push(`/traders/${traderId}/receipts/${r.batch}`);
      }}
    >
      <label>
        Date
        <input
          type="date"
          value={date}
          max={todayIst()}
          onChange={(e) => setDate(e.target.value)}
        />
      </label>
      <ol className="bk-trader-lines">
        {lines.map((l, i) => (
          <li key={i} className="bk-card">
            <div className="bk-title-row">
              <strong>Delivery {i + 1}</strong>
              {lines.length > 1 && (
                <button
                  type="button"
                  className="bk-link-button"
                  onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}
                >
                  Remove
                </button>
              )}
            </div>
            <label>
              Delivered at
              <input
                value={l.deliveredAt}
                maxLength={120}
                onChange={(e) => setLine(i, "deliveredAt", e.target.value)}
                placeholder="Shop name or place"
              />
            </label>
            <div className="bk-grid2">
              <label>
                Birds (optional)
                <input
                  inputMode="numeric"
                  value={l.birds}
                  onChange={(e) =>
                    setLine(i, "birds", e.target.value.replace(/[^0-9]/g, "").slice(0, 7))
                  }
                />
              </label>
              <label>
                Weight (kg)
                <input
                  inputMode="decimal"
                  value={l.kg}
                  onChange={(e) => setLine(i, "kg", cleanNumber(e.target.value, 3))}
                  placeholder="0.000"
                />
              </label>
              <label>
                Rate (₹ per kg)
                <input
                  inputMode="decimal"
                  value={l.rate}
                  onChange={(e) => setLine(i, "rate", cleanNumber(e.target.value))}
                  placeholder="0.00"
                />
              </label>
              <p className="bk-line-amount">
                Amount <strong>{rupees(amounts[i])}</strong>
              </p>
            </div>
          </li>
        ))}
      </ol>
      {lines.length < 40 && (
        <button
          type="button"
          className="button"
          onClick={() => setLines((ls) => [...ls, emptyLine(ls[ls.length - 1]?.rate)])}
        >
          + Add another shop
        </button>
      )}

      <dl className="bk-trader-sum">
        <div>
          <dt>Total for all shops</dt>
          <dd>{rupees(sum)}</dd>
        </div>
        <div>
          <dt>Previous balance</dt>
          <dd>{rupees(due)}</dd>
        </div>
      </dl>

      <div className="bk-grid2">
        <label>
          Received cash (₹)
          <input
            inputMode="decimal"
            value={cash}
            onChange={(e) => setCash(cleanNumber(e.target.value))}
            placeholder="0.00"
          />
        </label>
        <label>
          Received UPI (₹)
          <input
            inputMode="decimal"
            value={upi}
            onChange={(e) => setUpi(cleanNumber(e.target.value))}
            placeholder="0.00"
          />
        </label>
        {Number(upi) > 0 && (
          <label>
            UPI ref (optional)
            <input value={upiRef} maxLength={60} onChange={(e) => setUpiRef(e.target.value)} />
          </label>
        )}
        <label>
          Note (optional)
          <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
        </label>
      </div>
      <dl className="bk-trader-sum">
        <div className={balance > 0 ? "warn" : ""}>
          <dt>{balance < 0 ? "Advance after this" : "Balance after this"}</dt>
          <dd>{rupees(Math.abs(balance))}</dd>
        </div>
      </dl>
      {balance < -0.001 && (
        <p className="bk-advance-note">
          {rupees(-balance)} extra will be kept as advance for {traderName}.
        </p>
      )}
      <ErrorLine error={error} />
      <button className="primary bk-save" disabled={busy || !ready}>
        {busy
          ? "Saving…"
          : `${edit ? "Save changes" : "Save trader receipt"} · ${rupees(sum)}`}
      </button>
    </form>
  );
}

export function DeleteTraderReceipt({ batch }: { batch: string }) {
  const router = useRouter();
  const { send, busy, error } = useBook();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  if (!open)
    return (
      <button type="button" className="bk-link-button danger" onClick={() => setOpen(true)}>
        Delete this trader receipt
      </button>
    );
  return (
    <form
      className="bk-inline-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await send(
          { type: "cancelTraderReceipt", batch, reason: reason.trim() || "Deleted by owner" },
          "Trader receipt deleted",
        );
        if (r) {
          setOpen(false);
          router.refresh();
        }
      }}
    >
      <label>
        Why delete it? (optional)
        <input
          autoFocus
          value={reason}
          maxLength={300}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. wrong kg entered"
        />
      </label>
      <p className="muted">All its lines and the money received with it are removed from his balance.</p>
      <ErrorLine error={error} />
      <div className="action-row">
        <button type="button" onClick={() => setOpen(false)}>
          Keep it
        </button>
        <button
          className="danger-button"
          disabled={busy || (reason.trim().length > 0 && reason.trim().length < 3)}
        >
          {busy ? "Deleting…" : "Delete"}
        </button>
      </div>
    </form>
  );
}
