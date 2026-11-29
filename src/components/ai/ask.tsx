"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MessageSquarePlus, Trash2, History } from "lucide-react";
import { useConfirm } from "@/ui/confirm";
import { VoiceInput } from "./voice-input";

type Source = {
  tool: string;
  report?: string;
  from?: string;
  to?: string;
  generatedAt: string;
};
type Message = {
  role: "user" | "model";
  text: string;
  sources?: Source[];
  error?: boolean;
  createdAt?: string;
};
type ChatSummary = { id: string; title: string; updatedAt: string };

const stamp = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));

const examples = [
  "Aaj ka profit kitna hua?",
  "Kaunsi shop sabse zyada udhaar mein hai?",
  "Garmi mein broiler ki mortality kaise kam karein?",
  "Shop owner ke liye payment reminder ka message likho",
];

// Shows the model's Markdown (headings, **bold**, `code`, bullet and
// numbered lists, tables) as formatting. Plain React text only: no HTML from
// the model is ever rendered.
function Inline({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) =>
        part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
          <strong key={i}>{part.slice(2, -2)}</strong>
        ) : part.startsWith("`") && part.endsWith("`") && part.length > 2 ? (
          <code key={i}>{part.slice(1, -1)}</code>
        ) : (
          part
        ),
      )}
    </>
  );
}
function Answer({ text }: { text: string }) {
  const out: React.ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  let table: string[][] = [];
  const flushList = () => {
    if (!list) return;
    const Tag = list.ordered ? "ol" : "ul";
    out.push(
      <Tag key={out.length}>
        {list.items.map((l, i) => (
          <li key={i}>
            <Inline text={l} />
          </li>
        ))}
      </Tag>,
    );
    list = null;
  };
  const flushTable = () => {
    if (!table.length) return;
    const [head, ...rows] = table;
    out.push(
      <div className="ask-table" key={out.length}>
        <table>
          <thead>
            <tr>
              {head.map((h, i) => (
                <th key={i}>
                  <Inline text={h} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, k) => (
                  <td key={k}>
                    <Inline text={c} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>,
    );
    table = [];
  };
  for (const line of text.split("\n")) {
    const cells = line.trim().startsWith("|")
      ? line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim())
      : null;
    if (cells) {
      flushList();
      if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) table.push(cells);
      continue;
    }
    flushTable();
    const bullet = line.match(/^\s*[*-]\s+(.*)$/);
    const num = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (bullet || num) {
      const ordered = !!num;
      if (list && list.ordered !== ordered) flushList();
      list ??= { ordered, items: [] };
      list.items.push((bullet ?? num)![1] ?? "");
      continue;
    }
    flushList();
    const head = line.match(/^\s*#{1,4}\s+(.*)$/);
    if (head) out.push(<h3 key={out.length}><Inline text={head[1]} /></h3>);
    else if (line.trim())
      out.push(
        <p key={out.length}>
          <Inline text={line} />
        </p>,
      );
  }
  flushList();
  flushTable();
  return <>{out}</>;
}

// What the owner sees while Ask AI works: what it is doing, then how long.
function Waiting() {
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setSecs((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const step =
    secs < 3
      ? "Reading your book…"
      : secs < 8
        ? "Working out the answer…"
        : secs < 20
          ? "Still working. Google's AI is busy right now…"
          : "Taking longer than usual. You can wait or ask again.";
  return (
    <div role="status" className="ask-msg ask-model ask-typing">
      <span className="ask-dots" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span className="ask-wait">
        {step}
        {secs >= 3 && <small> {secs}s</small>}
      </span>
    </div>
  );
}

const label = (s: Source) =>
  s.report
    ? `${s.report.replaceAll("-", " ")} · ${s.from === s.to ? s.from : `${s.from} to ${s.to}`}`
    : "record search";

export function AskAi({
  chats = [],
  conversationId = null,
  initial = [],
}: {
  chats?: ChatSummary[];
  conversationId?: string | null;
  initial?: Message[];
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [chatId, setChatId] = useState<string | null>(conversationId);
  const [messages, setMessages] = useState<Message[]>(initial);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (initial.length) end.current?.scrollIntoView({ block: "end" });
  }, [initial.length]);

  async function remove(id: string, title: string) {
    const ok = await confirm({
      title: "Delete this chat?",
      body: `“${title}” will be removed. Your business data is not affected.`,
      confirmLabel: "Delete chat",
      tone: "danger",
    });
    if (!ok) return;
    const res = await fetch(`/api/ai/chats/${id}`, { method: "DELETE" });
    if (res.ok) router.push(id === chatId ? "/ask?new=1" : "/ask");
    router.refresh();
  }

  async function ask(q: string) {
    const text = q.trim();
    if (text.length < 2 || busy) return;
    const now = new Date().toISOString();
    setMessages((m) => [...m, { role: "user", text, createdAt: now }]);
    setQuestion("");
    setBusy(true);
    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: text, conversationId: chatId }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.conversationId && body.conversationId !== chatId) {
        setChatId(body.conversationId);
        // Keep the URL on this chat so a reload reopens it.
        window.history.replaceState(
          null,
          "",
          `/ask?chat=${body.conversationId}`,
        );
        router.refresh();
      }
      setMessages((m) => [
        ...m,
        res.ok
          ? {
              role: "model",
              text: body.answer,
              sources: body.sources,
              createdAt: body.answeredAt,
            }
          : {
              role: "model",
              text: body.error ?? "Ask AI is unavailable",
              error: true,
            },
      ]);
    } catch {
      setMessages((m) => [
        ...m,
        { role: "model", text: "Network problem; try again.", error: true },
      ]);
    } finally {
      setBusy(false);
      requestAnimationFrame(() =>
        end.current?.scrollIntoView({ behavior: "smooth", block: "end" }),
      );
    }
  }

  const others = chats.filter((c) => c.id !== chatId);
  return (
    <section className="operation-card ask-ai" aria-label="Ask AI">
      <div className="ask-bar">
        <Link href="/ask?new=1" className="button" prefetch={false}>
          <MessageSquarePlus size={17} aria-hidden="true" /> New chat
        </Link>
        {others.length > 0 && (
          <details className="ask-chats">
            <summary>
              <History size={16} aria-hidden="true" /> Recent chats (
              {others.length})
            </summary>
            <ul>
              {others.map((c) => (
                <li key={c.id}>
                  <Link href={`/ask?chat=${c.id}`} prefetch={false}>
                    <span>{c.title}</span>
                    <small>{stamp(c.updatedAt)}</small>
                  </Link>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={`Delete chat: ${c.title}`}
                    onClick={() => remove(c.id, c.title)}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
        {chatId && (
          <button
            type="button"
            className="bk-link-button danger ask-delete"
            onClick={() =>
              remove(chatId, chats.find((c) => c.id === chatId)?.title ?? "")
            }
          >
            <Trash2 size={15} aria-hidden="true" /> Delete this chat
          </button>
        )}
      </div>
      <div className="ask-thread" aria-live="polite">
        {messages.length === 0 && (
          <div className="ask-empty">
            <p className="ask-hi">How can I help today?</p>
            <p className="muted">
              Ask about your sales, dues, profit and staff, or anything else:
              chicken farming, prices, health, business ideas, letters,
              calculations. Speak or type in Hindi, English or Hinglish.
            </p>
            <div className="ask-examples">
              {examples.map((e) => (
                <button key={e} type="button" onClick={() => ask(e)}>
                  {e}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m, i) => (
          <div
            key={i}
            className={`ask-msg ask-${m.role}${m.error ? " ask-error" : ""}`}
          >
            <Answer text={m.text} />
            {m.role === "model" && m.createdAt && !m.error && (
              <p className="ask-when">Answered {stamp(m.createdAt)}</p>
            )}
            {!!m.sources?.length && (
              <ul className="ask-sources" aria-label="Sources">
                {m.sources.map((s, k) => (
                  <li key={k}>
                    Source: {label(s)} · read{" "}
                    {new Date(s.generatedAt).toLocaleTimeString("en-IN", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
        {busy && <Waiting />}
        <div ref={end} />
      </div>
      <form
        className="ask-form"
        onSubmit={(e) => {
          e.preventDefault();
          ask(question);
        }}
      >
        <label htmlFor="ask-q" className="sr-only">
          Your question
        </label>
        <textarea
          id="ask-q"
          rows={2}
          maxLength={500}
          value={question}
          placeholder="Ask in English, Hindi or Hinglish…"
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              ask(question);
            }
          }}
        />
        <div className="ask-compose">
          <VoiceInput base={question} onText={setQuestion} disabled={busy} />
          <button
            className="primary ask-send"
            disabled={busy || question.trim().length < 2}
          >
            Ask
          </button>
        </div>
      </form>
      <p className="muted ask-note">
        Ask AI reads your book but cannot change it. Check important figures
        on their screen. Chats are private to you and deleted after 90 days.
      </p>
    </section>
  );
}
