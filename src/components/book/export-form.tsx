"use client";
import { useState } from "react";
import { FileDown, FileSpreadsheet } from "lucide-react";

type R = { id: string; label: string; monthly: boolean; noPeriod: boolean };

export function ExportForm({
  reports,
  today,
}: {
  reports: R[];
  today: string;
}) {
  const [report, setReport] = useState(reports[0].id);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [from, setFrom] = useState(today.slice(0, 8) + "01");
  const [to, setTo] = useState(today);
  const r = reports.find((x) => x.id === report)!;
  const q = r.noPeriod
    ? ""
    : r.monthly
      ? `?month=${month}`
      : `?from=${from}&to=${to}`;
  return (
    <div className="bk-form">
      <fieldset className="bk-fieldset">
        <legend>Report</legend>
        <div className="bk-chips" role="radiogroup" aria-label="Report">
          {reports.map((x) => (
            <button
              key={x.id}
              type="button"
              role="radio"
              aria-checked={report === x.id}
              className={"bk-chip" + (report === x.id ? " on" : "")}
              onClick={() => setReport(x.id)}
            >
              {x.label}
            </button>
          ))}
        </div>
      </fieldset>
      {!r.noPeriod &&
        (r.monthly ? (
          <label>
            Month
            <input
              type="month"
              value={month}
              max={today.slice(0, 7)}
              onChange={(e) => setMonth(e.target.value)}
            />
          </label>
        ) : (
          <div className="bk-grid2">
            <label>
              From
              <input
                type="date"
                value={from}
                max={to}
                onChange={(e) => setFrom(e.target.value)}
              />
            </label>
            <label>
              To
              <input
                type="date"
                value={to}
                min={from}
                max={today}
                onChange={(e) => setTo(e.target.value)}
              />
            </label>
          </div>
        ))}
      <div className="action-row">
        <a className="button primary" href={`/print/${report}${q}`}>
          <FileDown size={17} aria-hidden="true" /> PDF
        </a>
        <a className="button" href={`/api/export/${report}${q}`} download>
          <FileSpreadsheet size={17} aria-hidden="true" /> Excel
        </a>
      </div>
    </div>
  );
}
