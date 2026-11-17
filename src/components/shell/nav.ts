import type { Permission } from "@/lib/permissions";

// Navigation model shared by the server layout (permission filtering, badge
// counts) and the client shell. Icons are referenced by name because components
// cannot cross the server/client boundary.
export type BadgeKey = "payments" | "expenses" | "finance" | "integrations";
export type NavItem = {
  href: string;
  label: string;
  icon: IconName;
  permission: Permission;
  keywords?: string;
  badge?: BadgeKey;
  /** Other URL roots that belong to this item (for active state). */
  match?: string[];
};
export type NavGroup = { label: string; items: NavItem[] };
export type IconName =
  | "dashboard"
  | "chart"
  | "cart"
  | "users"
  | "tag"
  | "box"
  | "factory"
  | "warehouse"
  | "truck"
  | "history"
  | "receipt"
  | "wallet"
  | "expense"
  | "lock"
  | "book"
  | "plug"
  | "shield"
  | "audit"
  | "sparkles";

export const navGroups: NavGroup[] = [
  {
    label: "Overview",
    items: [
      {
        href: "/dashboard",
        label: "Overview",
        icon: "dashboard",
        permission: "dashboard",
        keywords: "home dashboard kpi",
      },
      {
        href: "/reports",
        label: "Reports",
        icon: "chart",
        permission: "dashboard",
        keywords: "financial profit sales export",
      },
      {
        href: "/ask",
        label: "Ask AI",
        icon: "sparkles",
        permission: "ai",
        keywords: "assistant question hindi hinglish",
      },
    ],
  },
  {
    label: "Sales",
    items: [
      {
        href: "/orders",
        label: "Orders",
        icon: "cart",
        permission: "trading",
        keywords: "sales booking",
      },
      {
        href: "/customers",
        label: "Customers",
        icon: "users",
        permission: "trading",
      },
      {
        href: "/rates",
        label: "Rates",
        icon: "tag",
        permission: "trading",
        keywords: "customer price",
      },
      {
        href: "/products",
        label: "Products",
        icon: "box",
        permission: "trading",
      },
    ],
  },
  {
    label: "Purchasing and stock",
    items: [
      {
        href: "/purchases",
        label: "Purchases",
        icon: "factory",
        permission: "purchaseRead",
        keywords: "supplier goods receipt",
      },
      {
        href: "/suppliers",
        label: "Suppliers",
        icon: "users",
        permission: "purchaseRead",
      },
      {
        href: "/stock",
        label: "Stock",
        icon: "warehouse",
        permission: "trading",
        keywords: "inventory lots movements reconciliation",
        match: ["/movements"],
      },
    ],
  },
  {
    label: "Delivery",
    items: [
      {
        href: "/deliveries",
        label: "Trips and dispatch",
        icon: "truck",
        permission: "tripRead",
        keywords: "deliveries driver loading",
      },
      {
        href: "/delivery-history",
        label: "Delivery history",
        icon: "history",
        permission: "tripRead",
        keywords: "discrepancies returns",
      },
    ],
  },
  {
    label: "Finance",
    items: [
      {
        href: "/finance/invoices",
        label: "Billing and ledgers",
        icon: "receipt",
        permission: "trading",
        keywords: "invoice credit note gst journals trial balance ageing",
        badge: "finance",
        match: ["/finance"],
      },
      {
        href: "/accounts",
        label: "Accounts",
        icon: "book",
        permission: "accounts",
      },
      {
        href: "/closing",
        label: "Daily closing",
        icon: "lock",
        permission: "accounts",
        keywords: "cash count close day",
      },
    ],
  },
  {
    label: "Payments",
    items: [
      {
        href: "/payments/collect",
        label: "Payments and cash",
        icon: "wallet",
        permission: "dashboard",
        keywords: "collection handover deposit custody verification",
        badge: "payments",
        match: ["/payments"],
      },
    ],
  },
  {
    label: "Expenses",
    items: [
      {
        href: "/expenses/create",
        label: "Expenses",
        icon: "expense",
        permission: "dashboard",
        keywords: "reimbursement fuel approvals",
        badge: "expenses",
        match: ["/expenses"],
      },
    ],
  },
  {
    label: "Integrations",
    items: [
      {
        href: "/integrations/overview",
        label: "Integrations",
        icon: "plug",
        permission: "accounts",
        keywords: "razorpay whatsapp payment link notification",
        badge: "integrations",
        match: ["/integrations"],
      },
    ],
  },
  {
    label: "Control",
    items: [
      {
        href: "/exceptions",
        label: "Exception review",
        icon: "shield",
        permission: "accounts",
        keywords: "historical holds",
      },
      {
        href: "/audit",
        label: "Audit trail",
        icon: "audit",
        permission: "audit",
        keywords: "log activity",
      },
    ],
  },
];

// "+ New" menu destinations; `?new=1` opens the create form where the page supports it.
export const createActions: {
  href: string;
  label: string;
  permission: Permission;
}[] = [
  { href: "/orders?new=1", label: "Order", permission: "trading" },
  { href: "/purchases?new=1", label: "Purchase", permission: "purchaseRead" },
  { href: "/finance/invoices", label: "Invoice", permission: "accounts" },
  { href: "/payments/collect", label: "Collection", permission: "dashboard" },
  {
    href: "/integrations/payment-links",
    label: "Payment link",
    permission: "accounts",
  },
  { href: "/expenses/create", label: "Expense", permission: "dashboard" },
  { href: "/closing", label: "Close the day", permission: "accounts" },
];
