"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { UserX, UserCheck } from "lucide-react";
import { cleanNumber, newRequestId, rupees, useBook } from "./client";
import { todayIst } from "./owner-entry";
import { UpiQr } from "./upi-qr";
import type { Settings } from "@/lib/book/queries";
import { ROLE_LABEL, SALARY_LABEL } from "@/lib/book/labels";

const ErrorLine = ({ error }: { error: string | null }) =>
  error ? (
    <p className="form-error" role="alert">
      {error}
    </p>
  ) : null;

// ---------- Receipt settings ----------
const THEMES = [
  { id: "red", label: "Red" },
  { id: "green", label: "Green" },
  { id: "blue", label: "Blue" },
  { id: "orange", label: "Orange" },
  { id: "black", label: "Black" },
];
export function SettingsForm({ initial }: { initial: Settings }) {
  const { send, busy, error } = useBook();
  const [v, setV] = useState<Settings>(initial);
  const set = <K extends keyof Settings>(k: K, val: Settings[K]) =>
    setV((s) => ({ ...s, [k]: val }));
  const text = (
    k: keyof Settings,
    label: string,
    opts: {
      max?: number;
      placeholder?: string;
      upper?: boolean;
      inputMode?: "numeric" | "tel" | "email";
      hint?: string;
    } = {},
  ) => (
    <label>
      {label}
      <input
        value={String(v[k])}
        maxLength={opts.max ?? 100}
        inputMode={opts.inputMode}
        placeholder={opts.placeholder}
        autoCapitalize={opts.upper ? "characters" : undefined}
        onChange={(e) =>
          set(
            k,
            (opts.upper
              ? e.target.value.toUpperCase()
              : e.target.value) as never,
          )
        }
      />
      {opts.hint && <small className="muted">{opts.hint}</small>}
    </label>
  );
  return (
    <form
      className="bk-form"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        await send({ type: "saveSettings", ...v }, "Settings saved");
      }}
    >
      <fieldset className="bk-fieldset">
        <legend>On top of every receipt</legend>
        {text("businessName", "Business name")}
        {text("tagline", "Line under the name (on bills)", {
          placeholder: "Wholesale and retail chicken supplier",
        })}
        {text("address", "Address", { max: 300 })}
        {text("phone", "Phone numbers", {
          max: 40,
          inputMode: "tel",
          placeholder: "e.g. 9876543210, 9123456780",
        })}
      </fieldset>

      <fieldset className="bk-fieldset">
        <legend>UPI QR (shops scan to pay you)</legend>
        {text("upiId", "UPI ID of your bank account", {
          max: 120,
          placeholder: "e.g. skchicken@axisbank",
          hint: "Ask your bank for the UPI ID of the current account. Money goes straight to the bank, with no app fees.",
        })}
        {text("upiName", "Name shown in the UPI app", {
          placeholder: "e.g. SK CHICKEN",
        })}
        <label className="bk-check">
          <input
            type="checkbox"
            checked={v.showUpiQr}
            onChange={(e) => set("showUpiQr", e.target.checked)}
          />
          Show the UPI QR on receipts and when collecting money
        </label>
        {v.showUpiQr && !v.upiId.trim() && (
          <p className="form-error" role="alert">
            Enter your UPI ID above, or untick this. Settings cannot be saved
            with the QR on and no UPI ID.
          </p>
        )}
        {v.upiId && /^[^@\s]{2,}@[^@\s]{2,}$/.test(v.upiId) && (
          <details className="bk-more">
            <summary>Test the QR (₹1)</summary>
            <UpiQr
              payee={{ upiId: v.upiId, name: v.upiName || v.businessName }}
              amount={1}
              note="Test"
              caption="Scan from your own phone to check it opens your account"
            />
          </details>
        )}
      </fieldset>

      <fieldset className="bk-fieldset">
        <legend>Bank details on receipts</legend>
        <label className="bk-check">
          <input
            type="checkbox"
            checked={v.showBank}
            onChange={(e) => set("showBank", e.target.checked)}
          />
          Print bank details on receipts
        </label>
        {v.showBank && !(v.accountNumber.trim() && v.ifsc.trim()) && (
          <p className="form-error" role="alert">
            Enter the account number and IFSC below, or untick this.
          </p>
        )}
        <div className="bk-grid2">
          {text("accountName", "Account name")}
          {text("bankName", "Bank name", { placeholder: "e.g. Axis Bank" })}
          {text("accountNumber", "Account number", {
            max: 20,
            inputMode: "numeric",
          })}
          {text("ifsc", "IFSC", { max: 11, upper: true })}
        </div>
      </fieldset>

      <fieldset className="bk-fieldset">
        <legend>Look of the receipt</legend>
        <div className="bk-themes" role="radiogroup" aria-label="Colour">
          {THEMES.map((t) => (
            <label key={t.id} className="bk-theme" data-rc={t.id}>
              <input
                type="radio"
                name="theme"
                checked={v.theme === t.id}
                onChange={() => set("theme", t.id)}
              />
              <span className="bk-swatch" aria-hidden="true" />
              {t.label}
            </label>
          ))}
        </div>
        <label>
          Delivery terms, on each delivery receipt (one per line)
          <textarea
            rows={3}
            maxLength={500}
            value={v.footer}
            onChange={(e) => set("footer", e.target.value)}
            placeholder="Please check weight and quantity at delivery."
          />
        </label>
        <label>
          Payment terms, on every bill (one per line)
          <textarea
            rows={4}
            maxLength={800}
            value={v.paymentTerms}
            onChange={(e) => set("paymentTerms", e.target.value)}
            placeholder="Payment is due within 3 days of the bill date."
          />
        </label>
      </fieldset>

      <ErrorLine error={error} />
      <button className="primary" disabled={busy}>
        {busy ? "Saving…" : "Save settings"}
      </button>
    </form>
  );
}

// ---------- Staff ----------
export type StaffValue = {
  id?: string;
  name: string;
  role: string;
  mobile: string;
  monthlySalary: string;
  absentCut: string;
  joinedOn: string;
  userId: string;
  active: boolean;
};
export function StaffForm({
  initial,
  logins,
  onDone,
}: {
  initial?: StaffValue;
  /** Driver logins that can be linked (so his receipts and salary match). */
  logins: { id: string; name: string }[];
  onDone?: (id: string) => void;
}) {
  const { send, busy, error } = useBook();
  const [v, setV] = useState<StaffValue>(
    initial ?? {
      name: "",
      role: "DRIVER",
      mobile: "",
      monthlySalary: "",
      absentCut: "",
      joinedOn: todayIst(),
      userId: "",
      active: true,
    },
  );
  const set = <K extends keyof StaffValue>(k: K, val: StaffValue[K]) =>
    setV((s) => ({ ...s, [k]: val }));
  const editing = !!initial?.id;
  // New drivers are also added as drivers for receipts (no login needed).
  const [asDriver, setAsDriver] = useState(true);
  return (
    <form
      className="bk-form"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        const base = {
          name: v.name,
          role: v.role,
          mobile: v.mobile,
          monthlySalary: Number(v.monthlySalary || 0).toFixed(2),
          absentCut: Number(v.absentCut || 0).toFixed(2),
          joinedOn: v.joinedOn,
          userId: v.userId,
        };
        const r = await send<{ id: string }>(
          editing
            ? {
                type: "updateStaff",
                id: initial!.id,
                active: v.active,
                ...base,
              }
            : {
                type: "addStaff",
                ...base,
                asDriver: v.role === "DRIVER" && !v.userId && asDriver,
              },
          editing ? "Saved" : "Staff added",
        );
        if (r) {
          if (!editing)
            setV((s) => ({
              ...s,
              name: "",
              mobile: "",
              monthlySalary: "",
              absentCut: "",
            }));
          onDone?.(r.id);
        }
      }}
    >
      <div className="bk-grid2">
        <label>
          Name
          <input
            value={v.name}
            maxLength={100}
            onChange={(e) => set("name", e.target.value)}
          />
        </label>
        <label>
          Work
          <select value={v.role} onChange={(e) => set("role", e.target.value)}>
            {Object.entries(ROLE_LABEL).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Monthly salary (₹)
          <input
            inputMode="decimal"
            value={v.monthlySalary}
            onChange={(e) => set("monthlySalary", cleanNumber(e.target.value))}
            placeholder="e.g. 15000"
          />
        </label>
        <label>
          Cut per absent day (₹)
          <input
            inputMode="decimal"
            value={v.absentCut}
            onChange={(e) => set("absentCut", cleanNumber(e.target.value))}
            placeholder="e.g. 500"
          />
        </label>
        <label>
          Mobile (optional)
          <input
            inputMode="tel"
            value={v.mobile}
            maxLength={16}
            onChange={(e) =>
              set("mobile", e.target.value.replace(/[^0-9+]/g, ""))
            }
          />
        </label>
        <label>
          Joined on
          <input
            type="date"
            value={v.joinedOn}
            max={todayIst()}
            onChange={(e) => set("joinedOn", e.target.value)}
          />
        </label>
        {(logins.length > 0 || v.userId) && (
          <label>
            Link to an existing driver (optional)
            <select
              value={v.userId}
              onChange={(e) => set("userId", e.target.value)}
            >
              <option value="">None</option>
              {logins.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {!editing && v.role === "DRIVER" && !v.userId && (
        <label className="bk-check">
          <input
            type="checkbox"
            checked={asDriver}
            onChange={(e) => setAsDriver(e.target.checked)}
          />
          Also add him as a driver for receipts and expenses
        </label>
      )}
      {editing && (
        <label className="bk-check">
          <input
            type="checkbox"
            checked={v.active}
            onChange={(e) => set("active", e.target.checked)}
          />
          Still working here
        </label>
      )}
      <ErrorLine error={error} />
      <button className="primary" disabled={busy}>
        {busy ? "Saving…" : editing ? "Save changes" : "Add staff"}
      </button>
    </form>
  );
}

// ---------- Absent / present for one day ----------
export function AbsentToggle({
  staffId,
  name,
  date,
  absent,
}: {
  staffId: string;
  name: string;
  date: string;
  absent: boolean;
}) {
  const { send, busy } = useBook();
  return (
    <button
      type="button"
      className={"bk-attend " + (absent ? "absent" : "present")}
      aria-pressed={absent}
      aria-label={`${name}: ${absent ? "absent, tap to mark present" : "present, tap to mark absent"}`}
      disabled={busy}
      onClick={() =>
        send(
          { type: "setAbsent", staffId, date, absent: !absent },
          absent ? `${name} marked present` : `${name} marked absent`,
        )
      }
    >
      {absent ? (
        <>
          <UserX size={16} aria-hidden="true" /> Absent
        </>
      ) : (
        <>
          <UserCheck size={16} aria-hidden="true" /> Present
        </>
      )}
    </button>
  );
}

// ---------- Salary entries ----------
export function SalaryEntryForm({
  staffId,
  month,
  balance,
  edit,
}: {
  /** Editing an entry (old one kept as "Edited"). */
  edit?: { id: string; kind: string; amount: string; date: string; note: string };
  staffId: string;
  month: string;
  balance: number;
}) {
  const router = useRouter();
  const { send, busy, error } = useBook();
  const requestId = useRef(newRequestId());
  const [kind, setKind] = useState(edit?.kind ?? "ADVANCE");
  const [amount, setAmount] = useState(edit?.amount ?? "");
  const [date, setDate] = useState(edit?.date ?? todayIst());
  const [note, setNote] = useState(edit?.note ?? "");
  return (
    <form
      className="bk-form"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await send(
          {
            type: "addSalaryEntry",
            requestId: requestId.current,
            ...(edit ? { replaces: edit.id } : {}),
            staffId,
            kind,
            amount: Number(amount || 0).toFixed(2),
            date,
            month,
            note,
          },
          edit ? "Entry updated" : "Saved",
        );
        if (r && edit) return router.push(`/staff/${staffId}?month=${month}`);
        if (r) {
          requestId.current = newRequestId();
          setAmount("");
          setNote("");
          router.refresh();
        }
      }}
    >
      <div className="bk-modes two" role="radiogroup" aria-label="Type">
        {Object.entries(SALARY_LABEL).map(([id, label]) => (
          <label key={id} className={"bk-mode" + (kind === id ? " on" : "")}>
            <input
              type="radio"
              name="salary-kind"
              checked={kind === id}
              onChange={() => setKind(id)}
            />
            {label}
          </label>
        ))}
      </div>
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
            max={todayIst()}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
      </div>
      {kind === "PAYMENT" && balance > 0 && (
        <button
          type="button"
          className="bk-link-button"
          onClick={() => setAmount(balance.toFixed(2))}
        >
          Pay the full balance {rupees(balance)}
        </button>
      )}
      <label>
        {kind === "DEDUCTION" ? "Why is it cut? (needed)" : "Note (optional)"}
        <input
          value={note}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
          placeholder={
            kind === "DEDUCTION" ? "e.g. 2 kg chicken missing" : "Optional"
          }
        />
      </label>
      <ErrorLine error={error} />
      <button className="primary" disabled={busy}>
        {busy ? "Saving…" : "Save"}
      </button>
    </form>
  );
}

// ---------- One day in the attendance grid / calendar ----------
export function AttendanceCell({
  staffId,
  name,
  date,
  label,
  absent,
}: {
  staffId: string;
  name: string;
  date: string;
  /** Short text inside the cell, e.g. the day number. */
  label: string;
  absent: boolean;
}) {
  const { send, busy } = useBook();
  return (
    <button
      type="button"
      className={"bk-day " + (absent ? "absent" : "present")}
      aria-pressed={absent}
      aria-label={`${name}, ${date}: ${absent ? "absent" : "present"}. Tap to change.`}
      disabled={busy}
      onClick={() =>
        send(
          { type: "setAbsent", staffId, date, absent: !absent },
          `${name}: ${date} marked ${absent ? "present" : "absent"}`,
        )
      }
    >
      <span>{label}</span>
      <small aria-hidden="true">{absent ? "A" : "P"}</small>
    </button>
  );
}
