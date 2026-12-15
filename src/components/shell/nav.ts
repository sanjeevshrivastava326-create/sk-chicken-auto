import type { Permission } from "@/lib/permissions";

// Navigation model shared by the server layout (permission filtering, badge
// counts) and the client shell. Icons are referenced by name because components
// cannot cross the server/client boundary.
export type BadgeKey =
  "payments" | "expenses" | "finance" | "integrations" | "inbox";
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
  | "sparkles"
  | "store"
  | "plus"
  | "coins"
  | "settings"
  | "chat";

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

// Simple delivery-book mode (APP_MODE unset or "simple"): a short menu per role.
export function simpleNav(admin: boolean): {
  groups: NavGroup[];
  tabs: string[];
  create: { href: string; label: string; permission: Permission }[];
} {
  const item = (
    href: string,
    label: string,
    icon: IconName,
    keywords?: string,
    match?: string[],
  ): NavItem => ({ href, label, icon, permission: "book", keywords, match });
  if (admin)
    return {
      groups: [
        {
          label: "Daily",
          items: [
            item("/today", "Today", "dashboard", "home summary"),
            item("/receipts", "Receipts", "receipt", "delivery bill"),
            item("/shops", "Parties", "store", "shops traders customers parties rate dues", [
              "/collect",
            ]),
            {
              ...item("/traders", "Traders", "factory", "trader many shops one bill"),
              permission: "bookAdmin",
            },
            {
              ...item("/bills", "Weekly statements", "book", "week statement bill invoice weekend"),
              permission: "bookAdmin",
            },
            item("/drivers", "Drivers", "truck", "cash advance handover"),
            {
              ...item(
                "/costs",
                "Expenses",
                "expense",
                "rent electricity ice bags vehicle miscellaneous petrol food",
                ["/trip-expenses"],
              ),
              permission: "bookAdmin",
            },
            {
              ...item("/buy", "Purchases", "cart", "bought supplier farm kg"),
              permission: "bookAdmin",
            },
            {
              ...item(
                "/profit",
                "Profit & shrinkage",
                "chart",
                "p&l loss shrinkage report",
              ),
              permission: "bookAdmin",
            },
            {
              ...item(
                "/staff",
                "Staff & salary",
                "users",
                "payroll attendance absent salary advance",
              ),
              permission: "bookAdmin",
            },
            {
              ...item(
                "/inbox",
                "WhatsApp",
                "chat",
                "messages replies shops inbox",
              ),
              permission: "inbox",
              badge: "inbox",
            },
            {
              ...item("/ask", "Ask AI", "sparkles", "assistant hindi"),
              permission: "ai",
            },
            {
              ...item(
                "/export",
                "Download",
                "book",
                "pdf excel export report print ca",
              ),
              permission: "bookAdmin",
            },
            {
              ...item(
                "/settings",
                "Settings",
                "settings",
                "receipt upi bank qr theme vehicle",
              ),
              permission: "bookAdmin",
            },
          ],
        },
      ],
      tabs: ["/today", "/receipts", "/shops", "/drivers"],
      create: [
        { href: "/receipts/new", label: "Receipt", permission: "book" },
        { href: "/collect", label: "Due payment", permission: "book" },
        { href: "/shops?new=1", label: "Shop", permission: "book" },
        { href: "/costs", label: "Expense", permission: "bookAdmin" },
        { href: "/buy", label: "Purchase", permission: "bookAdmin" },
      ],
    };
  return {
    groups: [
      {
        label: "My work",
        items: [
          item("/today", "Today", "dashboard", "home"),
          item("/receipts/new", "New receipt", "plus", "delivery bill"),
          item("/collect", "Collect due", "coins", "payment"),
          item("/trip-expenses", "Expenses", "expense", "petrol food"),
          item("/cash", "My cash", "wallet", "handover advance"),
          item("/receipts", "My receipts", "receipt", "history"),
          item("/shops", "Shops", "store", "rate dues"),
        ],
      },
    ],
    tabs: ["/today", "/receipts/new", "/collect", "/trip-expenses"],
    create: [
      { href: "/receipts/new", label: "Receipt", permission: "book" },
      { href: "/collect", label: "Due payment", permission: "book" },
      { href: "/trip-expenses?new=1", label: "Expense", permission: "book" },
    ],
  };
}
