"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

// Pull down from the top of the screen to load fresh figures. The hen mark
// drops in and spins while the screen refreshes.
export function PullRefresh() {
  const router = useRouter();
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const start = useRef<number | null>(null);
  useEffect(() => {
    const down = (e: TouchEvent) => {
      start.current = window.scrollY <= 0 ? e.touches[0].clientY : null;
    };
    const drag = (e: TouchEvent) => {
      if (start.current == null) return;
      const d = e.touches[0].clientY - start.current;
      setPull(d > 0 ? Math.min(d * 0.5, 90) : 0);
    };
    const up = () => {
      setPull((p) => {
        if (p >= 64) {
          setBusy(true);
          navigator.vibrate?.(12);
          router.refresh();
          setTimeout(() => setBusy(false), 900);
        }
        return 0;
      });
      start.current = null;
    };
    window.addEventListener("touchstart", down, { passive: true });
    window.addEventListener("touchmove", drag, { passive: true });
    window.addEventListener("touchend", up);
    return () => {
      window.removeEventListener("touchstart", down);
      window.removeEventListener("touchmove", drag);
      window.removeEventListener("touchend", up);
    };
  }, [router]);
  const shown = busy ? 64 : pull;
  if (!shown) return null;
  return (
    <div
      className={"ptr" + (busy ? " is-busy" : "") + (pull >= 64 ? " is-ready" : "")}
      style={{ transform: `translate(-50%, ${shown - 48}px)` }}
      role="status"
      aria-label={busy ? "Refreshing" : "Pull to refresh"}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/icons/icon-192.png" alt="" width={30} height={30} style={{ transform: `rotate(${shown * 3}deg)` }} />
    </div>
  );
}
