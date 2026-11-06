"use client";
import { useState } from "react";
import { PageHeader, SectionNav } from "@/ui/kit";
import { titleFor } from "@/lib/titles";
import { DataTable, JsonHistory, useResource } from "../trading/common";
import { rows, obj } from "../trading/types";
import { Form, Status, txt } from "./common";
import { Collect, PaymentCard } from "./collections";
import { SubmitTransfer, TransferCard } from "./transfers";
const sections = [
  "collect",
  "history",
  "allocations",
  "cash-count",
  "driver",
  "handover",
  "verification",
  "discrepancies",
  "advances",
  "digital",
  "custody",
  "deposits",
  "reconciliation",
  "settings",
];
export function PaymentsWorkspace({
  section,
  role,
  userId,
}: {
  section: string;
  role: string;
  userId: string;
}) {
  const admin = ["OWNER", "ACCOUNTANT"].includes(role),
    [page, setPage] = useState(1),
    [revision, setRevision] = useState(0),
    [q, setQ] = useState(""),
    [search, setSearch] = useState("");
  const catalog = useResource("/api/payments/catalog"),
    transfer = [
      "handover",
      "verification",
      "discrepancies",
      "deposits",
    ].includes(section),
    resource =
      section === "reconciliation"
        ? "reconciliation"
        : transfer
          ? "transfers"
          : "payments",
    r = useResource(
      "/api/payments/" +
        resource +
        "?view=" +
        section +
        "&page=" +
        page +
        "&q=" +
        encodeURIComponent(search),
    ),
    custody = useResource("/api/payments/custody");
  const c = obj(catalog.data),
    reload = () => {
      setRevision((n) => n + 1);
      r.reload();
      custody.reload();
      catalog.reload();
    };
  const visible = sections.filter(
    (s) =>
      admin ||
      ![
        "verification",
        "discrepancies",
        "digital",
        "deposits",
        "reconciliation",
        "settings",
      ].includes(s),
  );
  return (
    <div className="trading-workspace">
      <PageHeader
        eyebrow="Payments and cash"
        title={"Payments - " + titleFor(section)}
        description="Collections credit customer advances; only verified allocations reduce receivables. Cash moves through counted handovers and independently verified deposits."
      />
      <SectionNav
        label="Payment sections"
        groups={[
          {
            label: "Collect",
            items: ["collect", "cash-count", "driver", "history"],
          },
          { label: "Allocate", items: ["allocations", "advances"] },
          {
            label: "Verify",
            items: ["verification", "digital", "discrepancies"],
          },
          {
            label: "Custody",
            items: ["handover", "custody", "deposits", "reconciliation"],
          },
          { label: "Setup", items: ["settings"] },
        ]
          .map((g) => ({
            label: g.label,
            items: g.items
              .filter((s) => visible.includes(s))
              .map((s) => ({ href: "/payments/" + s, label: titleFor(s) })),
          }))
          .filter((g) => g.items.length)}
      />
      <Status r={catalog} />
      <Status r={r} />
      <Status r={custody} />
      <section className="operation-card">
        <h2>Cash custody</h2>
        <DataTable
          data={rows(custody.data)}
          columns={[
            { key: "name", label: "Custodian" },
            { key: "held", label: "Held INR" },
            { key: "reserved", label: "Pending handover INR" },
            { key: "available", label: "Available INR" },
          ]}
        />
        <p>
          Approved cash expenses are recorded in Expenses and reduce the
          payer&apos;s custody when posted.
        </p>
      </section>
      {["collect", "cash-count", "driver"].includes(section) &&
        Boolean(catalog.data) && (
          <Collect catalog={c} reload={reload} revision={revision} />
        )}
      {section === "handover" && Boolean(catalog.data) && (
        <SubmitTransfer kind="HANDOVER" catalog={c} reload={reload} />
      )}
      {section === "deposits" && admin && Boolean(catalog.data) && (
        <SubmitTransfer kind="DEPOSIT" catalog={c} reload={reload} />
      )}
      {section === "settings" && role === "OWNER" && (
        <section className="operation-card">
          <h2>Bank destination</h2>
          <p>
            Use a masked account reference. Do not enter payment credentials.
          </p>
          <Form
            type="configureBank"
            fields={[
              txt("label", "Bank display label"),
              txt("reference", "Unique masked account reference"),
              txt("evidence", "Configuration evidence"),
            ]}
            onSaved={reload}
          />
          <h2>Add valid denomination</h2>
          <Form
            type="configureDenomination"
            fields={[
              txt("value", "Denomination INR"),
              txt("evidence", "Currency validity evidence"),
            ]}
            onSaved={reload}
          />
        </section>
      )}
      {section === "reconciliation" ? (
        <section className="operation-card">
          <h2>Confirmed collections and pending exceptions</h2>
          <DataTable
            data={rows(obj(r.data).payments)}
            columns={[
              { key: "method", label: "Method" },
              { key: "status", label: "Status" },
              { key: "amount", label: "Recorded INR" },
              { key: "allocated", label: "Allocated" },
              { key: "advance", label: "Unallocated advance" },
              { key: "refunded", label: "Refunded" },
            ]}
          />
          <h3>Ledger account balances (debit positive)</h3>
          <DataTable
            data={rows(obj(r.data).balances)}
            columns={[
              { key: "accountCode", label: "Account" },
              { key: "amount", label: "Balance INR" },
            ]}
          />
          <DataTable
            data={rows(obj(r.data).banks)}
            columns={[
              { key: "label", label: "Bank" },
              { key: "balance", label: "Confirmed INR" },
            ]}
          />
          <JsonHistory
            value={{
              journalTotals: obj(r.data).journals,
              exceptions: obj(r.data).exceptions,
            }}
          />
          <p>
            Pending digital entries are not confirmed collections. Differences
            remain in suspense for later accounting disposition.
          </p>
        </section>
      ) : (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setSearch(q);
              setPage(1);
            }}
            className="action-row"
          >
            <label>
              Search payment reference or customer
              <input value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
            <button>Search payments</button>
          </form>
          {rows(r.data).length === 0 && !r.loading && <p>No records found.</p>}
          {rows(r.data)
            .filter((p) =>
              section === "digital"
                ? p.method !== "CASH"
                : section === "advances"
                  ? Number(p.advance) > 0
                  : section === "discrepancies"
                    ? p.status === "DISCREPANCY"
                    : true,
            )
            .map((p) =>
              transfer ? (
                <TransferCard
                  key={p.id}
                  t={p}
                  catalog={c}
                  role={role}
                  userId={userId}
                  reload={reload}
                />
              ) : (
                <PaymentCard
                  key={p.id}
                  p={p}
                  catalog={c}
                  role={role}
                  userId={userId}
                  reload={reload}
                />
              ),
            )}
          <div className="action-row">
            <button disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
              Previous page
            </button>
            <span>Page {page}; up to 50 records</span>
            <button
              disabled={rows(r.data).length < 50}
              onClick={() => setPage((p) => p + 1)}
            >
              Next page
            </button>
          </div>
        </>
      )}
    </div>
  );
}
