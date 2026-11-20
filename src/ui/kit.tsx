"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  animate,
  AnimatePresence,
  motion,
  useReducedMotion,
} from "motion/react";
import { useEffect, useRef, useState } from "react";
import { CircleAlert, Inbox, TrendingDown, TrendingUp, X } from "lucide-react";

/* ---------- Stat (KPI) ---------- */
// Counts up once on first mount; re-renders and refreshes show the final value.
export function CountUp({
  value,
  format,
}: {
  value: number;
  format: (n: number) => string;
}) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLSpanElement>(null);
  const played = useRef(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduce || played.current) {
      el.textContent = format(value);
      return;
    }
    played.current = true;
    const controls = animate(0, value, {
      duration: 0.6,
      ease: [0.05, 0.7, 0.1, 1],
      onUpdate: (v) => {
        el.textContent = format(v);
      },
    });
    return () => controls.stop();
  }, [value, format, reduce]);
  return <span ref={ref}>{format(value)}</span>;
}
export function Delta({
  value,
  suffix = "vs previous period",
  inverse = false,
}: {
  value: number | null;
  suffix?: string;
  inverse?: boolean;
}) {
  if (value === null || !Number.isFinite(value)) return null;
  const up = value >= 0;
  const good = inverse ? !up : up;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span className={"delta " + (good ? "good" : "bad")}>
      <Icon size={13} aria-hidden="true" />
      {(up ? "+" : "") + value.toFixed(1)}%{" "}
      <span className="delta-suffix">{suffix}</span>
    </span>
  );
}

/* ---------- Skeleton, empty and error states ---------- */
export function Skeleton({
  width = "100%",
  height = 14,
  radius = 6,
}: {
  width?: number | string;
  height?: number;
  radius?: number;
}) {
  return (
    <span
      className="skeleton"
      style={{ width, height, borderRadius: radius }}
      aria-hidden="true"
    />
  );
}
export function SkeletonRows({
  rows = 6,
  cols = 5,
}: {
  rows?: number;
  cols?: number;
}) {
  return (
    <div className="skeleton-table" role="status" aria-label="Loading records">
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="skeleton-row">
          {Array.from({ length: cols }, (_, c) => (
            <Skeleton key={c} width={c === 0 ? "70%" : "50%"} />
          ))}
        </div>
      ))}
    </div>
  );
}
export function EmptyState({
  title,
  body,
  action,
}: {
  title: string;
  body?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="state empty-designed">
      <span className="state-icon">
        <Inbox size={20} aria-hidden="true" />
      </span>
      <strong>{title}</strong>
      {body && <p>{body}</p>}
      {action}
    </div>
  );
}
export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="state error-designed" role="alert">
      <span className="state-icon">
        <CircleAlert size={20} aria-hidden="true" />
      </span>
      <strong>Could not load this data</strong>
      <p>{message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

/* ---------- Slide-over ---------- */
export function SlideOver({
  open,
  title,
  subtitle,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      previous?.focus?.();
    };
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="slideover-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onMouseDown={onClose}
        >
          <motion.aside
            ref={panel}
            tabIndex={-1}
            className="slideover"
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={{ x: 32, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 24, opacity: 0 }}
            transition={{ type: "spring", stiffness: 420, damping: 42 }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <header className="slideover-head">
              <div>
                <h2>{title}</h2>
                {subtitle && <p>{subtitle}</p>}
              </div>
              <button
                className="icon-button"
                onClick={onClose}
                aria-label="Close panel"
                title="Close (Esc)"
              >
                <X size={18} />
              </button>
            </header>
            <div className="slideover-body">{children}</div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ---------- Page header and section navigation ---------- */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="page-header">
      <div className="page-header-text">
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {description && <p className="page-description">{description}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}
export type SectionGroup = {
  label: string;
  items: { href: string; label: string }[];
};
// Secondary navigation for multi-page areas, grouped, with a gliding indicator.
export function SectionNav({
  label,
  groups,
}: {
  label: string;
  groups: SectionGroup[];
}) {
  const path = usePathname();
  const nav = useRef<HTMLElement>(null);
  const [edge, setEdge] = useState({ start: false, end: false });
  useEffect(() => {
    const el = nav.current;
    if (!el) return;
    // On narrow screens the row scrolls: bring the current tab into view and
    // fade whichever edge has more tabs beyond it.
    const active = el.querySelector<HTMLElement>('[aria-current="page"]');
    if (active && el.scrollWidth > el.clientWidth)
      el.scrollLeft =
        active.offsetLeft - el.clientWidth / 2 + active.offsetWidth / 2;
    const update = () =>
      setEdge({
        start: el.scrollLeft > 4,
        end: el.scrollLeft + el.clientWidth < el.scrollWidth - 4,
      });
    update();
    el.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      el.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [path]);
  return (
    <nav
      ref={nav}
      className="section-nav action-row finance-nav"
      aria-label={label}
      data-fade-start={edge.start || undefined}
      data-fade-end={edge.end || undefined}
    >
      {groups.map((g) => (
        <div
          key={g.label}
          className="section-group"
          role="group"
          aria-label={g.label}
        >
          {groups.length > 1 && (
            <span className="section-group-label">{g.label}</span>
          )}
          <div className="section-links">
            {g.items.map((i) => {
              const active = path === i.href;
              return (
                <Link
                  key={i.href}
                  href={i.href}
                  aria-current={active ? "page" : undefined}
                >
                  {i.label}
                  {active && (
                    <motion.span
                      layoutId={"section-" + label}
                      className="section-indicator"
                      transition={{
                        type: "spring",
                        stiffness: 520,
                        damping: 40,
                      }}
                    />
                  )}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}

/* ---------- Charts (token-themed SVG with table fallback) ---------- */
export function Sparkline({
  values,
  label,
}: {
  values: number[];
  label: string;
}) {
  const w = 96,
    h = 28;
  if (values.length < 2) return null;
  const max = Math.max(...values),
    min = Math.min(...values),
    span = max - min || 1;
  const pts = values.map(
    (v, i) =>
      `${((i / (values.length - 1)) * w).toFixed(1)},${(h - 2 - ((v - min) / span) * (h - 4)).toFixed(1)}`,
  );
  return (
    <svg
      className="sparkline"
      viewBox={`0 0 ${w} ${h}`}
      width={w}
      height={h}
      role="img"
      aria-label={label}
    >
      <polyline points={pts.join(" ")} />
    </svg>
  );
}
export function useDrawn() {
  const reduce = useReducedMotion();
  const [drawn, setDrawn] = useState(!!reduce);
  useEffect(() => {
    if (reduce) return;
    const id = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(id);
  }, [reduce]);
  return drawn;
}
export function VisuallyHiddenTable({
  caption,
  head,
  rows,
}: {
  caption: string;
  head: string[];
  rows: (string | number)[][];
}) {
  return (
    <table className="sr-only">
      <caption>{caption}</caption>
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h} scope="col">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            {r.map((c, j) => (
              <td key={j}>{c}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
