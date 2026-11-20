"use client";
import { useState } from "react";
import { CircleCheck } from "lucide-react";

export function ConfirmReceipt({
  token,
  confirmed,
}: {
  token: string;
  confirmed: boolean;
}) {
  const [done, setDone] = useState(confirmed);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (done)
    return (
      <p className="bk-confirmed" role="status">
        <CircleCheck aria-hidden="true" /> You confirmed this receipt. Thank
        you.
      </p>
    );
  return (
    <div className="bk-confirm">
      <p>Is everything correct (kg, rate and payment)?</p>
      <button
        type="button"
        className="primary bk-save"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const res = await fetch("/api/public/receipt", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ token }),
          }).catch(() => null);
          const body = await res?.json().catch(() => ({}));
          setBusy(false);
          if (res?.ok) setDone(true);
          else setError(body?.error ?? "Could not confirm. Try again.");
        }}
      >
        {busy ? "Confirming…" : "Yes, confirm receipt"}
      </button>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
