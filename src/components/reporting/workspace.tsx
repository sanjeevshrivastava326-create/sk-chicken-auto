"use client";
import { useState } from "react";
import { PageHeader } from "@/ui/kit";
import Link from "next/link";
import { DataTable, JsonHistory, useResource } from "../trading/common";
import { obj, rows, str } from "../trading/types";
import { Status, today } from "../payments/common";
import { reportNames } from "@/lib/reporting/names";
export function ReportWorkspace({ role }: { role: string }) {
  const admin = ["OWNER", "ACCOUNTANT"].includes(role),
    [name, setName] = useState("dashboard"),
    [preset, setPreset] = useState("today"),
    [from, setFrom] = useState(today()),
    [to, setTo] = useState(today());
  const query = new URLSearchParams({
      report: name,
      preset,
      from,
      to,
    }).toString(),
    r = useResource("/api/reports?" + query),
    d = obj(r.data),
    data = rows(d.rows),
    columns = Array.isArray(d.columns)
      ? (d.columns as string[])
      : [...new Set(data.flatMap((x) => Object.keys(x)))];
  return (
    <div className="trading-workspace">
      <PageHeader
        eyebrow="Overview"
        title="Financial dashboard and reports"
        description="Reports use posted, signed journals and FIFO costs. Profit is provisional pending accountant approval."
      />
      <nav className="action-row">
        <Link href="/expenses/create">Record expense</Link>
        <Link href="/expenses/reimbursements">Employee reimbursements</Link>
        <Link href="/payments/collect">Collections</Link>
        {admin && (
          <>
            <Link href="/closing">Daily closing</Link>
            <Link href="/finance/invoices">Billing and ledgers</Link>
            <Link href="/payments/reconciliation">Payment reconciliation</Link>
          </>
        )}
      </nav>
      {admin && (
        <section className="operation-card">
          <div className="form-grid">
            <label>
              Report
              <select
                aria-label="Report"
                value={name}
                onChange={(e) => setName(e.target.value)}
              >
                {reportNames.map((n) => (
                  <option key={n} value={n}>
                    {n.replaceAll("-", " ")}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Period
              <select
                aria-label="Period"
                value={preset}
                onChange={(e) => setPreset(e.target.value)}
              >
                {["today", "week", "month", "custom"].map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
            {preset === "custom" && (
              <>
                <label>
                  From
                  <input
                    type="date"
                    value={from}
                    onChange={(e) => setFrom(e.target.value)}
                  />
                </label>
                <label>
                  To
                  <input
                    type="date"
                    value={to}
                    onChange={(e) => setTo(e.target.value)}
                  />
                </label>
              </>
            )}
          </div>
          <p>
            Range {str(obj(d.range).from)} to {str(obj(d.range).to)}{" "}
            (Asia/Kolkata).{" "}
            {Boolean(obj(d.range).incompletePeriod) &&
              "Current period is incomplete."}
          </p>
          <div className="action-row">
            <a href={"/api/reports?" + query + "&format=csv"}>Export CSV</a>
            <a href={"/api/reports?" + query + "&format=pdf"}>Export PDF</a>
          </div>
        </section>
      )}
      <Status r={r} />
      <p>{str(d.basis)}</p>
      {d.summary !== undefined && (
        <section className="operation-card">
          <h2>Posted accounting summary - INR</h2>
          <p>Operating profit is provisional; it is not final net profit.</p>
          <DataTable
            data={Object.entries(obj(d.summary)).map(([metric, amount]) => ({
              id: metric,
              metric,
              amount,
            }))}
            columns={[
              { key: "metric", label: "Measure" },
              { key: "amount", label: "INR" },
            ]}
          />
        </section>
      )}
      <section className="operation-card">
        <h2>{name.replaceAll("-", " ")}</h2>
        <DataTable
          data={data.map((x, index) => ({
            ...Object.fromEntries(
              Object.entries(x).map(([k, v]) => [
                k,
                typeof v === "object" ? JSON.stringify(v) : v,
              ]),
            ),
            id: String(index),
          }))}
          columns={columns.map((key) => ({ key, label: key }))}
        />
      </section>
      {Array.isArray(d.trend) && (
        <section className="operation-card">
          <h2>Daily trend</h2>
          <DataTable
            data={rows(d.trend)}
            columns={[
              "date",
              "sales",
              "cogs",
              "expenses",
              "grossProfit",
              "operatingProfit",
            ].map((key) => ({ key, label: key }))}
          />
        </section>
      )}
      {!admin && (
        <section className="operation-card">
          <h2>Your cash and reimbursements</h2>
          <p>
            Cash INR {str(obj(d.ownCash).cash)}; reimbursement due INR{" "}
            {str(obj(d.pendingReimbursement).payable)}
          </p>
          <DataTable
            data={rows(d.expenses)}
            columns={["reference", "date", "amount", "source", "status"].map(
              (key) => ({ key, label: key }),
            )}
          />
          <DataTable
            data={rows(d.sales)}
            columns={["number", "date", "outstanding"].map((key) => ({
              key,
              label: key,
            }))}
          />
        </section>
      )}
      <h2>Policies, exceptions and closing status</h2>
      <JsonHistory
        value={{
          warnings: d.warnings,
          exceptions: d.exceptions,
          closing: d.closing,
          cashByRole: d.cashByRole,
          customerPerformance: d.customerPerformance,
          stockMovement: d.stockMovement,
        }}
      />
    </div>
  );
}
