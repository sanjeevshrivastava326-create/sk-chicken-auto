import Link from "next/link";
import { MessageCircle, ChevronRight } from "lucide-react";
import { requireUser } from "@/lib/session";
import { listThreads } from "@/lib/integrations/whatsapp/inbox";
import {
  messagingEnabled,
  messagingStatus,
} from "@/lib/integrations/whatsapp/config";
import { notFound } from "next/navigation";
export const metadata = { title: "WhatsApp" };
export const dynamic = "force-dynamic";

const when = (iso: string) => {
  const d = new Date(iso);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" });
  const sameDay = today.format(d) === today.format(new Date());
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    ...(sameDay
      ? { hour: "numeric", minute: "2-digit" }
      : { day: "numeric", month: "short" }),
  }).format(d);
};
const showPhone = (p: string) =>
  p.startsWith("91") && p.length === 12
    ? `+91 ${p.slice(2, 7)} ${p.slice(7)}`
    : "+" + p;

export default async function Inbox() {
  await requireUser("inbox");
  if (!messagingEnabled()) notFound();
  const [threads, status] = [await listThreads(), messagingStatus()];
  const unread = threads.reduce((t, x) => t + x.unread, 0);
  return (
    <div className="bk-page narrow">
      <header className="bk-title-row">
        <h1>WhatsApp</h1>
      </header>
      <p className="muted">
        Shops&apos; replies to receipts and reminders.
        {unread > 0 && ` ${unread} unread.`} You can reply by typing within 24
        hours of a shop&apos;s message.
      </p>
      {status.problem && status.provider !== "mock" && (
        <p className="bk-notice" role="status">
          WhatsApp is not connected yet, so no messages arrive here. It starts
          working once the business number is connected to Meta.
        </p>
      )}
      {threads.length ? (
        <ul className="wa-threads">
          {threads.map((t) => (
            <li key={t.phone}>
              <Link
                href={`/inbox/${t.phone}`}
                className={"wa-thread" + (t.unread ? " unread" : "")}
              >
                <span className="wa-avatar" aria-hidden="true">
                  <MessageCircle size={18} />
                </span>
                <span className="wa-thread-main">
                  <strong>{t.name ?? showPhone(t.phone)}</strong>
                  <small>
                    {t.lastDirection === "OUT" ? "You: " : ""}
                    {t.lastText}
                  </small>
                </span>
                <span className="wa-thread-side">
                  <small>{when(t.lastAt)}</small>
                  {t.unread > 0 ? (
                    <span
                      className="wa-unread"
                      aria-label={`${t.unread} unread`}
                    >
                      {t.unread}
                    </span>
                  ) : (
                    <ChevronRight size={16} aria-hidden="true" />
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="bk-empty-box">
          No WhatsApp messages yet. When a shop replies to a receipt, it shows
          here.
        </p>
      )}
    </div>
  );
}
