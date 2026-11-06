"use client";
import { useState } from "react";
import {
  CommandForm,
  DataTable,
  JsonHistory,
  Notice,
  useResource,
  type Field,
} from "../trading/common";
import { rows, obj, str, type Row } from "../trading/types";
import { today } from "../payments/common";
import { when } from "@/lib/format";

const endpoint = "/api/integrations/payments/commands";
const Form = (
  p: Omit<React.ComponentProps<typeof CommandForm>, "endpoint">,
) => <CommandForm {...p} endpoint={endpoint} />;
const opts = (data: Row[], label: (r: Row) => string): Field["options"] =>
  data.map((r) => ({ value: r.id, label: label(r) }));
function Loading({ r }: { r: ReturnType<typeof useResource> }) {
  return (
    <>
      {r.loading && <p role="status">Loading...</p>}
      {r.error && (
        <p role="alert">
          {r.error} <button onClick={r.reload}>Retry</button>
        </p>
      )}
    </>
  );
}
const statusBadge = (s: unknown) => (
  <span className={"status-pill status-" + str(s).toLowerCase()}>
    {str(s).replaceAll("_", " ")}
  </span>
);

export function GatewayOverview() {
  const r = useResource("/api/integrations/payments/status");
  const d = obj(r.data),
    g = obj(d.gateway);
  return (
    <section className="operation-card" aria-labelledby="gw-health">
      <h2 id="gw-health">Payment gateway health</h2>
      <Loading r={r} />
      {r.data !== null && (
        <>
          <dl className="summary-grid">
            <div>
              <dt>Provider</dt>
              <dd>{str(g.provider)}</dd>
            </div>
            <div>
              <dt>Mode</dt>
              <dd>{str(g.mode)}</dd>
            </div>
            <div>
              <dt>API key configured</dt>
              <dd>{g.keyConfigured ? "Yes" : "No"}</dd>
            </div>
            <div>
              <dt>Webhook secret configured</dt>
              <dd>{g.webhookSecretConfigured ? "Yes" : "No"}</dd>
            </div>
            <div>
              <dt>Open links</dt>
              <dd>{str(d.openLinks)}</dd>
            </div>
            <div>
              <dt>Unsettled captures</dt>
              <dd>{str(d.unsettledPayments)}</dd>
            </div>
            <div>
              <dt>Failed / dead events</dt>
              <dd>
                {str(d.failedEvents)} / {str(d.deadEvents)}
              </dd>
            </div>
            <div>
              <dt>Failed refunds</dt>
              <dd>{str(d.failedRefunds)}</dd>
            </div>
            <div>
              <dt>Last provider event</dt>
              <dd>{d.lastEventAt ? when(d.lastEventAt) : "None"}</dd>
            </div>
          </dl>
          {g.problem ? (
            <p role="alert">{str(g.problem)}</p>
          ) : (
            <p>
              Gateway configured. Credentials are read from server environment
              variables and are never shown here.
            </p>
          )}
          {g.mode === "mock" && (
            <Notice>
              Mock provider: links and payments are simulated for testing and
              are not real customer payments.
            </Notice>
          )}
          {g.mode === "live" && (
            <Notice>
              Live mode is active. Real customer funds are processed.
            </Notice>
          )}
        </>
      )}
    </section>
  );
}

export function PaymentLinks({ role }: { role: string }) {
  const [q, setQ] = useState(""),
    [search, setSearch] = useState(""),
    [selected, setSelected] = useState<Row | null>(null),
    [customer, setCustomer] = useState("");
  const options = useResource("/api/integrations/payments/options"),
    r = useResource(
      "/api/integrations/payments/links?q=" + encodeURIComponent(search),
    );
  const o = obj(options.data);
  const invoices = rows(o.invoices).filter(
    (i) => !customer || i.customerId === customer,
  );
  void role;
  return (
    <>
      <section className="operation-card" aria-labelledby="create-link">
        <h2 id="create-link">Create payment link</h2>
        <p>
          The link amount cannot exceed the posted invoice (or customer)
          outstanding balance. Funds count only after a signature-verified
          provider capture.
        </p>
        <Loading r={options} />
        {options.data !== null && (
          <Form
            key={customer}
            type="createPaymentLink"
            confirmation="Create this payment link at the payment provider? The amount cannot exceed the outstanding balance, and funds count only after a verified capture."
            submit="Create payment link"
            fields={[
              {
                name: "customerId",
                label: "Customer",
                type: "select",
                required: true,
                value: customer,
                onChange: setCustomer,
                options: opts(
                  rows(o.customers),
                  (c) => str(c.name) + " (" + str(c.code) + ")",
                ),
              },
              {
                name: "invoiceId",
                label: "Invoice (optional; blank = outstanding balance)",
                type: "select",
                required: false,
                options: opts(
                  invoices,
                  (i) =>
                    str(i.number) +
                    " - " +
                    str(i.customer) +
                    " - open INR " +
                    str(i.open),
                ),
              },
              { name: "amount", label: "Amount INR", required: true },
              {
                name: "acceptPartial",
                label: "Allow partial payments",
                type: "checkbox",
              },
              {
                name: "minPartial",
                label: "Minimum first partial INR (partial links only)",
                required: false,
              },
              {
                name: "expiresInDays",
                label: "Expires in days (1-30)",
                type: "number",
                value: 7,
                required: true,
              },
              {
                name: "description",
                label: "Description shown to customer",
                required: true,
              },
              {
                name: "bankAccountId",
                label: "Settlement bank account",
                type: "select",
                required: true,
                options: opts(rows(o.banks), (b) => str(b.label)),
              },
            ]}
            onSaved={() => {
              r.reload();
              options.reload();
            }}
          />
        )}
      </section>
      <section className="operation-card" aria-labelledby="links-list">
        <h2 id="links-list">Payment links</h2>
        <form
          className="search-row"
          onSubmit={(e) => {
            e.preventDefault();
            setSearch(q);
          }}
        >
          <label>
            Search customer, invoice or reference{" "}
            <input value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <button>Search</button>
        </form>
        <Loading r={r} />
        <DataTable
          data={rows(r.data)}
          onSelect={setSelected}
          columns={[
            { key: "customer", label: "Customer" },
            { key: "invoice", label: "Invoice" },
            { key: "amount", label: "Amount INR" },
            { key: "paid", label: "Paid INR" },
            {
              key: "status",
              label: "Status",
              render: (x) => statusBadge(x.status),
            },
            { key: "mode", label: "Mode" },
            { key: "expiresAt", label: "Expires" },
          ]}
        />
        {selected && (
          <div className="record-detail">
            <h3>Link {str(selected.referenceId)}</h3>
            <p>
              Hosted page:{" "}
              <a
                href={str(selected.shortUrl)}
                target="_blank"
                rel="noreferrer noopener"
              >
                {str(selected.shortUrl)}
              </a>
            </p>
            <JsonHistory value={selected.history} />
            {str(selected.status) === "CREATED" && (
              <Form
                type="cancelPaymentLink"
                base={{ linkId: selected.id }}
                submit="Cancel link"
                confirmation="Cancel this payment link at the provider? Already captured payments remain posted."
                fields={[
                  {
                    name: "reason",
                    label: "Cancellation reason",
                    required: true,
                  },
                ]}
                onSaved={() => {
                  setSelected(null);
                  r.reload();
                }}
              />
            )}
          </div>
        )}
      </section>
    </>
  );
}

export function GatewayTransactions({ role }: { role: string }) {
  const [selected, setSelected] = useState<Row | null>(null);
  const r = useResource("/api/integrations/payments/transactions");
  return (
    <section className="operation-card" aria-labelledby="gw-tx">
      <h2 id="gw-tx">Provider transaction history</h2>
      <p>
        Each capture is posted once to customer advance and gateway clearing,
        then allocated to its invoice. Gateway fees post at settlement.
      </p>
      <Loading r={r} />
      <DataTable
        data={rows(r.data)}
        onSelect={setSelected}
        columns={[
          { key: "capturedAt", label: "Captured" },
          { key: "customer", label: "Customer" },
          { key: "providerPaymentId", label: "Provider payment" },
          { key: "amount", label: "Amount INR" },
          { key: "allocated", label: "Allocated INR" },
          { key: "refunded", label: "Refunded INR" },
          {
            key: "ledgerStatus",
            label: "Ledger",
            render: (x) => statusBadge(x.ledgerStatus),
          },
          {
            key: "settled",
            label: "Settlement",
            render: (x) =>
              x.settled
                ? "Settled " + str(x.settlementId)
                : "Pending settlement",
          },
        ]}
      />
      {selected && role === "OWNER" && (
        <div className="record-detail">
          <h3>Refund {str(selected.providerPaymentId)}</h3>
          <p>
            Only unallocated verified funds can be refunded. Reverse invoice
            allocations first if needed.
          </p>
          <Form
            type="refundGatewayPayment"
            base={{ gatewayPaymentId: selected.id }}
            submit="Request provider refund"
            confirmation="Request this refund from the payment provider? It posts a linked refund entry."
            fields={[
              { name: "amount", label: "Refund amount INR", required: true },
              { name: "reason", label: "Reason", required: true },
              { name: "evidence", label: "Evidence reference", required: true },
            ]}
            onSaved={() => {
              setSelected(null);
              r.reload();
            }}
          />
        </div>
      )}
    </section>
  );
}

export function GatewayRefunds() {
  const r = useResource("/api/integrations/payments/refunds");
  return (
    <section className="operation-card" aria-labelledby="gw-refunds">
      <h2 id="gw-refunds">Refund tracking</h2>
      <p>
        A failed provider refund needs Owner review; reverse its refund posting
        from Payments using the journal reference.
      </p>
      <Loading r={r} />
      <DataTable
        data={rows(r.data)}
        columns={[
          { key: "createdAt", label: "Requested" },
          { key: "customer", label: "Customer" },
          { key: "providerPaymentId", label: "Payment" },
          { key: "providerRefundId", label: "Provider refund" },
          { key: "amount", label: "Amount INR" },
          {
            key: "status",
            label: "Status",
            render: (x) => statusBadge(x.reversed ? "REVERSED" : x.status),
          },
          { key: "journalId", label: "Refund journal" },
        ]}
      />
    </section>
  );
}

export function GatewayReconciliation() {
  const [date, setDate] = useState(today()),
    [selected, setSelected] = useState(today());
  const r = useResource("/api/integrations/payments/reconciliation"),
    preview = useResource(
      "/api/integrations/payments/settlement-preview?date=" + selected,
    ),
    options = useResource("/api/integrations/payments/options");
  const d = obj(r.data),
    p = obj(preview.data);
  return (
    <>
      <section className="operation-card" aria-labelledby="gw-recon">
        <h2 id="gw-recon">Gateway clearing reconciliation</h2>
        <Loading r={r} />
        <dl className="summary-grid">
          <div>
            <dt>Clearing ledger balance</dt>
            <dd>INR {str(d.clearingBalance)}</dd>
          </div>
          <div>
            <dt>Unsettled captures</dt>
            <dd>INR {str(d.unsettledCaptures)}</dd>
          </div>
          <div>
            <dt>Unsettled refunds</dt>
            <dd>INR {str(d.unsettledRefunds)}</dd>
          </div>
          <div>
            <dt>Expected clearing</dt>
            <dd>INR {str(d.expectedClearing)}</dd>
          </div>
          <div>
            <dt>Difference</dt>
            <dd>
              {str(d.difference) === "0.00" ? (
                "INR 0.00 (reconciled)"
              ) : (
                <strong role="alert">INR {str(d.difference)}</strong>
              )}
            </dd>
          </div>
          <div>
            <dt>Gateway fees posted</dt>
            <dd>INR {str(d.feesPosted)}</dd>
          </div>
        </dl>
        <h3>Posted settlements</h3>
        <DataTable
          data={rows(d.settlements)}
          columns={[
            { key: "date", label: "Date" },
            { key: "providerSettlementId", label: "Settlement" },
            { key: "utr", label: "UTR" },
            { key: "payments", label: "Captures INR" },
            { key: "refunds", label: "Refunds INR" },
            { key: "fees", label: "Fees INR" },
            { key: "net", label: "Net to bank INR" },
            { key: "bank", label: "Bank" },
          ]}
        />
      </section>
      <section className="operation-card" aria-labelledby="gw-settle">
        <h2 id="gw-settle">Provider settlement report</h2>
        <form
          className="search-row"
          onSubmit={(e) => {
            e.preventDefault();
            setSelected(date);
          }}
        >
          <label>
            Settlement date{" "}
            <input
              type="date"
              value={date}
              max={today()}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          <button>Fetch provider settlements</button>
        </form>
        <Loading r={preview} />
        {rows(p.proposals).length === 0 &&
          !preview.loading &&
          !preview.error && (
            <p className="empty-state">
              No settled provider batches for this date.
            </p>
          )}
        {(p.proposals as Record<string, unknown>[] | undefined)?.map((s) => (
          <article key={str(s.settlementId)} className="record-detail">
            <h3>Settlement {str(s.settlementId)}</h3>
            <p>
              Captures INR {str(s.payments)} - refunds INR {str(s.refunds)} -
              fees INR {str(s.fees)} (GST INR {str(s.tax)}) = net INR{" "}
              {str(s.net)}; provider net INR {str(s.providerNet)}
            </p>
            <DataTable
              data={rows(s.items).map((i, n) => ({ ...i, id: String(n) }))}
              columns={[
                { key: "type", label: "Type" },
                { key: "entityId", label: "Provider record" },
                { key: "amount", label: "Amount INR" },
                { key: "fee", label: "Fee INR" },
                {
                  key: "matched",
                  label: "Matched",
                  render: (x) => (x.matched ? "Yes" : "No"),
                },
              ]}
            />
            {(s.problems as string[]).length > 0 && (
              <ul role="alert">
                {(s.problems as string[]).map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            )}
            {s.posted ? (
              <p>Already posted.</p>
            ) : (s.problems as string[]).length === 0 &&
              options.data !== null ? (
              <Form
                type="postGatewaySettlement"
                base={{ date: p.date, providerSettlementId: s.settlementId }}
                submit="Post settlement"
                confirmation="Post this provider settlement: net to bank, fees to gateway fees, captures cleared?"
                fields={[
                  {
                    name: "bankAccountId",
                    label: "Receiving bank account",
                    type: "select",
                    required: true,
                    options: opts(rows(obj(options.data).banks), (b) =>
                      str(b.label),
                    ),
                  },
                  {
                    name: "evidence",
                    label: "Bank statement / settlement evidence",
                    required: true,
                  },
                ]}
                onSaved={() => {
                  r.reload();
                  preview.reload();
                }}
              />
            ) : null}
          </article>
        ))}
      </section>
    </>
  );
}

export function GatewayEvents() {
  const [status, setStatus] = useState(""),
    [selected, setSelected] = useState<string | null>(null);
  const r = useResource("/api/integrations/payments/events?status=" + status),
    detail = useResource(
      selected
        ? "/api/integrations/payments/event?id=" + selected
        : "/api/integrations/payments/status",
    );
  return (
    <section className="operation-card" aria-labelledby="gw-events">
      <h2 id="gw-events">Webhook events</h2>
      <p>
        Events are stored after signature verification and processed
        idempotently. Failed events retry with backoff; dead-lettered events
        need manual retry.
      </p>
      <label>
        Status{" "}
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All</option>
          <option>FAILED</option>
          <option>DEAD</option>
          <option>RECEIVED</option>
          <option>PROCESSED</option>
          <option>IGNORED</option>
        </select>
      </label>
      <Loading r={r} />
      <DataTable
        data={rows(r.data)}
        onSelect={(x) => setSelected(x.id)}
        columns={[
          { key: "receivedAt", label: "Received" },
          { key: "eventType", label: "Event" },
          {
            key: "status",
            label: "Status",
            render: (x) => statusBadge(x.status),
          },
          { key: "attempts", label: "Attempts" },
          { key: "detail", label: "Detail" },
          { key: "nextAttemptAt", label: "Next retry" },
        ]}
      />
      {selected && detail.data !== null && (
        <div className="record-detail">
          <h3>Event {str(obj(detail.data).eventId)}</h3>
          <JsonHistory value={detail.data} />
          {["FAILED", "DEAD", "RECEIVED"].includes(
            str(rows(r.data).find((x) => x.id === selected)?.status),
          ) && (
            <Form
              type="retryGatewayEvent"
              confirmation="Retry processing this provider event now? It is idempotent: a capture already posted is not posted again."
              base={{ eventId: selected }}
              submit="Retry processing now"
              onSaved={() => {
                r.reload();
                detail.reload();
              }}
            />
          )}
        </div>
      )}
    </section>
  );
}
