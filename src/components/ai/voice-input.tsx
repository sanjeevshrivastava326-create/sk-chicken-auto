"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Mic, Square } from "lucide-react";

// Speak instead of typing: the phone's own speech-to-text (Chrome on
// Android, Safari on iPhone) writes the words into the question box.
type Rec = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};
type RecCtor = new () => Rec;
const ctor = (): RecCtor | undefined => {
  if (typeof window === "undefined") return undefined;
  const w = window as unknown as { SpeechRecognition?: RecCtor; webkitSpeechRecognition?: RecCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
const LANGS = [
  ["hi-IN", "हिंदी"],
  ["en-IN", "English"],
] as const;
const KEY = "skc-voice-lang";
const readLang = () => {
  try {
    return localStorage.getItem(KEY) === "en-IN" ? "en-IN" : "hi-IN";
  } catch {
    return "hi-IN";
  }
};

export function VoiceInput({
  base,
  onText,
  disabled,
}: {
  /** Text already in the box; speech is added after it. */
  base: string;
  onText: (text: string) => void;
  disabled?: boolean;
}) {
  const supported = useSyncExternalStore(
    () => () => {},
    () => !!ctor(),
    () => false,
  );
  const [lang, setLang] = useState<string>("hi-IN");
  const [on, setOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<Rec | null>(null);
  useEffect(() => {
    const l = readLang();
    if (l !== "hi-IN") queueMicrotask(() => setLang(l));
    return () => rec.current?.abort();
  }, []);
  if (!supported) return null;

  function start() {
    const R = ctor();
    if (!R) return;
    setError(null);
    const r = new R();
    r.lang = lang;
    r.continuous = false;
    r.interimResults = true;
    const before = base.trim() ? base.trim() + " " : "";
    r.onresult = (e) => {
      let said = "";
      for (let i = 0; i < e.results.length; i++) said += e.results[i][0].transcript;
      onText((before + said).slice(0, 500));
    };
    r.onerror = (e) =>
      setError(
        e.error === "not-allowed" || e.error === "service-not-allowed"
          ? "Allow the microphone for this app in the phone settings."
          : e.error === "no-speech"
            ? "Didn't hear anything. Tap the mic and speak."
            : "Voice didn't work. Try again or type.",
      );
    r.onend = () => setOn(false);
    rec.current = r;
    try {
      r.start();
      setOn(true);
    } catch {
      setOn(false);
    }
  }

  return (
    <div className="voice">
      <button
        type="button"
        className={"voice-mic" + (on ? " is-on" : "")}
        aria-label={on ? "Stop listening" : "Speak your question"}
        aria-pressed={on}
        disabled={disabled}
        onClick={() => (on ? rec.current?.stop() : start())}
      >
        {on ? <Square size={18} aria-hidden="true" /> : <Mic size={20} aria-hidden="true" />}
      </button>
      <div className="voice-lang" role="group" aria-label="Voice language">
        {LANGS.map(([code, label]) => (
          <button
            key={code}
            type="button"
            aria-pressed={lang === code}
            onClick={() => {
              setLang(code);
              try {
                localStorage.setItem(KEY, code);
              } catch {}
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {on && <span className="voice-status" role="status">Listening…</span>}
      {error && !on && <span className="voice-error" role="alert">{error}</span>}
    </div>
  );
}
