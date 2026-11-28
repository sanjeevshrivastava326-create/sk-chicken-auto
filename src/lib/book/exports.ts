// Downloadable reports for the owner (and his CA): one builder per report,
// used both for the Excel (CSV) download and the printable PDF page.
import {
  absencesBetween,
  listBusinessExpenses,
  listDuePayments,
  listExpenses,
  listPurchases,
  listReceipts,
  listShops,
  listStaff,
  profitForMonth,
  salaryMonths,
} from "./queries";
import { ROLE_LABEL } from "./labels";

export const REPORTS = {
  receipts: "Delivery receipts",
  payments: "Due payments collected",
  dues: "Shop dues (today)",
  expenses: "Expenses (shop + driver)",
  purchases: "Chicken purchases",
  salary: "Salary (month)",
  attendance: "Attendance (month)",
  profit: "Profit & shrinkage (month)",
} as const;
export type ReportName = keyof typeof REPORTS;
export const isReport = (v: string): v is ReportName => v in REPORTS;
/** Reports that always cover one calendar month. */
export const MONTHLY: ReportName[] = ["salary", "attendance", "profit"];

export type Table = {
  title: string;
  period: string;
  columns: string[];
  rows: (string | number)[][];
  totals?: (string | number)[];
  /** Columns holding rupee amounts (shown as ₹ with 2 decimals in the PDF). */
  money?: number[];
  /** Extra summary lines above the table (profit). */
  summary?: [string, string][];
};

const n2 = (v: string | number) => Number(Number(v).toFixed(2));
const sum = (rows: (string | number)[][], col: number) =>
  n2(rows.reduce((t, r) => t + Number(r[col] || 0), 0));
const lastDay = (month: string) => {
  const d = new Date(month + "-01T00:00:00Z");
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0))
    .toISOString()
    .slice(0, 10);
};

export async function buildReport(
  report: ReportName,
  viewer: { id: string; role: string },
  range: { from: string; to: string },
  today: string,
): Promise<Table> {
  const { from, to } = range;
  const period = from === to ? from : `${from} to ${to}`;
  const month = from.slice(0, 7);
  switch (report) {
    case "receipts": {
      const r = (
        await listReceipts(viewer, { from, to, limit: 5000 })
      ).reverse();
      const rows = r.map((x) => [
        x.date,
        x.number,
        x.shop,
        x.driver,
        x.birds ?? "",
        Number(x.kg),
        n2(x.rate),
        x.cancelledAt ? 0 : n2(x.amount),
        x.cancelledAt ? 0 : n2(x.cash),
        x.cancelledAt ? 0 : n2(x.upi),
        x.cancelledAt ? 0 : n2(x.due),
        x.cancelledAt
          ? "Cancelled"
          : x.confirmedAt
            ? "Shop confirmed"
            : "Waiting",
        x.vehicle,
      ]);
      return {
        title: REPORTS.receipts,
        period,
        columns: [
          "Date",
          "Receipt",
          "Shop",
          "Driver",
          "Birds",
          "Kg",
          "Rate",
          "Amount",
          "Cash",
          "UPI",
          "On credit",
          "Status",
          "Vehicle",
        ],
        money: [6, 7, 8, 9, 10],
        rows,
        totals: [
          "Total",
          "",
          "",
          "",
          sum(rows, 4) || "",
          n2(
            r
              .filter((x) => !x.cancelledAt)
              .reduce((t, x) => t + Number(x.kg), 0),
          ),
          "",
          sum(rows, 7),
          sum(rows, 8),
          sum(rows, 9),
          sum(rows, 10),
          "",
          "",
        ],
      };
    }
    case "payments": {
      const p = (
        await listDuePayments(viewer, { from, to, limit: 5000 })
      ).reverse();
      const rows = p.map((x) => [
        x.date,
        x.number,
        x.shop,
        x.cancelledAt ? 0 : n2(x.cash),
        x.cancelledAt ? 0 : n2(x.upi),
        x.cancelledAt ? 0 : n2(Number(x.cash) + Number(x.upi)),
        x.collector,
        x.cancelledAt ? "Cancelled" : "",
      ]);
      return {
        title: REPORTS.payments,
        period,
        money: [3, 4, 5],
        columns: [
          "Date",
          "Payment",
          "Shop",
          "Cash",
          "UPI",
          "Total",
          "Collected by",
          "Status",
        ],
        rows,
        totals: [
          "Total",
          "",
          "",
          sum(rows, 3),
          sum(rows, 4),
          sum(rows, 5),
          "",
          "",
        ],
      };
    }
    case "dues": {
      const s = (await listShops({ activeOnly: false })).sort(
        (a, b) => Number(b.due) - Number(a.due),
      );
      const rows = s
        .filter((x) => Number(x.due) !== 0)
        .map((x) => [
          x.code,
          x.name,
          x.mobile,
          n2(x.due),
          x.lastDelivery ?? "",
        ]);
      return {
        title: REPORTS.dues,
        period: today,
        columns: ["Code", "Shop", "Mobile", "Due", "Last delivery"],
        money: [3],
        rows,
        totals: ["Total", "", "", sum(rows, 3), ""],
      };
    }
    case "expenses": {
      const [shop, trips] = await Promise.all([
        listBusinessExpenses({ from, to, limit: 2000 }),
        listExpenses(viewer, { from, to, limit: 2000 }),
      ]);
      const rows = [
        ...shop.map((e) => [
          e.date,
          "Shop / other",
          e.category,
          "",
          e.cancelledAt ? 0 : n2(e.amount),
          e.paidVia,
          [e.vehicle, e.note].filter(Boolean).join(" · "),
          e.cancelledAt ? "Cancelled" : "",
        ]),
        ...trips.map((e) => [
          e.date,
          "Driver trip",
          e.category.charAt(0) + e.category.slice(1).toLowerCase(),
          e.driver,
          e.cancelledAt ? 0 : n2(e.amount),
          "Cash",
          e.note,
          e.cancelledAt ? "Cancelled" : "",
        ]),
      ].sort((a, b) => String(a[0]).localeCompare(String(b[0])));
      return {
        title: REPORTS.expenses,
        period,
        money: [4],
        columns: [
          "Date",
          "Type",
          "For",
          "Driver",
          "Amount",
          "Paid by",
          "Note",
          "Status",
        ],
        rows,
        totals: ["Total", "", "", "", sum(rows, 4), "", "", ""],
      };
    }
    case "purchases": {
      const p = (await listPurchases({ from, to, limit: 2000 })).reverse();
      const rows = p.map((x) => [
        x.date,
        x.number,
        x.supplier,
        Number(x.kg),
        x.birds ?? "",
        n2(x.rate),
        x.cancelledAt ? 0 : n2(x.amount),
        x.cancelledAt ? 0 : n2(x.paid),
        x.cancelledAt ? 0 : n2(x.due),
        x.cancelledAt ? "Cancelled" : "",
      ]);
      return {
        title: REPORTS.purchases,
        period,
        money: [5, 6, 7, 8],
        columns: [
          "Date",
          "Purchase",
          "Supplier",
          "Kg",
          "Birds",
          "Rate",
          "Amount",
          "Paid",
          "To pay",
          "Status",
        ],
        rows,
        totals: [
          "Total",
          "",
          "",
          n2(
            p
              .filter((x) => !x.cancelledAt)
              .reduce((t, x) => t + Number(x.kg), 0),
          ),
          "",
          "",
          sum(rows, 6),
          sum(rows, 7),
          sum(rows, 8),
          "",
        ],
      };
    }
    case "salary": {
      const [staff, sheets] = await Promise.all([
        listStaff(today),
        salaryMonths(month),
      ]);
      const by = new Map(sheets.map((s) => [s.staffId, s]));
      const rows = staff.map((p) => {
        const m = by.get(p.id);
        return [
          p.name,
          ROLE_LABEL[p.role] ?? p.role,
          n2(m?.salary ?? p.monthlySalary),
          m?.absentDays ?? 0,
          n2(m?.absentCut ?? 0),
          n2(m?.bonus ?? 0),
          n2(m?.advances ?? 0),
          n2(m?.deductions ?? 0),
          n2(m?.paid ?? 0),
          n2(m?.balance ?? p.monthlySalary),
        ];
      });
      return {
        title: REPORTS.salary,
        period: month,
        money: [2, 4, 5, 6, 7, 8, 9],
        columns: [
          "Name",
          "Work",
          "Salary",
          "Absent days",
          "Absent cut",
          "Bonus",
          "Taken",
          "Cut",
          "Paid",
          "Left to pay",
        ],
        rows,
        totals: [
          "Total",
          "",
          sum(rows, 2),
          sum(rows, 3),
          sum(rows, 4),
          sum(rows, 5),
          sum(rows, 6),
          sum(rows, 7),
          sum(rows, 8),
          sum(rows, 9),
        ],
      };
    }
    case "attendance": {
      const end = lastDay(month);
      const [staff, absent] = await Promise.all([
        listStaff(today),
        absencesBetween(month + "-01", end),
      ]);
      const days = Number(end.slice(8));
      const dates = Array.from(
        { length: days },
        (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`,
      );
      const rows = staff
        .filter(
          (p) => p.active || dates.some((d) => absent.has(p.id + "|" + d)),
        )
        .map((p) => {
          const cells = dates.map((d) =>
            d > today || d < p.joinedOn
              ? ""
              : absent.has(p.id + "|" + d)
                ? "A"
                : "P",
          );
          return [
            p.name,
            ...cells,
            cells.filter((c) => c === "P").length,
            cells.filter((c) => c === "A").length,
          ];
        });
      return {
        title: REPORTS.attendance,
        period: month,
        columns: [
          "Name",
          ...dates.map((d) => String(Number(d.slice(8)))),
          "Present",
          "Absent",
        ],
        rows,
      };
    }
    case "profit": {
      const p = await profitForMonth(month, today);
      return {
        title: REPORTS.profit,
        period: `${p.from} to ${p.to}`,
        summary: [
          ["Sales to shops", p.sales],
          ["Chicken bought", "-" + p.purchases],
          ["Driver trip expenses", "-" + p.driverExpenses],
          ["Shop & other expenses", "-" + p.shopExpenses],
          ["Staff salary", "-" + p.salaries],
          [Number(p.profit) < 0 ? "Loss" : "Profit", p.profit],
          ["Kg bought", p.boughtKg],
          ["Kg sold", p.soldKg],
          ["Shrinkage %", p.shrinkage ?? "-"],
        ],
        money: [4, 5],
        columns: [
          "Date",
          "Bought kg",
          "Sold kg",
          "Shrinkage %",
          "Bought ₹",
          "Sales ₹",
        ],
        rows: [...p.days]
          .reverse()
          .map((d) => [
            d.date,
            Number(d.boughtKg),
            Number(d.soldKg),
            d.shrinkage ?? "",
            n2(d.bought),
            n2(d.sales),
          ]),
      };
    }
  }
}

/** CSV that Excel opens correctly (UTF-8 mark so ₹ and Hindi names show). */
export function toCsv(t: Table, businessName: string) {
  const cell = (v: string | number) => {
    const s = String(v ?? "");
    // Formula-looking text is prefixed so a spreadsheet never runs it.
    const safe =
      /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? "'" + s : s;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const lines = [
    [businessName, t.title, t.period],
    ...(t.summary ?? []).map(([k, v]) => [k, v]),
    ...(t.summary ? [[]] : []),
    t.columns,
    ...t.rows,
    ...(t.totals ? [t.totals] : []),
  ];
  return "﻿" + lines.map((l) => l.map(cell).join(",")).join("\r\n");
}

/** A month or date range from the query string, defaulting to this month. */
export function periodFrom(
  q: { from?: string | null; to?: string | null; month?: string | null },
  today: string,
) {
  const date = /^\d{4}-\d{2}-\d{2}$/;
  if (q.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(q.month)) {
    const end = lastDay(q.month);
    return { from: q.month + "-01", to: end < today ? end : today };
  }
  const from = q.from && date.test(q.from) ? q.from : today.slice(0, 8) + "01";
  const to = q.to && date.test(q.to) && q.to <= today ? q.to : today;
  return from <= to ? { from, to } : { from: to, to };
}
