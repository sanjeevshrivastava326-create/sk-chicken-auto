import { Prisma } from "@/generated/prisma/client";
import { db } from "../db";
import { D, businessDate, dayRange, sum } from "../trading/math";
import { check } from "../trading/validation";
import { reportPeriod } from "./periods";
import { reportNames } from "./names";
type Row = Record<string, unknown>;
type Tx = Prisma.TransactionClient;
const money = (v: Prisma.Decimal) => v.toFixed(2);
export async function dataset(tx: Tx, from: string, to: string) {
  const entries = await tx.journalEntry.findMany({
    where: { date: { lte: to } },
    include: { lines: true },
  });
  const allEntries = new Map(entries.map((j) => [j.id, j]));
  const period = entries.filter((j) => j.date >= from);
  const amount = (code: string, list = period) =>
    sum(
      list.flatMap((j) =>
        j.lines
          .filter((l) => l.accountCode === code)
          .map((l) => l.debit.minus(l.credit)),
      ),
    );
  const origin = (j: (typeof entries)[number]) =>
    j.reversalOf ? allEntries.get(j.reversalOf)! : j;
  const collections = sum(
    period
      .filter((j) => origin(j)?.kind === "PAYMENT")
      .flatMap((j) =>
        j.lines
          .filter((l) =>
            ["CASH", "BANK", "GATEWAY_CLEARING"].includes(l.accountCode),
          )
          .map((l) => l.debit.minus(l.credit)),
      ),
  );
  const deposits = sum(
    period
      .filter((j) => origin(j)?.kind === "DEPOSIT_VERIFY")
      .flatMap((j) =>
        j.lines
          .filter((l) => l.accountCode === "BANK")
          .map((l) => l.debit.minus(l.credit)),
      ),
  );
  const payments = await tx.payment.findMany({ where: { date: { lte: to } } }),
    decisions = await tx.paymentDecision.findMany(),
    decisionMap = new Map(decisions.map((d) => [d.paymentId, d]));
  const paymentRows = payments.map((p) => {
    const d = decisionMap.get(p.id),
      j = d?.journalId ? allEntries.get(d.journalId) : undefined,
      rev = j ? entries.find((r) => r.reversalOf === j.id) : undefined;
    const status = rev
      ? "REVERSED"
      : j
        ? "VERIFIED"
        : d?.status === "REJECTED" && businessDate(d.createdAt) <= to
          ? "REJECTED"
          : "PENDING_VERIFICATION";
    const confirmed = sum(
      period
        .filter((e) => e.id === j?.id || e.reversalOf === j?.id)
        .flatMap((e) =>
          e.lines
            .filter((l) => ["CASH", "BANK"].includes(l.accountCode))
            .map((l) => l.debit.minus(l.credit)),
        ),
    );
    return {
      ...p,
      status,
      confirmed: money(confirmed),
      verificationDate: j?.date,
    };
  });
  const pending = sum(
    paymentRows
      .filter((p) => p.status === "PENDING_VERIFICATION" && p.method !== "CASH")
      .map((p) => p.amount),
  );
  const sales = amount("SALES").negated(),
    cogs = amount("COGS"),
    gatewayFees = amount("GATEWAY_FEES"),
    opex = amount("OPEX");
  const summary = {
    invoicedSales: money(sales),
    verifiedCollections: money(collections),
    pendingDigital: money(pending),
    customerOutstanding: money(amount("AR", entries)),
    supplierOutstanding: money(amount("AP", entries).negated()),
    customerAdvances: money(amount("ADVANCE", entries).negated()),
    cash: money(amount("CASH", entries)),
    bank: money(amount("BANK", entries)),
    bankDeposits: money(deposits),
    costOfGoodsSold: money(cogs),
    operatingExpenses: money(opex),
    grossProfit: money(sales.minus(cogs)),
    operatingProfit: money(sales.minus(cogs).minus(opex).minus(gatewayFees)),
    cashDifferenceSuspense: money(amount("CASH_DIFF", entries)),
    employeePayable: money(amount("EMP_PAYABLE", entries).negated()),
    financialInventory: money(amount("INVENTORY", entries)),
    depositsInTransit: money(amount("DEPOSIT_PENDING", entries)),
    gatewayFees: money(gatewayFees),
    gatewayClearing: money(amount("GATEWAY_CLEARING", entries)),
    cashBankAndTransitFlow: money(
      amount("CASH").plus(amount("BANK")).plus(amount("DEPOSIT_PENDING")),
    ),
    cashAndBankFlow: money(amount("CASH").plus(amount("BANK"))),
  };
  return { entries, period, origin, amount, summary, paymentRows };
}
function groupMoney(
  list: { key: string; label: string; amount: Prisma.Decimal }[],
) {
  const groups = new Map<
    string,
    { id: string; name: string; amount: Prisma.Decimal }
  >();
  for (const x of list) {
    const g = groups.get(x.key) ?? { id: x.key, name: x.label, amount: D(0) };
    g.amount = g.amount.plus(x.amount);
    groups.set(x.key, g);
  }
  return [...groups.values()].map((g) => ({ ...g, amount: money(g.amount) }));
}
export async function readReport(
  actorId: string,
  name: string,
  options: { preset?: string; from?: string; to?: string } = {},
) {
  check(
    (reportNames as readonly string[]).includes(name),
    "Unknown report",
    404,
  );
  const range = reportPeriod(
    options.preset ?? "today",
    options.from,
    options.to,
  );
  return db.$transaction(
    async (tx) => {
      const actor = await tx.user.findUnique({ where: { id: actorId } });
      check(actor?.active, "Unauthorised", 401);
      const admin = ["OWNER", "ACCOUNTANT"].includes(actor.role);
      check(admin || name === "dashboard", "Financial report forbidden", 403);
      if (!admin) {
        const own = await tx.$queryRaw<
          Row[]
        >`SELECT COALESCE(sum(l.debit-l.credit),0) cash FROM "JournalLine" l WHERE l."accountCode"='CASH' AND l."custodianId"=${actorId}`;
        const expenses = await tx.$queryRaw<
          Row[]
        >`SELECT reference,date,amount,source,status FROM "ExpenseState" WHERE "paidById"=${actorId} ORDER BY date DESC LIMIT 50`;
        const payments = await tx.$queryRaw<
          Row[]
        >`SELECT reference,date,amount,method,status FROM "PaymentBalances" WHERE "collectorId"=${actorId} ORDER BY date DESC LIMIT 50`;
        const [reimbursement] = await tx.$queryRaw<
          Row[]
        >`SELECT COALESCE(sum(credit-debit),0) payable FROM "JournalLine" WHERE "accountCode"='EMP_PAYABLE' AND "employeeId"=${actorId}`;
        const sales =
          actor.role === "SALES"
            ? await tx.$queryRaw<
                Row[]
              >`SELECT i.number,i.date,b.total-b.credited-b.paid outstanding FROM "Invoice" i JOIN "InvoiceBalances" b ON b.id=i.id WHERE i.status='POSTED' AND NOT b.reversed ORDER BY i.date DESC LIMIT 50`
            : [];
        return {
          name,
          range,
          generatedAt: new Date().toISOString(),
          basis: "Own operational financial view; current balances",
          rows: payments,
          ownCash: own[0],
          expenses,
          pendingReimbursement: reimbursement,
          sales,
          warnings: [
            "Company profit and company-wide financial reports are restricted.",
          ],
        };
      }
      const d = await dataset(tx, range.from, range.to),
        users = await tx.user.findMany({
          select: { id: true, name: true, role: true },
        }),
        customers = await tx.customer.findMany({
          select: { id: true, name: true },
        }),
        suppliers = await tx.supplier.findMany({
          select: { id: true, name: true, paymentTermsDays: true },
        });
      const userMap = new Map(users.map((u) => [u.id, u])),
        customerMap = new Map(customers.map((u) => [u.id, u.name])),
        supplierMap = new Map(suppliers.map((u) => [u.id, u]));
      const e = await tx.$queryRaw<
        (Row & {
          id: string;
          expenseId: string;
          categoryId: string;
          category: string;
          date: string;
          amount: Prisma.Decimal;
          paidById: string;
          tripId: string | null;
          vehicle: string | null;
        })[]
      >`SELECT v.id,r."expenseId",r."categoryId",c.name category,r.date,r.amount,r."paidById",r."tripId",r.vehicle,r.source,x.reference FROM "ExpenseEvent" v JOIN "ExpenseRevision" r ON r.id=v."revisionId" JOIN "ExpenseCategory" c ON c.id=r."categoryId" JOIN "Expense" x ON x.id=r."expenseId" WHERE v.action='POSTED'`;
      const expenseMap = new Map(e.map((v) => [v.id, v]));
      const out: Row = {
        name,
        range,
        generatedAt: new Date().toISOString(),
        basis:
          "Posted signed journals in range; balance reports as of end date. Asia/Kolkata business dates.",
        summary: d.summary,
        warnings: [
          "Profit is provisional pending accountant approval. Operating profit excludes income tax, financing, depreciation and unrecognised stock losses/adjustments.",
          "FIFO lot costs and residual allocation are preserved. Value-only credits reduce revenue, not COGS. Physical returned goods are not automatically financial sales credits.",
          "Custody lifecycle reports show current status of sources dated in the selected period; immutable closing snapshots preserve status at closure.",
        ],
      };
      let rows: Row[] = [];
      if (
        name === "dashboard" ||
        name === "gross-profit" ||
        name === "operating-profit"
      ) {
        rows = Object.entries(d.summary).map(([metric, value]) => ({
          metric,
          value,
        }));
        out.trend = [...new Set(d.period.map((j) => j.date))]
          .sort()
          .map((date) => {
            const list = d.period.filter((j) => j.date === date),
              s = d.amount("SALES", list).negated(),
              c = d.amount("COGS", list),
              x = d.amount("OPEX", list),
              fees = d.amount("GATEWAY_FEES", list);
            return {
              date,
              sales: money(s),
              cogs: money(c),
              expenses: money(x),
              gatewayFees: money(fees),
              grossProfit: money(s.minus(c)),
              operatingProfit: money(s.minus(c).minus(x).minus(fees)),
            };
          });
        out.cashByRole = groupMoney(
          d.entries.flatMap((j) =>
            j.lines
              .filter((l) => l.accountCode === "CASH")
              .map((l) => ({
                key: userMap.get(l.custodianId!)?.role ?? "UNKNOWN",
                label: userMap.get(l.custodianId!)?.role ?? "Unknown",
                amount: l.debit.minus(l.credit),
              })),
          ),
        );
        out.closing =
          await tx.$queryRaw`SELECT date,status,sequence FROM "ClosingState" WHERE date=${range.to}`;
        const [snapshot] = await tx.$queryRaw<
          { value: unknown }[]
        >`SELECT closing_snapshot(${range.to}) value`;
        out.exceptions = snapshot.value;
        if (name === "dashboard") {
          // Period-over-period KPI values for deltas/sparklines in one call.
          const previous = await dataset(
            tx,
            range.previousFrom,
            range.previousTo,
          );
          out.previousSummary = previous.summary;
          out.changes = Object.fromEntries(
            Object.entries(d.summary).map(([metric, value]) => [
              metric,
              money(
                D(value).minus(
                  previous.summary[metric as keyof typeof previous.summary],
                ),
              ),
            ]),
          );
        }
      } else if (name === "comparison") {
        const previous = await dataset(
          tx,
          range.previousFrom,
          range.previousTo,
        );
        rows = Object.entries(d.summary).map(([metric, value]) => ({
          metric,
          current: value,
          previous: previous.summary[metric as keyof typeof previous.summary],
          change: money(
            D(value).minus(
              previous.summary[metric as keyof typeof previous.summary],
            ),
          ),
        }));
        const invoices = await tx.invoice.findMany({
          select: { id: true, customerId: true },
        });
        const credits = await tx.creditNote.findMany({
          select: { id: true, invoiceId: true },
        });
        const invoiceCustomer = new Map(
          invoices.map((i) => [i.id, i.customerId]),
        );
        const creditInvoice = new Map(credits.map((c) => [c.id, c.invoiceId]));
        const customerMeasure = (
          data: typeof d,
          customerId: string,
          code: string,
        ) =>
          data.amount(
            code,
            data.period.filter((j) => {
              const source = data.origin(j).sourceId;
              return (
                (invoiceCustomer.get(source) ??
                  invoiceCustomer.get(creditInvoice.get(source) ?? "")) ===
                customerId
              );
            }),
          );
        out.customerPerformance = customers.map((c) => ({
          customer: c.name,
          currentSales: money(customerMeasure(d, c.id, "SALES").negated()),
          previousSales: money(
            customerMeasure(previous, c.id, "SALES").negated(),
          ),
          currentGrossProfit: money(
            customerMeasure(d, c.id, "SALES")
              .negated()
              .minus(customerMeasure(d, c.id, "COGS")),
          ),
          previousGrossProfit: money(
            customerMeasure(previous, c.id, "SALES")
              .negated()
              .minus(customerMeasure(previous, c.id, "COGS")),
          ),
          current: money(
            sum(
              d.period.flatMap((j) =>
                j.lines
                  .filter(
                    (l) => l.accountCode === "AR" && l.customerId === c.id,
                  )
                  .map((l) => l.debit.minus(l.credit)),
              ),
            ),
          ),
          previous: money(
            sum(
              previous.period.flatMap((j) =>
                j.lines
                  .filter(
                    (l) => l.accountCode === "AR" && l.customerId === c.id,
                  )
                  .map((l) => l.debit.minus(l.credit)),
              ),
            ),
          ),
          measure:
            "Net receivable movement including invoices, allocations and credits",
        }));
        const movement = async (from: string, to: string) =>
          tx.$queryRaw<
            Row[]
          >`SELECT p.unit,m."from",m."to",sum(m.quantity) quantity,sum(m."costAmount") cost FROM "StockMovement" m JOIN "Product" p ON p.id=m."productId" WHERE m."createdAt">=${dayRange(from).gte} AND m."createdAt"<${dayRange(to).lt} GROUP BY p.unit,m."from",m."to"`;
        out.stockMovement = {
          current: await movement(range.from, range.to),
          previous: await movement(range.previousFrom, range.previousTo),
        };
        out.basis =
          "Flows compared over stated periods; outstanding/custody balances compared at each period end. Current period may be incomplete.";
      } else if (name === "sales")
        rows = d.period
          .filter((j) => j.lines.some((l) => l.accountCode === "SALES"))
          .map((j) => ({
            date: j.date,
            kind: j.kind,
            source: d.origin(j).sourceId,
            journal: j.id,
            netSales: money(d.amount("SALES", [j]).negated()),
            outputTax: money(
              sum(
                j.lines
                  .filter((l) =>
                    ["CGST", "SGST", "IGST", "CESS"].includes(l.accountCode),
                  )
                  .map((l) => l.credit.minus(l.debit)),
              ),
            ),
          }));
      else if (name === "collections")
        rows = d.paymentRows
          .filter(
            (p) =>
              (p.date >= range.from && p.date <= range.to) ||
              D(p.confirmed).isZero() === false,
          )
          .map((p) => ({
            reference: p.reference,
            date: p.date,
            customer: customerMap.get(p.customerId),
            collector: userMap.get(p.collectorId)?.name,
            method: p.method,
            status: p.status,
            recorded: money(p.amount),
            confirmedInPeriod: p.confirmed,
            verificationDate: p.verificationDate ?? "",
          }));
      else if (
        name === "customer-outstanding" ||
        name === "supplier-outstanding" ||
        name === "reimbursements"
      ) {
        const code =
            name === "customer-outstanding"
              ? "AR"
              : name === "supplier-outstanding"
                ? "AP"
                : "EMP_PAYABLE",
          field =
            code === "AR"
              ? "customerId"
              : code === "AP"
                ? "supplierId"
                : "employeeId";
        rows = groupMoney(
          d.entries.flatMap((j) =>
            j.lines
              .filter((l) => l.accountCode === code)
              .map((l) => ({
                key: l[field]!,
                label:
                  code === "AR"
                    ? customerMap.get(l.customerId!)!
                    : code === "AP"
                      ? supplierMap.get(l.supplierId!)!.name
                      : userMap.get(l.employeeId!)!.name,
                amount:
                  code === "AR"
                    ? l.debit.minus(l.credit)
                    : l.credit.minus(l.debit),
              })),
          ),
        );
      } else if (name === "cash-custody") {
        rows = users
          .map((u) => {
            const sub = d.entries.map((j) => ({
              ...j,
              lines: j.lines.filter((l) => l.custodianId === u.id),
            }));
            return {
              employee: u.name,
              role: u.role,
              opening: money(
                d.amount(
                  "CASH",
                  sub.filter((j) => j.date < range.from),
                ),
              ),
              movement: money(
                d.amount(
                  "CASH",
                  sub.filter((j) => j.date >= range.from),
                ),
              ),
              closing: money(d.amount("CASH", sub)),
            };
          })
          .filter(
            (r) =>
              r.opening !== "0.00" ||
              r.closing !== "0.00" ||
              r.movement !== "0.00",
          );
      } else if (name === "denominations") {
        const payments = d.paymentRows.filter(
          (p) => p.method === "CASH" && p.date >= range.from,
        );
        for (const p of payments)
          for (const n of p.denominations as { value: string; count: number }[])
            rows.push({
              source: p.reference,
              date: p.date,
              employee: userMap.get(p.collectorId)?.name,
              status: p.status,
              denomination: n.value,
              count: n.count,
              total: money(D(n.value).times(n.count)),
            });
      } else if (["handovers", "deposits", "shortages"].includes(name)) {
        rows = await tx.$queryRaw(
          Prisma.sql`SELECT reference,date,kind,status,expected,declared,counted,expected-counted difference FROM "CashTransferState" WHERE date>=${range.from} AND date<=${range.to} AND ${name === "handovers" ? Prisma.sql`kind='HANDOVER'` : name === "deposits" ? Prisma.sql`kind='DEPOSIT'` : Prisma.sql`counted IS NOT NULL AND expected<>counted`} ORDER BY date,reference`,
        );
        if (name === "shortages") {
          const counts = await tx.$queryRaw<
            Row[]
          >`SELECT id AS reference,date,'CLOSING_COUNT' kind,expected,counted,expected-counted difference FROM "ClosingCount" WHERE date>=${range.from} AND date<=${range.to} AND expected<>counted`;
          rows.push(...counts);
        }
      } else if (name === "expense-category" || name === "driver-expenses") {
        rows = groupMoney(
          d.period.flatMap((j) => {
            const source = expenseMap.get(d.origin(j).sourceId);
            if (!source) return [];
            const key =
              name === "expense-category" ? source.categoryId : source.paidById;
            return [
              {
                key,
                label:
                  name === "expense-category"
                    ? source.category
                    : userMap.get(source.paidById)!.name,
                amount: d.amount("OPEX", [j]),
              },
            ];
          }),
        );
      } else if (name === "daily-closing")
        rows =
          await tx.$queryRaw`SELECT date,status,sequence,snapshot FROM "ClosingState" WHERE date>=${range.from} AND date<=${range.to} ORDER BY date`;
      else if (name === "exceptions") {
        const [s] = await tx.$queryRaw<
          { value: { blockers: Row[]; warnings: Row } }[]
        >`SELECT closing_snapshot(${range.to}) value`;
        rows = s.value.blockers;
        out.warnings = [out.warnings, s.value.warnings];
      } else if (name === "inventory") {
        const moves = await tx.stockMovement.findMany({
          where: { createdAt: { lt: dayRange(range.to).lt } },
          include: { product: true },
        });
        const buckets = new Map<
          string,
          {
            product: string;
            unit: string;
            bucket: string;
            quantity: Prisma.Decimal;
            cost: Prisma.Decimal;
          }
        >();
        for (const m of moves)
          for (const [bucket, sign] of [
            [m.from, -1],
            [m.to, 1],
          ] as const) {
            if (bucket === "EXTERNAL") continue;
            const key = m.productId + bucket,
              g = buckets.get(key) ?? {
                product: m.product.name,
                unit: m.product.unit,
                bucket,
                quantity: D(0),
                cost: D(0),
              };
            g.quantity = g.quantity.plus(m.quantity.times(sign));
            g.cost = g.cost.plus(m.costAmount.times(sign));
            buckets.set(key, g);
          }
        rows = [...buckets.values()].map((v) => ({
          ...v,
          quantity: v.quantity.toFixed(3),
          cost: money(v.cost),
        }));
        out.basis =
          "Physical movement costs as of end date; warehouse, transit, return, delivered and waste are separate buckets. Do not add delivered/waste to inventory.";
      } else if (name === "invoice-ageing" || name === "receivables-ageing") {
        const invoices = await tx.invoice.findMany({
            where: { status: "POSTED", date: { lte: range.to } },
            include: { items: true },
          }),
          credits = await tx.creditNote.findMany(),
          allocations = await tx.paymentAllocation.findMany();
        const active = (id: string | null) =>
          !!id &&
          d.entries.some((j) => j.id === id) &&
          !d.entries.some((j) => j.reversalOf === id);
        for (const i of invoices) {
          if (!active(i.journalId)) continue;
          const outstanding = sum(
            i.items.flatMap((x) => [x.net, x.cgst, x.sgst, x.igst, x.cess]),
          )
            .minus(
              sum(
                credits
                  .filter((c) => c.invoiceId === i.id && active(c.journalId))
                  .flatMap((c) => [c.net, c.cgst, c.sgst, c.igst, c.cess]),
              ),
            )
            .minus(
              sum(
                allocations
                  .filter((a) => a.invoiceId === i.id && active(a.journalId))
                  .map((a) => a.amount),
              ),
            );
          const days = Math.max(
            0,
            Math.floor(
              (Date.parse(range.to) - Date.parse(i.dueDate)) / 86400000,
            ),
          );
          if (!outstanding.isZero())
            rows.push({
              customer: customerMap.get(i.customerId),
              invoice: i.number,
              dueDate: i.dueDate,
              daysOverdue: days,
              bucket:
                days === 0
                  ? "Current"
                  : days <= 30
                    ? "1-30"
                    : days <= 60
                      ? "31-60"
                      : days <= 90
                        ? "61-90"
                        : "90+",
              outstanding: money(outstanding),
            });
        }
        for (const c of customers) {
          const net = sum(
            d.entries
              .filter((j) => d.origin(j).kind === "OPENING")
              .flatMap((j) =>
                j.lines
                  .filter(
                    (l) => l.accountCode === "AR" && l.customerId === c.id,
                  )
                  .map((l) => l.debit.minus(l.credit)),
              ),
          );
          if (!net.isZero())
            rows.push({
              customer: c.name,
              invoice: "Opening balance",
              dueDate: "Unspecified",
              daysOverdue: "",
              bucket: "Unaged opening",
              outstanding: money(net),
            });
        }
        if (name === "receivables-ageing") {
          // Buckets by days past due as of the end date; not-yet-due counts as 0-30.
          // Unaged openings stay separate so the total still equals customerOutstanding.
          const labels = ["0-30", "31-60", "61-90", "90+", "Unaged opening"];
          const bucketOf = (b: unknown) =>
            b === "Current" || b === "1-30" ? "0-30" : String(b);
          const top = new Map<
            string,
            { customer: string; overdue: Prisma.Decimal; invoices: number }
          >();
          for (const r of rows)
            if (typeof r.daysOverdue === "number" && r.daysOverdue > 0) {
              const k = String(r.customer);
              const t = top.get(k) ?? {
                customer: k,
                overdue: D(0),
                invoices: 0,
              };
              t.overdue = t.overdue.plus(String(r.outstanding));
              t.invoices++;
              top.set(k, t);
            }
          out.topOverdue = [...top.values()]
            .sort((a, b) => b.overdue.comparedTo(a.overdue))
            .slice(0, 10)
            .map((t) => ({ ...t, overdue: money(t.overdue) }));
          rows = labels.map((bucket) => {
            const list = rows.filter((r) => bucketOf(r.bucket) === bucket);
            return {
              bucket,
              invoices: list.length,
              outstanding: money(
                sum(list.map((r) => D(String(r.outstanding)))),
              ),
            };
          });
          out.basis =
            "Customer receivables as of end date by days past due; not-yet-due invoices are in 0-30. Opening balances without due dates are shown unaged.";
        }
      } else if (name === "supplier-ageing") {
        for (const s of suppliers) {
          const js = d.entries
            .flatMap((j) =>
              j.lines
                .filter((l) => l.accountCode === "AP" && l.supplierId === s.id)
                .map((l) => ({
                  date: j.date,
                  id: j.id,
                  amount: l.credit.minus(l.debit),
                })),
            )
            .sort(
              (a, b) =>
                a.date.localeCompare(b.date) || a.id.localeCompare(b.id),
            );
          let credits = sum(
            js.filter((j) => j.amount.lt(0)).map((j) => j.amount.negated()),
          );
          for (const j of js.filter((j) => j.amount.gt(0))) {
            const used = Prisma.Decimal.min(j.amount, credits);
            credits = credits.minus(used);
            const remaining = j.amount.minus(used);
            if (remaining.isZero()) continue;
            const due = new Date(j.date + "T00:00:00Z");
            due.setUTCDate(due.getUTCDate() + s.paymentTermsDays);
            rows.push({
              supplier: s.name,
              source: j.id,
              date: j.date,
              estimatedDue: due.toISOString().slice(0, 10),
              daysOverdue: Math.max(
                0,
                Math.floor((Date.parse(range.to) - due.getTime()) / 86400000),
              ),
              outstanding: money(remaining),
            });
          }
        }
        out.basis =
          "Provisional oldest-debt-first allocation using current supplier payment terms; source purchases are recognised cost payables, not supplier tax bill acceptance.";
      } else if (
        [
          "customer-margin",
          "product-margin",
          "trip-contribution",
          "vehicle-contribution",
        ].includes(name)
      ) {
        const invoices = await tx.invoice.findMany({
            where: { status: "POSTED" },
            include: { items: true },
          }),
          invoiceMap = new Map(invoices.map((i) => [i.id, i])),
          credits = await tx.creditNote.findMany(),
          creditMap = new Map(credits.map((c) => [c.id, c]));
        const links = await tx.$queryRaw<
          { deliveryId: string; tripId: string; vehicle: string }[]
        >`SELECT d.id "deliveryId",t.id "tripId",t.vehicle FROM "DeliveryConfirmation" d JOIN "DispatchItem" x ON x.id=d."dispatchItemId" JOIN "Dispatch" z ON z.id=x."dispatchId" JOIN "Trip" t ON t.id=z."tripId"`;
        const linkMap = new Map(links.map((l) => [l.deliveryId, l]));
        const groups = new Map<
          string,
          {
            name: string;
            sales: Prisma.Decimal;
            cogs: Prisma.Decimal;
            expenses: Prisma.Decimal;
          }
        >();
        const get = (key: string, label: string) => {
          let g = groups.get(key);
          if (!g) {
            g = { name: label, sales: D(0), cogs: D(0), expenses: D(0) };
            groups.set(key, g);
          }
          return g;
        };
        for (const j of d.period) {
          const original = d.origin(j),
            credit = creditMap.get(original.sourceId),
            inv =
              invoiceMap.get(original.sourceId) ??
              (credit ? invoiceMap.get(credit.invoiceId) : undefined);
          if (!inv) continue;
          let cumulative = D(0),
            allocated = D(0);
          const total = sum(inv.items.map((i) => i.net));
          for (const item of [...inv.items].sort((a, b) =>
            a.id.localeCompare(b.id),
          )) {
            const link = linkMap.get(item.deliveryId),
              product = (
                item.snapshot as { product: { code: string; name: string } }
              ).product;
            const key =
              name === "customer-margin"
                ? inv.customerId
                : name === "product-margin"
                  ? product.code
                  : name === "trip-contribution"
                    ? (link?.tripId ?? "Unassigned")
                    : (link?.vehicle ?? "Unassigned");
            const label =
              name === "customer-margin"
                ? customerMap.get(key)!
                : name === "product-margin"
                  ? product.name
                  : key;
            const g = get(key, label),
              sign = j.reversalOf ? -1 : 1;
            if (original.kind === "INVOICE") {
              g.sales = g.sales.plus(item.net.times(sign));
              g.cogs = g.cogs.plus(item.cost.times(sign));
            } else if (original.kind === "CREDIT" && credit) {
              cumulative = cumulative.plus(item.net);
              const target = total.isZero()
                ? D(0)
                : credit.net.times(cumulative).div(total).toDecimalPlaces(2);
              g.sales = g.sales.minus(target.minus(allocated).times(sign));
              allocated = target;
            }
          }
        }
        if (name.includes("contribution"))
          for (const j of d.period) {
            const source = expenseMap.get(d.origin(j).sourceId);
            if (!source) continue;
            const key =
              name === "trip-contribution"
                ? (source.tripId ?? "Unassigned")
                : (source.vehicle ??
                  (source.tripId
                    ? links.find((l) => l.tripId === source.tripId)?.vehicle
                    : undefined) ??
                  "Unassigned");
            get(key, key).expenses = get(key, key).expenses.plus(
              d.amount("OPEX", [j]),
            );
          }
        rows = [...groups.values()].map((g) => ({
          name: g.name,
          sales: money(g.sales),
          cogs: money(g.cogs),
          grossProfit: money(g.sales.minus(g.cogs)),
          directExpenses: money(g.expenses),
          contribution: money(g.sales.minus(g.cogs).minus(g.expenses)),
        }));
        out.basis =
          "Invoice line FIFO cost; credit revenue allocated cumulatively to preserve paise. Only explicitly linked trip/vehicle expenses deducted; unassigned costs remain visible. Customer/product figures exclude operating expense allocation.";
      }
      out.rows = rows;
      out.columns = [...new Set(rows.flatMap((r) => Object.keys(r)))];
      return out;
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      timeout: 60000,
    },
  );
}
