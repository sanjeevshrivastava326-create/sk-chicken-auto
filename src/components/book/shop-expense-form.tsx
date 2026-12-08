"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, Trash2 } from "lucide-react";
import { cleanNumber, compress, newRequestId, rupees, useBook } from "./client";
import { todayIst } from "./owner-entry";

const VIA = [
  { id: "CASH", label: "Cash" },
  { id: "UPI", label: "UPI" },
  { id: "BANK", label: "Bank" },
];

// Rent, electricity, ice, vehicle, licence, miscellaneous...: one tap on a
// common category (or type any name), amount, how it was paid.
export type ShopExpenseEdit = {
  id: string;
  date: string;
  category: string;
  amount: string;
  paidVia: string;
  vehicle: string;
  note: string;
  hasPhoto: boolean;
};

export function ShopExpenseForm({
  categories,
  edit,
}: {
  categories: string[];
  /** Editing: the expense to correct (saved as a new one, old kept as "Edited"). */
  edit?: ShopExpenseEdit;
}) {
  const router = useRouter();
  const { send, busy, error, setError } = useBook();
  const requestId = useRef(newRequestId());
  const file = useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState(edit?.category ?? "");
  const [amount, setAmount] = useState(edit?.amount ?? "");
  const [via, setVia] = useState(edit?.paidVia ?? "CASH");
  const [date, setDate] = useState(edit?.date ?? todayIst());
  const [vehicle, setVehicle] = useState(edit?.vehicle ?? "");
  const [note, setNote] = useState(edit?.note ?? "");
  const [photo, setPhoto] = useState<string | null>(null);
  const earliest = (() => {
    const d = new Date(todayIst() + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() - 60);
    return d.toISOString().slice(0, 10);
  })();
  const isVehicle = /vehicle|diesel|petrol|tyre/i.test(category);
  return (
    <form
      className="bk-form"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await send(
          {
            type: "addBusinessExpense",
            requestId: requestId.current,
            ...(edit ? { replaces: edit.id } : {}),
            date,
            category,
            amount: Number(amount || 0).toFixed(2),
            paidVia: via,
            vehicle: isVehicle ? vehicle : "",
            note,
            ...(photo ? { photo } : {}),
          },
          edit ? "Expense updated" : "Expense saved",
        );
        if (r && edit) return router.push("/costs");
        if (r) {
          requestId.current = newRequestId();
          setAmount("");
          setNote("");
          setPhoto(null);
          setCategory("");
        }
      }}
    >
      <fieldset className="bk-fieldset">
        <legend>What was it for?</legend>
        <div className="bk-chips" role="group" aria-label="Common expenses">
          {categories.slice(0, 18).map((c) => (
            <button
              key={c}
              type="button"
              className={"bk-chip" + (category === c ? " on" : "")}
              aria-pressed={category === c}
              onClick={() => setCategory(c)}
            >
              {c}
            </button>
          ))}
        </div>
        <label>
          Or type it
          <input
            value={category}
            maxLength={40}
            list="bk-expense-cats"
            onChange={(e) => setCategory(e.target.value)}
            placeholder="e.g. Generator repair"
          />
          <datalist id="bk-expense-cats">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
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
          Date
          <input
            type="date"
            value={date}
            min={earliest}
            max={todayIst()}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
      </div>
      <div className="bk-modes" role="radiogroup" aria-label="Paid by">
        {VIA.map((v) => (
          <label key={v.id} className={"bk-mode" + (via === v.id ? " on" : "")}>
            <input
              type="radio"
              name="paid-via"
              checked={via === v.id}
              onChange={() => setVia(v.id)}
            />
            {v.label}
          </label>
        ))}
      </div>
      {isVehicle && (
        <label className="bk-vehicle">
          Vehicle number (optional)
          <input
            value={vehicle}
            maxLength={20}
            autoCapitalize="characters"
            onChange={(e) => setVehicle(e.target.value.toUpperCase())}
            placeholder="e.g. MH02AB1234"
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
      <input
        ref={file}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          try {
            setPhoto(await compress(f));
          } catch {
            setError("Could not read that photo; take it again");
          }
          e.target.value = "";
        }}
      />
      {photo ? (
        <div className="bk-photo-preview">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photo} alt="Bill photo" />
          <button type="button" onClick={() => setPhoto(null)}>
            <Trash2 size={16} aria-hidden="true" /> Remove photo
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => file.current?.click()}>
          <Camera size={17} aria-hidden="true" /> Add bill photo (optional)
        </button>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <button className="primary" disabled={busy}>
        {busy
          ? "Saving…"
          : `${edit ? "Save changes" : "Save expense"}${Number(amount) > 0 ? " · " + rupees(Number(amount)) : ""}`}
      </button>
    </form>
  );
}
