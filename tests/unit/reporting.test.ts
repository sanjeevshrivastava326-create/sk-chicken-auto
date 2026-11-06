import { it, expect } from "vitest";
import { reportPeriod } from "../../src/lib/reporting/periods";
import { reportCsv, reportHtml } from "../../src/lib/reporting/export";
it("REP-UNIT-01 India midnight boundaries and equal-duration weekly comparison", () => {
  const p = reportPeriod(
    "today",
    undefined,
    undefined,
    new Date("2026-11-04T18:29:59Z"),
  );
  expect(p.to).toBe("2026-11-04");
  expect(
    reportPeriod(
      "today",
      undefined,
      undefined,
      new Date("2026-11-04T18:30:00Z"),
    ).to,
  ).toBe("2026-11-05");
  const w = reportPeriod(
    "week",
    undefined,
    undefined,
    new Date("2026-11-05T12:00:00Z"),
  );
  expect(w.from).toBe("2026-11-02");
  expect(w.previousFrom).toBe("2026-10-26");
  expect(w.previousDays).toBe(w.days);
});
it("REP-UNIT-02 partial month and invalid ranges remain explicit", () => {
  const p = reportPeriod(
    "month",
    undefined,
    undefined,
    new Date("2026-03-31T12:00:00Z"),
  );
  expect(p.previousTo).toBe("2026-02-28");
  expect(p.days).toBe(31);
  expect(p.previousDays).toBe(28);
  expect(() => reportPeriod("custom", "2020-01-01", "2026-01-01")).toThrow();
});
it("REP-UNIT-03 exports escape formula and HTML content and retain range", () => {
  const r = {
    name: "expense",
    range: { from: "2026-01-01", to: "2026-01-02" },
    generatedAt: "test",
    basis: "Posted",
    warnings: [],
    columns: ["name", "amount"],
    rows: [{ name: '=HYPERLINK("x")<script>', amount: "2000.00" }],
  };
  expect(reportCsv(r)).toContain("'=HYPERLINK");
  expect(reportCsv(r)).toContain("2000.00");
  expect(reportHtml(r)).not.toContain("<script>");
  expect(reportHtml(r)).toContain("2026-01-02");
});
it("REP-UNIT-04 PDF warnings render as escaped readable items", () => {
  const html = reportHtml({
    name: "operating-profit",
    range: { from: "2026-01-01", to: "2026-01-02" },
    generatedAt: "test",
    basis: "Posted",
    warnings: ["Profit is provisional.", "<img src=x onerror=alert(1)>"],
    columns: ["metric"],
    rows: [],
  });
  expect(html).toContain("<li>Profit is provisional.</li>");
  expect(html).not.toContain("<img");
  expect(html).not.toContain('["Profit');
});
