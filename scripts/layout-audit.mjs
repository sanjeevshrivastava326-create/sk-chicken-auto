// Responsive layout audit: opens every screen at phone, tablet and desktop
// widths and reports overlapping text, text cut off without an ellipsis, and
// sideways page scrolling.
// Usage: node scripts/layout-audit.mjs <base-url> [out.json] [--routes=/a,/b] [--widths=320,390] [--full]
// Needs a running app with seeded logins (SEED_PASSWORD in .env).
import { chromium } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";
import { parse } from "dotenv";

const args = process.argv.slice(2);
const base = (
  args.find((a) => /^https?:/.test(a)) ?? "http://127.0.0.1:3100"
).replace(/\/$/, "");
const out = args.find((a) => a.endsWith(".json")) ?? ".local/layout-audit.json";
const opt = (k) => args.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
const password = parse(readFileSync(".env")).SEED_PASSWORD;

const sections = {
  finance: [
    "invoices",
    "ageing",
    "customer-ledger",
    "supplier-ledger",
    "journals",
    "trial-balance",
    "inventory-recognition",
    "billing-settings",
  ],
  payments: [
    "collect",
    "verification",
    "handover",
    "custody",
    "cash-count",
    "history",
    "advances",
    "allocations",
    "deposits",
    "digital",
    "discrepancies",
    "driver",
    "reconciliation",
    "settings",
  ],
  integrations: [
    "overview",
    "payment-links",
    "transactions",
    "refunds",
    "reconciliation",
    "webhook-events",
    "notifications",
    "whatsapp-templates",
    "customer-consent",
    "message-history",
    "trading-workspace",
  ],
  expenses: [
    "create",
    "approvals",
    "history",
    "reimbursements",
    "categories",
    "driver",
    "supplier-payments",
  ],
};
const ownerRoutes = [
  "/dashboard",
  "/reports",
  "/ask",
  "/orders",
  "/orders?new=1",
  "/customers",
  "/rates",
  "/products",
  "/purchases",
  "/suppliers",
  "/stock",
  "/movements",
  "/deliveries",
  "/delivery-history",
  "/accounts",
  "/closing",
  "/exceptions",
  "/audit",
  ...Object.entries(sections).flatMap(([a, list]) =>
    list.map((s) => `/${a}/${s}`),
  ),
];
// --full audits the older modules (APP_MODE=full); default is the delivery book.
const full = args.includes("--full");
const bookOwner = [
  "/today",
  "/receipts",
  "/receipts?range=7d",
  "/receipts/new",
  "/shops",
  "/shops?new=1",
  "/collect",
  "/trip-expenses",
  "/drivers",
  "/staff",
  "/buy",
  "/profit",
  "/settings",
  "/ask",
];
const bookDriver = [
  "/today",
  "/receipts/new",
  "/collect",
  "/trip-expenses",
  "/cash",
  "/receipts",
  "/shops",
];
const plan = [
  {
    role: "owner",
    routes: opt("routes")?.split(",") ?? (full ? ownerRoutes : bookOwner),
  },
  {
    role: "driver",
    routes: opt("routes")
      ? []
      : full
        ? ["/dashboard", "/deliveries", "/payments/collect", "/expenses/create"]
        : bookDriver,
  },
  { role: "anon", routes: opt("routes") ? [] : ["/login"] },
];
const widths = (opt("widths") ?? "320,375,414,768,1024,1440")
  .split(",")
  .map(Number);

// Runs inside the page.
function inspect() {
  const issues = [];
  const vw = innerWidth;
  const label = (el) => {
    const t = (el.innerText || el.textContent || "")
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 40);
    const cls =
      typeof el.className === "string"
        ? el.className.split(" ").filter(Boolean).slice(0, 2).join(".")
        : "";
    return `${el.tagName.toLowerCase()}${cls ? "." + cls : ""} "${t}"`;
  };
  if (document.documentElement.scrollWidth > vw + 1)
    issues.push({
      kind: "page-scrolls-sideways",
      detail: `${document.documentElement.scrollWidth}px wide in ${vw}px`,
    });

  // Text boxes of every element that directly holds visible text.
  const boxes = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const seen = new Set();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.textContent.trim()) continue;
    const el = n.parentElement;
    if (!el || seen.has(el)) continue;
    if (
      el.closest(
        "[aria-hidden='true'], script, style, noscript, svg, [hidden], option, .sr-only, .skip, #demo-caption",
      )
    )
      continue;
    if (
      !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      continue;
    // Text inside a fixed or sticky bar (top bar, bottom tabs) floats over
    // scrolling content by design.
    let pos = "static";
    for (let a = el; a && a !== document.body; a = a.parentElement) {
      const p = getComputedStyle(a).position;
      if (p === "fixed" || p === "sticky") {
        pos = p;
        break;
      }
    }
    if (el.closest("[role='dialog'], .toasts")) continue;
    seen.add(el);
    const r = document.createRange();
    r.selectNodeContents(el);
    for (const rect of r.getClientRects())
      if (rect.width > 2 && rect.height > 2)
        boxes.push({ el, rect, fixed: pos === "fixed" || pos === "sticky" });
  }
  // Overlap between text of different, unrelated elements.
  const reported = new Set();
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i],
        b = boxes[j];
      if (
        a.el === b.el ||
        a.el.contains(b.el) ||
        b.el.contains(a.el) ||
        a.fixed ||
        b.fixed
      )
        continue;
      const w =
        Math.min(a.rect.right, b.rect.right) -
        Math.max(a.rect.left, b.rect.left);
      const h =
        Math.min(a.rect.bottom, b.rect.bottom) -
        Math.max(a.rect.top, b.rect.top);
      if (w > 3 && h > 3) {
        const key = label(a.el) + "|" + label(b.el);
        if (reported.has(key)) continue;
        reported.add(key);
        issues.push({
          kind: "text-overlap",
          detail: `${label(a.el)} ↔ ${label(b.el)}`,
        });
      }
    }
  // Text cut off: content wider than its box with clipping and no ellipsis.
  for (const { el } of boxes) {
    const cs = getComputedStyle(el);
    if (
      el.scrollWidth > el.clientWidth + 2 &&
      ["hidden", "clip"].includes(cs.overflowX) &&
      cs.textOverflow !== "ellipsis"
    )
      issues.push({ kind: "text-clipped", detail: label(el) });
  }
  // Text running outside the screen edge (not inside a scroll container).
  for (const { el, rect } of boxes) {
    if (rect.right <= vw + 1 && rect.left >= -1) continue;
    let p = el.parentElement,
      scrolls = false;
    for (; p && p !== document.body; p = p.parentElement) {
      const o = getComputedStyle(p).overflowX;
      if (o === "auto" || o === "scroll" || o === "hidden" || o === "clip") {
        scrolls = true;
        break;
      }
    }
    if (!scrolls) issues.push({ kind: "text-off-screen", detail: label(el) });
  }
  // Tap targets that are too small on touch screens.
  if (vw < 768)
    for (const el of document.querySelectorAll(
      "a[href], button, input, select, textarea, [role='tab']",
    )) {
      if (!el.checkVisibility() || el.closest(".sr-only, [aria-hidden='true']"))
        continue;
      const r = el.getBoundingClientRect();
      if (
        r.width > 0 &&
        (r.height < 28 || r.width < 28) &&
        !["checkbox", "radio", "hidden"].includes(el.type)
      )
        issues.push({
          kind: "small-tap-target",
          detail: `${label(el)} ${Math.round(r.width)}×${Math.round(r.height)}`,
        });
    }
  return issues;
}

const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
});
const results = [];
for (const { role, routes } of plan) {
  if (!routes.length) continue;
  const ctx = await browser.newContext();
  if (role !== "anon") {
    const p = await ctx.newPage();
    await p.goto(base + "/login");
    await p.getByLabel("Email").fill(`${role}@skchicken.local`);
    await p.getByLabel("Password", { exact: true }).fill(password);
    await p.getByRole("button", { name: /sign in/i }).click();
    await p.waitForURL(/dashboard|today/, { timeout: 120000 });
    await p.close();
  }
  for (const width of widths) {
    const page = await ctx.newPage({});
    await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
    for (const route of routes) {
      try {
        await page.goto(base + route, {
          waitUntil: "networkidle",
          timeout: 60000,
        });
        await page.waitForTimeout(400);
        const issues = await page.evaluate(inspect);
        for (const i of issues) results.push({ role, width, route, ...i });
      } catch (e) {
        results.push({
          role,
          width,
          route,
          kind: "load-error",
          detail: String(e.message).slice(0, 120),
        });
      }
    }
    await page.close();
    console.log(`${role} @${width}px done`);
  }
  await ctx.close();
}
await browser.close();
writeFileSync(out, JSON.stringify(results, null, 1));

// Summary: each distinct problem once, with where it shows.
const groups = new Map();
for (const r of results) {
  const k = `${r.kind}: ${r.detail.replace(/\d+px wide in \d+px|\d+×\d+/g, "#")}`;
  const g = groups.get(k) ?? { n: 0, where: new Set() };
  g.n++;
  g.where.add(`${r.route}@${r.width}`);
  groups.set(k, g);
}
const kinds = {};
for (const r of results) kinds[r.kind] = (kinds[r.kind] ?? 0) + 1;
console.log("\nIssues by kind:", kinds);
for (const [k, g] of [...groups].sort((a, b) => b[1].n - a[1].n).slice(0, 80))
  console.log(`${g.n}× ${k}\n    ${[...g.where].slice(0, 6).join("  ")}`);
console.log(`\nFull list: ${out}`);
