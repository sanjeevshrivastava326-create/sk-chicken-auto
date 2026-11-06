"use client";
import { useState } from "react";
import {
  CommandForm,
  DataTable,
  JsonHistory,
  Notice,
  useResource,
} from "../trading/common";
import { rows, obj, str, type Row } from "../trading/types";
import { when } from "@/lib/format";

const endpoint = "/api/integrations/messaging/commands";
const Form = (
  p: Omit<React.ComponentProps<typeof CommandForm>, "endpoint">,
) => <CommandForm {...p} endpoint={endpoint} />;
const KINDS = [
  "ORDER_CONFIRMATION",
  "INVOICE_NOTIFICATION",
  "PAYMENT_CONFIRMATION",
  "OUTSTANDING_REMINDER",
  "DELIVERY_NOTIFICATION",
  "CUSTOMER_STATEMENT",
  "PAYMENT_LINK",
];
const label = (k: string) => k.replaceAll("_", " ").toLowerCase();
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
const pill = (s: unknown) => (
  <span className={"status-pill status-" + str(s).toLowerCase()}>
    {str(s).replaceAll("_", " ") || "-"}
  </span>
);

export function MessagingOverview() {
  const r = useResource("/api/integrations/messaging/status");
  const d = obj(r.data),
    m = obj(d.messaging);
  return (
    <section className="operation-card" aria-labelledby="wa-health">
      <h2 id="wa-health">WhatsApp health</h2>
      <Loading r={r} />
      {r.data !== null && (
        <>
          <dl className="summary-grid">
            <div>
              <dt>Provider</dt>
              <dd>{str(m.provider)}</dd>
            </div>
            <div>
              <dt>Mode</dt>
              <dd>{str(m.mode)}</dd>
            </div>
            <div>
              <dt>Graph API version</dt>
              <dd>{str(m.graphVersion)}</dd>
            </div>
            <div>
              <dt>Access token / phone ID / WABA ID</dt>
              <dd>
                {m.tokenConfigured ? "Yes" : "No"} /{" "}
                {m.phoneNumberConfigured ? "Yes" : "No"} /{" "}
                {m.businessAccountConfigured ? "Yes" : "No"}
              </dd>
            </div>
            <div>
              <dt>Webhook secret / verify token</dt>
              <dd>
                {m.appSecretConfigured ? "Yes" : "No"} /{" "}
                {m.verifyTokenConfigured ? "Yes" : "No"}
              </dd>
            </div>
            <div>
              <dt>Secure document links</dt>
              <dd>{m.documentLinksConfigured ? "Enabled" : "Disabled"}</dd>
            </div>
            <div>
              <dt>Queued / sent</dt>
              <dd>
                {str(d.queued)} / {str(d.sent)}
              </dd>
            </div>
            <div>
              <dt>Failed / dead / unknown</dt>
              <dd>
                {str(d.failed)} / {str(d.dead)} / {str(d.unknown)}
              </dd>
            </div>
            <div>
              <dt>Opted-in customers</dt>
              <dd>{str(d.optedIn)}</dd>
            </div>
            <div>
              <dt>Approved templates</dt>
              <dd>{str(d.approvedTemplates)} of 7</dd>
            </div>
            <div>
              <dt>Last webhook</dt>
              <dd>{d.lastWebhookAt ? when(d.lastWebhookAt) : "None"}</dd>
            </div>
          </dl>
          {m.problem ? (
            <p role="alert">{str(m.problem)}</p>
          ) : (
            <p>
              WhatsApp configured. Credentials stay in server environment
              variables.
            </p>
          )}
          {m.mode === "mock" && (
            <Notice>
              Mock WhatsApp provider: messages are simulated and never reach
              customers.
            </Notice>
          )}
        </>
      )}
    </section>
  );
}

export function Templates({ role }: { role: string }) {
  const r = useResource("/api/integrations/messaging/templates");
  const d = obj(r.data);
  return (
    <section className="operation-card" aria-labelledby="wa-templates">
      <h2 id="wa-templates">WhatsApp message templates</h2>
      <p>
        Each template must be created and approved in Meta WhatsApp Manager as a
        UTILITY template using the listed variables in order ({"{{1}}"},{" "}
        {"{{2}}"}, ...). Only the current approved, active version is used.
      </p>
      <Loading r={r} />
      <DataTable
        data={rows(d.kinds)}
        columns={[
          { key: "kind", label: "Message", render: (x) => label(str(x.kind)) },
          {
            key: "variables",
            label: "Variables in order",
            render: (x) => (x.variables as string[]).join(", "),
          },
          {
            key: "name",
            label: "Meta template",
            render: (x) => str(obj(x.current).name) || "Not configured",
          },
          {
            key: "language",
            label: "Language",
            render: (x) => str(obj(x.current).language),
          },
          {
            key: "approval",
            label: "Approval",
            render: (x) => pill(obj(x.current).approval || "NOT_CONFIGURED"),
          },
          {
            key: "active",
            label: "Active",
            render: (x) => (obj(x.current).active ? "Yes" : "No"),
          },
          {
            key: "version",
            label: "Version",
            render: (x) => str(obj(x.current).version),
          },
        ]}
      />
      {role === "OWNER" ? (
        <>
          <h3>Record template configuration</h3>
          <Form
            type="configureTemplate"
            submit="Save template version"
            fields={[
              {
                name: "kind",
                label: "Message type",
                type: "select",
                required: true,
                options: KINDS.map((k) => ({ value: k, label: label(k) })),
              },
              {
                name: "name",
                label: "Meta template name",
                required: true,
                help: "Lowercase letters, digits and underscores",
              },
              {
                name: "language",
                label: "Language code",
                value: "en",
                required: true,
              },
              {
                name: "approval",
                label: "Meta approval status",
                type: "select",
                required: true,
                options: [
                  "APPROVED",
                  "PENDING",
                  "REJECTED",
                  "PAUSED",
                  "DISABLED",
                ].map((v) => ({ value: v, label: v })),
              },
              {
                name: "active",
                label: "Use for sending",
                type: "checkbox",
                value: true,
              },
              {
                name: "documentHeader",
                label: "Template has a document header",
                type: "checkbox",
              },
              {
                name: "evidence",
                label:
                  "Approval evidence (Meta template ID / screenshot reference)",
                required: true,
              },
            ]}
            onSaved={r.reload}
          />
        </>
      ) : (
        <p>Only the Owner can change template configuration.</p>
      )}
      <JsonHistory value={d.history} />
    </section>
  );
}

export function Consent() {
  const [q, setQ] = useState(""),
    [search, setSearch] = useState(""),
    [selected, setSelected] = useState<Row | null>(null),
    [disabled, setDisabled] = useState<string[]>([]);
  const r = useResource(
    "/api/integrations/messaging/consent?q=" + encodeURIComponent(search),
  );
  return (
    <section className="operation-card" aria-labelledby="wa-consent">
      <h2 id="wa-consent">Customer consent and preferences</h2>
      <p>
        Record consent only when the customer agreed to receive WhatsApp
        messages on that number. A customer replying STOP is opted out
        automatically; START restores an earlier consent.
      </p>
      <form
        className="search-row"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(q);
        }}
      >
        <label>
          Search customer name, code or mobile{" "}
          <input value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <button>Search</button>
      </form>
      <Loading r={r} />
      <DataTable
        data={rows(r.data)}
        onSelect={(x) => {
          setSelected(x);
          setDisabled((x.disabledKinds as string[] | null) ?? []);
        }}
        columns={[
          { key: "name", label: "Customer" },
          { key: "code", label: "Code" },
          {
            key: "status",
            label: "Consent",
            render: (x) => pill(x.status || "NONE"),
          },
          { key: "phone", label: "WhatsApp number" },
          { key: "source", label: "Source" },
          { key: "consentAt", label: "Recorded" },
        ]}
      />
      {selected && (
        <div className="record-detail">
          <h3>Consent for {str(selected.name)}</h3>
          <Form
            key={selected.id}
            type="setConsent"
            base={{ customerId: selected.id }}
            submit="Record consent"
            fields={[
              {
                name: "status",
                label: "Consent status",
                type: "select",
                required: true,
                value: str(selected.status) || "OPTED_IN",
                options: [
                  { value: "OPTED_IN", label: "Opted in" },
                  { value: "OPTED_OUT", label: "Opted out" },
                ],
              },
              {
                name: "phone",
                label: "WhatsApp number with country code",
                required: true,
                value:
                  str(selected.phone) ||
                  str(selected.whatsapp) ||
                  str(selected.mobile),
              },
              {
                name: "evidence",
                label: "How consent was given",
                required: true,
              },
            ]}
            onSaved={() => {
              setSelected(null);
              r.reload();
            }}
          >
            <fieldset>
              <legend>Message types the customer does not want</legend>
              {KINDS.map((k) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    checked={disabled.includes(k)}
                    onChange={(e) =>
                      setDisabled((d) =>
                        e.target.checked ? [...d, k] : d.filter((x) => x !== k),
                      )
                    }
                  />{" "}
                  {label(k)}
                </label>
              ))}
              <input
                type="hidden"
                name="disabledKinds__json"
                value={JSON.stringify(disabled)}
              />
            </fieldset>
          </Form>
        </div>
      )}
    </section>
  );
}

export function Notifications() {
  const [status, setStatus] = useState(""),
    [selected, setSelected] = useState<Row | null>(null);
  const r = useResource(
      "/api/integrations/messaging/notifications?status=" + status,
    ),
    customers = useResource("/api/integrations/messaging/consent");
  return (
    <>
      <section className="operation-card" aria-labelledby="wa-actions">
        <h2 id="wa-actions">Send notifications</h2>
        <p>
          Order, dispatch, delivery, invoice and payment messages queue
          automatically. Posting never waits for WhatsApp; queued messages are
          sent by the worker.
        </p>
        <div className="action-row">
          <Form
            type="processNotifications"
            confirmation="Send all queued WhatsApp messages now? Only opted-in customers with approved templates receive messages."
            submit="Send pending now"
            onSaved={r.reload}
          />
          <Form
            type="sendOutstandingReminders"
            submit="Queue overdue reminders"
            confirmation="Queue one reminder per overdue invoice for opted-in customers (once per day)?"
            onSaved={r.reload}
          />
        </div>
        {customers.data !== null && (
          <Form
            type="sendCustomerStatement"
            submit="Send customer statement"
            fields={[
              {
                name: "customerId",
                label: "Customer",
                type: "select",
                required: true,
                options: rows(customers.data)
                  .filter((c) => c.status === "OPTED_IN")
                  .map((c) => ({ value: c.id, label: str(c.name) })),
              },
            ]}
            onSaved={r.reload}
          />
        )}
      </section>
      <section className="operation-card" aria-labelledby="wa-status">
        <h2 id="wa-status">Notification status</h2>
        <label>
          Status{" "}
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option>
            {[
              "QUEUED",
              "SENT",
              "RETRY",
              "FAILED",
              "DEAD",
              "SKIPPED",
              "UNKNOWN",
            ].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <Loading r={r} />
        <DataTable
          data={rows(r.data)}
          onSelect={setSelected}
          columns={[
            { key: "createdAt", label: "Queued" },
            { key: "customer", label: "Customer" },
            {
              key: "kind",
              label: "Message",
              render: (x) => label(str(x.kind)),
            },
            { key: "status", label: "Status", render: (x) => pill(x.status) },
            {
              key: "delivery",
              label: "Delivery",
              render: (x) => str(x.delivery) || "-",
            },
            { key: "attempts", label: "Attempts" },
            { key: "detail", label: "Detail" },
          ]}
        />
        {selected &&
          ["FAILED", "DEAD", "SKIPPED", "UNKNOWN"].includes(
            str(selected.status),
          ) && (
            <div className="record-detail">
              <h3>
                Retry {label(str(selected.kind))} for {str(selected.customer)}
              </h3>
              {selected.status === "UNKNOWN" && (
                <p role="alert">
                  The previous attempt may already have reached the customer.
                  Resending can create a duplicate.
                </p>
              )}
              <Form
                key={selected.id}
                type="retryNotification"
                confirmation="Retry sending this WhatsApp message now? Consent and the approved template are checked again before sending."
                base={{ outboxId: selected.id }}
                submit="Retry now"
                fields={
                  selected.status === "UNKNOWN"
                    ? [
                        {
                          name: "acknowledgeDuplicateRisk",
                          label: "I accept the duplicate-message risk",
                          type: "checkbox",
                        },
                      ]
                    : []
                }
                onSaved={() => {
                  setSelected(null);
                  r.reload();
                }}
              />
            </div>
          )}
      </section>
    </>
  );
}

export function Messages() {
  const [q, setQ] = useState(""),
    [search, setSearch] = useState("");
  const r = useResource(
    "/api/integrations/messaging/messages?q=" + encodeURIComponent(search),
  );
  return (
    <section className="operation-card" aria-labelledby="wa-messages">
      <h2 id="wa-messages">Message history</h2>
      <p>
        Incoming messages are stored for staff follow-up. They never create
        orders automatically.
      </p>
      <form
        className="search-row"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(q);
        }}
      >
        <label>
          Search customer, number or text{" "}
          <input value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <button>Search</button>
      </form>
      <Loading r={r} />
      <DataTable
        data={rows(r.data)}
        columns={[
          { key: "sentAt", label: "Time" },
          {
            key: "direction",
            label: "Direction",
            render: (x) =>
              x.direction === "IN" ? "From customer" : "To customer",
          },
          {
            key: "customer",
            label: "Customer",
            render: (x) => str(x.customer) || str(x.matchNote),
          },
          { key: "phone", label: "Number" },
          { key: "body", label: "Message" },
          {
            key: "delivery",
            label: "Delivery",
            render: (x) => str(x.delivery) || "-",
          },
        ]}
      />
    </section>
  );
}
