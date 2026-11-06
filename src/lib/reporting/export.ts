import { csvCell } from "../finance/csv";
import { obj, rows, str } from "@/components/trading/types";
export function reportCsv(report: Record<string, unknown>) {
  const r = rows(report.rows),
    columns = Array.isArray(report.columns)
      ? (report.columns as string[])
      : [...new Set(r.flatMap((x) => Object.keys(x)))];
  return (
    "\uFEFF" +
    [
      ["SK Chicken", report.name],
      ["From", obj(report.range).from, "To", obj(report.range).to],
      ["Generated", report.generatedAt],
      ["Currency", "INR; quantities retain their stated units"],
      [
        "Comparison from",
        obj(report.range).previousFrom,
        "to",
        obj(report.range).previousTo,
        "days",
        obj(report.range).previousDays,
      ],
      ["Basis", report.basis],
      ["Warnings", JSON.stringify(report.warnings)],
      [],
      columns,
      ...r.map((x) =>
        columns.map((k) =>
          typeof x[k] === "object" ? JSON.stringify(x[k]) : x[k],
        ),
      ),
    ]
      .map((row) => row.map(csvCell).join(","))
      .join("\r\n")
  );
}
const esc = (v: unknown) =>
  str(v).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
export function reportHtml(report: Record<string, unknown>) {
  const r = rows(report.rows),
    columns = Array.isArray(report.columns)
      ? (report.columns as string[])
      : [...new Set(r.flatMap((x) => Object.keys(x)))];
  return `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4 landscape;margin:15mm}body{font:11px Arial;color:#173f32}table{border-collapse:collapse;width:100%;table-layout:fixed}th,td{padding:6px;border-bottom:1px solid #ccc;text-align:left;overflow-wrap:anywhere}thead{display:table-header-group}tr{break-inside:avoid}small,p{overflow-wrap:anywhere}h1{font-size:22px}</style></head><body><h1>SK Chicken - ${esc(report.name)}</h1><p>${esc(obj(report.range).from)} to ${esc(obj(report.range).to)} | Previous comparison ${esc(obj(report.range).previousFrom)} to ${esc(obj(report.range).previousTo)} | Asia/Kolkata | Generated ${esc(report.generatedAt)}</p><p>Amounts in INR; quantities retain their stated units.</p><p>${esc(report.basis)}</p>${Array.isArray(report.warnings) ? (report.warnings.length ? "<ul>" + report.warnings.map((w) => "<li>" + esc(typeof w === "string" ? w : JSON.stringify(w)) + "</li>").join("") + "</ul>" : "") : "<p>" + esc(JSON.stringify(report.warnings)) + "</p>"}<table><thead><tr>${columns.map((k) => "<th>" + esc(k) + "</th>").join("")}</tr></thead><tbody>${r.map((x) => "<tr>" + columns.map((k) => "<td>" + esc(typeof x[k] === "object" ? JSON.stringify(x[k]) : x[k]) + "</td>").join("") + "</tr>").join("")}</tbody></table></body></html>`;
}
