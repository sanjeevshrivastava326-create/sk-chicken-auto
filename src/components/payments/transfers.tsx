"use client";
import { useState } from "react";
import { JsonHistory } from "../trading/common";
import { rows, str, type Row } from "../trading/types";
import { Form, Reverse, txt, date, select, reasons } from "./common";
import { CashCounter, type Note } from "./counter";
export function SubmitTransfer({
  kind,
  catalog,
  reload,
}: {
  kind: string;
  catalog: Row;
  reload: () => void;
}) {
  const [notes, setNotes] = useState<Note[]>([]),
    [declared, setDeclared] = useState("");
  return (
    <section className="operation-card">
      <h2>
        {kind === "HANDOVER"
          ? "Submit cash handover"
          : "Record cash bank deposit"}
      </h2>
      <p>
        {kind === "HANDOVER"
          ? "Expected amount is the full available cash balance at submission. Differences require independent counting and Owner approval."
          : "Submission moves cash into pending-bank custody. Verification confirms the deposit without another customer collection."}
      </p>
      <Form
        type="submitCashTransfer"
        base={{ kind }}
        fields={[
          kind === "HANDOVER"
            ? select("toId", "Receiving accountant", rows(catalog.recipients))
            : select(
                "bankAccountId",
                "Destination bank",
                rows(catalog.banks),
                "label",
              ),
          { ...txt("declared", "Declared cash INR"), onChange: setDeclared },
          txt("reference", "Unique transfer reference"),
          date(),
          ...reasons,
        ]}
        onSaved={reload}
        submit={kind === "HANDOVER" ? "Submit handover" : "Submit bank deposit"}
        confirmation="Submit this cash custody record? Counts and current custody will be validated."
      >
        <CashCounter
          values={rows(catalog.denominations).map((n) => str(n.value))}
          notes={notes}
          onChange={setNotes}
          declared={declared}
        />
        <input
          type="hidden"
          name="denominations__json"
          value={JSON.stringify(notes)}
        />
      </Form>
    </section>
  );
}
export function TransferCard({
  t,
  catalog,
  role,
  userId,
  reload,
}: {
  t: Row;
  catalog: Row;
  role: string;
  userId: string;
  reload: () => void;
}) {
  const [notes, setNotes] = useState<Note[]>([]),
    [counted, setCounted] = useState(""),
    admin = ["OWNER", "ACCOUNTANT"].includes(role);
  return (
    <article className="operation-card">
      <h2>
        {str(t.reference)} - {str(t.kind)}
      </h2>
      <p>
        <strong>{str(t.status)}</strong> | {str(t.sender)} ?{" "}
        {str(t.recipient || t.bank)}
      </p>
      <p>
        Expected INR {str(t.expected)} | Declared INR {str(t.declared)} |
        Independently counted INR {str(t.counted ?? "Not counted")}
      </p>
      <p>Customer receipts are unaffected by custody differences.</p>
      {admin &&
        t.fromId !== userId &&
        t.status === "SUBMITTED" &&
        (t.kind === "DEPOSIT" || t.toId === userId) && (
          <details>
            <summary>
              {t.kind === "HANDOVER"
                ? "Count received cash"
                : "Confirm external bank credit"}
            </summary>
            <Form
              type="reviewCashTransfer"
              base={{
                id: t.id,
                expectedSequence: t.sequence,
                decision: "COUNT",
              }}
              fields={[
                {
                  ...txt("counted", "Actual received amount INR"),
                  onChange: setCounted,
                },
                date(),
                ...reasons,
              ]}
              onSaved={reload}
              submit="Record independent count"
              confirmation="Record actual count and evidence? Differences will require Owner review."
            >
              {t.kind === "HANDOVER" && (
                <CashCounter
                  values={rows(catalog.denominations).map((n) => str(n.value))}
                  notes={notes}
                  onChange={setNotes}
                  declared={counted}
                />
              )}
              <input
                type="hidden"
                name="denominations__json"
                value={JSON.stringify(notes)}
              />
            </Form>
          </details>
        )}
      {role === "OWNER" &&
        t.fromId !== userId &&
        t.status === "DISCREPANCY" && (
          <Form
            type="reviewCashTransfer"
            base={{
              id: t.id,
              expectedSequence: t.sequence,
              decision: "APPROVE",
            }}
            fields={[date(), ...reasons]}
            onSaved={reload}
            submit="Approve cash discrepancy"
            confirmation="Approve the count and retain the difference in suspense? Customer balances will not change."
          />
        )}
      {admin &&
        t.fromId !== userId &&
        ["SUBMITTED", "DISCREPANCY"].includes(str(t.status)) && (
          <Form
            type="reviewCashTransfer"
            base={{
              id: t.id,
              expectedSequence: t.sequence,
              decision: "REJECT",
            }}
            fields={[date(), ...reasons]}
            onSaved={reload}
            submit="Reject transfer"
            confirmation="Reject verification? Rejected bank deposits stay pending until an evidenced Owner reversal."
          />
        )}
      {t.kind === "HANDOVER" &&
        t.fromId === userId &&
        t.status === "SUBMITTED" && (
          <Form
            type="reviewCashTransfer"
            base={{
              id: t.id,
              expectedSequence: t.sequence,
              decision: "CANCEL",
            }}
            fields={[date(), ...reasons]}
            onSaved={reload}
            submit="Cancel uncounted handover"
            confirmation="Cancel the uncounted handover and release its reservation?"
          />
        )}
      {role === "OWNER" &&
        Boolean(t.verificationJournalId) &&
        t.status === "VERIFIED" && (
          <details>
            <summary>Reverse verified transfer</summary>
            <Reverse id={str(t.verificationJournalId)} reload={reload} />
          </details>
        )}
      {role === "OWNER" &&
        t.kind === "DEPOSIT" &&
        ["REJECTED", "REVERSED", "SUBMITTED"].includes(str(t.status)) && (
          <details>
            <summary>Reverse deposit submission after cash is returned</summary>
            <p>
              Requires actual returned-cash evidence; rejection does not imply
              cash has returned.
            </p>
            <Reverse id={str(t.journalId)} reload={reload} />
          </details>
        )}
      <JsonHistory
        value={{
          denominations: t.denominations,
          reason: t.reason,
          evidence: t.evidence,
          reviews: t.reviews,
        }}
      />
    </article>
  );
}
