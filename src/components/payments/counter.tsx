"use client";
import { countedCash } from "@/lib/payments/math";
export type Note = { value: string; count: number };
export function CashCounter({
  values,
  notes,
  onChange,
  declared,
}: {
  values: string[];
  notes: Note[];
  onChange: (n: Note[]) => void;
  declared?: string;
}) {
  let total = "0.00",
    error = "";
  try {
    total = countedCash(notes);
  } catch (e) {
    error = (e as Error).message;
  }
  return (
    <fieldset className="cash-counter">
      <legend>Physical cash denominations</legend>
      <div className="form-grid">
        {values.map((value) => (
          <label key={value}>
            INR {value} notes
            <input
              type="number"
              min="0"
              step="1"
              max="9999999"
              inputMode="numeric"
              aria-label={"INR " + Number(value) + " note count"}
              value={notes.find((n) => n.value === value)?.count ?? 0}
              onChange={(e) =>
                onChange([
                  ...notes.filter((n) => n.value !== value),
                  { value, count: Number(e.target.value) },
                ])
              }
            />
          </label>
        ))}
      </div>
      <p role="status">
        <strong>Counted cash: INR {total}</strong>
        {declared && ` | Declared: INR ${declared}`}
      </p>
      {error ? (
        <p role="alert">{error}</p>
      ) : declared && Number(total) !== Number(declared) ? (
        <p role="alert">
          Counted cash differs from declared amount. Correct the collection
          before saving; handover differences require independent review.
        </p>
      ) : null}
    </fieldset>
  );
}
