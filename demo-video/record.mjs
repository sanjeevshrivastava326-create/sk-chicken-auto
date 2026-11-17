// Records the client walkthrough against the DEMO app (port 3100) through the real UI.
// Captures frames with the Chrome DevTools screencast (sharper than built-in video),
// and logs when each narration beat starts so audio can be placed exactly.
// Usage: node demo-video/record.mjs [sceneId ...]   (env: demo env file loaded)
import { chromium } from "playwright";
import pg from "pg";
import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { createHmac, randomUUID } from "node:crypto";
import { join } from "node:path";

const BASE = process.env.BETTER_AUTH_URL; // http://127.0.0.1:3100
if (!new URL(process.env.DATABASE_URL).pathname.endsWith("_demo"))
  throw Error("Record only against the demo database");
const OUT = "demo-video/out/frames";
const overlay = readFileSync("demo-video/overlay.js", "utf8");
const durations = JSON.parse(readFileSync("demo-video/out/audio/durations.json", "utf8"));
const logo = "data:image/jpeg;base64," + readFileSync("public/brand/sk-chicken-logo.jpg").toString("base64");
const PASS = process.env.SEED_PASSWORD;
const sql = new pg.Client({ connectionString: process.env.DATABASE_URL });
await sql.connect();
const q = async (text, params = []) => (await sql.query(text, params)).rows;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wanted = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome", headless: true });
const state = JSON.parse(
  (() => {
    try {
      return readFileSync("demo-video/out/state.json", "utf8");
    } catch {
      return "{}";
    }
  })(),
);
const saveState = () => writeFileSync("demo-video/out/state.json", JSON.stringify(state, null, 1));

// ---------- scene recorder ----------
async function scene(id, { mobile = false } = {}, body) {
  if (wanted.length && !wanted.includes(id)) return;
  console.log("▶", id);
  const ctx = await browser.newContext(
    mobile
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
      : { viewport: { width: 1440, height: 810 }, deviceScaleFactor: 4 / 3 },
  );
  await ctx.addInitScript(overlay);
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const dir = join(OUT, id);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const frames = [];
  let cdp, t0, nextAt = 0;
  const beats = [];
  const s = {
    page,
    mobile,
    async start() {
      cdp = await ctx.newCDPSession(page);
      cdp.on("Page.screencastFrame", async (f) => {
        const n = frames.length;
        writeFileSync(join(dir, String(n).padStart(6, "0") + ".jpg"), Buffer.from(f.data, "base64"));
        frames.push(f.metadata.timestamp);
        cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
      });
      await cdp.send("Page.startScreencast", {
        format: "jpeg",
        quality: 92,
        maxWidth: mobile ? 780 : 1920,
        maxHeight: mobile ? 1688 : 1080,
        everyNthFrame: 1,
      });
      t0 = Date.now() / 1000;
      // keep frames flowing even on static screens
      s.ticker = setInterval(() => page.evaluate(() => {
        let d = document.getElementById("demo-tick");
        if (!d) { d = document.createElement("div"); d.id = "demo-tick";
          d.style.cssText = "position:fixed;left:0;bottom:0;width:1px;height:1px;z-index:2147483647;pointer-events:none";
          document.body?.appendChild(d); }
        d.style.opacity = d.style.opacity === "0.02" ? "0.01" : "0.02";
      }).catch(() => {}), 100);
      if (mobile) await page.evaluate(() => window.__demo?.mobile(true)).catch(() => {});
    },
    // Show beat i's caption and record its start; waits for the previous beat to finish.
    async beat(i, step) {
      const wait = nextAt - Date.now() / 1000;
      if (wait > 0) await sleep(wait * 1000);
      const at = Date.now() / 1000 - t0;
      beats.push({ i, at });
      const text = JSON.parse(readFileSync("demo-video/script.json", "utf8")).scenes.find((x) => x.id === id).beats[i];
      await page.evaluate(([st, tx]) => window.__demo?.caption(st, tx), [step ?? "", text]).catch(() => {});
      nextAt = Date.now() / 1000 + durations[id][i] + 0.35;
    },
    async end(extra = 900) {
      const wait = nextAt - Date.now() / 1000;
      if (wait > 0) await sleep(wait * 1000);
      await sleep(extra);
    },
  };
  try {
    await body(s);
  } catch (e) {
    await page.screenshot({ path: join("demo-video/out", id + "-error.png") }).catch(() => {});
    throw e;
  } finally {
    clearInterval(s.ticker);
    if (cdp) await cdp.send("Page.stopScreencast").catch(() => {});
    await sleep(300);
    writeFileSync(join(dir, "meta.json"), JSON.stringify({ t0, frames, beats, mobile }));
    await ctx.close();
  }
}

// ---------- UI helpers (visible cursor) ----------
async function point(s, loc, ms = 650) {
  await loc.waitFor({ state: "visible" });
  let b = await loc.boundingBox();
  if (!b) return;
  // Keep the target in a safe band: below the sticky header, above the caption bar.
  const vh = s.page.viewportSize().height;
  const top = s.mobile ? 90 : 110, limit = vh - (s.mobile ? 150 : 190);
  if (b.y < top || b.y + b.height > limit) {
    await loc.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "smooth" }));
    await sleep(700);
    b = (await loc.boundingBox()) ?? b;
  }
  const x = b.x + Math.min(b.width / 2, 120), y = b.y + b.height / 2;
  await s.page.evaluate(([x, y, ms]) => window.__demo?.move(x, y, ms), [x, y, ms]);
  await sleep(ms + 80);
  return { x, y };
}
async function click(s, loc) {
  const p = await point(s, loc);
  if (p) await s.page.evaluate(([x, y]) => window.__demo?.ripple(x, y), [p.x, p.y]);
  await sleep(120);
  await loc.click();
  await sleep(500);
  // In-app "are you sure?" dialogs: show them, then press confirm with the cursor.
  const ok = s.page.locator("[data-confirm-dialog] [data-confirm]");
  if (await ok.isVisible().catch(() => false)) {
    await sleep(900);
    const p2 = await point(s, ok);
    if (p2) await s.page.evaluate(([x, y]) => window.__demo?.ripple(x, y), [p2.x, p2.y]);
    await ok.click();
    await sleep(600);
  }
}
async function type(s, loc, text, delay = 45) {
  await point(s, loc);
  await loc.click();
  await loc.fill("");
  await loc.pressSequentially(text, { delay });
  await sleep(250);
}
async function choose(s, loc, option) {
  const p = await point(s, loc);
  if (p) await s.page.evaluate(([x, y]) => window.__demo?.ripple(x, y), [p.x, p.y]);
  await loc.selectOption(option);
  await sleep(450);
}
async function confirmDialog(s) {
  const btn = s.page.locator("[data-confirm-dialog] [data-confirm]");
  if (!(await btn.waitFor({ timeout: 2500 }).then(() => true).catch(() => false))) return;
  await sleep(700);
  await click(s, btn);
}
async function highlight(s, loc, ms = 1800) {
  await loc.scrollIntoViewIfNeeded();
  const b = await loc.boundingBox();
  await s.page.evaluate((r) => window.__demo?.highlight(r), b);
  await sleep(ms);
  await s.page.evaluate(() => window.__demo?.highlight(null));
}
async function login(s, who) {
  await q('DELETE FROM "RateLimit"');
  await s.page.goto(BASE + "/login");
  await s.page.getByLabel("Email address").fill(who + "@skchicken.local");
  await s.page.getByLabel("Password", { exact: true }).fill(PASS);
  await s.page.getByRole("button", { name: /Sign in/ }).click();
  await s.page.waitForURL(/\/dashboard$/);
}
async function visibleLogin(s, who) {
  await q('DELETE FROM "RateLimit"');
  await s.page.goto(BASE + "/login");
  await sleep(600);
  await type(s, s.page.getByLabel("Email address"), who + "@skchicken.local", 35);
  await type(s, s.page.getByLabel("Password", { exact: true }), PASS, 20);
  await click(s, s.page.getByRole("button", { name: /Sign in/ }));
  await s.page.waitForURL(/\/dashboard$/);
  await sleep(800);
}
async function nav(s, label) {
  await click(s, s.page.getByRole("navigation").getByRole("link", { name: label, exact: true }).first());
  await s.page.waitForLoadState("networkidle").catch(() => {});
  await sleep(500);
}

async function openTrip(s, ref) {
  await type(s, s.page.getByLabel("Search", { exact: true }), ref, 25);
  await click(s, s.page.getByRole("button", { name: "Search", exact: true }));
  await sleep(1000);
  await click(s, s.page.getByRole("row").filter({ hasText: ref }).getByRole("button", { name: "Open", exact: true }));
  await s.page.getByRole("heading", { name: ref }).waitFor();
  await sleep(1000);
}

// ---------- integrations (behind the scenes) ----------
async function worker() {
  for (let i = 0; i < 3; i++) {
    const r = await fetch(BASE + "/api/integrations/worker", {
      method: "POST",
      headers: { Authorization: "Bearer " + process.env.INTEGRATION_WORKER_TOKEN },
    });
    const j = await r.json();
    if (!j.whatsapp?.length && !j.gateway?.length) break;
  }
}
const inr = (v) => "₹" + Number(String(v).replace(/[^0-9.]/g, "")).toLocaleString("en-IN", { minimumFractionDigits: 2 });
function render(kind, v) {
  const t = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
  switch (kind) {
    case "ORDER_CONFIRMATION":
      return `Hello <b>${t(v.customer_name)}</b>,<br>Your order <b>${t(v.order_reference)}</b> is confirmed ✅<br>${t(v.items).replace(/INR ([\d.]+)/g, (_, a) => inr(a) + "/kg")}<br>Delivery date: <b>${t(v.delivery_date)}</b><br>Thank you – SK Chicken`;
    case "DELIVERY_NOTIFICATION":
      return `Hello <b>${t(v.customer_name)}</b>,<br>Order <b>${t(v.order_reference)}</b> has been <b>${t(v.delivery_status).toLowerCase()}</b> 🚚<br>Quantity: ${t(v.quantity)}<br>– SK Chicken`;
    case "INVOICE_NOTIFICATION":
      return `<div class="doc"><div class="pdf">PDF</div><div><b>${t(v.invoice_number).replace(/\//g, "-")}.pdf</b><small>1 page · PDF</small></div></div>Hello <b>${t(v.customer_name)}</b>,<br>Your bill <b>${t(v.invoice_number)}</b> for <b>${inr(v.invoice_amount)}</b> is ready.<br>Due date: ${t(v.due_date)}`;
    case "PAYMENT_LINK":
      return `Hello <b>${t(v.customer_name)}</b>,<br>Please pay <b>${inr(v.amount)}</b> for bill <b>${t(v.invoice_reference)}</b> using this secure link.<span class="btn">💳 Pay ${inr(v.amount)}</span>`;
    case "PAYMENT_CONFIRMATION":
      return `Thank you <b>${t(v.customer_name)}</b>! 🙏<br>We received <b>${inr(v.amount)}</b> for bill <b>${t(v.invoice_reference)}</b>.<br>Balance due: <b>${inr(v.outstanding)}</b><br>– SK Chicken`;
    default:
      return t(JSON.stringify(v));
  }
}
const shown = new Set();
async function whatsapp(s, customerId, kinds) {
  await worker();
  const rows = await q(
    `SELECT a.id,o.kind,a.variables,a."createdAt" FROM "NotificationAttempt" a JOIN "NotificationOutbox" o ON o.id=a."outboxId"
     WHERE o."customerId"=$1 AND a.outcome='SENT' AND o.kind = ANY($2) ORDER BY a."createdAt"`,
    [customerId, kinds],
  );
  await s.page.evaluate(([c, l]) => window.__demo?.phone(c, l), ["", logo]);
  await sleep(900);
  for (const r of rows) {
    if (shown.has(r.id)) continue;
    shown.add(r.id);
    const time = new Date(r.createdAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
    await s.page.evaluate(([h, tm]) => window.__demo?.message(h, tm), [render(r.kind, r.variables), time]);
    await sleep(1600);
  }
  if (!rows.length) console.warn("  (no WhatsApp messages found for", kinds.join(","), ")");
}

// ---------- cards ----------
function card(kind) {
  const items = ["Orders", "Stock", "Delivery", "Bills", "WhatsApp", "Payments", "Reports"];
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  body{margin:0;height:100vh;display:grid;place-items:center;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;
  background:radial-gradient(1200px 700px at 30% 20%,#fff7ed,#f5efe6 55%,#efe4d3);color:#1c1917;overflow:hidden}
  .wrap{text-align:center}
  img{width:150px;height:150px;border-radius:32px;box-shadow:0 20px 50px rgba(124,45,18,.25);animation:in 1s cubic-bezier(.2,1.3,.4,1) both}
  h1{font-size:64px;margin:28px 0 6px;letter-spacing:-1px;animation:up .9s .3s both}
  h1 span{color:#c2410c}
  p{font-size:26px;color:#57534e;margin:0;animation:up .9s .6s both}
  .row{display:flex;gap:14px;justify-content:center;margin-top:40px;flex-wrap:wrap;max-width:1100px}
  .chip{background:#fff;border:1px solid #e7d8c6;border-radius:999px;padding:12px 22px;font-size:22px;font-weight:600;
  box-shadow:0 6px 18px rgba(0,0,0,.06);animation:up .6s both}
  .chip b{color:#16a34a;margin-right:8px}
  @keyframes in{from{transform:scale(.5);opacity:0}to{transform:none;opacity:1}}
  @keyframes up{from{transform:translateY(24px);opacity:0}to{transform:none;opacity:1}}
  </style></head><body><div class="wrap"><img src="${logo}">
  <h1>SK Chicken <span>Business Desk</span></h1>
  <p>${kind === "intro" ? "From the customer's call to money in the bank" : "Less paperwork · Fewer mistakes · Faster payments"}</p>
  <div class="row">${items.map((x, i) => `<div class="chip" style="animation-delay:${(kind === "intro" ? 1.4 : 0.9) + i * 0.25}s"><b>✓</b>${x}</div>`).join("")}</div>
  </div></body></html>`;
}
function payPage(amount, invoice, step) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>
  body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:#f4f6fb;color:#111}
  header{background:#1e293b;color:#fff;padding:22px 18px 70px;text-align:center}
  header img{width:56px;height:56px;border-radius:14px}
  header h2{margin:8px 0 2px;font-size:20px} header p{margin:0;opacity:.8;font-size:13px}
  .card{background:#fff;margin:-50px 14px 0;border-radius:16px;padding:18px;box-shadow:0 10px 30px rgba(0,0,0,.08)}
  .amt{font-size:34px;font-weight:800;text-align:center;margin:4px 0} .sub{text-align:center;color:#666;font-size:13px}
  .opt{display:flex;align-items:center;gap:12px;border:1.5px solid #e5e7eb;border-radius:12px;padding:14px;margin-top:12px;font-weight:600}
  .opt.sel{border-color:#2563eb;background:#eff6ff} .ic{width:34px;height:34px;border-radius:8px;background:#e0e7ff;display:grid;place-items:center}
  button{width:100%;margin-top:18px;border:0;border-radius:12px;background:#2563eb;color:#fff;font-size:17px;font-weight:700;padding:15px}
  .ok{text-align:center;padding:40px 10px}.tick{width:86px;height:86px;border-radius:50%;background:#16a34a;color:#fff;font-size:50px;
  display:grid;place-items:center;margin:0 auto 16px;animation:pop .6s cubic-bezier(.2,1.5,.4,1) both}
  @keyframes pop{from{transform:scale(.3)}to{transform:none}} .note{text-align:center;font-size:11px;color:#888;margin-top:16px}
  </style></head><body><header><img src="${logo}"><h2>SK Chicken</h2><p>Secure payment</p></header><div class="card">
  ${step === "done"
    ? `<div class="ok"><div class="tick">✓</div><div class="amt">${inr(amount)}</div><p><b>Payment successful</b></p><p class="sub">Bill ${invoice} · UPI</p></div>`
    : `<div class="sub">Bill ${invoice}</div><div class="amt">${inr(amount)}</div>
       <div class="opt sel" id="upi"><div class="ic">📱</div>UPI (any UPI app)</div>
       <div class="opt"><div class="ic">💳</div>Debit / Credit card</div>
       <div class="opt"><div class="ic">🏦</div>Net banking</div>
       <button id="pay">Pay ${inr(amount)}</button>`}
  <div class="note">Demo payment page (test mode)</div></div></body></html>`;
}

// ---------- the story ----------
const annapurna = (await q(`SELECT id FROM "Customer" WHERE code='HA01'`))[0].id;

await scene("s0-intro", {}, async (s) => {
  await s.page.setContent(card("intro"));
  await s.start();
  await sleep(600);
  await s.beat(0);
  await s.beat(1);
  await s.beat(2);
  await s.page.evaluate(() => window.__demo.caption("", ""));
  await s.end(600);
});

await scene("s1-dashboard", {}, async (s) => {
  await s.page.goto(BASE + "/login");
  await s.start();
  await s.beat(0, "Secure login");
  await visibleLogin(s, "owner");
  await s.beat(1, "Owner's dashboard");
  await click(s, s.page.getByRole("link", { name: "Today", exact: true }));
  await sleep(800);
  for (const name of ["Sales", "Verified collections", "Cash and bank"])
    await highlight(s, s.page.locator("article, section, div").filter({ has: s.page.getByText(name, { exact: true }) }).filter({ hasText: "₹" }).last(), 1100);
  await s.beat(2, "Live numbers");
  await s.page.mouse.wheel(0, 420);
  await sleep(2500);
  await s.page.mouse.wheel(0, -420);
  await s.beat(3);
  await s.end();
});

await scene("s2-order", {}, async (s) => {
  await login(s, "sales");
  await s.start();
  await s.beat(0, "Step 1 · New order");
  await sleep(1200);
  await s.beat(1, "Step 1 · New order");
  await nav(s, "Orders");
  await click(s, s.page.getByRole("button", { name: "+ New order" }));
  await s.beat(2, "Step 1 · New order");
  await choose(s, s.page.getByLabel("Customer", { exact: true }), { label: "Hotel Annapurna" });
  await choose(s, s.page.getByLabel("Delivery address", { exact: true }), { index: 1 });
  await point(s, s.page.getByLabel("Expected delivery date", { exact: true }));
  await s.page.getByLabel("Expected delivery date", { exact: true }).fill(new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }));
  await choose(s, s.page.getByLabel("Product", { exact: true }), { label: "Chicken Curry Cut [KG]" });
  await type(s, s.page.getByLabel("Quantity / weight", { exact: true }), "25", 120);
  await click(s, s.page.getByRole("button", { name: "Save draft", exact: true }));
  await sleep(1200);
  await s.beat(3, "Step 1 · Confirm order");
  await type(s, s.page.getByLabel("Search", { exact: true }), "Annapurna", 60);
  await click(s, s.page.getByRole("button", { name: "Search", exact: true }));
  await sleep(900);
  await click(s, s.page.getByRole("row").filter({ hasText: "DRAFT" }).getByRole("button", { name: "Open", exact: true }).first());
  await sleep(900);
  await click(s, s.page.getByRole("button", { name: "Confirm and reserve", exact: true }));
  await sleep(1500);
  const [o] = await q(`SELECT id,reference FROM "SalesOrder" WHERE "customerId"=$1 ORDER BY "createdAt" DESC LIMIT 1`, [annapurna]);
  state.order = o;
  saveState();
  await s.beat(4, "WhatsApp · sent automatically");
  await whatsapp(s, annapurna, ["ORDER_CONFIRMATION"]);
  await s.end(1500);
});

await scene("s3-dispatch", {}, async (s) => {
  await login(s, "owner");
  await s.page.goto(BASE + "/deliveries");
  await s.start();
  await s.beat(0, "Step 2 · Load the van");
  await sleep(800);
  await s.beat(1, "Step 2 · Delivery trip");
  await type(s, s.page.getByLabel("Vehicle registration / identification", { exact: true }), "KA-01-AB-4521", 70);
  await choose(s, s.page.getByLabel("Driver", { exact: true }), { label: "Ramesh (Driver)" });
  await s.page.getByLabel("Trip date", { exact: true }).fill(new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }));
  await click(s, s.page.getByRole("button", { name: "Save", exact: true }));
  await sleep(1200);
  const [trip] = await q(`SELECT id,reference FROM "Trip" ORDER BY "createdAt" DESC LIMIT 1`);
  state.trip = trip.id;
  state.tripRef = trip.reference;
  await openTrip(s, trip.reference);
  await s.beat(2, "Step 2 · Add the order");
  await click(s, s.page.getByText("Add a dispatch plan", { exact: true }));
  await type(s, s.page.getByLabel("Find order by reference or customer"), "Annapurna", 60);
  await click(s, s.page.getByRole("button", { name: "Find order", exact: true }));
  await sleep(900);
  const [item] = await q(`SELECT id FROM "SalesOrderItem" WHERE "orderId"=$1`, [state.order.id]);
  await choose(s, s.page.getByLabel("Order line", { exact: true }), item.id);
  await type(s, s.page.getByLabel("Quantity / weight", { exact: true }), "25", 120);
  await click(s, s.page.getByRole("button", { name: "Save dispatch plan", exact: true }));
  await sleep(1200);
  await s.beat(3, "Step 2 · Stock out");
  await click(s, s.page.getByRole("button", { name: "Confirm dispatch and load stock", exact: true }));
  await sleep(1500);
  await highlight(s, s.page.getByText("Loaded: 25", { exact: false }).first(), 2000);
  saveState();
  await s.end();
});

await scene("s4-driver", { mobile: true }, async (s) => {
  await s.page.goto(BASE + "/login");
  await s.start();
  await s.beat(0, "Step 3 · Driver's phone");
  await visibleLogin(s, "driver");
  await s.beat(1, "Step 3 · Today's trip");
  await s.page.goto(BASE + "/deliveries");
  await sleep(1200);
  await openTrip(s, state.tripRef);
  await s.page.mouse.wheel(0, 300);
  await sleep(1200);
  await s.beat(2, "Step 3 · Delivered");
  await type(s, s.page.getByLabel("Actual delivered quantity", { exact: true }), "25", 120);
  await type(s, s.page.getByLabel("Actual delivered kg (optional)", { exact: true }), "25", 120);
  await type(s, s.page.getByLabel("Customer acknowledgement", { exact: false }), "Mr. Shetty", 70);
  await s.beat(3, "Step 3 · Delivered");
  await click(s, s.page.getByRole("button", { name: "Confirm delivery outcome", exact: true }));
  await sleep(1500);
  await highlight(s, s.page.getByText("Delivered: 25", { exact: false }).first(), 2200);
  await s.end();
});

await scene("s5-invoice", {}, async (s) => {
  await login(s, "accountant");
  await s.page.goto(BASE + "/finance/invoices");
  await s.start();
  await s.beat(0, "Step 4 · Bill");
  await sleep(600);
  await click(s, s.page.getByText("Create invoice draft", { exact: true }));
  await s.beat(1, "Step 4 · Bill from actual delivery");
  await choose(s, s.page.getByLabel("Customer", { exact: true }), annapurna);
  await choose(s, s.page.getByLabel("Approved seller profile"), { index: 1 });
  await type(s, s.page.getByLabel("Place of supply state code"), "29", 100);
  await type(s, s.page.getByLabel("Billing reference / reason"), "Today's delivery – 25 kg curry cut", 30);
  await sleep(600);
  await click(s, s.page.locator("input[type=checkbox]").first());
  await s.page.locator("input[type=checkbox]").first().check();
  await type(s, s.page.getByLabel("Invoice quantity"), "25", 120);
  await choose(s, s.page.getByLabel("Approved tax rule"), { index: 1 });
  const saved = s.page.waitForResponse((r) => r.url().endsWith("/api/finance/commands") && r.request().method() === "POST");
  await click(s, s.page.getByRole("button", { name: "Save draft for preview" }));
  const draft = await (await saved).json();
  state.invoice = draft.id;
  saveState();
  await s.beat(2, "Step 4 · Post the bill");
  await s.page.goto(BASE + "/finance/invoices?id=" + draft.id);
  await sleep(1200);
  await highlight(s, s.page.getByText(/Total INR/).first(), 1500);
  await click(s, s.page.getByRole("button", { name: "Post invoice", exact: true }));
  await confirmDialog(s);
  await sleep(1500);
  const [inv] = await q(`SELECT number FROM "Invoice" WHERE id=$1`, [draft.id]);
  state.number = inv.number;
  saveState();
  // prepare the real generated PDF as an image before its narration line
  const pdf = await (await s.page.request.get(BASE + "/api/finance/document?id=" + draft.id)).body();
  writeFileSync("demo-video/out/bill.pdf", pdf);
  const { execSync } = await import("node:child_process");
  execSync("qlmanage -t -s 1400 -o demo-video/out demo-video/out/bill.pdf >/dev/null 2>&1");
  const png = readFileSync("demo-video/out/bill.pdf.png").toString("base64");
  await s.beat(3, "Step 4 · PDF bill");
  await s.page.evaluate((src) => {
    const d = document.createElement("div");
    d.style.cssText = "position:fixed;inset:0;z-index:2147483600;background:rgba(15,23,20,.55);display:grid;place-items:center;animation:f .4s";
    d.innerHTML = `<img src="data:image/png;base64,${src}" style="height:88vh;border-radius:6px;box-shadow:0 30px 80px rgba(0,0,0,.5);transform-origin:center;animation:z 6s ease-out both">
    <style>@keyframes z{from{transform:scale(.85)}to{transform:scale(1.04)}}@keyframes f{from{opacity:0}}</style>`;
    d.id = "demo-pdf";
    document.body.appendChild(d);
  }, png);
  await sleep(4200);
  await s.beat(4, "WhatsApp · bill sent");
  await s.page.evaluate(() => document.getElementById("demo-pdf")?.remove());
  await whatsapp(s, annapurna, ["ORDER_CONFIRMATION", "DELIVERY_NOTIFICATION", "INVOICE_NOTIFICATION"]);
  await s.end(1500);
});

await scene("s6-link", {}, async (s) => {
  await login(s, "accountant");
  await s.page.goto(BASE + "/integrations/payment-links");
  await s.start();
  await s.beat(0, "Step 5 · Payment link");
  await sleep(800);
  await s.beat(1, "Step 5 · Payment link");
  const form = s.page.locator("form").filter({ has: s.page.getByRole("button", { name: "Create payment link" }) });
  await choose(s, form.getByLabel("Customer", { exact: true }), annapurna);
  await sleep(600);
  await choose(s, form.getByLabel(/^Invoice/), state.invoice);
  const [b] = await q(`SELECT (total-credited-paid)::text open FROM "InvoiceBalances" WHERE id=$1`, [state.invoice]);
  state.amount = b.open;
  saveState();
  await type(s, form.getByLabel("Amount INR"), String(Number(b.open)), 90);
  await type(s, form.getByLabel("Description shown to customer"), "SK Chicken bill " + state.number, 30);
  await choose(s, form.getByLabel("Settlement bank account"), { index: 1 });
  await s.beat(2, "WhatsApp · payment link");
  await click(s, form.getByRole("button", { name: "Create payment link" }));
  await sleep(1500);
  await whatsapp(s, annapurna, ["ORDER_CONFIRMATION", "DELIVERY_NOTIFICATION", "INVOICE_NOTIFICATION", "PAYMENT_LINK"]);
  await s.end(1500);
});

await scene("s7-customer", { mobile: true }, async (s) => {
  await s.page.setContent(payPage(state.amount, state.number, "pay"));
  await s.start();
  await s.page.evaluate(() => window.__demo?.mobile(true));
  await s.beat(0, "Customer's phone");
  await sleep(1500);
  await s.beat(1, "Pay by UPI");
  await click(s, s.page.locator("#upi"));
  await click(s, s.page.locator("#pay"));
  // Provider confirms the payment with a signed webhook (simulated provider in this demo).
  const [link] = await q(`SELECT "providerLinkId" FROM "PaymentLink" WHERE "invoiceId"=$1 ORDER BY "createdAt" DESC LIMIT 1`, [state.invoice]);
  const paise = Math.round(Number(state.amount) * 100);
  const payId = "pay_" + randomUUID().replaceAll("-", "").slice(0, 14);
  const raw = JSON.stringify({
    entity: "event",
    event: "payment_link.paid",
    payload: {
      payment_link: { entity: { id: link.providerLinkId, status: "paid" } },
      payment: { entity: { id: payId, amount: paise, currency: "INR", status: "captured", method: "upi",
        fee: Math.round(paise * 0.02), tax: Math.round((paise * 0.02 * 18) / 118), created_at: Math.floor(Date.now() / 1000) } },
    },
    created_at: Math.floor(Date.now() / 1000),
  });
  const r = await fetch(BASE + "/api/webhooks/razorpay", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-razorpay-signature": createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET).update(raw).digest("hex"),
      "x-razorpay-event-id": "evt_" + randomUUID().replaceAll("-", ""),
    },
    body: raw,
  });
  if (!r.ok) throw Error("webhook " + r.status + " " + (await r.text()));
  state.payId = payId;
  saveState();
  await sleep(1500);
  await s.beat(2, "Paid");
  await s.page.setContent(payPage(state.amount, state.number, "done"));
  await s.page.evaluate(() => { window.__demo?.mobile(true); });
  await s.end(1800);
});

await scene("s8-received", {}, async (s) => {
  await worker();
  await login(s, "accountant");
  await s.page.goto(BASE + "/integrations/transactions");
  await s.start();
  await s.beat(0, "Step 6 · Money received");
  await sleep(1200);
  await s.beat(1, "Step 6 · Verified");
  await highlight(s, s.page.getByRole("row").filter({ hasText: "VERIFIED" }).first(), 2200);
  await s.page.goto(BASE + "/finance/invoices?id=" + state.invoice);
  await sleep(1200);
  await highlight(s, s.page.getByText("PAID", { exact: true }).first(), 1800);
  await s.beat(2, "WhatsApp · receipt");
  await whatsapp(s, annapurna, ["ORDER_CONFIRMATION", "DELIVERY_NOTIFICATION", "INVOICE_NOTIFICATION", "PAYMENT_LINK", "PAYMENT_CONFIRMATION"]);
  await s.end(1800);
});

await scene("s9-owner", {}, async (s) => {
  await login(s, "owner");
  await s.start();
  await s.beat(0, "Owner's dashboard");
  await click(s, s.page.getByRole("link", { name: "Today", exact: true }));
  await sleep(900);
  await highlight(s, s.page.locator("article, section, div").filter({ has: s.page.getByText("Sales", { exact: true }) }).filter({ hasText: "₹" }).last(), 1300);
  await highlight(s, s.page.locator("article, section, div").filter({ has: s.page.getByText("Verified collections", { exact: true }) }).filter({ hasText: "₹" }).last(), 1300);
  await s.beat(1, "Reports");
  await nav(s, "Reports");
  await choose(s, s.page.getByLabel("Report", { exact: true }), "receivables-ageing");
  await sleep(1800);
  await s.beat(2, "Instant search");
  await s.page.keyboard.press("Control+k");
  await sleep(500);
  await type(s, s.page.getByRole("dialog").getByRole("combobox"), "Annapurna", 90);
  await sleep(1800);
  await s.page.keyboard.press("Escape");
  await s.beat(3);
  await nav(s, "Overview");
  await sleep(1000);
  await s.end();
});

await scene("s10-outro", {}, async (s) => {
  await s.page.setContent(card("outro"));
  await s.start();
  await sleep(500);
  await s.beat(0);
  await s.beat(1);
  await s.page.evaluate(() => window.__demo.caption("", ""));
  await s.end(2500);
});

await browser.close();
await sql.end();
console.log("recorded");
