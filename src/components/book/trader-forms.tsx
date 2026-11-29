"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { cleanNumber, newRequestId, rupees, useBook } from "./client";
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
  due,
}: {
  traderId: string;
  due: number;
}) {
  const router = useRouter();
  const { send, busy, error } = useBook();
  const requestId = useRef(newRequestId());
  const [date, setDate] = useState(todayIst());
  const [cash, setCash] = useState("");
  const [upi, setUpi] = useState("");
  const [upiRef, setUpiRef] = useState("");
  const paid = Number(cash || 0) + Number(upi || 0);
  return (
    <form
      className="bk-form"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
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
        The money is shared across his shops, the shop that owes most first.
      </p>
      {paid > due + 0.001 && (
        <p className="form-error">More than this trader owes.</p>
      )}
      <ErrorLine error={error} />
      <button
        className="primary bk-save"
        disabled={busy || !(paid > 0) || paid > due + 0.001}
      >
        {busy ? "Saving…" : `Save payment · ${rupees(paid)}`}
      </button>
    </form>
  );
}
