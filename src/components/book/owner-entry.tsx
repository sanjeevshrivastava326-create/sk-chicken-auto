"use client";

export type Person = { id: string; name: string };

const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
    new Date(),
  );
const daysAgo = (n: number) => {
  const d = new Date(today() + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};

// Owner only: whose record this is and which day, for entering from the
// paper book or for a driver who cannot type.
export function OwnerEntry({
  people,
  personLabel,
  person,
  setPerson,
  date,
  setDate,
}: {
  people: Person[];
  personLabel: string;
  person: string;
  setPerson: (v: string) => void;
  date: string;
  setDate: (v: string) => void;
}) {
  return (
    <section className="bk-card bk-owner-entry" aria-label="Entering for">
      <div className="bk-grid2">
        <label>
          {personLabel}
          <select value={person} onChange={(e) => setPerson(e.target.value)}>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Date
          <input
            type="date"
            value={date}
            max={today()}
            min={daysAgo(60)}
            onChange={(e) => setDate(e.target.value || today())}
          />
        </label>
      </div>
    </section>
  );
}
export const todayIst = today;
