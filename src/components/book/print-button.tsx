"use client";
import { useEffect } from "react";
import { FileDown } from "lucide-react";

// Opens the phone / computer print menu, where "Save as PDF" (Android,
// desktop) or Share → Save to Files (iPhone) makes the PDF.
export function PrintButton({ auto = true }: { auto?: boolean }) {
  useEffect(() => {
    if (!auto) return;
    const t = setTimeout(() => window.print(), 600);
    return () => clearTimeout(t);
  }, [auto]);
  return (
    <button type="button" className="primary" onClick={() => window.print()}>
      <FileDown size={17} aria-hidden="true" /> Save as PDF / Print
    </button>
  );
}
