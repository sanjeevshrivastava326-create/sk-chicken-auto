"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import { useTransition } from "react";
import { RefreshCw } from "lucide-react";
import { CountUp, Delta, Sparkline, VisuallyHiddenTable } from "@/ui/kit";
import { inr, inrCompact } from "@/lib/format";

// Digits only; the currency symbol is rendered separately, smaller and lighter.
const money = (n: number) => inr(Math.round(n * 100) / 100).replace("₹", "");
export function Kpi({
  label,
  value,
  href,
  delta,
  inverse,
  spark,
  foot,
  tag,
  emphasis,
  index = 0,
}: {
  label: string;
  value: number;
  href: string;
  delta?: number | null;
  inverse?: boolean;
  spark?: number[];
  foot?: React.ReactNode;
  tag?: string;
  emphasis?: "danger" | "accent";
  index?: number;
}) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      initial={reduce ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, delay: index * 0.04, ease: [0.2, 0, 0, 1] }}
    >
      <Link href={href} className={"kpi " + (emphasis ?? "")}>
        <span className="kpi-label">
          {label}
          {tag && <span className="kpi-tag">{tag}</span>}
        </span>
        <span className="kpi-value">
          <span className="kpi-currency" aria-hidden="true">
            ₹
          </span>
          <span className="sr-only">INR </span>
          <CountUp value={value} format={money} />
        </span>
        <span className="kpi-row">
          {delta !== undefined && (
            <Delta value={delta} inverse={inverse} suffix="vs previous" />
          )}
          {spark && <Sparkline values={spark} label={label + " trend"} />}
        </span>
        {foot && <span className="kpi-foot">{foot}</span>}
      </Link>
    </motion.div>
  );
}

export function RefreshButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="tool-button"
      onClick={() => start(() => router.refresh())}
      disabled={pending}
      aria-label="Refresh dashboard data"
      title="Refresh"
    >
      <RefreshCw
        size={14}
        aria-hidden="true"
        className={pending ? "spin" : undefined}
      />
      {pending ? "Refreshing" : "Refresh"}
    </button>
  );
}

type Point = { date: string; sales: number; profit: number };
// Sales bars and operating-profit line; bars grow and the line draws once on load.
export function TrendChart({ points }: { points: Point[] }) {
  const reduce = useReducedMotion();
  const W = 760,
    H = 260,
    pad = { l: 56, r: 12, t: 14, b: 28 };
  const values = points.flatMap((p) => [p.sales, p.profit]);
  const max = Math.max(1, ...values),
    min = Math.min(0, ...values),
    span = max - min || 1;
  const y = (v: number) => pad.t + ((max - v) / span) * (H - pad.t - pad.b);
  const step = (W - pad.l - pad.r) / Math.max(points.length, 1);
  const bar = Math.max(3, Math.min(26, step * 0.56));
  const x = (i: number) => pad.l + step * i + step / 2;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => min + span * f);
  const line = points
    .map(
      (p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.profit).toFixed(1)}`,
    )
    .join(" ");
  const every = Math.max(1, Math.ceil(points.length / 7));
  const label = (d: string) =>
    new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    });
  return (
    <>
      <svg
        className="chart"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Sales and operating profit by day, ${points.length} days`}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line
              className="grid-line"
              x1={pad.l}
              x2={W - pad.r}
              y1={y(t)}
              y2={y(t)}
            />
            <text x={pad.l - 8} y={y(t) + 3.5} textAnchor="end">
              {inrCompact(t)}
            </text>
          </g>
        ))}
        {points.map((p, i) => (
          <g key={p.date}>
            <motion.rect
              className="bar-sales"
              x={x(i) - bar / 2}
              y={Math.min(y(p.sales), y(0))}
              width={bar}
              height={Math.max(1, Math.abs(y(0) - y(p.sales)))}
              rx={3}
              style={{ transformOrigin: `${x(i)}px ${y(0)}px` }}
              initial={reduce ? false : { scaleY: 0 }}
              animate={{ scaleY: 1 }}
              transition={{
                duration: 0.45,
                delay: i * 0.015,
                ease: [0.05, 0.7, 0.1, 1],
              }}
            >
              <title>{`${label(p.date)}: sales ${inr(p.sales)}, operating profit ${inr(p.profit)}`}</title>
            </motion.rect>
            {(i % every === 0 || i === points.length - 1) && (
              <text x={x(i)} y={H - 8} textAnchor="middle">
                {label(p.date)}
              </text>
            )}
          </g>
        ))}
        {points.length > 1 && (
          <motion.path
            className="line-profit"
            d={line}
            initial={reduce ? false : { pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.6, delay: 0.15, ease: [0.2, 0, 0, 1] }}
          />
        )}
      </svg>
      <VisuallyHiddenTable
        caption="Daily sales and operating profit (INR)"
        head={["Date", "Sales", "Operating profit"]}
        rows={points.map((p) => [p.date, inr(p.sales), inr(p.profit)])}
      />
    </>
  );
}

export function AgeingBars({
  buckets,
}: {
  buckets: { label: string; amount: number; count: number }[];
}) {
  const reduce = useReducedMotion();
  const max = Math.max(1, ...buckets.map((b) => b.amount));
  return (
    <div className="ageing">
      {buckets.map((b, i) => (
        <div key={b.label} className="ageing-row">
          <span className="ageing-label">{b.label} days</span>
          <span className="ageing-track" aria-hidden="true">
            <motion.span
              className={"ageing-bar a" + i}
              initial={reduce ? false : { scaleX: 0 }}
              animate={{ scaleX: 1 }}
              style={{
                width: `${Math.max(1.5, (b.amount / max) * 100)}%`,
                transformOrigin: "left",
              }}
              transition={{
                duration: 0.45,
                delay: i * 0.05,
                ease: [0.05, 0.7, 0.1, 1],
              }}
            />
          </span>
          <span className="ageing-value">
            {inr(b.amount)}
            <small>{b.count} invoices</small>
          </span>
        </div>
      ))}
      <VisuallyHiddenTable
        caption="Overdue receivables by days past due"
        head={["Days past due", "Amount INR", "Invoices"]}
        rows={buckets.map((b) => [b.label, inr(b.amount), b.count])}
      />
    </div>
  );
}
