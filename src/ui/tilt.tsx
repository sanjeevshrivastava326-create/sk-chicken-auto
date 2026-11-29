"use client";
import { useEffect, useRef } from "react";

// Gentle 3D depth: the element leans toward the finger (or, on Android, the
// way the phone is tilted). Only transform changes, so it stays smooth on
// budget phones. Off when the phone asks for less motion.
export function Tilt({
  children,
  className,
  max = 6,
}: {
  children: React.ReactNode;
  className?: string;
  max?: number;
}) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = el.current;
    if (!node || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const set = (x: number, y: number) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        node.style.transform = `perspective(900px) rotateX(${(-y * max).toFixed(2)}deg) rotateY(${(x * max).toFixed(2)}deg)`;
      });
    };
    const move = (e: PointerEvent) => {
      const r = node.getBoundingClientRect();
      set((e.clientX - r.left) / r.width - 0.5, (e.clientY - r.top) / r.height - 0.5);
    };
    const leave = () => set(0, 0);
    const orient = (e: DeviceOrientationEvent) => {
      if (e.beta == null || e.gamma == null) return;
      set(Math.max(-1, Math.min(1, e.gamma / 30)) / 2, Math.max(-1, Math.min(1, (e.beta - 45) / 30)) / 2);
    };
    node.addEventListener("pointermove", move);
    node.addEventListener("pointerleave", leave);
    window.addEventListener("deviceorientation", orient);
    return () => {
      cancelAnimationFrame(frame);
      node.removeEventListener("pointermove", move);
      node.removeEventListener("pointerleave", leave);
      window.removeEventListener("deviceorientation", orient);
    };
  }, [max]);
  return (
    <div ref={el} className={"tilt " + (className ?? "")}>
      {children}
    </div>
  );
}
