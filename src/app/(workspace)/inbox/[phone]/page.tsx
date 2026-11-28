import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, Check, CheckCheck, Bot } from "lucide-react";
import { requireUser } from "@/lib/session";
import { markThreadRead, threadFor } from "@/lib/integrations/whatsapp/inbox";
import { TradingError } from "@/lib/trading/validation";
import { ReplyBox } from "@/components/whatsapp/reply-box";
export const metadata = { title: "WhatsApp chat" };
export const dynamic = "force-dynamic";

const stamp = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
const showPhone = (p: string) =>
  p.startsWith("91") && p.length === 12
    ? `+91 ${p.slice(2, 7)} ${p.slice(7)}`
    : "+" + p;
const TICK: Record<string, string> = {
  sent: "Sent",
  delivered: "Delivered",
  read: "Read",
  played: "Played",
  failed: "Not delivered",
};

export default async function Chat({
  params,
}: {
  params: Promise<{ phone: string }>;
}) {
  const user = await requireUser("inbox");
  const { phone } = await params;
  let t;
  try {
    t = await threadFor(phone);
  } catch (e) {
    if (e instanceof TradingError) notFound();
    throw e;
  }
  // Opening the chat marks the shop's messages as read.
  await markThreadRead(phone, user.id);
  return (
    <div className="bk-page narrow wa-chat-page">
      <Link href="/inbox" className="bk-back">
        <ChevronLeft size={16} aria-hidden="true" /> WhatsApp
      </Link>
      <header className="bk-title-row">
        <div>
          <h1>{t.customer?.name ?? showPhone(phone)}</h1>
          <p className="muted">
            {showPhone(phone)}
            {t.customer && (
              <>
                {" · "}
                <Link href={`/shops/${t.customer.id}`}>Shop page</Link>
              </>
            )}
          </p>
        </div>
        <a href={`tel:+${phone}`} className="button">
          Call
        </a>
      </header>
      <ol className="wa-messages" aria-label="Messages">
        {t.messages.map((m) => (
          <li key={m.id} className={"wa-msg " + m.direction.toLowerCase()}>
            {m.hasMedia &&
              (m.mimeType?.startsWith("image/") ? (
                <a
                  href={`/api/whatsapp/media/${m.id}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/api/whatsapp/media/${m.id}`}
                    alt="Photo from the shop"
                    loading="lazy"
                  />
                </a>
              ) : m.mimeType?.startsWith("audio/") ? (
                <audio
                  controls
                  preload="none"
                  src={`/api/whatsapp/media/${m.id}`}
                >
                  <a href={`/api/whatsapp/media/${m.id}`}>Play voice note</a>
                </audio>
              ) : m.mimeType?.startsWith("video/") ? (
                <video
                  controls
                  preload="none"
                  src={`/api/whatsapp/media/${m.id}`}
                />
              ) : (
                <a href={`/api/whatsapp/media/${m.id}`} className="wa-file">
                  Open file
                </a>
              ))}
            {m.automatic ? (
              <p className="wa-auto">
                <Bot size={14} aria-hidden="true" /> Automatic:{" "}
                {m.text.replace(/^skc_[a-z_]+: /, "").replaceAll(" | ", " · ")}
              </p>
            ) : (
              <p>{m.text}</p>
            )}
            <small>
              {stamp(m.at)}
              {m.direction === "OUT" && m.sentBy && ` · ${m.sentBy}`}
              {m.direction === "OUT" && m.status && (
                <span className={"wa-tick " + m.status}>
                  {" "}
                  {m.status === "read" || m.status === "delivered" ? (
                    <CheckCheck size={14} aria-hidden="true" />
                  ) : (
                    <Check size={14} aria-hidden="true" />
                  )}{" "}
                  {TICK[m.status] ?? m.status}
                </span>
              )}
            </small>
          </li>
        ))}
      </ol>
      <ReplyBox
        phone={phone}
        canReply={t.canReply}
        windowEndsAt={t.windowEndsAt}
      />
    </div>
  );
}
