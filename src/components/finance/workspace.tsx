"use client";
import { useState, type ComponentProps } from "react";
import { PageHeader, SectionNav } from "@/ui/kit";
import { titleFor } from "@/lib/titles";
import {
  CommandForm,
  DataTable,
  JsonHistory,
  useResource,
  type Field,
} from "../trading/common";
import { rows, obj, str, type Row } from "../trading/types";
const today = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
const text = (
  name: string,
  label: string,
  value = "",
  required = true,
): Field => ({ name, label, value, required });
const date = (name = "date", label = "Posting date"): Field => ({
  name,
  label,
  type: "date",
  value: today(),
  required: true,
});
const select = (
  name: string,
  label: string,
  data: Row[],
  display = "name",
): Field => ({
  name,
  label,
  type: "select",
  required: true,
  options: data.map((r) => ({ value: r.id, label: str(r[display] || r.id) })),
});
const modes = [
  { id: "UNREGISTERED", name: "Unregistered seller - non-GST bill" },
  { id: "EXEMPT", name: "Registered seller - bill of supply" },
  { id: "GST_INTRA", name: "GST intra-state" },
  { id: "GST_INTER", name: "GST inter-state" },
];
const evidence = [
  text("reason", "Reason"),
  text("evidence", "Evidence reference and findings"),
];
function FinanceForm(props: ComponentProps<typeof CommandForm>) {
  return <CommandForm {...props} endpoint="/api/finance/commands" />;
}
function Status({ request }: { request: ReturnType<typeof useResource> }) {
  return (
    <>
      {request.loading && <p role="status">Loading financial records...</p>}
      {request.error && (
        <p role="alert">
          {request.error} <button onClick={request.reload}>Retry</button>
        </p>
      )}
    </>
  );
}
function DeliveryLines({
  customer,
  mode,
  taxes,
}: {
  customer: string;
  mode: string;
  taxes: Row[];
}) {
  const [page, setPage] = useState(1),
    [chosen, setChosen] = useState<
      Record<string, { quantity: string; taxId: string; discount: string }>
    >({});
  const request = useResource(
    "/api/finance/deliveries?id=" + customer + "&page=" + page,
  );
  const change = (id: string, key: string, value: string) =>
    setChosen((old) => ({ ...old, [id]: { ...old[id], [key]: value } }));
  return (
    <>
      <Status request={request} />
      <input
        type="hidden"
        name="items__json"
        value={JSON.stringify(
          Object.entries(chosen).map(([deliveryId, v]) => ({
            deliveryId,
            ...v,
          })),
        )}
      />
      {rows(request.data).map((r) => (
        <article className="operation-card" key={r.id}>
          <label>
            <input
              type="checkbox"
              disabled={!r.invoiceReady}
              checked={!!chosen[r.id]}
              onChange={(e) =>
                setChosen((old) => {
                  const n = { ...old };
                  if (e.target.checked)
                    n[r.id] = { quantity: "", taxId: "", discount: "0" };
                  else delete n[r.id];
                  return n;
                })
              }
            />
            {str(r.reference)} | {str(r.name)} [{str(r.unit)}]
          </label>
          <p>
            {r.invoiceReady ? "Verified" : "Billing blocked"} | Verified
            delivered: {str(r.authoritativeDelivered) || "held"} | Already
            billed: {str(r.billed)} | Rate INR {str(r.rate)}
          </p>
          {chosen[r.id] && (
            <div className="form-grid">
              <label>
                Invoice quantity
                <input
                  required
                  inputMode="decimal"
                  value={chosen[r.id].quantity}
                  onChange={(e) => change(r.id, "quantity", e.target.value)}
                />
              </label>
              <label>
                Discount INR
                <input
                  required
                  inputMode="decimal"
                  value={chosen[r.id].discount}
                  onChange={(e) => change(r.id, "discount", e.target.value)}
                />
              </label>
              <label>
                Approved tax rule
                <select
                  required
                  value={chosen[r.id].taxId}
                  onChange={(e) => change(r.id, "taxId", e.target.value)}
                >
                  <option value="">Select rule</option>
                  {taxes
                    .filter(
                      (t) => t.productId === r.productId && t.mode === mode,
                    )
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {str(t.mode)} | HSN {str(t.hsn) || "n/a"} |{" "}
                        {str(t.validFrom)} to {str(t.validTo)} | {str(t.id)}
                      </option>
                    ))}
                </select>
              </label>
            </div>
          )}
        </article>
      ))}
      <div className="pagination">
        <button
          type="button"
          disabled={page === 1}
          onClick={() => setPage(page - 1)}
        >
          Previous deliveries
        </button>
        <span>
          Page {page}; selected {Object.keys(chosen).length}
        </span>
        <button
          type="button"
          disabled={rows(request.data).length < 50}
          onClick={() => setPage(page + 1)}
        >
          Next deliveries
        </button>
      </div>
    </>
  );
}
function NewInvoice({ catalog, reload }: { catalog: Row; reload: () => void }) {
  const [customer, setCustomer] = useState(""),
    [mode, setMode] = useState("UNREGISTERED");
  return (
    <details className="panel">
      <summary>Create invoice draft</summary>
      <p>
        Only verified delivery quantities may be billed. Drafts do not create
        receivables or consume the invoice number sequence.
      </p>
      <FinanceForm
        type="draftInvoice"
        fields={[
          {
            ...select("customerId", "Customer", rows(catalog.customers)),
            onChange: setCustomer,
          },
          select(
            "profileId",
            "Approved seller profile",
            rows(catalog.profiles),
          ),
          {
            ...select("mode", "Document mode", modes),
            value: mode,
            onChange: setMode,
          },
          text("stateCode", "Place of supply state code"),
          date("date", "Invoice date"),
          date("dueDate", "Due date"),
          text("reason", "Billing reference / reason"),
        ]}
        onSaved={reload}
        submit="Save draft for preview"
      >
        {customer ? (
          <DeliveryLines
            key={customer + mode}
            customer={customer}
            mode={mode}
            taxes={rows(catalog.taxes)}
          />
        ) : (
          <p>Select a customer to load deliveries.</p>
        )}
      </FinanceForm>
    </details>
  );
}
function InvoiceCard({
  row,
  role,
  reload,
}: {
  row: Row;
  role: string;
  reload: () => void;
}) {
  const seller = obj(obj(row.snapshot).seller),
    customer = obj(obj(row.snapshot).customer),
    writer = role !== "SALES";
  return (
    <section className="panel record-detail">
      <h2>{str(row.number) || "Draft " + row.id}</h2>
      <p>
        <strong>{str(row.financialStatus)}</strong> | {str(row.mode)} |{" "}
        {str(row.date)} | Due {str(row.dueDate)}
      </p>
      <p>
        {str(seller.name)} | {str(seller.address)} | GSTIN{" "}
        {str(seller.gstin) || "Not registered"}
      </p>
      <p>
        Bill to {str(customer.name)} | {str(customer.address)} | GSTIN{" "}
        {str(customer.gstin) || "Not supplied"}
      </p>
      <DataTable
        data={rows(row.items).map((i) => ({
          ...i,
          name: str(obj(obj(i.snapshot).product).name),
          unit: str(obj(obj(i.snapshot).product).unit),
          hsn: str(obj(obj(i.snapshot).tax).hsn),
        }))}
        columns={[
          { key: "name", label: "Product" },
          { key: "unit", label: "Unit" },
          { key: "hsn", label: "HSN" },
          { key: "quantity", label: "Qty" },
          { key: "rate", label: "Rate" },
          { key: "discount", label: "Discount" },
          { key: "net", label: "Net" },
          { key: "cgst", label: "CGST" },
          { key: "sgst", label: "State tax" },
          { key: "igst", label: "IGST" },
          { key: "cess", label: "Cess" },
        ]}
      />
      <p>
        <strong>Total INR {str(row.total)}</strong> | Net {str(row.net)} | Tax{" "}
        {str(row.tax)} | Credited {str(row.credited)} | Outstanding{" "}
        {str(row.outstanding)}
      </p>
      <p>
        Allocated payments INR {str(row.paid)}. A credit note is not a cash
        receipt.
      </p>
      <a
        href={"/api/finance/document?id=" + row.id}
        target="_blank"
        rel="noreferrer"
      >
        {row.status === "DRAFT" ? "Download draft PDF" : "Download invoice PDF"}
      </a>
      {writer && row.status === "DRAFT" && (
        <>
          <FinanceForm
            type="postInvoice"
            base={{ id: row.id }}
            onSaved={reload}
            submit="Post invoice"
            confirmation="Post this invoice and its balanced journal permanently? Delivery and stock cost checks will run again."
          />
          <FinanceForm
            type="cancelInvoice"
            base={{ id: row.id }}
            fields={[text("reason", "Cancellation reason")]}
            onSaved={reload}
            submit="Cancel draft"
            confirmation="Cancel this draft? Its evidence will be retained."
          />
        </>
      )}
      {writer && row.status === "POSTED" && !row.reversal && (
        <details>
          <summary>Credit note</summary>
          <p>
            Value-only allowance. No stock is returned and billed quantity is
            not released.
          </p>
          <FinanceForm
            type="creditInvoice"
            base={{ invoiceId: row.id }}
            fields={[text("net", "Net credit INR"), date(), ...evidence]}
            onSaved={reload}
            submit="Post credit note"
            confirmation="Post an immutable credit note and reduce receivables?"
          />
        </details>
      )}
      {rows(row.credits).map((c) => (
        <p key={c.id}>
          Credit {str(c.number)} | {str(c.financialStatus)} | Net INR{" "}
          {str(c.net)} | Journal {str(c.journalId)}
        </p>
      ))}
      {role === "OWNER" && row.status === "POSTED" && !row.reversal && (
        <details>
          <summary>Reverse invoice</summary>
          <FinanceForm
            type="reverseJournal"
            base={{ id: row.journalId }}
            fields={[date(), ...evidence]}
            onSaved={reload}
            submit="Reverse invoice posting"
            confirmation="Create a full opposite journal? Reverse active credit notes first."
          />
        </details>
      )}
      <details>
        <summary>Source and audit history</summary>
        <JsonHistory value={row.history} />
        {Boolean(row.reversal) && <JsonHistory value={row.reversal} />}
        <p>
          Document ID {row.id} | Journal {str(row.journalId)}
        </p>
      </details>
    </section>
  );
}
export function FinanceWorkspace({
  section,
  role,
  initialId,
}: {
  section: string;
  role: string;
  initialId?: string;
}) {
  const [q, setQ] = useState(""),
    [page, setPage] = useState(1),
    [party, setParty] = useState(initialId ?? ""),
    [from, setFrom] = useState("1900-01-01"),
    [to, setTo] = useState(today());
  const writer = role !== "SALES",
    catalogRequest = useResource(
      "/api/finance/" + (writer ? "catalog" : "customers"),
    ),
    catalog = writer
      ? obj(catalogRequest.data)
      : { id: "", customers: catalogRequest.data };
  const resource =
    section === "billing-settings"
      ? "trial-balance"
      : section === "inventory-recognition"
        ? "inventory"
        : section;
  const statement = section.endsWith("-ledger"),
    params = new URLSearchParams({ q, page: String(page), from, to });
  if (statement && party) params.set("id", party);
  else if (initialId && !statement) params.set("id", initialId);
  // Ledgers request nothing until a party is chosen (previously fetched an unused list).
  const request = useResource(
    "/api/finance/" + resource + "?" + params.toString(),
    !statement || !!party,
  );
  const reload = () => {
    request.reload();
    catalogRequest.reload();
  };
  const sections = writer
    ? [
        "invoices",
        "customer-ledger",
        "supplier-ledger",
        "inventory-recognition",
        "journals",
        "trial-balance",
        "ageing",
        "billing-settings",
      ]
    : ["invoices", "customer-ledger", "ageing"];
  return (
    <>
      <PageHeader
        eyebrow="Finance"
        title={titleFor(section)}
        description="Posted accounting data. Sales and receivables are separate from collections; payments and cash custody live in Payments and cash."
      />
      <SectionNav
        label="Financial sections"
        groups={[
          { label: "Billing", items: ["invoices", "billing-settings"] },
          {
            label: "Ledgers",
            items: [
              "customer-ledger",
              "supplier-ledger",
              "journals",
              "trial-balance",
            ],
          },
          {
            label: "Receivables and stock",
            items: ["ageing", "inventory-recognition"],
          },
        ]
          .map((g) => ({
            label: g.label,
            items: g.items
              .filter((s) => sections.includes(s))
              .map((s) => ({ href: "/finance/" + s, label: titleFor(s) })),
          }))
          .filter((g) => g.items.length)}
      />
      <p className="notice">
        Posted entries are immutable: corrections use linked credit notes or
        reversals. Expenses and daily closing are in their own workspaces.
      </p>
      <Status request={catalogRequest} />
      <div className="filters">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setQ(String(new FormData(e.currentTarget).get("q") ?? ""));
          }}
        >
          <label>
            Search financial records
            <input name="q" />
          </label>
          <button>Search</button>
        </form>
        <button onClick={reload}>Refresh</button>
      </div>
      <Status request={request} />
      {section === "invoices" && (
        <>
          {writer && <NewInvoice catalog={catalog} reload={reload} />}
          <p>{!rows(request.data).length ? "No matching invoices." : ""}</p>
          {rows(request.data).map((r) => (
            <InvoiceCard key={r.id} row={r} role={role} reload={reload} />
          ))}
        </>
      )}
      {section === "billing-settings" && (
        <>
          <p>
            Owner records legally validated registration and product-specific
            tax rules. No GST applicability or rates are supplied by this
            software. E-invoicing/IRN, reverse-charge and export workflows are
            not implemented; do not use these documents for transactions
            requiring them.
          </p>
          {role === "OWNER" && (
            <>
              <section className="panel">
                <h2>New seller profile</h2>
                <FinanceForm
                  type="configureBilling"
                  fields={[
                    text("name", "Legal seller name"),
                    text("address", "Registered billing address"),
                    text("stateCode", "Seller state code"),
                    {
                      name: "registered",
                      label: "GST registered",
                      type: "checkbox",
                    },
                    text("gstin", "GSTIN", "", false),
                    text("prefix", "Invoice prefix (1-3 uppercase letters)"),
                    text(
                      "evidence",
                      "Approval evidence / applicability decision",
                    ),
                  ]}
                  onSaved={reload}
                  submit="Record approved profile"
                />
              </section>
              <section className="panel">
                <h2>New immutable product tax rule</h2>
                <FinanceForm
                  type="configureTax"
                  fields={[
                    select("productId", "Product", rows(catalog.products)),
                    select("mode", "Document mode", modes),
                    text("hsn", "HSN / classification", "", false),
                    ...["cgst", "sgst", "igst", "cess"].map((n) =>
                      text(n, n.toUpperCase() + " percent"),
                    ),
                    select("stateTaxLabel", "State component", [
                      { id: "SGST", name: "SGST" },
                      { id: "UTGST", name: "UTGST" },
                    ]),
                    date("validFrom", "Valid from"),
                    date("validTo", "Valid to"),
                    text("evidence", "Tax approval evidence"),
                  ]}
                  onSaved={reload}
                  submit="Record approved tax rule"
                />
              </section>
            </>
          )}
          <details>
            <summary>Configuration history</summary>
            <JsonHistory value={catalog.profiles} />
            <JsonHistory value={catalog.taxes} />
          </details>
        </>
      )}
      {section === "inventory-recognition" && (
        <>
          <p>
            Recognise received stock once against supplier payables.
            Opening-stock recognition is Owner-only. This does not receive or
            move physical inventory.
          </p>
          {rows(request.data).map((r) => (
            <section key={r.id} className="panel">
              <h2>
                {str(r.name)} | Lot {str(r.reference)}
              </h2>
              <p>
                {str(r.supplier) || "Opening stock"} | Allocated source cost INR{" "}
                {str(r.amount)} |{" "}
                {r.recognition ? "Recognised" : "Not recognised"}
              </p>
              {!r.recognition && (
                <FinanceForm
                  type="recogniseInventory"
                  base={{ lotId: r.id }}
                  fields={[date(), ...evidence]}
                  onSaved={reload}
                  submit="Recognise source inventory"
                  confirmation="Post this source inventory value and supplier payable/opening equity?"
                />
              )}
              <p>Journal {str(r.journalId)}</p>
            </section>
          ))}
        </>
      )}
      {statement && (
        <>
          <label>
            Statement party
            <select value={party} onChange={(e) => setParty(e.target.value)}>
              <option value="">Select a party</option>
              {rows(
                section === "supplier-ledger"
                  ? catalog.suppliers
                  : catalog.customers,
              ).map((c) => (
                <option key={c.id} value={c.id}>
                  {str(c.name)} | {str(c.code)}
                </option>
              ))}
            </select>
          </label>
          <div className="form-grid">
            <label>
              From
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </label>
            <label>
              To
              <input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </label>
          </div>
          {party && (
            <section className="panel">
              <p>
                Opening (debit positive): INR {str(obj(request.data).opening)} |
                Closing: INR {str(obj(request.data).balance)}
                {section === "supplier-ledger"
                  ? " | Payable: INR " + str(obj(request.data).payable)
                  : " | Receivables: INR " +
                    str(obj(request.data).receivable) +
                    " | Unallocated advances: INR " +
                    str(obj(request.data).advance) +
                    " | Closing is the net customer position"}
              </p>
              <a
                href={
                  "/api/finance/export?resource=" +
                  section +
                  "&" +
                  params.toString()
                }
                target="_blank"
                rel="noreferrer"
              >
                Download statement CSV
              </a>
              <DataTable
                data={rows(obj(request.data).entries)}
                columns={[
                  { key: "date", label: "Date" },
                  { key: "kind", label: "Transaction" },
                  { key: "accountCode", label: "Account" },
                  { key: "sourceId", label: "Reference" },
                  { key: "debit", label: "Debit" },
                  { key: "credit", label: "Credit" },
                  { key: "running", label: "Balance" },
                ]}
              />
            </section>
          )}
          {role === "OWNER" && party && (
            <details>
              <summary>Controlled opening balance</summary>
              <FinanceForm
                key={party}
                type="openingBalance"
                base={
                  section === "supplier-ledger"
                    ? { supplierId: party }
                    : { customerId: party }
                }
                fields={[
                  text("reference", "Unique opening document reference"),
                  text("amount", "Amount INR"),
                  select("side", "Ledger side", [
                    { id: "DEBIT", name: "Debit" },
                    { id: "CREDIT", name: "Credit" },
                  ]),
                  date(),
                  ...evidence,
                ]}
                onSaved={reload}
                submit="Post opening balance"
                confirmation="Post this evidenced opening balance permanently?"
              />
            </details>
          )}
        </>
      )}
      {section === "journals" &&
        rows(request.data).map((r) => (
          <section key={r.id} className="panel">
            <h2>
              {str(r.kind)} | {str(r.date)}
            </h2>
            <p>
              {str(r.reason)} | Evidence: {str(r.evidence)} | ID {r.id}
            </p>
            <DataTable
              data={rows(r.lines)}
              columns={[
                { key: "accountCode", label: "Account" },
                { key: "debit", label: "Debit" },
                { key: "credit", label: "Credit" },
                { key: "customerId", label: "Customer" },
                { key: "supplierId", label: "Supplier" },
              ]}
            />
            {role === "OWNER" && r.kind !== "REVERSAL" && (
              <details>
                <summary>Correct through reversal</summary>
                <FinanceForm
                  type="reverseJournal"
                  base={{ id: r.id }}
                  fields={[date(), ...evidence]}
                  onSaved={reload}
                  submit="Post opposite journal"
                  confirmation="Reverse this posting permanently? Dependency checks apply."
                />
              </details>
            )}
          </section>
        ))}
      {section === "trial-balance" && (
        <>
          <a
            href={"/api/finance/export?resource=trial-balance&to=" + to}
            target="_blank"
            rel="noreferrer"
          >
            Download trial balance CSV
          </a>
          <DataTable
            data={rows(request.data).map((r) => ({ ...r, id: str(r.code) }))}
            columns={[
              { key: "code", label: "Account" },
              { key: "name", label: "Name" },
              { key: "type", label: "Type" },
              { key: "debit", label: "Debit" },
              { key: "credit", label: "Credit" },
              { key: "balance", label: "Net debit" },
            ]}
          />
        </>
      )}
      {section === "ageing" && (
        <DataTable
          data={rows(request.data)}
          columns={[
            { key: "number", label: "Invoice" },
            { key: "name", label: "Customer" },
            { key: "dueDate", label: "Due date" },
            { key: "daysOverdue", label: "Days overdue (negative = not due)" },
            { key: "outstanding", label: "Outstanding INR" },
          ]}
        />
      )}
      {!statement && (
        <div className="pagination">
          <button disabled={page === 1} onClick={() => setPage(page - 1)}>
            Previous page
          </button>
          <span>Page {page}; up to 50 records</span>
          <button
            disabled={rows(request.data).length < 50}
            onClick={() => setPage(page + 1)}
          >
            Next page
          </button>
        </div>
      )}
    </>
  );
}
