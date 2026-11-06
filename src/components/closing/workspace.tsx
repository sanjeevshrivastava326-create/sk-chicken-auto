"use client";
import { useState } from "react";
import { PageHeader } from "@/ui/kit";
import {
  CommandForm,
  DataTable,
  JsonHistory,
  useResource,
} from "../trading/common";
import { rows, obj, str, type Row } from "../trading/types";
import { today, txt, reasons, Status } from "../payments/common";
import { CashCounter, type Note } from "../payments/counter";
const endpoint = "/api/closing/commands";
function Count({
  c,
  date,
  denoms,
  reload,
}: {
  c: Row;
  date: string;
  denoms: Row[];
  reload: () => void;
}) {
  const [notes, setNotes] = useState<Note[]>([]),
    [declared, setDeclared] = useState("");
  return (
    <CommandForm
      endpoint={endpoint}
      type="countClosingCash"
      base={{ date, custodianId: c.custodianId }}
      fields={[
        { ...txt("counted", "Physical cash INR"), onChange: setDeclared },
        txt("evidence", "Independent count evidence"),
      ]}
      onSaved={reload}
      submit="Save independent count"
    >
      <CashCounter
        values={denoms.map((n) => str(n.value))}
        notes={notes}
        onChange={setNotes}
        declared={declared}
      />
      <input
        type="hidden"
        name="denominations__json"
        value={JSON.stringify(notes)}
      />
    </CommandForm>
  );
}
export function ClosingWorkspace({
  role,
  userId,
}: {
  role: string;
  userId: string;
}) {
  const [date, setDate] = useState(today()),
    r = useResource("/api/closing/day?date=" + date),
    data = obj(r.data),
    s = obj(data.state),
    snap = obj(data.snapshot),
    ready = !r.loading && !r.error && str(snap.date) === date;
  return (
    <div className="trading-workspace">
      <PageHeader
        eyebrow="Finance"
        title="Daily closing"
        description="Review expected cash, resolve blockers, record independent counts and acknowledge warnings before closing. Closed dates are protected."
      />
      <label>
        Business date (Asia/Kolkata)
        <input
          type="date"
          disabled={r.loading}
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </label>
      <Status r={r} />
      {!ready ? (
        <p role="status">Loading selected closing day...</p>
      ) : (
        <>
          <p>Status: {str(s.status || "Not opened")}</p>
          {!data.state && !r.loading && (
            <CommandForm
              endpoint={endpoint}
              type="openClosing"
              confirmation="Open the closing review for this date? Expected cash, blockers and warnings are captured as a snapshot; counts and closure follow as separate steps."
              base={{ date }}
              onSaved={r.reload}
              submit="Open day review"
            />
          )}
          <section className="operation-card">
            <h2>Closure blockers</h2>
            <DataTable
              data={rows(snap.blockers)}
              columns={[
                { key: "code", label: "Type" },
                { key: "reference", label: "Source" },
                { key: "message", label: "Resolution needed" },
              ]}
            />
            <h3>Warnings requiring acknowledgement</h3>
            <JsonHistory value={snap.warnings} />
          </section>
          {rows(snap.cash).map((c) => (
            <section
              key={str(c.custodianId)}
              data-custodian-id={str(c.custodianId)}
              className="operation-card"
            >
              <h2>{str(c.name)}</h2>
              <p>
                Opening INR {str(c.opening)} + received {str(c.received)} -
                expenses {str(c.expenses)} + other net transfers/adjustments{" "}
                {str(c.other)} = expected INR {str(c.expected)}
              </p>
              <p>Counted INR {str(c.counted ?? "Not counted")}</p>
              {Boolean(data.state) &&
                s.status !== "CLOSED" &&
                c.custodianId !== userId && (
                  <Count
                    c={c}
                    date={date}
                    denoms={rows(data.denominations)}
                    reload={r.reload}
                  />
                )}
              {role === "OWNER" &&
                Boolean(c.countId) &&
                c.custodianId !== userId &&
                str(c.expected) !== str(c.counted) &&
                s.status !== "CLOSED" && (
                  <CommandForm
                    endpoint={endpoint}
                    type="resolveClosingCash"
                    base={{ countId: c.countId }}
                    fields={reasons}
                    onSaved={r.reload}
                    submit="Authorise evidenced variance to suspense"
                    confirmation="Approve the actual count difference into suspense? This does not write it off or change customer receipts."
                  />
                )}
            </section>
          ))}
          {Boolean(data.state) && (
            <section className="operation-card">
              <h2>Closing decision</h2>
              {[
                ...(s.status !== "CLOSED" ? ["REVIEW"] : []),
                ...(s.status === "REVIEW" ? ["CLOSED"] : []),
                ...(s.status === "CLOSED" && role === "OWNER"
                  ? ["REOPENED"]
                  : []),
              ].map((action) => (
                <CommandForm
                  key={action}
                  endpoint={endpoint}
                  type="closingAction"
                  base={{ date, expectedSequence: s.sequence, action }}
                  fields={[
                    ...reasons,
                    ...(action === "CLOSED"
                      ? [
                          {
                            name: "acknowledgeWarnings",
                            label:
                              "I reviewed and acknowledge all reported warnings",
                            type: "checkbox",
                            required: true,
                          },
                        ]
                      : []),
                  ]}
                  onSaved={r.reload}
                  submit={action}
                  confirmation={
                    action === "CLOSED"
                      ? "Close this date and lock earlier postings? Confirm you have reviewed every warning and exception."
                      : "Record " + action + " with retained evidence?"
                  }
                />
              ))}
              <h3>Immutable snapshot history</h3>
              <JsonHistory value={data.history} />
            </section>
          )}
        </>
      )}
    </div>
  );
}
