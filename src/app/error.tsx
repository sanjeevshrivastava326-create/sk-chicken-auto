"use client";
import { Logo } from "@/ui/logo";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="system-page" role="alert">
      <Logo size={64} label={false} />
      <p className="eyebrow">Something went wrong</p>
      <h1>Workspace temporarily unavailable</h1>
      <p className="muted">
        Please try again. If this continues, ask the administrator to check the
        database connection.
      </p>
      <button className="primary" onClick={reset}>
        Try again
      </button>
    </main>
  );
}
