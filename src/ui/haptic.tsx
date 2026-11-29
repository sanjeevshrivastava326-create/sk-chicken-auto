"use client";
import { useEffect } from "react";

/** A short buzz when something is saved (Android; iPhones ignore it). */
export function Haptic({ pattern = 24 }: { pattern?: number | number[] }) {
  useEffect(() => {
    navigator.vibrate?.(pattern);
  }, [pattern]);
  return null;
}
