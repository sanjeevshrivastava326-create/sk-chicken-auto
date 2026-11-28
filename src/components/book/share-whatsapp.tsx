"use client";
import { useState } from "react";
import { Copy, Check } from "lucide-react";

// Opens the owner's own WhatsApp (Business) on the shop's chat with the
// message already typed; he checks it and taps Send. Nothing is sent by the
// website itself.
function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.4a.5.5 0 0 0 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a.9.9 0 0 0-.7.3 2.8 2.8 0 0 0-.9 2.1 4.9 4.9 0 0 0 1 2.6 11.2 11.2 0 0 0 4.3 3.8c1.6.7 2.2.7 3 .6a2.6 2.6 0 0 0 1.7-1.2 2.1 2.1 0 0 0 .2-1.2c-.1-.1-.3-.2-.5-.3Z"
      />
    </svg>
  );
}

export function ShareWhatsApp({
  phone,
  text,
  label = "Share on WhatsApp",
  primary = true,
}: {
  /** Shop's number as digits with country code (empty: WhatsApp asks whom). */
  phone: string;
  text: string;
  label?: string;
  primary?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const href = `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
  return (
    <div className="wa-share">
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        className={"button wa-share-button" + (primary ? " primary" : "")}
      >
        <WhatsAppIcon /> {label}
      </a>
      <button
        type="button"
        className="bk-link-button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 2500);
          } catch {
            setCopied(false);
          }
        }}
      >
        {copied ? (
          <>
            <Check size={15} aria-hidden="true" /> Copied
          </>
        ) : (
          <>
            <Copy size={15} aria-hidden="true" /> Copy message
          </>
        )}
      </button>
    </div>
  );
}
