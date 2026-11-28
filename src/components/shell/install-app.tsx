"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Download, X } from "lucide-react";

type PromptEvent = Event & { prompt: () => Promise<void> };

// Where are we? "hide" when already installed or closed before, "ios" on an
// iPhone browser (no install prompt there), else "other".
function readPlace(): "hide" | "ios" | "other" {
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  let dismissed = false;
  try {
    dismissed = localStorage.getItem("skc-install-dismissed") === "1";
  } catch {
    /* ignore */
  }
  if (standalone || dismissed) return "hide";
  return /iphone|ipad|ipod/i.test(navigator.userAgent) &&
    !/crios|fxios/i.test(navigator.userAgent)
    ? "ios"
    : "other";
}
const noSubscribe = () => () => {};

// "Install SK Chicken" card: on Android / desktop Chrome it installs in one
// tap; on iPhone it explains Share → Add to Home Screen. Hidden once the app
// is installed or the owner closes it.
export function InstallApp() {
  const place = useSyncExternalStore(noSubscribe, readPlace, () => "hide");
  const [prompt, setPrompt] = useState<PromptEvent | null>(null);
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as PromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);
  if (closed || place === "hide" || (place === "other" && !prompt)) return null;
  const close = () => {
    setClosed(true);
    try {
      localStorage.setItem("skc-install-dismissed", "1");
    } catch {
      /* ignore */
    }
  };
  return (
    <div className="install-card" role="region" aria-label="Install the app">
      <p>
        <strong>Install SK Chicken on this phone</strong>
        <br />
        <small className="muted">
          {place === "ios"
            ? "Tap the Share button in Safari, then “Add to Home Screen”."
            : "Opens full screen from your home screen, like an app."}
        </small>
      </p>
      {prompt && (
        <button
          type="button"
          className="primary"
          onClick={async () => {
            await prompt.prompt();
            setPrompt(null);
            setClosed(true);
          }}
        >
          <Download size={16} aria-hidden="true" /> Install
        </button>
      )}
      <button
        type="button"
        className="icon-button"
        aria-label="Close"
        onClick={close}
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
