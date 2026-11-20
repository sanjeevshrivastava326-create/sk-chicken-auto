"use client";
import { useEffect, useRef, useState } from "react";
import { Eraser } from "lucide-react";

// Finger/stylus signature. Reports a PNG data URL once something is drawn,
// or null when cleared.
export function SignaturePad({
  onChange,
  label = "Shop owner's signature",
}: {
  onChange: (png: string | null) => void;
  label?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const strokes = useRef(0);
  const [empty, setEmpty] = useState(true);

  useEffect(() => {
    const c = canvas.current!;
    const fit = () => {
      const r = c.getBoundingClientRect();
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      c.width = Math.round(r.width * ratio);
      c.height = Math.round(r.height * ratio);
      const ctx = c.getContext("2d")!;
      ctx.scale(ratio, ratio);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = "#1b1a16";
      strokes.current = 0;
      setEmpty(true);
      onChange(null);
    };
    fit();
    // Re-fit (and clear) only when the width really changes, e.g. rotation.
    let w = c.getBoundingClientRect().width;
    const ro = new ResizeObserver(() => {
      const nw = c.getBoundingClientRect().width;
      if (Math.abs(nw - w) > 1) {
        w = nw;
        fit();
      }
    });
    ro.observe(c);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const point = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const export_ = () => {
    // Small white-background PNG keeps the stored receipt light.
    const c = canvas.current!;
    const out = document.createElement("canvas");
    const scale = Math.min(1, 600 / c.width);
    out.width = Math.round(c.width * scale);
    out.height = Math.round(c.height * scale);
    const o = out.getContext("2d")!;
    o.fillStyle = "#fff";
    o.fillRect(0, 0, out.width, out.height);
    o.drawImage(c, 0, 0, out.width, out.height);
    onChange(out.toDataURL("image/png"));
  };
  return (
    <div className="bk-sign">
      <div className="bk-sign-head">
        <span id="sign-label">{label}</span>
        <button
          type="button"
          className="bk-link-button"
          onClick={() => {
            const c = canvas.current!;
            c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
            strokes.current = 0;
            setEmpty(true);
            onChange(null);
          }}
          disabled={empty}
        >
          <Eraser size={15} aria-hidden="true" /> Clear
        </button>
      </div>
      <canvas
        ref={canvas}
        className="bk-sign-canvas"
        role="img"
        aria-labelledby="sign-label"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drawing.current = true;
          last.current = point(e);
          const ctx = canvas.current!.getContext("2d")!;
          ctx.beginPath();
          ctx.arc(last.current.x, last.current.y, 1.1, 0, Math.PI * 2);
          ctx.fillStyle = "#1b1a16";
          ctx.fill();
        }}
        onPointerMove={(e) => {
          if (!drawing.current || !last.current) return;
          const p = point(e);
          const ctx = canvas.current!.getContext("2d")!;
          ctx.beginPath();
          ctx.moveTo(last.current.x, last.current.y);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
          last.current = p;
          strokes.current++;
        }}
        onPointerUp={() => {
          drawing.current = false;
          last.current = null;
          if (strokes.current > 3) {
            setEmpty(false);
            export_();
          }
        }}
        onPointerCancel={() => {
          drawing.current = false;
          last.current = null;
        }}
      />
      {empty && <p className="bk-sign-hint">Ask the shop owner to sign here</p>}
    </div>
  );
}
