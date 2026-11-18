"use client";
import { useRef, useState } from "react";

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
};

const examples = [
  "How much did we sell today?",
  "Who owes us money for more than 30 days?",
  "Is mahine ka gross profit kitna hai?",
  "आज कितना पैसा कलेक्ट हुआ?",
];

// Shows the model's light Markdown (**bold** and "* " / "- " bullets) as
// formatting. Plain React text only: no HTML from the model is ever rendered.
function Inline({ text }: { text: string }) {
  return (
    <>
      {text
        .split(/(\*\*[^*]+\*\*)/g)
        .map((part, i) =>
          part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
            <strong key={i}>{part.slice(2, -2)}</strong>
          ) : (
            part
          ),
        )}
    </>
  );
}
function Answer({ text }: { text: string }) {
  const out: React.ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length)
      out.push(
        <ul key={out.length}>
          {list.map((l, i) => (
            <li key={i}>
              <Inline text={l} />
            </li>
          ))}
        </ul>,
      );
    list = [];
  };
  for (const line of text.split("\n")) {
    const bullet = line.match(/^\s*[*-]\s+(.*)$/);
    if (bullet) list.push(bullet[1] ?? "");
    else {
      flush();
      if (line.trim())
        out.push(
          <p key={out.length}>
            <Inline text={line} />
          </p>,
        );
    }
  }
  flush();
  return <>{out}</>;
}

const label = (s: Source) =>
  s.report
    ? `${s.report.replaceAll("-", " ")} · ${s.from === s.to ? s.from : `${s.from} to ${s.to}`}`
    : "record search";

export function AskAi() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  async function ask(q: string) {
    const text = q.trim();
    if (text.length < 2 || busy) return;
    const history = messages
      .filter((m) => !m.error)
      .slice(-10)
      .map((m) => ({ role: m.role, text: m.text.slice(0, 4000) }));
    setMessages((m) => [...m, { role: "user", text }]);
    setQuestion("");
    setBusy(true);
    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: text, history }),
      });
      const body = await res.json().catch(() => ({}));
      setMessages((m) => [
        ...m,
        res.ok
          ? { role: "model", text: body.answer, sources: body.sources }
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

  return (
    <section className="operation-card ask-ai" aria-label="Ask AI">
      <div className="ask-thread" aria-live="polite">
        {messages.length === 0 && (
          <div className="ask-empty">
            <p className="muted">
              Ask about sales, collections, dues, stock or profit. Answers come
              only from your reports and show which report and dates were used.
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
        {busy && (
          <p role="status" className="muted">
            Reading your reports…
          </p>
        )}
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
        <button
          className="primary"
          disabled={busy || question.trim().length < 2}
        >
          Ask
        </button>
      </form>
      <p className="muted ask-note">
        Read-only. Ask AI cannot create or change orders, bills or payments.
        Check important figures on the report screen.
      </p>
    </section>
  );
}
