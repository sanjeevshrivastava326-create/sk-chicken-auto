"use client";
import Link from "next/link";
import { CommandForm, JsonHistory } from "./common";
import { obj, rows, str } from "./types";
import { text } from "./masters";
export function Exceptions({
  data,
  role,
  reload,
}: {
  data: unknown;
  role: string;
  reload: () => void;
}) {
  return (
    <>
      <p className="notice">
        Stock quantities remain in operational reports. A billing hold is not a
        stock write-off. Unknown-origin records are treated as potentially real.
        No measurement or loss approval is inferred from the original record.
      </p>
      {role === "OWNER" && (
        <CommandForm
          type="scanHistoricalExceptions"
          confirmation="Scan historical deliveries for exceptions? Newly found conflicts are recorded and become billing holds until an evidence-backed Owner decision."
          onSaved={reload}
          submit="Scan for historical exceptions"
        />
      )}
      {!rows(data).length && <p>No registered exceptions match this search.</p>}
      {rows(data).map((issue) => {
        const delivery = obj(issue.delivery),
          load = obj(delivery.dispatchItem),
          item = obj(load.item),
          product = obj(item.product),
          gate = obj(issue.billingReadiness);
        const decisions =
          issue.status === "FLAGGED"
            ? [{ value: "START", label: "Start Owner review" }]
            : issue.status === "UNDER_REVIEW"
              ? [
                  ...(issue.kind === "KG_CONFLICT"
                    ? [
                        {
                          value: "CORRECT_KG",
                          label: "Approve evidenced KG correction",
                        },
                      ]
                    : [
                        {
                          value: "APPROVE_LOSS",
                          label: "Approve evidenced historical loss",
                        },
                      ]),
                  {
                    value: "REJECT",
                    label:
                      issue.kind === "KG_CONFLICT"
                        ? "Reject correction; retain billing hold"
                        : "Reject loss approval; restore unresolved custody",
                  },
                  ...([
                    "AUTOMATED_TEST",
                    "SYNTHETIC_DEVELOPMENT",
                    "SEED",
                  ].includes(str(issue.origin))
                    ? [
                        {
                          value: "QUARANTINE_FIXTURE",
                          label: "Quarantine proven test fixture permanently",
                        },
                      ]
                    : []),
                ]
              : [];
        return (
          <section key={issue.id} className="panel record-detail">
            <h2>
              {str(issue.kind)} | {str(product.name)} [{str(product.unit)}]
            </h2>
            <p>
              {str(issue.status)} | Origin: {str(issue.origin)} | Revision{" "}
              {str(issue.sequence)}
            </p>
            <p>
              Source: {str(issue.sourceId)} |{" "}
              <Link href={"/delivery-history?id=" + issue.deliveryId}>
                Original delivery
              </Link>
            </p>
            <p>
              Original delivered: {str(delivery.delivered)} | Original measured
              kg: {str(delivery.measuredWeightKg) || "Not recorded"} | Current
              ledger delivered: {str(gate.ledgerDelivered)}
            </p>
            <p>
              <strong>
                {gate.invoiceReady
                  ? "Operationally invoice-ready"
                  : "Billing blocked"}
              </strong>{" "}
              | Authoritative delivered quantity:{" "}
              {gate.invoiceReady
                ? str(gate.authoritativeDelivered)
                : "Unavailable while blocked"}
            </p>
            <details>
              <summary>Preserved original evidence</summary>
              <JsonHistory value={issue.sourceSnapshot} />
            </details>
            <h3>Immutable review history</h3>
            {rows(issue.reviews).map((review) => (
              <article key={review.id} className="operation-card">
                <p>
                  {str(review.createdAt)} UTC | {str(obj(review.reviewer).name)}{" "}
                  | {str(review.decision)} | {str(review.status)}
                </p>
                <p>{str(review.reason)}</p>
                <p>Evidence: {str(review.evidence)}</p>
                <p>
                  Before: {str(review.beforeQuantity)} | Corrected:{" "}
                  {str(review.correctedQuantity) || "No quantity correction"}
                </p>
                <JsonHistory value={review.originalValues} />
              </article>
            ))}
            {role === "OWNER" &&
              decisions.map((decision) => (
                <details key={decision.value} className="operation-card">
                  <summary>{decision.label}</summary>
                  {decision.value === "CORRECT_KG" && (
                    <p className="notice">
                      Confirm the delivered quantity from evidence, or reduce it
                      with a verified return. The difference moves to
                      RETURN_PENDING and requires physical return receipt.
                      Increases require separate verified fulfilment and remain
                      blocked here.
                    </p>
                  )}
                  {decision.value === "REJECT" &&
                    issue.kind === "UNAUTHORISED_LOSS" && (
                      <p className="notice">
                        The previously posted loss returns to unresolved driver
                        custody. This does not claim missing stock was
                        physically found. Owner investigation/classification
                        remains required.
                      </p>
                    )}
                  <CommandForm
                    type="reviewException"
                    base={{
                      exceptionId: issue.id,
                      expectedSequence: Number(issue.sequence),
                      decision: decision.value,
                    }}
                    fields={[
                      ...(decision.value === "CORRECT_KG"
                        ? [text("correctedQuantity", "Verified delivered kg")]
                        : []),
                      text("reason", "Review reason"),
                      text("evidence", "Evidence reference and findings"),
                    ]}
                    onSaved={reload}
                    submit={decision.label}
                    confirmation="Record this Owner decision permanently, with the stated evidence and any linked custody correction?"
                  />
                </details>
              ))}
          </section>
        );
      })}
    </>
  );
}
