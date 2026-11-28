"use client";
import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search, Store } from "lucide-react";
import { Camera, Trash2 } from "lucide-react";
import { SignaturePad } from "./signature-pad";
import { OwnerEntry, todayIst, type Person } from "./owner-entry";
import { UpiQrButton, type Payee } from "./upi-qr";
import {
  cleanNumber,
  compress,
  newRequestId,
  rupees,
  total,
  useBook,
} from "./client";

export type ShopOption = {
  id: string;
  code: string;
  name: string;
  rate: string | null;
  due: string;
  mobile: string;
};
type Mode = "CASH" | "UPI" | "SPLIT" | "LATER";
const MODES: { id: Mode; label: string }[] = [
  { id: "CASH", label: "Cash" },
  { id: "UPI", label: "UPI" },
  { id: "SPLIT", label: "Cash + UPI" },
  { id: "LATER", label: "Pay later" },
];

export function ReceiptForm({
  shops,
  initialShopId,
  people,
  initialDriverId,
  payee = null,
}: {
  shops: ShopOption[];
  initialShopId?: string;
  /** UPI ID from settings, for the QR the shop scans. */
  payee?: Payee | null;
  /** Owner only: drivers (and the owner) a receipt can be entered for. */
  people?: Person[];
  initialDriverId?: string;
}) {
  const admin = !!people;
  const [driverId, setDriverId] = useState(
    initialDriverId ?? people?.[0]?.id ?? "",
  );
  const [date, setDate] = useState(todayIst());
  const [paper, setPaper] = useState(false);
  const [paperPhoto, setPaperPhoto] = useState<string | null>(null);
  const paperFile = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const { send, busy, error } = useBook();
  const requestId = useRef(newRequestId());
  const [shopId, setShopId] = useState(initialShopId ?? "");
  const [q, setQ] = useState("");
  const shop = shops.find((s) => s.id === shopId);
  const [kg, setKg] = useState("");
  const [rate, setRate] = useState(shop?.rate ?? "");
  const [mode, setMode] = useState<Mode>("CASH");
  const [cash, setCash] = useState("");
  const [upi, setUpi] = useState("");
  const [upiRef, setUpiRef] = useState("");
  const [signedBy, setSignedBy] = useState("");
  const [signature, setSignature] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [vehicle, setVehicle] = useState("");
  const [touched, setTouched] = useState(false);

  const amount = total(kg, rate);
  // Amounts default to the full total until the driver types something else.
  const cashN =
    mode === "CASH"
      ? cash === ""
        ? amount
        : Number(cash)
      : mode === "SPLIT"
        ? Number(cash || 0)
        : 0;
  const upiN =
    mode === "UPI"
      ? upi === ""
        ? amount
        : Number(upi)
      : mode === "SPLIT"
        ? upi === ""
          ? Math.max(0, Math.round((amount - cashN) * 100) / 100)
          : Number(upi)
        : 0;
  const paid = Math.round((cashN + upiN) * 100) / 100;
  const due = Math.round((amount - paid) * 100) / 100;
  const dueAfter = Number(shop?.due ?? 0) + due;
  const [birds, setBirds] = useState("");

  const matches = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (
      t
        ? shops.filter(
            (s) =>
              s.name.toLowerCase().includes(t) ||
              s.mobile.includes(t) ||
              s.code.toLowerCase() === t,
          )
        : shops
    ).slice(0, 40);
  }, [q, shops]);

  const problems = [
    !shop && "Choose the shop",
    !(Number(kg) > 0) && "Enter kg",
    !(Number(rate) > 0) && "Enter the rate",
    due < 0 && "Paid is more than the total",
    !signedBy.trim() && "Enter who signed",
    !signature && !paper && "Shop owner must sign",
  ].filter(Boolean) as string[];

  async function save() {
    setTouched(true);
    if (problems.length || !shop) return;
    const r = await send<{ id: string; number: string }>(
      {
        type: "createReceipt",
        requestId: requestId.current,
        customerId: shop.id,
        kg,
        rate: Number(rate).toFixed(2),
        cash: cashN.toFixed(2),
        upi: upiN.toFixed(2),
        upiRef: upiN > 0 ? upiRef : "",
        ...(paper ? { paperSigned: true } : { signature }),
        ...(paper && paperPhoto ? { paperPhoto } : {}),
        ...(admin ? { driverId, date } : {}),
        signedBy,
        vehicle,
        ...(birds ? { birds: Number(birds) } : {}),
        note,
      },
      "Receipt saved",
    );
    if (r) router.push(`/receipts/${r.id}?saved=1`);
  }

  if (!shop)
    return (
      <>
        {admin && (
          <OwnerEntry
            people={people!}
            personLabel="Driver"
            person={driverId}
            setPerson={setDriverId}
            date={date}
            setDate={setDate}
          />
        )}
        <section className="bk-card" aria-labelledby="pick-shop">
          <h2 id="pick-shop" className="bk-step">
            <span>1</span> Which shop?
          </h2>
          <label className="bk-search">
            <span className="sr-only">Search shops</span>
            <Search size={18} aria-hidden="true" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Type shop name or mobile"
              autoComplete="off"
            />
          </label>
          <ul className="bk-pick" aria-label="Shops">
            {matches.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => {
                    setShopId(s.id);
                    setRate(s.rate ?? "");
                  }}
                >
                  <Store size={18} aria-hidden="true" />
                  <span className="bk-pick-name">{s.name}</span>
                  <span className="bk-pick-meta">
                    {s.rate ? `₹${s.rate}/kg` : "No rate"}
                    {Number(s.due) > 0 && (
                      <em className="bk-due"> · Due {rupees(Number(s.due))}</em>
                    )}
                  </span>
                </button>
              </li>
            ))}
            {!matches.length && (
              <li className="bk-empty">
                No shop found. <Link href="/shops?new=1">Add a new shop</Link>
              </li>
            )}
          </ul>
        </section>
      </>
    );

  return (
    <form
      className="bk-form"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      noValidate
    >
      {admin && (
        <OwnerEntry
          people={people!}
          personLabel="Driver"
          person={driverId}
          setPerson={setDriverId}
          date={date}
          setDate={setDate}
        />
      )}
      <section className="bk-card">
        <div className="bk-shop-chip">
          <Store size={18} aria-hidden="true" />
          <div>
            <strong>{shop.name}</strong>
            <small>
              {shop.mobile}
              {Number(shop.due) > 0 && ` · Old due ${rupees(Number(shop.due))}`}
            </small>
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
            Weight (kg)
            <input
              inputMode="decimal"
              autoFocus
              value={kg}
              onChange={(e) => setKg(cleanNumber(e.target.value, 3))}
              placeholder="0.000"
              aria-invalid={touched && !(Number(kg) > 0)}
              className="bk-big-input"
            />
          </label>
          <label>
            Today&apos;s rate (₹ per kg)
            <input
              inputMode="decimal"
              value={rate}
              onChange={(e) => setRate(cleanNumber(e.target.value))}
              onFocus={(e) => e.currentTarget.select()}
              placeholder="0.00"
              aria-invalid={touched && !(Number(rate) > 0)}
              className="bk-big-input"
            />
          </label>
          <label>
            No. of birds (optional)
            <input
              inputMode="numeric"
              value={birds}
              onChange={(e) =>
                setBirds(e.target.value.replace(/[^0-9]/g, "").slice(0, 7))
              }
              placeholder="e.g. 160"
            />
          </label>
        </div>
        {shop.rate && (
          <p className="muted bk-rate-hint">
            Last rate for {shop.name}: ₹{shop.rate}. Change it if today&apos;s
            rate is different.
          </p>
        )}
        <div className="bk-total" aria-live="polite">
          <span>Total</span>
          <strong>{rupees(amount)}</strong>
        </div>
      </section>

      <section className="bk-card" aria-labelledby="pay-title">
        <h2 id="pay-title" className="bk-step">
          How did the shop pay?
        </h2>
        <div className="bk-modes" role="radiogroup" aria-labelledby="pay-title">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={mode === m.id}
              onClick={() => {
                setMode(m.id);
                setCash("");
                setUpi("");
              }}
            >
              {m.label}
            </button>
          ))}
        </div>
        {(mode === "CASH" || mode === "SPLIT") && (
          <label>
            Cash received (₹)
            <input
              inputMode="decimal"
              value={mode === "CASH" && cash === "" ? amount.toFixed(2) : cash}
              onChange={(e) => setCash(cleanNumber(e.target.value))}
              placeholder="0.00"
            />
          </label>
        )}
        {(mode === "UPI" || mode === "SPLIT") && (
          <div className="bk-grid2">
            <label>
              UPI received (₹)
              <input
                inputMode="decimal"
                value={upi === "" ? upiN.toFixed(2) : upi}
                onChange={(e) => setUpi(cleanNumber(e.target.value))}
                placeholder="0.00"
              />
            </label>
            <label>
              UPI ref (optional)
              <input
                value={upiRef}
                maxLength={60}
                onChange={(e) => setUpiRef(e.target.value)}
                placeholder="Last 4–6 digits"
              />
            </label>
          </div>
        )}
        {(mode === "UPI" || mode === "SPLIT") && (
          <UpiQrButton
            payee={payee}
            amount={upiN}
            note={`${shop.name} chicken ${kg || 0} kg`}
          />
        )}
        <dl className="bk-sum">
          <div>
            <dt>Paid now</dt>
            <dd>{rupees(paid)}</dd>
          </div>
          <div className={due > 0 ? "warn" : ""}>
            <dt>Added to due</dt>
            <dd>{rupees(Math.max(due, 0))}</dd>
          </div>
          <div>
            <dt>Shop&apos;s total due</dt>
            <dd>{rupees(dueAfter)}</dd>
          </div>
        </dl>
        {due < 0 && <p className="form-error">Paid is more than the total.</p>}
      </section>

      <section className="bk-card">
        <label>
          Signed by
          <input
            value={signedBy}
            maxLength={80}
            onChange={(e) => setSignedBy(e.target.value)}
            placeholder="Shop owner's name"
            aria-invalid={touched && !signedBy.trim()}
          />
        </label>
        {admin && (
          <div
            className="bk-modes two"
            role="radiogroup"
            aria-label="How was it signed?"
          >
            <button
              type="button"
              role="radio"
              aria-checked={!paper}
              onClick={() => setPaper(false)}
            >
              Sign on this phone
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={paper}
              onClick={() => setPaper(true)}
            >
              Signed on paper
            </button>
          </div>
        )}
        {paper ? (
          <div className="bk-photo">
            <input
              ref={paperFile}
              type="file"
              accept="image/*"
              capture="environment"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) setPaperPhoto(await compress(f).catch(() => null));
              }}
            />
            {paperPhoto ? (
              <div className="bk-photo-preview">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={paperPhoto} alt="Paper receipt photo" />
                <button
                  type="button"
                  className="bk-link-button"
                  onClick={() => setPaperPhoto(null)}
                >
                  <Trash2 size={15} aria-hidden="true" /> Remove photo
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => paperFile.current?.click()}>
                <Camera size={17} aria-hidden="true" /> Add photo of the paper
                receipt (optional)
              </button>
            )}
          </div>
        ) : (
          <SignaturePad onChange={setSignature} />
        )}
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
        <details className="bk-more">
          <summary>Add a note</summary>
          <textarea
            rows={2}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional"
          />
        </details>
      </section>

      <div className="bk-savebar">
        {touched && problems.length > 0 && (
          <p className="form-error" role="alert">
            {problems.join(" · ")}
          </p>
        )}
        {error && !problems.length && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button className="primary bk-save" disabled={busy}>
          {busy ? "Saving…" : `Save receipt · ${rupees(amount)}`}
        </button>
      </div>
    </form>
  );
}
