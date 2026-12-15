"use client";
import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, Search, Store, Trash2, Check } from "lucide-react";
import { useConfirm } from "@/ui/confirm";
import { cleanNumber, compress, newRequestId, rupees, useBook } from "./client";
import { OwnerEntry, todayIst, type Person } from "./owner-entry";
import type { ShopOption } from "./receipt-form";
import { UpiQrButton, type Payee } from "./upi-qr";

const ErrorLine = ({ error }: { error: string | null }) =>
  error ? (
    <p className="form-error" role="alert">
      {error}
    </p>
  ) : null;

// ---------- Collect a due payment ----------
export type PaymentEdit = {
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

export function CollectForm({
  shops,
  initialShopId,
  people,
  payee = null,
  edit,
}: {
  /** Owner editing a saved payment: saved as a new one, old kept as "Edited". */
  edit?: PaymentEdit;
  shops: ShopOption[];
  initialShopId?: string;
  /** Owner only: who collected the money. */
  people?: Person[];
  payee?: Payee | null;
}) {
  const [collectorId, setCollectorId] = useState(
    edit?.collectorId ?? people?.[0]?.id ?? "",
  );
  const [date, setDate] = useState(edit?.date ?? todayIst());
  const entry = people && (
    <OwnerEntry
      people={people}
      personLabel="Collected by"
      person={collectorId}
      setPerson={setCollectorId}
      date={date}
      setDate={setDate}
    />
  );
  const router = useRouter();
  const { send, busy, error } = useBook();
  const requestId = useRef(newRequestId());
  const [shopId, setShopId] = useState(edit?.customerId ?? initialShopId ?? "");
  const [q, setQ] = useState("");
  const [cash, setCash] = useState(Number(edit?.cash) > 0 ? edit!.cash : "");
  const [upi, setUpi] = useState(Number(edit?.upi) > 0 ? edit!.upi : "");
  const [upiRef, setUpiRef] = useState(edit?.upiRef ?? "");
  const [note, setNote] = useState(edit?.note ?? "");
  const shop = shops.find((s) => s.id === shopId);
  const owing = shops.filter((s) => Number(s.due) > 0);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (
      t
        ? shops.filter(
            (s) => s.name.toLowerCase().includes(t) || s.mobile.includes(t),
          )
        : owing
    ).slice(0, 40);
  }, [q, shops, owing]);
  const paid = Number(cash || 0) + Number(upi || 0);
  // While editing, the old payment is given back to the due.
  const due =
    Number(shop?.due ?? 0) +
    (edit && shop?.id === edit.customerId
      ? Number(edit.cash) + Number(edit.upi)
      : 0);

  if (!shop)
    return (
      <>
        {entry}
        <section className="bk-card">
          <h2 className="bk-step">Which shop is paying?</h2>
          <label className="bk-search">
            <span className="sr-only">Search shops</span>
            <Search size={18} aria-hidden="true" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Type shop name or mobile"
              autoComplete="off"
            />
          </label>
          {!q && <p className="muted bk-hint">Shops with dues</p>}
          <ul className="bk-pick">
            {list.map((s) => (
              <li key={s.id}>
                <button type="button" onClick={() => setShopId(s.id)}>
                  <Store size={18} aria-hidden="true" />
                  <span className="bk-pick-name">{s.name}</span>
                  <span className="bk-pick-meta">
                    {Number(s.due) > 0 ? (
                      <em className="bk-due">Due {rupees(Number(s.due))}</em>
                    ) : (
                      "No due"
                    )}
                  </span>
                </button>
              </li>
            ))}
            {!list.length && <li className="bk-empty">No shops with dues.</li>}
          </ul>
        </section>
      </>
    );

  return (
    <form
      className="bk-form"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await send<{ id: string; number: string; due: string }>(
          {
            type: "collectDue",
            requestId: requestId.current,
            ...(edit ? { replaces: edit.id } : {}),
            customerId: shop.id,
            cash: Number(cash || 0).toFixed(2),
            upi: Number(upi || 0).toFixed(2),
            upiRef: Number(upi) > 0 ? upiRef : "",
            note,
            ...(people ? { collectorId, date } : {}),
          },
          edit ? "Payment updated" : "Payment saved",
        );
        if (r) router.push(`/shops/${shop.id}?paid=${r.number}`);
      }}
    >
      {entry}
      <section className="bk-card">
        <div className="bk-shop-chip">
          <Store size={18} aria-hidden="true" />
          <div>
            <strong>{shop.name}</strong>
            <small>Due now {rupees(due)}</small>
          </div>
          <button
            type="button"
            className="bk-link-button"
            onClick={() => setShopId("")}
          >
            Change
          </button>
        </div>
        <div className="bk-grid2">
          <label>
            Cash (₹)
            <input
              inputMode="decimal"
              className="bk-big-input"
              value={cash}
              onChange={(e) => setCash(cleanNumber(e.target.value))}
              placeholder="0.00"
              autoFocus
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
        </div>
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
        <UpiQrButton
          payee={payee}
          amount={Number(upi || 0)}
          note={`${shop.name} due payment`}
        />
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
        <label>
          Note (optional)
          <input
            value={note}
            maxLength={500}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        <dl className="bk-sum">
          <div>
            <dt>Receiving</dt>
            <dd>{rupees(paid)}</dd>
          </div>
          <div className={due - paid > 0 ? "warn" : ""}>
            <dt>{due - paid < 0 ? "Advance" : "Due left"}</dt>
            <dd>{rupees(Math.abs(due - paid))}</dd>
          </div>
        </dl>
        {paid > due + 0.001 && (
          <p className="bk-advance-note">
            {rupees(paid - Math.max(due, 0))} extra will be kept as advance and
            taken off the next bill.
          </p>
        )}
      </section>
      <div className="bk-savebar">
        <ErrorLine error={error} />
        <button
          className="primary bk-save"
          disabled={busy || !(paid > 0)}
        >
          {busy
            ? "Saving…"
            : `${edit ? "Save changes" : "Save payment"} · ${rupees(paid)}`}
        </button>
      </div>
    </form>
  );
}

// ---------- Driver expense with optional bill photo ----------
const CATEGORIES = [
  ["PETROL", "Petrol / diesel"],
  ["FOOD", "Food"],
  ["TOLL", "Toll / parking"],
  ["REPAIR", "Repair"],
  ["OTHER", "Other"],
] as const;
export const categoryLabel = (c: string) =>
  CATEGORIES.find(([k]) => k === c)?.[1] ?? c;

export function ExpenseForm({
  drivers,
  onDone,
  edit,
}: {
  /** Owner editing a trip expense (old one kept as "Edited"). */
  edit?: {
    id: string;
    driverId: string;
    date: string;
    category: string;
    amount: string;
    note: string;
  };
  drivers?: { id: string; name: string }[];
  onDone?: () => void;
}) {
  const { send, busy, error, setError } = useBook();
  const requestId = useRef(newRequestId());
  const router = useRouter();
  const [category, setCategory] = useState(edit?.category ?? "PETROL");
  const [amount, setAmount] = useState(edit?.amount ?? "");
  const [note, setNote] = useState(edit?.note ?? "");
  const [photo, setPhoto] = useState<string | null>(null);
  const [driverId, setDriverId] = useState(
    edit?.driverId ?? drivers?.[0]?.id ?? "",
  );
  const [date, setDate] = useState(edit?.date ?? todayIst());
  const file = useRef<HTMLInputElement>(null);
  return (
    <form
      className="bk-form"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        if (!(Number(amount) > 0)) return setError("Enter the amount");
        const r = await send(
          {
            type: "addExpense",
            requestId: requestId.current,
            ...(edit ? { replaces: edit.id } : {}),
            ...(drivers ? { driverId, date } : {}),
            category,
            amount: Number(amount).toFixed(2),
            note,
            ...(photo ? { photo } : {}),
          },
          edit ? "Expense updated" : "Expense saved",
        );
        if (r && edit) return router.push("/trip-expenses");
        if (r) {
          requestId.current = newRequestId();
          setAmount("");
          setNote("");
          setPhoto(null);
          onDone?.();
        }
      }}
    >
      {drivers && (
        <OwnerEntry
          people={drivers}
          personLabel="Driver"
          person={driverId}
          setPerson={setDriverId}
          date={date}
          setDate={setDate}
        />
      )}
      <fieldset className="bk-fieldset">
        <legend>What for?</legend>
        <div className="bk-modes five" role="radiogroup">
          {CATEGORIES.map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={category === k}
              onClick={() => setCategory(k)}
            >
              {label}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="bk-grid2">
        <label>
          Amount (₹)
          <input
            inputMode="decimal"
            className="bk-big-input"
            value={amount}
            onChange={(e) => setAmount(cleanNumber(e.target.value))}
            placeholder="0.00"
          />
        </label>
        <label>
          Note (optional)
          <input
            value={note}
            maxLength={500}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Indian Oil, 5 L"
          />
        </label>
      </div>
      <div className="bk-photo">
        <input
          ref={file}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            try {
              setPhoto(await compress(f));
            } catch {
              setError("Could not read that photo. Try again.");
            }
          }}
        />
        {photo ? (
          <div className="bk-photo-preview">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo} alt="Bill photo" />
            <button
              type="button"
              className="bk-link-button"
              onClick={() => setPhoto(null)}
            >
              <Trash2 size={15} aria-hidden="true" /> Remove photo
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => file.current?.click()}>
            <Camera size={17} aria-hidden="true" /> Add bill photo (optional)
          </button>
        )}
      </div>
      <ErrorLine error={error} />
      <button className="primary bk-save" disabled={busy}>
        {busy ? "Saving…" : "Save expense"}
      </button>
    </form>
  );
}

// ---------- Cash: handover (driver or owner) and advance (owner) ----------
export function CashForm({
  kind,
  driverId,
  max,
  label,
  withDate,
  edit,
}: {
  /** Owner editing an advance or handover (old one kept as "Edited"). */
  edit?: { id: string; amount: string; note: string; date: string };
  kind: "handover" | "giveAdvance";
  driverId?: string;
  max?: number;
  label: string;
  /** Owner only: allow an earlier date (entering from paper). */
  withDate?: boolean;
}) {
  const { send, busy, error } = useBook();
  const requestId = useRef(newRequestId());
  const router = useRouter();
  const [amount, setAmount] = useState(edit?.amount ?? "");
  const [note, setNote] = useState(edit?.note ?? "");
  const [date, setDate] = useState(edit?.date ?? todayIst());
  return (
    <form
      className="bk-inline-form"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await send(
          {
            type: kind,
            requestId: requestId.current,
            ...(edit ? { replaces: edit.id } : {}),
            ...(driverId ? { driverId } : {}),
            amount: Number(amount || 0).toFixed(2),
            note,
            ...(withDate ? { date } : {}),
          },
          edit ? "Entry updated" : kind === "handover" ? "Handover saved" : "Advance saved",
        );
        if (r && edit && driverId) return router.push(`/drivers/${driverId}`);
        if (r) {
          requestId.current = newRequestId();
          setAmount("");
          setNote("");
        }
      }}
    >
      <label>
        {label}
        <input
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(cleanNumber(e.target.value))}
          placeholder={max !== undefined ? `Up to ${rupees(max)}` : "0.00"}
        />
      </label>
      {withDate && (
        <label>
          Date
          <input
            type="date"
            value={date}
            max={todayIst()}
            onChange={(e) => setDate(e.target.value || todayIst())}
          />
        </label>
      )}
      <label>
        Note (optional)
        <input
          value={note}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <button className="primary" disabled={busy || !(Number(amount) > 0)}>
        {busy ? "Saving…" : "Save"}
      </button>
      <ErrorLine error={error} />
    </form>
  );
}

export function ConfirmByShop({ id }: { id: string }) {
  const { send, busy } = useBook();
  const confirm = useConfirm();
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        if (
          await confirm({
            title: "Mark as confirmed by the shop?",
            body: "Use this when the shop owner said the receipt is correct by phone or in person.",
            confirmLabel: "Yes, shop confirmed",
          })
        )
          await send({ type: "confirmReceipt", id }, "Receipt confirmed");
      }}
    >
      <Check size={16} aria-hidden="true" /> Shop confirmed (by phone)
    </button>
  );
}

export function ConfirmHandover({
  id,
  amount,
  driver,
}: {
  id: string;
  amount: string;
  driver: string;
}) {
  const { send, busy } = useBook();
  const confirm = useConfirm();
  return (
    <button
      type="button"
      className="primary"
      disabled={busy}
      onClick={async () => {
        if (
          await confirm({
            title: `Received ${rupees(Number(amount))} from ${driver}?`,
            body: "Confirm only after counting the cash. It will come off the driver's cash in hand.",
            confirmLabel: "Yes, received",
          })
        )
          await send({ type: "confirmHandover", id }, "Handover confirmed");
      }}
    >
      <Check size={16} aria-hidden="true" /> Received
    </button>
  );
}

// ---------- Change a saved receipt's rate (owner) ----------
export function ChangeRate({
  id,
  kg,
  rate,
  paid,
}: {
  id: string;
  kg: string;
  rate: string;
  paid: number;
}) {
  const { send, busy, error } = useBook();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(rate);
  const [requestId] = useState(newRequestId);
  const total = Math.round(Number(kg) * Number(value || 0) * 100) / 100;
  if (!open)
    return (
      <button
        type="button"
        className="bk-link-button"
        onClick={() => setOpen(true)}
      >
        Change rate
      </button>
    );
  return (
    <form
      className="bk-inline-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await send<{ id: string; number: string }>(
          {
            type: "changeReceiptRate",
            id,
            requestId,
            rate: Number(value).toFixed(2),
          },
          "Rate changed",
        );
        if (r) router.push(`/receipts/${r.id}`);
      }}
    >
      <label>
        New rate (₹ per kg)
        <input
          autoFocus
          inputMode="decimal"
          value={value}
          onChange={(e) => setValue(cleanNumber(e.target.value))}
        />
      </label>
      {Number(value) > 0 && (
        <p className="muted">
          New total {rupees(total)}
          {paid > 0 && ` · balance ${rupees(Math.max(total - paid, 0))}`}
        </p>
      )}
      <div className="action-row">
        <button type="button" onClick={() => setOpen(false)}>
          Keep it
        </button>
        <button
          className="primary"
          disabled={
            busy || !(Number(value) > 0) || Number(value) === Number(rate)
          }
        >
          Save new rate
        </button>
      </div>
      <ErrorLine error={error} />
    </form>
  );
}

// ---------- Cancel with a reason (owner) ----------
export function CancelControl({
  type,
  id,
  what,
}: {
  type:
    | "cancelReceipt"
    | "cancelDuePayment"
    | "cancelExpense"
    | "cancelCash"
    | "cancelSalaryEntry"
    | "cancelPurchase"
    | "cancelBusinessExpense";
  id: string;
  what: string;
}) {
  const { send, busy, error } = useBook();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  if (!open)
    return (
      <button
        type="button"
        className="bk-link-button danger"
        onClick={() => setOpen(true)}
      >
        Delete {what}
      </button>
    );
  return (
    <form
      className="bk-inline-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (
          await send(
            { type, id, reason: reason.trim() || "Deleted by owner" },
            `${what[0].toUpperCase() + what.slice(1)} deleted`,
          )
        )
          setOpen(false);
      }}
    >
      <label>
        Why delete this {what}? (optional)
        <input
          autoFocus
          value={reason}
          maxLength={300}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. wrong kg entered"
        />
      </label>
      <div className="action-row">
        <button type="button" onClick={() => setOpen(false)}>
          Keep it
        </button>
        <button
          className="danger-button"
          disabled={
            busy || (reason.trim().length > 0 && reason.trim().length < 3)
          }
        >
          Delete {what}
        </button>
      </div>
      <ErrorLine error={error} />
    </form>
  );
}

// ---------- Shops ----------
export type ShopFormValue = {
  id?: string;
  name: string;
  mobile: string;
  whatsapp: string;
  address: string;
  rate: string;
  openingDue: string;
  active: boolean;
  whatsappConsent: boolean;
  traderId?: string;
  weeklyBill?: boolean;
};
export function ShopForm({
  initial,
  admin,
  onDone,
  traders = [],
  traderId,
}: {
  initial?: ShopFormValue;
  admin: boolean;
  onDone?: (id: string) => void;
  /** Owner only: traders this shop can belong to. */
  traders?: { id: string; name: string }[];
  /** New shop for this trader. */
  traderId?: string;
}) {
  const { send, busy, error } = useBook();
  const [v, setV] = useState<ShopFormValue>(
    initial ?? {
      name: "",
      mobile: "",
      whatsapp: "",
      address: "",
      rate: "",
      openingDue: "",
      active: true,
      whatsappConsent: true,
      traderId: traderId ?? "",
      weeklyBill: false,
    },
  );
  const set = (k: keyof ShopFormValue, val: string | boolean) =>
    setV((s) => ({ ...s, [k]: val }));
  const editing = !!initial?.id;
  const confirm = useConfirm();
  const router = useRouter();
  return (
    <form
      className="bk-form"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await send<{ id: string }>(
          editing
            ? {
                type: "updateShop",
                id: initial!.id,
                name: v.name,
                mobile: v.mobile,
                whatsapp: v.whatsapp,
                address: v.address,
                openingDue: Number(v.openingDue || 0).toFixed(2),
                active: v.active,
                whatsappConsent: v.whatsappConsent,
                ...(admin
                  ? { traderId: v.traderId || null, weeklyBill: !!v.weeklyBill }
                  : {}),
              }
            : {
                type: "createShop",
                name: v.name,
                mobile: v.mobile,
                whatsapp: v.whatsapp,
                address: v.address,
                ...(Number(v.rate) > 0
                  ? { rate: Number(v.rate).toFixed(2) }
                  : {}),
                openingDue: Number(admin ? v.openingDue || 0 : 0).toFixed(2),
                whatsappConsent: v.whatsappConsent,
                ...(admin
                  ? { traderId: v.traderId || null, weeklyBill: !!v.weeklyBill }
                  : {}),
              },
          editing ? "Shop updated" : "Shop added",
        );
        if (r) onDone?.(r.id);
      }}
    >
      <div className="bk-grid2">
        <label>
          Shop name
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
            onChange={(e) =>
              set("mobile", e.target.value.replace(/[^0-9+]/g, ""))
            }
            placeholder="10-digit number"
          />
        </label>
        <label>
          WhatsApp number (if different)
          <input
            inputMode="tel"
            value={v.whatsapp}
            maxLength={16}
            onChange={(e) =>
              set("whatsapp", e.target.value.replace(/[^0-9+]/g, ""))
            }
            placeholder="Same as mobile"
          />
        </label>
        {!editing && (
          <label>
            Rate (₹ per kg, optional)
            <input
              inputMode="decimal"
              value={v.rate}
              onChange={(e) => set("rate", cleanNumber(e.target.value))}
              placeholder="Leave blank: enter it on each receipt"
            />
          </label>
        )}
        {admin && (
          <label>
            Old due before using the app (₹)
            <input
              inputMode="decimal"
              value={v.openingDue}
              onChange={(e) => set("openingDue", cleanNumber(e.target.value))}
              placeholder="0.00"
            />
          </label>
        )}
        {admin && traders.length > 0 && (
          <label>
            Trader (optional)
            <select
              value={v.traderId ?? ""}
              onChange={(e) => set("traderId", e.target.value)}
            >
              <option value="">No trader – shop pays itself</option>
              {traders.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="bk-span2">
          Address (optional)
          <input
            value={v.address}
            maxLength={300}
            onChange={(e) => set("address", e.target.value)}
          />
        </label>
      </div>
      <label className="bk-check">
        <input
          type="checkbox"
          checked={v.whatsappConsent}
          onChange={(e) => set("whatsappConsent", e.target.checked)}
        />
        Shop agreed to get receipts on WhatsApp
      </label>
      {admin && (
        <label className="bk-check">
          <input
            type="checkbox"
            checked={!!v.weeklyBill}
            onChange={(e) => set("weeklyBill", e.target.checked)}
          />
          Pays weekly (show in Weekly bills)
        </label>
      )}
      <ErrorLine error={error} />
      <button className="primary bk-save" disabled={busy}>
        {busy ? "Saving…" : editing ? "Save changes" : "Add shop"}
      </button>
      {editing && (
        <button
          type="button"
          className={v.active ? "bk-link-button danger" : "bk-link-button"}
          disabled={busy}
          onClick={async () => {
            const active = !initial!.active;
            if (
              !(await confirm({
                title: active
                  ? `Restore ${initial!.name}?`
                  : `Delete ${initial!.name}?`,
                body: active
                  ? "The shop comes back in your lists and on new receipts."
                  : "The shop is removed from your lists and new receipts. Its past receipts and payments stay in your totals.",
                confirmLabel: active ? "Restore shop" : "Delete shop",
                tone: active ? "default" : "danger",
              }))
            )
              return;
            const ok = await send(
              {
                type: "updateShop",
                id: initial!.id,
                name: initial!.name,
                mobile: initial!.mobile,
                whatsapp: initial!.whatsapp,
                address: initial!.address,
                openingDue: Number(initial!.openingDue || 0).toFixed(2),
                active,
                whatsappConsent: initial!.whatsappConsent,
              },
              active ? "Shop restored" : "Shop deleted",
            );
            if (ok && !active) router.push("/shops");
          }}
        >
          {v.active ? "Delete shop" : "Restore shop"}
        </button>
      )}
    </form>
  );
}

export function RateForm({
  customerId,
  current,
}: {
  customerId: string;
  current: string | null;
}) {
  const { send, busy, error } = useBook();
  const [rate, setRate] = useState(current ?? "");
  return (
    <form
      className="bk-inline-form"
      onSubmit={async (e) => {
        e.preventDefault();
        await send(
          { type: "setRate", customerId, rate: Number(rate || 0).toFixed(2) },
          "Rate updated",
        );
      }}
    >
      <label>
        New rate (₹ per kg)
        <input
          inputMode="decimal"
          value={rate}
          onChange={(e) => setRate(cleanNumber(e.target.value))}
        />
      </label>
      <button
        className="primary"
        disabled={
          busy || !(Number(rate) > 0) || Number(rate) === Number(current)
        }
      >
        Update rate
      </button>
      <ErrorLine error={error} />
    </form>
  );
}

// ---------- Drivers ----------
export function DriverForm() {
  const { send, busy, error } = useBook();
  const empty = { name: "", email: "", password: "" };
  const [v, setV] = useState(empty);
  const [login, setLogin] = useState(false);
  return (
    <form
      className="bk-form"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await send(
          {
            type: "addDriver",
            name: v.name,
            ...(login ? { email: v.email, password: v.password } : {}),
          },
          login ? "Driver login created" : "Driver added",
        );
        if (ok) {
          setV(empty);
          setLogin(false);
        }
      }}
    >
      <label>
        Driver name
        <input
          value={v.name}
          maxLength={100}
          onChange={(e) => setV({ ...v, name: e.target.value })}
        />
      </label>
      <p className="muted">
        You enter his receipts, expenses and cash yourself. He does not need to
        use the app.
      </p>
      <label className="bk-check">
        <input
          type="checkbox"
          checked={login}
          onChange={(e) => setLogin(e.target.checked)}
        />
        Give him a login (only if he will use the app on his own phone)
      </label>
      {login && (
        <div className="bk-grid2">
          <label>
            Login email
            <input
              type="email"
              value={v.email}
              onChange={(e) => setV({ ...v, email: e.target.value })}
              placeholder="driver@example.com"
            />
          </label>
          <label>
            Password (12+ characters; tell the driver)
            <input
              type="text"
              autoComplete="new-password"
              value={v.password}
              onChange={(e) => setV({ ...v, password: e.target.value })}
            />
          </label>
        </div>
      )}
      <ErrorLine error={error} />
      <button className="primary" disabled={busy}>
        {busy ? "Saving…" : login ? "Create driver login" : "Add driver"}
      </button>
    </form>
  );
}
export function DriverActive({
  id,
  active,
  name,
  hasLogin = true,
}: {
  id: string;
  active: boolean;
  name: string;
  /** Drivers without a login are just marked as left / working again. */
  hasLogin?: boolean;
}) {
  const { send, busy } = useBook();
  const confirm = useConfirm();
  return (
    <button
      type="button"
      className={active ? "bk-link-button danger" : "bk-link-button"}
      disabled={busy}
      onClick={async () => {
        if (
          await confirm({
            title: hasLogin
              ? active
                ? `Turn off ${name}'s login?`
                : `Turn on ${name}'s login?`
              : active
                ? `Mark ${name} as left?`
                : `Mark ${name} as working again?`,
            body: hasLogin
              ? active
                ? "They will be signed out and cannot log in. Their records stay."
                : "They can log in again."
              : active
                ? "He will not be listed for new receipts. His records stay."
                : "He will be listed for new receipts again.",
            confirmLabel: hasLogin
              ? active
                ? "Turn off"
                : "Turn on"
              : active
                ? "Mark as left"
                : "Working again",
            tone: active ? "danger" : "default",
          })
        )
          await send({ type: "setDriverActive", id, active: !active }, "Saved");
      }}
    >
      {hasLogin
        ? active
          ? "Turn off login"
          : "Turn on login"
        : active
          ? "Mark as left"
          : "Working again"}
    </button>
  );
}
