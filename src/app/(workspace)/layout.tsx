import { requireUser } from "@/lib/session";
import { can } from "@/lib/permissions";
import { attentionCounts } from "@/lib/insights";
import { inr } from "@/lib/format";
import {
  AppShell,
  type Attention,
  type SearchScope,
} from "@/components/shell/app-shell";
import { createActions, navGroups, type NavItem } from "@/components/shell/nav";

// Phone bottom tabs: the four most-used destinations for each role.
const tabOrder: Record<string, string[]> = {
  DRIVER: [
    "/dashboard",
    "/deliveries",
    "/payments/collect",
    "/expenses/create",
  ],
  SALES: ["/dashboard", "/orders", "/customers", "/payments/collect"],
  ACCOUNTANT: ["/dashboard", "/payments/collect", "/closing", "/reports"],
  OWNER: ["/dashboard", "/orders", "/payments/collect", "/reports"],
};

export default async function Workspace({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireUser();
  // Server-side permission filtering; pages and APIs still enforce access independently.
  const groups = navGroups
    .map((g) => ({
      ...g,
      items: g.items.filter((i) => can(user.role, i.permission)),
    }))
    .filter((g) => g.items.length);
  const all = new Map<string, NavItem>(
    groups.flatMap((g) => g.items.map((i) => [i.href, i] as const)),
  );
  const tabs = (tabOrder[user.role] ?? [])
    .map((h) => all.get(h))
    .filter((i): i is NavItem => !!i);
  const counts = await attentionCounts(user.role).catch(() => null);
  const attention: Attention = counts
    ? [
        {
          label: "Digital payments to verify",
          hint: "UPI and bank receipts",
          count: counts.pendingVerification,
          href: "/payments/verification",
          tone: "warn",
        },
        {
          label: "Cash handovers to count",
          hint: "Submitted or in discrepancy",
          count: counts.handoversToCount,
          href: "/payments/verification",
          tone: "warn",
        },
        {
          label: "Expenses awaiting approval",
          hint: "Submitted by staff",
          count: counts.expenseApprovals,
          href: "/expenses/approvals",
          tone: "warn",
        },
        {
          label: "Overdue invoices",
          hint: inr(counts.overdueAmount) + " past due",
          count: counts.overdueInvoices,
          href: "/finance/ageing",
          tone: "danger",
        },
        {
          label: "WhatsApp messages to review",
          hint: "Failed, dead or unknown outcome",
          count: counts.failedNotifications,
          href: "/integrations/notifications",
          tone: "danger",
        },
        {
          label: "Payment events to retry",
          hint: "Failed or dead-lettered webhooks",
          count: counts.failedGatewayEvents,
          href: "/integrations/webhook-events",
          tone: "danger",
        },
      ]
    : [];
  const badges = counts
    ? {
        payments: counts.pendingVerification + counts.handoversToCount,
        expenses: counts.expenseApprovals,
        integrations: counts.failedNotifications + counts.failedGatewayEvents,
      }
    : {};
  const createLinks = createActions.filter((c) => can(user.role, c.permission));
  const searchScopes: SearchScope[] = can(user.role, "trading")
    ? [
        {
          label: "Customers",
          url: "/api/trading/customers?page=1&q=",
          href: "/customers?id=",
          fields: ["name", "code", "mobile"],
        },
        {
          label: "Products",
          url: "/api/trading/products?page=1&q=",
          href: "/products?id=",
          fields: ["name", "code", "unit"],
        },
        {
          label: "Orders",
          url: "/api/trading/orders?page=1&q=",
          href: "/orders?id=",
          fields: ["reference", "status", "deliveryDate"],
        },
      ]
    : [];
  return (
    <AppShell
      user={{ name: user.name, role: user.role }}
      groups={groups}
      tabs={tabs}
      badges={badges}
      attention={attention}
      createLinks={createLinks}
      searchScopes={searchScopes}
    >
      {children}
    </AppShell>
  );
}
