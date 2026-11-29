import Link from "next/link";
import { PullRefresh } from "@/ui/pull-refresh";
import { CirclePlus } from "lucide-react";
import { requireUser } from "@/lib/session";
import { businessDate } from "@/lib/trading/math";
import { shift } from "@/lib/reporting/periods";
import { driverSummaries, isAdmin, listReceipts } from "@/lib/book/queries";
import { ReceiptList } from "@/components/book/lists";
import { count, inr, quantity } from "@/lib/format";
export const metadata = { title: "Receipts" };
export const dynamic = "force-dynamic";

const RANGES = { today: 0, "7d": 6, "30d": 29 } as const;

export default async function Receipts({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; driver?: string; status?: string }>;
}) {
  const user = await requireUser("book");
  const admin = isAdmin(user.role);
  const sp = await searchParams;
  const range = (
    sp.range && sp.range in RANGES ? sp.range : "today"
  ) as keyof typeof RANGES;
  const today = businessDate();
  const from = shift(today, -RANGES[range]);
  const [all, drivers] = await Promise.all([
    listReceipts(user, {
      from,
      to: today,
      driverId: sp.driver || undefined,
      limit: 500,
    }),
    admin ? driverSummaries() : Promise.resolve([]),
  ]);
  const receipts =
    sp.status === "unconfirmed"
      ? all.filter((r) => !r.confirmedAt && !r.cancelledAt)
      : sp.status === "due"
        ? all.filter((r) => Number(r.due) > 0 && !r.cancelledAt)
        : all;
  const live = receipts.filter((r) => !r.cancelledAt);
  const sum = (k: "kg" | "amount" | "due") =>
    live.reduce((s, r) => s + Number(r[k]), 0);
  const href = (p: Record<string, string | undefined>) => {
    const q = new URLSearchParams(
      Object.entries({
        range,
        driver: sp.driver,
        status: sp.status,
        ...p,
      }).filter((e): e is [string, string] => !!e[1]),
    );
    return "/receipts?" + q.toString();
  };
  return (
    <div className="bk-page">
      <PullRefresh />
      <header className="bk-title-row">
        <h1>{admin ? "Receipts" : "My receipts"}</h1>
        <Link href="/receipts/new" className="button primary">
          <CirclePlus size={17} aria-hidden="true" /> New receipt
        </Link>
      </header>
      <div className="bk-filters">
        <nav className="segmented" aria-label="Period">
          {(Object.keys(RANGES) as (keyof typeof RANGES)[]).map((k) => (
            <Link
              key={k}
              href={href({ range: k })}
              aria-current={k === range ? "true" : undefined}
            >
              {k === "today" ? "Today" : k === "7d" ? "7 days" : "30 days"}
            </Link>
          ))}
        </nav>
        <nav className="segmented" aria-label="Show">
          {[
            ["", "All"],
            ["due", "With due"],
          ].map(([k, label]) => (
            <Link
              key={k}
              href={href({ status: k || undefined })}
              aria-current={(sp.status ?? "") === k ? "true" : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
        {admin && drivers.length > 0 && (
          <nav className="bk-chips" aria-label="Driver">
            <Link
              href={href({ driver: undefined })}
              aria-current={!sp.driver ? "true" : undefined}
            >
              All drivers
            </Link>
            {drivers.map((d) => (
              <Link
                key={d.id}
                href={href({ driver: d.id })}
                aria-current={sp.driver === d.id ? "true" : undefined}
              >
                {d.name}
              </Link>
            ))}
          </nav>
        )}
      </div>
      <p className="bk-totals-line">
        <span>{count(live.length, "receipt")}</span>
        <span>{quantity(sum("kg"))} kg</span>
        <span>{inr(sum("amount"))}</span>
        {sum("due") > 0 && (
          <span className="warn">Credit {inr(sum("due"))}</span>
        )}
      </p>
      <ReceiptList
        receipts={receipts}
        showDriver={admin}
        showDate={range !== "today"}
        empty="No receipts for this period."
      />
    </div>
  );
}
