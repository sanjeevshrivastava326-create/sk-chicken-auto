"use client";
import type { ComponentProps } from "react";
import { CommandForm, useResource, type Field } from "../trading/common";
import { str, type Row } from "../trading/types";
export const today = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
export const txt = (name: string, label: string, required = true): Field => ({
  name,
  label,
  required,
});
export const date = (): Field => ({
  name: "date",
  label: "Transaction date",
  type: "date",
  value: today(),
  required: true,
});
export const select = (
  name: string,
  label: string,
  data: Row[],
  key = "name",
  required = true,
): Field => ({
  name,
  label,
  type: "select",
  required,
  options: data.map((r) => ({ value: r.id, label: str(r[key]) })),
});
export const reasons = [
  txt("reason", "Reason"),
  txt("evidence", "Evidence reference and findings"),
];
export function Form(p: ComponentProps<typeof CommandForm>) {
  return <CommandForm {...p} endpoint="/api/payments/commands" />;
}
export function Status({ r }: { r: ReturnType<typeof useResource> }) {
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
export function Reverse({ id, reload }: { id: string; reload: () => void }) {
  return (
    <Form
      type="reverseJournal"
      base={{ id }}
      fields={[date(), ...reasons]}
      onSaved={reload}
      submit="Reverse posting"
      confirmation="Reverse this posting using retained evidence? Dependent allocations and custody constraints must pass."
    />
  );
}
