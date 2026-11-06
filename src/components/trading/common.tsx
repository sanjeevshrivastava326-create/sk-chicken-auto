"use client";
import { useState, useRef, useSyncExternalStore } from "react";
const noop = () => () => undefined;
import { Columns3, Rows3 } from "lucide-react";
import { EmptyState, Skeleton } from "@/ui/kit";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { HttpError } from "@/ui/providers";
import { useConfirm } from "@/ui/confirm";
import { useToast } from "@/ui/toast";
import type { Row } from "./types";
import { rows, str } from "./types";
import { isTimestamp, when } from "@/lib/format";
// Cached, deduplicated GET reads keyed by URL (same shape as before for all callers).
export function useResource(url: string, enabled = true) {
  const q = useQuery({
    queryKey: [url],
    enabled,
    queryFn: async ({ signal }) => {
      const r = await fetch(url, { signal, cache: "no-store" });
      const body = await r.json().catch(() => ({}));
      if (!r.ok)
        throw new HttpError(body.error || "Unable to load records", r.status);
      return body as unknown;
    },
  });
  return {
    data: (q.data ?? null) as unknown,
    error: q.error ? q.error.message : "",
    loading: q.isFetching && q.data === undefined,
    refreshing: q.isFetching,
    reload() {
      void q.refetch();
    },
  };
}
export type Field = {
  name: string;
  label: string;
  type?: string;
  value?: string | number | boolean;
  options?: { value: string; label: string }[];
  required?: boolean;
  disabled?: boolean;
  onChange?: (value: string) => void;
  help?: string;
};
export function CommandForm({
  type,
  base = {},
  fields = [],
  children,
  onSaved,
  submit = "Save",
  confirmation,
  draftKey,
  endpoint = "/api/trading/commands",
}: {
  type: string;
  base?: Record<string, unknown>;
  fields?: Field[];
  children?: React.ReactNode;
  onSaved: () => void;
  submit?: string;
  confirmation?: string;
  draftKey?: string;
  endpoint?: string;
}) {
  const [committed, setCommitted] = useState(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const confirm = useConfirm();
  const toast = useToast();
  const queryClient = useQueryClient();
  const formRef = useRef<HTMLFormElement>(null);
  const captureTime = useRef<string | null>(null);
  const attempt = useRef<{ hash: string; requestId: string } | null>(null);
  async function send(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (committed) return;
    setError("");
    setMessage("");
    // Capture the form before any await: React clears currentTarget afterwards.
    const form = event.currentTarget;
    if (
      confirmation &&
      !(await confirm({
        title: submit.replace(/[→↗]/g, "").trim() + "?",
        body: confirmation,
        confirmLabel: "Confirm",
        tone: /cancel|reverse|reject|refund|delete/i.test(submit)
          ? "danger"
          : "default",
      }))
    )
      return;
    const data = new FormData(form);
    const command: Record<string, unknown> = { type, ...base };
    for (const field of fields) {
      if (field.disabled) continue;
      const value = data.get(field.name);
      if (field.type === "checkbox") command[field.name] = value === "on";
      else if (field.type === "number") command[field.name] = Number(value);
      else if (value !== null && value !== "")
        command[field.name] = String(value);
      else if (field.name === "gstin" || field.name === "whatsapp")
        command[field.name] = "";
    }
    for (const [name, value] of data.entries())
      if (name.endsWith("__json")) {
        try {
          command[name.slice(0, -6)] = JSON.parse(String(value));
        } catch {
          setError("Invalid form data");
          return;
        }
      }
    if (type === "deliver") {
      captureTime.current ??= new Date().toISOString();
      command.capturedAt = captureTime.current;
    }
    const hash = JSON.stringify(command);
    if (attempt.current?.hash !== hash)
      attempt.current = {
        hash,
        requestId:
          attempt.current?.hash === ""
            ? attempt.current.requestId
            : crypto.randomUUID(),
      };
    setBusy(true);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: attempt.current.requestId, command }),
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "Request failed");
      setCommitted(type === "deliver");
      attempt.current = null;
      setMessage("Saved successfully.");
      toast({ title: "Saved successfully", tone: "ok" });
      // Any write may change other cached lists or catalogs; refresh active reads.
      void queryClient.invalidateQueries();
      if (draftKey) {
        try {
          localStorage.removeItem(draftKey);
        } catch {
          setError(
            "Saved on server, but the device draft could not be cleared. Do not resubmit; refresh to view the recorded outcome.",
          );
          return;
        }
      }
      onSaved();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Unable to save. Retry using this form.",
      );
    } finally {
      setBusy(false);
    }
  }
  function saveDraft() {
    if (!draftKey || !formRef.current) return;
    const values = Object.fromEntries(new FormData(formRef.current));
    if (type === "deliver") captureTime.current ??= new Date().toISOString();
    if (!attempt.current)
      attempt.current = { hash: "", requestId: crypto.randomUUID() };
    setError("");
    setMessage("");
    try {
      localStorage.setItem(
        draftKey,
        JSON.stringify({
          version: 1,
          capturedAt: captureTime.current,
          values,
          requestId: attempt.current?.requestId ?? crypto.randomUUID(),
        }),
      );
      setMessage(
        "Draft saved on this device. Submit online to synchronise; no background sync.",
      );
    } catch {
      setError(
        "Device draft could not be saved. Keep this form open and submit when online.",
      );
    }
  }
  function restoreDraft() {
    setError("");
    setMessage("");
    try {
      const saved = JSON.parse(localStorage.getItem(draftKey!) ?? "null");
      if (!saved) {
        setMessage("No saved draft on this device.");
        return;
      }
      for (const [name, value] of Object.entries(saved.values)) {
        const element = formRef.current?.elements.namedItem(name);
        if (
          element instanceof HTMLInputElement ||
          element instanceof HTMLTextAreaElement ||
          element instanceof HTMLSelectElement
        ) {
          element.value = String(value);
        }
      }
      captureTime.current = saved.capturedAt ?? null;
      attempt.current = { hash: "", requestId: saved.requestId };
      setMessage("Draft restored. Check all values before submitting.");
    } catch {
      setError("Saved draft could not be restored.");
    }
  }
  return (
    <form ref={formRef} onSubmit={send} className="operation-form">
      <div className="form-grid">
        {fields.map((field) => (
          <label key={field.name}>
            {field.label}
            {field.type === "select" ? (
              <select
                aria-label={field.label}
                name={field.name}
                defaultValue={str(field.value)}
                required={field.required}
                disabled={field.disabled}
                onChange={(e) => field.onChange?.(e.target.value)}
              >
                <option value="">Select...</option>
                {field.options?.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : field.type === "textarea" ? (
              <textarea
                name={field.name}
                defaultValue={str(field.value)}
                required={field.required}
                disabled={field.disabled}
              />
            ) : (
              <input
                name={field.name}
                type={field.type ?? "text"}
                onChange={(e) => field.onChange?.(e.target.value)}
                defaultValue={
                  field.type === "checkbox" ? undefined : str(field.value)
                }
                defaultChecked={
                  field.type === "checkbox" ? Boolean(field.value) : undefined
                }
                required={field.required}
                disabled={field.disabled}
                step={field.type === "number" ? "1" : undefined}
                maxLength={
                  field.type === "text" || !field.type ? 2000 : undefined
                }
              />
            )}{" "}
            {field.help && <small>{field.help}</small>}
          </label>
        ))}
      </div>
      {children}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="success-message">
          {message}
        </p>
      )}
      <div className="action-row">
        <button className="primary" disabled={busy || committed}>
          {busy ? "Saving..." : submit}
        </button>
        {draftKey && (
          <>
            <button
              type="button"
              onClick={saveDraft}
              disabled={busy || committed}
            >
              Save device draft
            </button>
            <button
              type="button"
              onClick={restoreDraft}
              disabled={busy || committed}
            >
              Restore draft
            </button>
          </>
        )}
      </div>
    </form>
  );
}
export function LinesEditor({
  name,
  kind,
  options,
  initial = [],
}: {
  name: string;
  kind: "addresses" | "order" | "purchase" | "supplier" | "dispatch";
  options?: { value: string; label: string }[];
  initial?: Row[];
}) {
  const blank = () =>
    kind === "addresses"
      ? { label: "Delivery", address: "" }
      : kind === "supplier"
        ? { productId: "", purchaseRate: "" }
        : {
            [kind === "dispatch" ? "orderItemId" : "productId"]: "",
            quantity: "",
            ...(kind !== "dispatch" ? { rate: "" } : {}),
          };
  const [lines, setLines] = useState<Record<string, unknown>[]>(
    initial.length ? initial.map((i) => ({ ...i })) : [blank()],
  );
  const update = (index: number, key: string, value: string) =>
    setLines((old) =>
      old.map((line, i) => (i === index ? { ...line, [key]: value } : line)),
    );
  const payload = lines.map((line) =>
    Object.fromEntries(
      Object.entries(line).filter(
        ([k, v]) =>
          v !== "" &&
          (kind === "addresses"
            ? ["id", "label", "address"]
            : kind === "supplier"
              ? ["productId", "purchaseRate"]
              : kind === "dispatch"
                ? ["orderItemId", "quantity", "measuredWeightKg"]
                : ["productId", "quantity", "rate"]
          ).includes(k),
      ),
    ),
  );
  return (
    <fieldset className="lines-editor">
      <legend>
        {kind === "addresses"
          ? "Delivery addresses"
          : kind === "supplier"
            ? "Products supplied"
            : kind === "dispatch"
              ? "Loading lines"
              : "Product lines"}
      </legend>
      <input
        type="hidden"
        name={name + "__json"}
        value={JSON.stringify(payload)}
      />
      {lines.map((line, index) => (
        <div className="line-inputs" key={index}>
          {kind === "addresses" ? (
            <>
              <label>
                Address label
                <input
                  value={str(line.label)}
                  required
                  onChange={(e) => update(index, "label", e.target.value)}
                />
              </label>
              <label>
                Delivery address
                <input
                  value={str(line.address)}
                  required
                  onChange={(e) => update(index, "address", e.target.value)}
                />
              </label>
            </>
          ) : (
            <>
              <label>
                {kind === "dispatch" ? "Order line" : "Product"}
                <select
                  aria-label={kind === "dispatch" ? "Order line" : "Product"}
                  required
                  value={str(
                    line[kind === "dispatch" ? "orderItemId" : "productId"],
                  )}
                  onChange={(e) =>
                    update(
                      index,
                      kind === "dispatch" ? "orderItemId" : "productId",
                      e.target.value,
                    )
                  }
                >
                  <option value="">Select...</option>
                  {options?.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
              {kind !== "supplier" && (
                <label>
                  Quantity / weight
                  <input
                    required
                    inputMode="decimal"
                    value={str(line.quantity)}
                    onChange={(e) => update(index, "quantity", e.target.value)}
                  />
                </label>
              )}
              {kind === "dispatch" && (
                <label>
                  Actual loaded kg (optional)
                  <input
                    inputMode="decimal"
                    value={str(line.measuredWeightKg)}
                    onChange={(e) =>
                      update(index, "measuredWeightKg", e.target.value)
                    }
                  />
                </label>
              )}
              {kind !== "dispatch" && (
                <label>
                  {kind === "order"
                    ? "Agreed rate (blank = effective rate)"
                    : "Purchase rate"}
                  <input
                    inputMode="decimal"
                    required={kind !== "order"}
                    value={str(
                      line[kind === "supplier" ? "purchaseRate" : "rate"],
                    )}
                    onChange={(e) =>
                      update(
                        index,
                        kind === "supplier" ? "purchaseRate" : "rate",
                        e.target.value,
                      )
                    }
                  />
                </label>
              )}
            </>
          )}
          <button
            type="button"
            disabled={lines.length === 1}
            onClick={() => setLines((old) => old.filter((_, i) => i !== index))}
          >
            Remove
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => setLines((old) => [...old, blank()])}
      >
        + Add line
      </button>
    </fieldset>
  );
}
type Column = {
  key: string;
  label: string;
  render?: (r: Row) => React.ReactNode;
};
const NUMERIC = /^-?[\d,]+(\.\d+)?$/;
// Table preferences (density, hidden columns) persist per device; tables are
// identified by their column labels so each list keeps its own choices.
function usePref<T>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => {
    if (typeof window === "undefined") return fallback;
    try {
      const v = localStorage.getItem(key);
      return v ? (JSON.parse(v) as T) : fallback;
    } catch {
      return fallback;
    }
  });
  const save = (v: T) => {
    setValue(v);
    try {
      localStorage.setItem(key, JSON.stringify(v));
    } catch {
      /* not persisted */
    }
  };
  return [value, save] as const;
}
export function DataTable({
  data,
  columns,
  onSelect,
  loading = false,
  emptyText = "No matching records yet.",
}: {
  data: Row[];
  columns: Column[];
  onSelect?: (r: Row) => void;
  loading?: boolean;
  emptyText?: string;
}) {
  const id = "skc-table:" + columns.map((c) => c.key).join(",");
  const [density, setDensity] = usePref<"comfortable" | "compact">(
    "skc-density",
    "comfortable",
  );
  const [hidden, setHidden] = usePref<string[]>(id, []);
  // Column checkboxes exist only while the menu is open (no stray form labels).
  const [columnsOpen, setColumnsOpen] = useState(false);
  // Preferences apply after hydration so server and first client render match.
  const hydrated = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  const visible = columns.filter((c) => !hydrated || !hidden.includes(c.key));
  const body = useRef<HTMLTableSectionElement>(null);
  const open = (row: Row) => {
    if (!onSelect) return;
    onSelect(row);
    requestAnimationFrame(() => {
      const detail = document.querySelector<HTMLElement>(".record-detail");
      if (detail) {
        detail.tabIndex = -1;
        detail.focus();
        detail.scrollIntoView({ block: "start" });
      }
    });
  };
  const onKey = (e: React.KeyboardEvent<HTMLTableRowElement>, row: Row) => {
    if (e.target !== e.currentTarget) return;
    const rowsEls = [
      ...(body.current?.querySelectorAll<HTMLElement>("tr[tabindex]") ?? []),
    ];
    const i = rowsEls.indexOf(e.currentTarget);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      rowsEls[i + 1]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      rowsEls[i - 1]?.focus();
    } else if (e.key === "Enter") {
      e.preventDefault();
      open(row);
    }
  };
  return (
    <div
      className="data-table"
      data-density={hydrated ? density : "comfortable"}
    >
      {columns.length > 3 && (
        <div className="table-tools">
          <button
            type="button"
            className="tool-button"
            onClick={() =>
              setDensity(density === "compact" ? "comfortable" : "compact")
            }
            aria-label={"Row density: " + density + ". Change density"}
            title="Toggle row density"
          >
            <Rows3 size={15} aria-hidden="true" />
            {density === "compact" ? "Compact" : "Comfortable"}
          </button>
          <details
            className="column-menu"
            onToggle={(e) =>
              setColumnsOpen((e.currentTarget as HTMLDetailsElement).open)
            }
          >
            <summary
              className="tool-button"
              aria-label="Choose visible columns"
            >
              <Columns3 size={15} aria-hidden="true" />
              Columns
            </summary>
            {columnsOpen && (
              <div className="column-popover">
                {columns.map((c) => (
                  <label key={c.key}>
                    <input
                      type="checkbox"
                      checked={!hidden.includes(c.key)}
                      disabled={!hidden.includes(c.key) && visible.length === 1}
                      onChange={(e) =>
                        setHidden(
                          e.target.checked
                            ? hidden.filter((h) => h !== c.key)
                            : [...hidden, c.key],
                        )
                      }
                    />
                    {c.label}
                  </label>
                ))}
              </div>
            )}
          </details>
        </div>
      )}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {visible.map((c) => (
                <th key={c.key} scope="col">
                  {c.label}
                </th>
              ))}
              {onSelect && (
                <th scope="col">
                  <span className="sr-only">Details</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody ref={body}>
            {loading && !data.length
              ? Array.from({ length: 5 }, (_, r) => (
                  <tr key={"s" + r} aria-hidden="true">
                    {visible.map((c) => (
                      <td key={c.key}>
                        <Skeleton width={r % 2 ? "60%" : "80%"} />
                      </td>
                    ))}
                    {onSelect && <td />}
                  </tr>
                ))
              : data.map((row) => (
                  <tr
                    key={row.id}
                    tabIndex={onSelect ? 0 : undefined}
                    onKeyDown={onSelect ? (e) => onKey(e, row) : undefined}
                    onDoubleClick={onSelect ? () => open(row) : undefined}
                  >
                    {visible.map((c) => {
                      const raw = row[c.key];
                      const numeric =
                        !c.render &&
                        typeof raw === "string" &&
                        NUMERIC.test(raw);
                      return (
                        <td
                          key={c.key}
                          className={
                            numeric || typeof raw === "number"
                              ? "num"
                              : undefined
                          }
                        >
                          {c.render
                            ? c.render(row)
                            : isTimestamp(raw)
                              ? when(raw)
                              : str(raw)}
                        </td>
                      );
                    })}
                    {onSelect && (
                      <td className="row-action">
                        <button type="button" onClick={() => open(row)}>
                          Open
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
          </tbody>
        </table>
        {!loading && !data.length && <EmptyState title={emptyText} />}
      </div>
    </div>
  );
}
export function JsonHistory({ value }: { value: unknown }) {
  return (
    <details>
      <summary>Recorded snapshot</summary>
      <pre className="history-json">{JSON.stringify(value, null, 2)}</pre>
    </details>
  );
}
export function Notice({ children }: { children: React.ReactNode }) {
  return <p className="notice">{children}</p>;
}
export { rows };
