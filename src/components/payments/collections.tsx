"use client";
import { useState } from "react";
import { DataTable, useResource, JsonHistory } from "../trading/common";
import { rows, str, type Row } from "../trading/types";
import { Form, Status, Reverse, txt, date, select, reasons } from "./common";
import { CashCounter, type Note } from "./counter";
export function CustomerInvoices({ id }: { id: string }) {
  const r = useResource("/api/payments/customer-invoices?id=" + id);
  return (
    <>
      <Status r={r} />
      <DataTable
        data={rows(r.data)}
        columns={[
          { key: "number", label: "Invoice" },
          { key: "total", label: "Total INR" },
          { key: "paid", label: "Allocated INR" },
          { key: "outstanding", label: "Outstanding INR" },
        ]}
      />
    </>
  );
}
export function Collect({
  catalog,
  reload,
  revision,
}: {
  catalog: Row;
  reload: () => void;
  revision: number;
}) {
  const [customer, setCustomer] = useState(""),
    [method, setMethod] = useState("CASH"),
    [amount, setAmount] = useState(""),
    [notes, setNotes] = useState<Note[]>([]),
    [bank, setBank] = useState(""),
    [reference, setReference] = useState(""),
    [digital, setDigital] = useState(""),
    [mixedMethod, setMixedMethod] = useState("UPI");
  const cash = method === "CASH" || method === "MIXED";
  const legs =
    method === "MIXED"
      ? [
          { method: "CASH", amount, denominations: notes },
          {
            method: mixedMethod,
            amount: digital,
            bankAccountId: bank,
            externalReference: reference,
            denominations: [],
          },
        ]
      : [
          {
            method,
            amount,
            denominations: cash ? notes : [],
            ...(cash
              ? {}
              : { bankAccountId: bank, externalReference: reference }),
          },
        ];
  return (
    <section className="operation-card">
      <h2>Record customer payment</h2>
      <p>
        Cash is confirmed when note counts match. Digital entries await
        independent verification. Unallocated funds remain customer advances.
      </p>
      <Form
        type="recordPayment"
        fields={[
          {
            ...select("customerId", "Customer", rows(catalog.customers)),
            onChange: setCustomer,
          },
          txt("reference", "Unique receipt reference"),
          date(),
          txt("evidence", "Collection evidence reference"),
        ]}
        onSaved={reload}
        submit="Record payment"
        confirmation="Record this collection permanently? Check customer, method and counted cash."
      >
        <label>
          Payment method
          <select
            aria-label="Payment method"
            value={method}
            onChange={(e) => setMethod(e.target.value)}
          >
            <option>CASH</option>
            <option>UPI</option>
            <option>BANK</option>
            <option>GATEWAY</option>
            <option>MIXED</option>
          </select>
        </label>
        <label>
          {method === "MIXED" ? "Cash amount INR" : "Payment amount INR"}
          <input
            required
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        {cash && (
          <CashCounter
            values={rows(catalog.denominations).map((n) => str(n.value))}
            notes={notes}
            onChange={setNotes}
            declared={amount}
          />
        )}
        {method === "MIXED" && (
          <>
            <label>
              Digital method
              <select
                aria-label="Digital method"
                value={mixedMethod}
                onChange={(e) => setMixedMethod(e.target.value)}
              >
                <option>UPI</option>
                <option>BANK</option>
              </select>
            </label>
            <label>
              Digital amount INR
              <input
                required
                inputMode="decimal"
                value={digital}
                onChange={(e) => setDigital(e.target.value)}
              />
            </label>
          </>
        )}
        {method !== "CASH" && (
          <>
            <label>
              Destination account
              <select
                required
                aria-label="Destination account"
                value={bank}
                onChange={(e) => setBank(e.target.value)}
              >
                <option value="">Select...</option>
                {rows(catalog.banks).map((b) => (
                  <option key={b.id} value={b.id}>
                    {str(b.label)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              UTR / external reference
              <input
                required
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </label>
            <p>
              A reference alone does not establish bank verification. Gateway
              records remain pending until integration is available.
            </p>
          </>
        )}
        <input type="hidden" name="legs__json" value={JSON.stringify(legs)} />
      </Form>
      {customer && <CustomerInvoices key={customer + revision} id={customer} />}
    </section>
  );
}
// Open invoices load only when the section is opened (one cached request per customer).
function Allocation({ p, reload }: { p: Row; reload: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <details
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
    >
      <summary>Allocate verified advance to invoices</summary>
      {open && <AllocationForm p={p} reload={reload} />}
    </details>
  );
}
function AllocationForm({ p, reload }: { p: Row; reload: () => void }) {
  const r = useResource("/api/payments/customer-invoices?id=" + p.customerId),
    [chosen, setChosen] = useState<Record<string, string>>({});
  return (
    <>
      <Status r={r} />
      <Form
        type="allocatePayment"
        base={{ paymentId: p.id }}
        fields={[date(), ...reasons]}
        onSaved={reload}
        submit="Allocate payment"
        confirmation="Allocate verified funds? Payment and invoice balances will be checked again."
      >
        {rows(r.data).map((i) => (
          <label key={i.id}>
            Invoice {str(i.number)} - outstanding INR {str(i.outstanding)}
            <input
              aria-label={"Allocate " + str(i.number)}
              inputMode="decimal"
              value={chosen[i.id] ?? ""}
              onChange={(e) =>
                setChosen((v) => ({ ...v, [i.id]: e.target.value }))
              }
            />
          </label>
        ))}
        <input
          type="hidden"
          name="allocations__json"
          value={JSON.stringify(
            Object.entries(chosen)
              .filter(([, v]) => v !== "")
              .map(([invoiceId, amount]) => ({ invoiceId, amount })),
          )}
        />
      </Form>
    </>
  );
}
function Refund({
  p,
  catalog,
  reload,
}: {
  p: Row;
  catalog: Row;
  reload: () => void;
}) {
  const [notes, setNotes] = useState<Note[]>([]);
  return (
    <details>
      <summary>Refund unallocated advance</summary>
      <p>
        Confirm actual payout. Release allocations first. Select either cash
        custodian or bank.
      </p>
      <Form
        type="refundPayment"
        base={{ paymentId: p.id }}
        fields={[
          txt("amount", "Refund INR"),
          select(
            "custodianId",
            "Cash custodian",
            rows(catalog.custodians),
            "name",
            false,
          ),
          select(
            "bankAccountId",
            "Refund bank",
            rows(catalog.banks),
            "label",
            false,
          ),
          txt("reference", "Unique refund reference"),
          date(),
          ...reasons,
        ]}
        onSaved={reload}
        submit="Record confirmed refund"
        confirmation="Record confirmed payout and reduce the advance?"
      >
        <CashCounter
          values={rows(catalog.denominations).map((n) => str(n.value))}
          notes={notes}
          onChange={setNotes}
        />
        <input
          type="hidden"
          name="denominations__json"
          value={JSON.stringify(notes)}
        />
      </Form>
    </details>
  );
}
export function PaymentCard({
  p,
  catalog,
  role,
  userId,
  reload,
}: {
  p: Row;
  catalog: Row;
  role: string;
  userId: string;
  reload: () => void;
}) {
  const admin = ["OWNER", "ACCOUNTANT"].includes(role);
  return (
    <article className="operation-card">
      <h2>{str(p.reference)}</h2>
      <p>
        <strong>{str(p.status)}</strong> | {str(p.method)} | INR {str(p.amount)}
      </p>
      <p>
        {str(p.customer)} | Collected by {str(p.collector)} | {str(p.date)}
      </p>
      <p>
        Allocated INR {str(p.allocated)} | Advance INR {str(p.advance)} |
        Refunded INR {str(p.refunded)}
      </p>
      <a
        href={"/api/payments/receipt?id=" + p.id}
        target="_blank"
        rel="noreferrer"
      >
        Download payment document
      </a>
      {p.status === "VERIFIED" && Number(p.advance) > 0 && (
        <Allocation p={p} reload={reload} />
      )}
      {p.status === "PENDING_VERIFICATION" &&
        admin &&
        p.collectorId !== userId && (
          <details>
            <summary>Independently verify or reject</summary>
            <p>Inspect the actual bank statement and record its evidence.</p>
            <Form
              type="verifyPayment"
              base={{ id: p.id }}
              fields={[
                {
                  name: "status",
                  label: "Verification decision",
                  type: "select",
                  required: true,
                  options: [
                    {
                      value: "VERIFIED",
                      label: "Verified against bank statement",
                    },
                    {
                      value: "REJECTED",
                      label: "Rejected / reference not found",
                    },
                  ],
                },
                date(),
                ...reasons,
              ]}
              onSaved={reload}
              submit="Save verification"
              confirmation="Confirm independent bank evidence and decision?"
            />
          </details>
        )}
      {role === "OWNER" && p.status === "VERIFIED" && (
        <>
          <Refund p={p} catalog={catalog} reload={reload} />
          <details>
            <summary>Reverse payment</summary>
            <Reverse id={str(p.journalId)} reload={reload} />
          </details>
        </>
      )}
      <DataTable
        data={rows(p.allocations)}
        columns={[
          { key: "number", label: "Invoice" },
          { key: "amount", label: "Allocation INR" },
          { key: "reversed", label: "Reversed" },
        ]}
      />
      {role === "OWNER" &&
        rows(p.allocations)
          .filter((a) => !a.reversed)
          .map((a) => (
            <details key={a.id}>
              <summary>
                Release allocation {str(a.amount)} from {str(a.number)}
              </summary>
              <Reverse id={str(a.journalId)} reload={reload} />
            </details>
          ))}
      {role === "OWNER" &&
        rows(p.refunds)
          .filter((r) => !r.reversed)
          .map((r) => (
            <details key={r.id}>
              <summary>Reverse refund {str(r.reference)}</summary>
              <Reverse id={str(r.journalId)} reload={reload} />
            </details>
          ))}
      <JsonHistory
        value={{
          id: p.id,
          denominations: p.denominations,
          evidence: p.evidence,
          externalReference: p.externalReference,
          verification: p.decision,
          refunds: p.refunds,
        }}
      />
    </article>
  );
}
