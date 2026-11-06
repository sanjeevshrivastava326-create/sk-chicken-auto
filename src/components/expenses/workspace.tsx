"use client";
import { useState } from "react";
import { PageHeader, SectionNav } from "@/ui/kit";
import { titleFor } from "@/lib/titles";
import {
  CommandForm,
  DataTable,
  JsonHistory,
  useResource,
} from "../trading/common";
import { rows, obj, str, type Row } from "../trading/types";
import {
  txt,
  date,
  select,
  reasons,
  Status,
  Reverse,
} from "../payments/common";
import { CashCounter, type Note } from "../payments/counter";
const endpoint = "/api/expenses/commands";
function Draft({
  catalog,
  reload,
  userId,
  e,
}: {
  catalog: Row;
  reload: () => void;
  userId: string;
  e?: Row;
}) {
  const [source, setSource] = useState(str(e?.source) || "PERSONAL");
  const fields = [
    txt("reference", "Unique expense reference"),
    select("categoryId", "Expense category", rows(catalog.categories)),
    date(),
    txt("incurredAt", "Incurred timestamp ISO UTC"),
    txt("description", "Description"),
    txt("amount", "Expense INR"),
    {
      ...select("source", "Payment source", [
        { id: "PERSONAL", name: "Personal money" },
        { id: "CASH", name: "Business cash" },
        { id: "BANK", name: "Company bank" },
      ]),
      value: source,
      onChange: setSource,
    },
    select("paidById", "Paid by employee", rows(catalog.users)),
    ...(source === "BANK"
      ? [select("bankAccountId", "Bank source", rows(catalog.banks), "label")]
      : []),
    select("tripId", "Related trip", rows(catalog.trips), "reference", false),
    txt("vehicle", "Vehicle reference", false),
    select(
      "supplierId",
      "Related supplier",
      rows(catalog.suppliers),
      "name",
      false,
    ),
    txt("evidence", "Receipt evidence reference"),
  ].map((f) => ({
    ...f,
    value:
      e?.[f.name] === undefined
        ? f.name === "incurredAt"
          ? new Date().toISOString()
          : f.name === "paidById"
            ? userId
            : f.value
        : str(e[f.name]),
  }));
  return (
    <CommandForm
      endpoint={endpoint}
      type="draftExpense"
      base={e ? { id: e.id, expectedVersion: e.version } : {}}
      fields={fields}
      onSaved={reload}
      submit={e ? "Save draft revision" : "Create expense draft"}
    />
  );
}
function Upload({ id, reload }: { id: string; reload: () => void }) {
  const [data, setData] = useState(""),
    [filename, setFilename] = useState(""),
    [mime, setMime] = useState(""),
    [error, setError] = useState("");
  return (
    <>
      <label>
        Receipt attachment (PNG, JPEG or PDF, max 500 KB)
        <input
          type="file"
          accept="image/png,image/jpeg,application/pdf"
          onChange={async (e) => {
            setData("");
            setError("");
            const f = e.target.files?.[0];
            if (!f) return;
            if (f.size > 512000) {
              setError("File exceeds 500 KB");
              return;
            }
            try {
              const bytes = new Uint8Array(await f.arrayBuffer());
              let binary = "";
              for (const b of bytes) binary += String.fromCharCode(b);
              setData(btoa(binary));
              setFilename(f.name);
              setMime(f.type);
            } catch {
              setError("Unable to read attachment; retry.");
            }
          }}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      {data && (
        <CommandForm
          endpoint={endpoint}
          type="expenseAttachment"
          base={{ expenseId: id, data, filename, mime }}
          onSaved={reload}
          submit="Attach receipt"
        />
      )}
    </>
  );
}
function SupplierPayout({
  c,
  reload,
  userId,
}: {
  c: Row;
  reload: () => void;
  userId: string;
}) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [bank, setBank] = useState(false);
  return (
    <section className="operation-card">
      <h2>Record actual supplier payment</h2>
      <p>
        Confirm the payout against external evidence. Payments cannot exceed
        recognised supplier payables.
      </p>
      <CommandForm
        endpoint={endpoint}
        type="paySupplier"
        key={bank ? "bank" : "cash"}
        base={bank ? {} : { custodianId: userId }}
        fields={[
          select("supplierId", "Supplier", rows(c.suppliers)),
          txt("amount", "Payout INR"),
          ...(bank
            ? [select("bankAccountId", "Bank payer", rows(c.banks), "label")]
            : []),
          txt("reference", "Unique supplier payout reference"),
          date(),
          ...reasons,
        ]}
        onSaved={reload}
        submit="Record supplier payout"
        confirmation="Confirm actual cash/bank disbursement? No revenue will be recorded."
      >
        <label>
          Payout source
          <select
            aria-label="Payout source"
            value={bank ? "BANK" : "CASH"}
            onChange={(e) => {
              setBank(e.target.value === "BANK");
              setNotes([]);
            }}
          >
            <option value="CASH">Cash from your custody</option>
            <option value="BANK">Company bank</option>
          </select>
        </label>
        {!bank && (
          <CashCounter
            values={rows(c.denominations).map((n) => str(n.value))}
            notes={notes}
            onChange={setNotes}
          />
        )}
        <input
          type="hidden"
          name="denominations__json"
          value={JSON.stringify(notes)}
        />
      </CommandForm>
    </section>
  );
}
function Payout({
  e,
  c,
  reload,
  userId,
}: {
  e: Row;
  c: Row;
  reload: () => void;
  userId: string;
}) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [bank, setBank] = useState(false);
  return (
    <CommandForm
      endpoint={endpoint}
      type="reimburseExpense"
      key={bank ? "bank" : "cash"}
      base={{ expenseId: e.id, ...(bank ? {} : { custodianId: userId }) }}
      fields={[
        txt("amount", "Reimburse INR"),
        ...(bank
          ? [select("bankAccountId", "Bank payer", rows(c.banks), "label")]
          : []),
        txt("reference", "Unique payout reference"),
        date(),
        ...reasons,
      ]}
      onSaved={reload}
      submit="Record reimbursement"
      confirmation="Confirm actual payment to employee? This will reduce company cash or bank."
    >
      <label>
        Payout source
        <select
          aria-label="Payout source"
          value={bank ? "BANK" : "CASH"}
          onChange={(e) => {
            setBank(e.target.value === "BANK");
            setNotes([]);
          }}
        >
          <option value="CASH">Cash from your custody</option>
          <option value="BANK">Company bank</option>
        </select>
      </label>
      {!bank && (
        <CashCounter
          values={rows(c.denominations).map((n) => str(n.value))}
          notes={notes}
          onChange={setNotes}
        />
      )}
      <input
        type="hidden"
        name="denominations__json"
        value={JSON.stringify(notes)}
      />
    </CommandForm>
  );
}
export function ExpenseWorkspace({
  section,
  role,
  userId,
}: {
  section: string;
  role: string;
  userId: string;
}) {
  const admin = ["OWNER", "ACCOUNTANT"].includes(role),
    [q, setQ] = useState(""),
    [query, setQuery] = useState(""),
    [category, setCategory] = useState(""),
    [status, setStatus] = useState(""),
    [page, setPage] = useState(1);
  const cat = useResource("/api/expenses/catalog"),
    r = useResource(
      "/api/expenses/expenses?q=" +
        encodeURIComponent(query) +
        "&category=" +
        category +
        "&status=" +
        status +
        "&page=" +
        page,
    ),
    pay = useResource("/api/expenses/reimbursements");
  const c = obj(cat.data),
    reload = () => {
      r.reload();
      cat.reload();
      pay.reload();
    };
  return (
    <div className="trading-workspace">
      <PageHeader
        eyebrow="Expenses"
        title={"Expenses - " + titleFor(section)}
        description="Drafts keep every revision; submitted expenses need an independent approval before posting. Personal expenses become reimbursements."
      />
      <SectionNav
        label="Expense sections"
        groups={[
          { label: "Record", items: ["create", "driver", "history"] },
          { label: "Review", items: ["approvals"] },
          {
            label: "Pay out",
            items: ["reimbursements", ...(admin ? ["supplier-payments"] : [])],
          },
          ...(role === "OWNER"
            ? [{ label: "Setup", items: ["categories"] }]
            : []),
        ].map((g) => ({
          label: g.label,
          items: g.items.map((s) => ({
            href: "/expenses/" + s,
            label: titleFor(s),
          })),
        }))}
      />
      {section === "supplier-payments" && admin && (
        <SupplierPayout c={c} reload={reload} userId={userId} />
      )}
      <Status r={cat} />
      <Status r={r} />
      <Status r={pay} />
      {section === "categories" && role === "OWNER" && (
        <section className="operation-card">
          <h2>Category policy revision</h2>
          <p>
            Independent Owner approval is the default. Amounts above the
            configured threshold require Owner approval; lower amounts may be
            independently approved by Accountant.
          </p>
          <CommandForm
            endpoint={endpoint}
            type="expenseCategory"
            fields={[
              txt("code", "Category code"),
              txt("name", "Category name"),
              txt("ownerAbove", "Owner approval above INR"),
              {
                name: "active",
                label: "Active",
                type: "checkbox",
                value: true,
              },
              txt("evidence", "Policy approval evidence"),
            ]}
            onSaved={reload}
          />
          <DataTable
            data={rows(c.categories)}
            columns={[
              { key: "name", label: "Category" },
              { key: "ownerAbove", label: "Owner threshold" },
              { key: "version", label: "Version" },
            ]}
          />
        </section>
      )}
      {["create", "driver"].includes(section) && cat.data !== null && (
        <section className="operation-card">
          <h2>Create expense</h2>
          <Draft catalog={c} reload={reload} userId={userId} />
        </section>
      )}
      {section === "reimbursements" && (
        <DataTable
          data={rows(pay.data)}
          columns={[
            { key: "reference", label: "Expense" },
            { key: "employee", label: "Employee" },
            { key: "outstanding", label: "Payable INR" },
          ]}
        />
      )}
      <form
        className="action-row"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(q);
          setPage(1);
        }}
      >
        <label>
          Search expenses
          <input value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <label>
          Filter category
          <select
            aria-label="Filter category"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All</option>
            {rows(c.categories).map((x) => (
              <option key={x.id} value={x.id}>
                {str(x.name)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Filter status
          <select
            aria-label="Filter status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All</option>
            {[
              "DRAFT",
              "SUBMITTED",
              "APPROVED",
              "POSTED",
              "REJECTED",
              "REVERSED",
            ].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <button>Search</button>
      </form>
      <nav className="action-row" aria-label="Expense pages">
        <button
          disabled={r.loading || page === 1}
          onClick={() => setPage((p) => p - 1)}
        >
          Previous expenses
        </button>
        <span>Page {page}, up to50 expenses</span>
        <button
          disabled={r.loading || rows(r.data).length < 50}
          onClick={() => setPage((p) => p + 1)}
        >
          Next expenses
        </button>
      </nav>
      {!r.loading && rows(r.data).length === 0 && <p>No expenses found.</p>}
      {rows(r.data).map((e) => (
        <article key={e.id} className="operation-card">
          <h2>{str(e.reference)}</h2>
          <p>
            <strong>{str(e.status)}</strong> | {str(e.category)} | INR{" "}
            {str(e.amount)} | {str(e.source)} | {str(e.employee)} |{" "}
            {str(e.date)}
          </p>
          <p>{str(e.description)}</p>
          {e.status === "DRAFT" && (
            <>
              <details>
                <summary>Edit draft</summary>
                <Draft e={e} catalog={c} reload={reload} userId={userId} />
              </details>
              <Upload id={e.id} reload={reload} />
            </>
          )}
          {[
            ...(e.status === "DRAFT" ? ["SUBMITTED"] : []),
            ...(admin && e.status === "SUBMITTED"
              ? ["APPROVED", "REJECTED"]
              : []),
            ...(admin && e.status === "APPROVED" ? ["POSTED"] : []),
          ].map((action) => (
            <CommandForm
              key={action}
              endpoint={endpoint}
              type="expenseAction"
              base={{ id: e.id, expectedSequence: e.sequence, action }}
              fields={reasons}
              onSaved={reload}
              submit={action}
              confirmation={"Confirm expense transition to " + action + "?"}
            />
          ))}
          {rows(e.attachments).map((a) => (
            <p key={a.id}>
              <a href={"/api/expenses/evidence?id=" + a.id}>
                Download {str(a.filename)}
              </a>
            </p>
          ))}
          {admin && e.status === "POSTED" && e.source === "PERSONAL" && (
            <details>
              <summary>Pay employee reimbursement</summary>
              <Payout e={e} c={c} reload={reload} userId={userId} />
            </details>
          )}
          {role === "OWNER" && e.status === "POSTED" && (
            <details>
              <summary>Reverse expense posting</summary>
              <Reverse id={str(e.journalId)} reload={reload} />
            </details>
          )}
          <JsonHistory
            value={{
              events: e.events,
              reimbursements: e.reimbursements,
              evidence: e.evidence,
              trip: e.tripId,
              vehicle: e.vehicle,
            }}
          />
        </article>
      ))}
    </div>
  );
}
