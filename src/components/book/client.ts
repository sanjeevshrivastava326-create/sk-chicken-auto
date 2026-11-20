"use client";
import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/ui/toast";

// Sends one delivery-book command. Returns the result, or null after showing
// the error both inline (returned `error`) and as a toast.
export function useBook() {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = useCallback(
    async <T = Record<string, unknown>>(
      command: Record<string, unknown>,
      ok?: string,
    ): Promise<T | null> => {
      setBusy(true);
      setError(null);
      try {
        const res = await fetch("/api/book", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(command),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          const msg = body.error ?? "Could not save. Try again.";
          setError(msg);
          toast({ title: msg, tone: "error" });
          return null;
        }
        if (ok) toast({ title: ok, tone: "ok" });
        router.refresh();
        return body as T;
      } catch {
        const msg = "No connection. Check the internet and try again.";
        setError(msg);
        toast({ title: msg, tone: "error" });
        return null;
      } finally {
        setBusy(false);
      }
    },
    [router, toast],
  );
  return { send, busy, error, setError };
}

export const newRequestId = () => crypto.randomUUID();

/** Keeps only digits and one dot, with at most `decimals` places. */
export function cleanNumber(v: string, decimals = 2) {
  const s = v.replace(/[^0-9.]/g, "");
  const [a, ...rest] = s.split(".");
  if (!rest.length) return a.slice(0, 8);
  return a.slice(0, 8) + "." + rest.join("").slice(0, decimals);
}
export const rupees = (n: number) =>
  "₹" +
  new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(n) ? n : 0);
/** kg × rate in paise, avoiding float drift for display. */
export function total(kg: string, rate: string) {
  const k = Math.round(Number(kg || 0) * 1000);
  const r = Math.round(Number(rate || 0) * 100);
  return Math.round((k * r) / 1000) / 100;
}

/** Shrinks a phone photo to a JPEG data URL under ~650 KB. */
export async function compress(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    let q = 0.72,
      out = c.toDataURL("image/jpeg", q);
    while (out.length > 650000 && q > 0.3) {
      q -= 0.12;
      out = c.toDataURL("image/jpeg", q);
    }
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}
