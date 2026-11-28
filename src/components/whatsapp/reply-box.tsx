"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Send } from "lucide-react";
import { useToast } from "@/ui/toast";

export function ReplyBox({
  phone,
  canReply,
  windowEndsAt,
}: {
  phone: string;
  canReply: boolean;
  windowEndsAt: string | null;
}) {
  const router = useRouter();
  const toast = useToast();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!canReply)
    return (
      <p className="bk-notice">
        More than 24 hours since this shop&apos;s last message, so WhatsApp only
        allows automatic receipts and reminders now. Call them, or wait for them
        to message again.
      </p>
    );
  async function send() {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/whatsapp/reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, text }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error ?? "Could not send");
        return;
      }
      setText("");
      toast({ title: "Sent", tone: "ok" });
      router.refresh();
    } catch {
      setError("No connection. Try again.");
    } finally {
      setBusy(false);
    }
  }
  const ends = windowEndsAt
    ? new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
      }).format(new Date(windowEndsAt))
    : null;
  return (
    <form
      className="wa-reply"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <label htmlFor="wa-text" className="sr-only">
        Reply
      </label>
      <textarea
        id="wa-text"
        rows={2}
        maxLength={2000}
        value={text}
        placeholder="Type a reply…"
        onChange={(e) => setText(e.target.value)}
      />
      <button className="primary" disabled={busy || !text.trim()}>
        <Send size={16} aria-hidden="true" /> {busy ? "Sending…" : "Send"}
      </button>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {ends && <small className="muted">You can reply until {ends}.</small>}
    </form>
  );
}
