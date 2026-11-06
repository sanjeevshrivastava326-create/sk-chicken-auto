"use client";
import { useState } from "react";
import { Logo } from "@/ui/logo";
import { useConfirm } from "@/ui/confirm";
import { useToast } from "@/ui/toast";
import {
  CountUp,
  Delta,
  EmptyState,
  ErrorState,
  PageHeader,
  SkeletonRows,
  SlideOver,
  Sparkline,
} from "@/ui/kit";
import { DataTable } from "@/components/trading/common";
import { inr } from "@/lib/format";

export function DesignSystem() {
  const confirm = useConfirm();
  const toast = useToast();
  const [panel, setPanel] = useState(false);
  return (
    <main className="main-content">
      <PageHeader
        eyebrow="Developer reference"
        title="Design system"
        description="Tokens, typography and components used across the SK Chicken business desk."
        actions={<Logo size={40} />}
      />
      <section className="card">
        <h2>Colour tokens</h2>
        <div className="swatches">
          {[
            "brand-red",
            "brand-ochre",
            "brand-ink",
            "brand-cream",
            "accent",
            "accent-soft",
            "text",
            "text-2",
            "surface",
            "surface-2",
            "border",
            "ok",
            "warn",
            "danger",
            "info",
          ].map((t) => (
            <figure key={t}>
              <span style={{ background: `var(--${t})` }} />
              <figcaption>--{t}</figcaption>
            </figure>
          ))}
        </div>
      </section>
      <section className="card">
        <h2>Type scale</h2>
        {[40, 28, 20, 16, 14, 13, 12].map((s) => (
          <p key={s} style={{ fontSize: s, margin: "4px 0" }}>
            {s}px · Fresh chicken, every day{" "}
            <span className="mono">{inr(128374.24)}</span>
          </p>
        ))}
      </section>
      <section className="card">
        <h2>Buttons and feedback</h2>
        <div className="action-row">
          <button className="primary">Primary action</button>
          <button>Secondary</button>
          <button className="danger">Destructive</button>
          <button disabled>Disabled</button>
          <button
            onClick={async () =>
              toast({
                title: (await confirm({
                  title: "Post invoice?",
                  body: "Posting is permanent and creates journal entries.",
                  confirmLabel: "Post invoice",
                }))
                  ? "Confirmed"
                  : "Cancelled",
                tone: "ok",
              })
            }
          >
            Open confirmation
          </button>
          <button onClick={() => setPanel(true)}>Open slide-over</button>
        </div>
        <div className="action-row" style={{ marginTop: 12 }}>
          {[
            "verified",
            "pending_verification",
            "failed",
            "processed",
            "created",
          ].map((s) => (
            <span key={s} className={"status-pill status-" + s}>
              {s.replaceAll("_", " ")}
            </span>
          ))}
        </div>
      </section>
      <section className="kpi-grid">
        <div className="kpi">
          <span className="kpi-label">Sales</span>
          <span className="kpi-value">
            <CountUp value={1804702.02} format={inr} />
          </span>
          <Delta value={12.4} />
          <Sparkline values={[3, 5, 4, 7, 6, 9, 12]} label="Sales trend" />
        </div>
      </section>
      <section className="card">
        <h2>Table</h2>
        <DataTable
          data={[
            {
              id: "1",
              customer: "Hotel Annapurna",
              invoice: "SKC/26/0012",
              amount: "19000.00",
              status: "POSTED",
            },
            {
              id: "2",
              customer: "City Biryani House",
              invoice: "SKC/26/0013",
              amount: "8400.50",
              status: "DRAFT",
            },
          ]}
          columns={[
            { key: "invoice", label: "Invoice" },
            { key: "customer", label: "Customer" },
            { key: "amount", label: "Amount INR" },
            { key: "status", label: "Status" },
          ]}
          onSelect={() => setPanel(true)}
        />
        <SkeletonRows rows={3} />
        <EmptyState
          title="No invoices in this period"
          body="Change the date range or create an invoice from a verified delivery."
        />
        <ErrorState
          message="The server did not respond."
          onRetry={() => undefined}
        />
      </section>
      <SlideOver
        open={panel}
        title="SKC/26/0012"
        subtitle="Hotel Annapurna · Posted"
        onClose={() => setPanel(false)}
      >
        <p>Record details open here so the list keeps its place.</p>
      </SlideOver>
    </main>
  );
}
