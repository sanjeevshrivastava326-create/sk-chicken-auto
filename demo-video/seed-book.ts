// Seeds a realistic week of the simple delivery book into the DEMO database
// only: shops with their own rates, three drivers, signed receipts with cash /
// UPI / split / credit payments, dues collected, expenses, advances and cash
// handovers. Today's receipts go through the real service (same rules as the
// app); earlier days are written directly with their past dates.
import { randomUUID } from "node:crypto";
import { deflateSync, crc32 } from "node:zlib";
import { db } from "@/lib/db";
import { executeBook } from "@/lib/book/service";
import { executeMessagingCommand } from "@/lib/integrations/whatsapp/service";
import { KINDS } from "@/lib/integrations/whatsapp/messages";
import { receiptAmount } from "@/lib/book/math";
import { businessDate } from "@/lib/trading/math";
import { shift } from "@/lib/reporting/periods";

const dbName = new URL(process.env.DATABASE_URL!).pathname.slice(1);
if (!dbName.endsWith("_demo")) throw Error("Demo seed only runs on *_demo DB");
const password = process.env.SEED_PASSWORD;
if (!password || password.length < 12)
  throw Error("SEED_PASSWORD (12+) needed");

// Deterministic random numbers so every demo looks the same.
let seed = 20261120;
const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
const between = (a: number, b: number) => a + rand() * (b - a);

// A small PNG of a handwritten-looking squiggle (no canvas library needed).
function signaturePng(variant: number) {
  const w = 320,
    h = 110;
  const px = new Uint8Array(w * h).fill(255);
  const dot = (x: number, y: number) => {
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        const X = Math.round(x + dx),
          Y = Math.round(y + dy);
        if (X >= 0 && X < w && Y >= 0 && Y < h) px[Y * w + X] = 25;
      }
  };
  const f1 = 0.035 + (variant % 5) * 0.006,
    f2 = 0.11 + (variant % 3) * 0.02;
  for (let t = 0; t < 1; t += 0.0008) {
    const x = 20 + t * 270;
    const y =
      58 + Math.sin(x * f1 + variant) * 22 + Math.sin(x * f2) * 9 - t * 10;
    dot(x, y);
  }
  for (let x = 40; x < 280; x += 0.5) dot(x, 92 + Math.sin(x * 0.02) * 2);
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w + 1)] = 0;
    Buffer.from(px.subarray(y * w, (y + 1) * w)).copy(raw, y * (w + 1) + 1);
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // grayscale
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return "data:image/png;base64," + png.toString("base64");
}

const book = (actor: string, c: Record<string, unknown>) =>
  executeBook(actor, c) as unknown as Promise<Record<string, string>>;
const owner = (
  await db.user.findUniqueOrThrow({ where: { email: "owner@skchicken.local" } })
).id;

// Drivers: Ramesh keeps the seeded login (optional); Suresh and Imran have
// no login, as most drivers will: the owner enters their records.
const d1 = await db.user.update({
  where: { email: "driver@skchicken.local" },
  data: { name: "Ramesh" },
});
const drivers = [d1.id];
for (const name of ["Suresh", "Imran"]) {
  const old = await db.user.findFirst({ where: { name, role: "DRIVER" } });
  drivers.push(
    old ? old.id : (await book(owner, { type: "addDriver", name })).id,
  );
}

// WhatsApp templates are approved in the demo (messages are simulated).
for (const kind of KINDS)
  await executeMessagingCommand(owner, {
    requestId: randomUUID(),
    command: {
      type: "configureTemplate",
      kind,
      name: "skc_" + kind.toLowerCase(),
      language: "en",
      approval: "APPROVED",
      active: true,
      evidence: "Template approved in WhatsApp Manager (demo)",
    },
  } as never);

// Shops, each with its own rate; a few carry old dues from the paper book.
const shopData: [string, string, number, number][] = [
  ["Al Noor Chicken Centre", "9846012301", 182, 0],
  ["Bismi Broilers", "9846012302", 178, 1200],
  ["Fresh Farm Chicken", "9846012303", 185, 0],
  ["Kerala Chicken Stall", "9846012304", 180, 0],
  ["Malabar Meat Shop", "9846012305", 176, 2500],
  ["New India Chicken", "9846012306", 183, 0],
  ["Royal Chicken Corner", "9846012307", 188, 0],
  ["Safa Poultry", "9846012308", 179, 800],
  ["Star Chicken Mart", "9846012309", 184, 0],
  ["Thaha Chicken Point", "9846012310", 181, 0],
  ["Usha Chicken & Eggs", "9846012311", 186, 0],
  ["Zam Zam Broilers", "9846012312", 177, 0],
];
const shops: { id: string; rate: number }[] = [];
for (const [name, mobile, rate, openingDue] of shopData) {
  const r = await book(owner, {
    type: "createShop",
    name,
    mobile,
    rate: rate.toFixed(2),
    openingDue: openingDue.toFixed(2),
    whatsappConsent: true,
  });
  shops.push({ id: r.id, rate });
}
// Older customers already in the database get a rate too, so every shop works.
for (const c of await db.customer.findMany({
  where: { active: true, id: { notIn: shops.map((s) => s.id) } },
}))
  await book(owner, { type: "setRate", customerId: c.id, rate: "180.00" });

const today = businessDate();
let n = Number(
  (
    await db.$queryRaw<
      { n: number | null }[]
    >`SELECT max(substr(number,2)::int) n FROM "DeliveryReceipt"`
  )[0]?.n ?? 0,
);
let p = Number(
  (
    await db.$queryRaw<
      { n: number | null }[]
    >`SELECT max(substr(number,2)::int) n FROM "DuePayment"`
  )[0]?.n ?? 0,
);
const at = (day: string, hour: number, minute: number) =>
  new Date(
    `${day}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00+05:30`,
  );
const names = [
  "Abdul",
  "Rasheed",
  "Shibu",
  "Anil",
  "Faisal",
  "Joseph",
  "Nazar",
  "Vinod",
];

function payment(amount: number) {
  const r = rand();
  if (r < 0.45) return { cash: amount, upi: 0 };
  if (r < 0.7) return { cash: 0, upi: amount };
  if (r < 0.85) {
    const c = Math.round((between(0.3, 0.7) * amount) / 100) * 100;
    return { cash: c, upi: Math.round((amount - c) * 100) / 100 };
  }
  if (r < 0.93) return { cash: Math.round((amount * 0.5) / 100) * 100, upi: 0 };
  return { cash: 0, upi: 0 };
}

// Past six days, written with their own dates.
for (let back = 6; back >= 1; back--) {
  const day = shift(today, -back);
  for (const [di, driverId] of drivers.entries()) {
    const actor = driverId;
    await db.driverCash.create({
      data: {
        id: randomUUID(),
        requestId: randomUUID(),
        driverId,
        kind: "ADVANCE",
        amount: "2000.00",
        date: day,
        note: "Morning advance",
        actorId: owner,
        confirmedAt: at(day, 6, 0),
        confirmedBy: owner,
        createdAt: at(day, 6, 0),
      },
    });
    let cash = 2000;
    const stops = 4 + Math.floor(rand() * 3);
    for (let s = 0; s < stops; s++) {
      const shop = shops[(di * 4 + s + back) % shops.length];
      const kg = (Math.round(between(8, 32) * 10) / 10).toFixed(1);
      const rate = rand() < 0.08 ? shop.rate + 2 : shop.rate;
      const amount = Number(receiptAmount(kg, rate.toFixed(2)));
      const pay = payment(amount);
      cash += pay.cash;
      const created = at(day, 7 + s, Math.floor(rand() * 50));
      const confirmed = rand() < 0.85;
      await db.deliveryReceipt.create({
        data: {
          id: randomUUID(),
          number: "R" + String(++n).padStart(5, "0"),
          requestId: randomUUID(),
          customerId: shop.id,
          driverId,
          date: day,
          kg,
          rate: rate.toFixed(2),
          shopRate: shop.rate.toFixed(2),
          amount: amount.toFixed(2),
          cash: pay.cash.toFixed(2),
          upi: pay.upi.toFixed(2),
          upiRef: pay.upi ? String(Math.floor(between(1000, 9999))) : "",
          signature: signaturePng(n),
          signedBy: pick(names),
          createdAt: created,
          confirmedAt: confirmed
            ? new Date(created.getTime() + 20 * 60000)
            : null,
          confirmedVia: confirmed ? (rand() < 0.5 ? "LINK" : "WHATSAPP") : null,
        },
      });
    }
    if (rand() < 0.5) {
      const shop = shops[(di + back) % shops.length];
      const amt = Math.round(between(3, 10)) * 100;
      const [{ due }] = await db.$queryRaw<{ due: number }[]>`
        SELECT (c."openingDue" + COALESCE((SELECT sum(amount-cash-upi) FROM "DeliveryReceipt" r WHERE r."customerId"=c.id AND r."cancelledAt" IS NULL),0)
          - COALESCE((SELECT sum(cash+upi) FROM "DuePayment" x WHERE x."customerId"=c.id AND x."cancelledAt" IS NULL),0))::float AS due
        FROM "Customer" c WHERE c.id=${shop.id}`;
      if (due >= amt) {
        await db.duePayment.create({
          data: {
            id: randomUUID(),
            number: "P" + String(++p).padStart(5, "0"),
            requestId: randomUUID(),
            customerId: shop.id,
            collectorId: driverId,
            date: day,
            cash: amt.toFixed(2),
            upi: "0.00",
            createdAt: at(day, 12, 30),
          },
        });
        cash += amt;
      }
    }
    const fuel = Math.round(between(250, 450));
    const food = Math.round(between(80, 160));
    for (const [category, amount, note, hour] of [
      ["PETROL", fuel, "Petrol", 9],
      ["FOOD", food, "Lunch", 13],
    ] as const) {
      await db.driverExpense.create({
        data: {
          id: randomUUID(),
          requestId: randomUUID(),
          driverId,
          date: day,
          category,
          amount: amount.toFixed(2),
          note,
          actorId: actor,
          createdAt: at(day, hour, 15),
        },
      });
      cash -= amount;
    }
    const hand = Math.floor(cash / 100) * 100;
    await db.driverCash.create({
      data: {
        id: randomUUID(),
        requestId: randomUUID(),
        driverId,
        kind: "HANDOVER",
        amount: hand.toFixed(2),
        date: day,
        note: "Evening cash",
        actorId: actor,
        confirmedAt: at(day, 19, 0),
        confirmedBy: owner,
        createdAt: at(day, 18, 30),
      },
    });
  }
}

// Today: through the real service, as the drivers would in the app.
const sigFor = (i: number) => signaturePng(900 + i);
for (const [di, driverId] of drivers.entries()) {
  await book(owner, {
    type: "giveAdvance",
    requestId: randomUUID(),
    driverId,
    amount: "2000.00",
    note: "Morning advance",
  });
  const stops = di === 2 ? 2 : 3;
  for (let s = 0; s < stops; s++) {
    const shop = shops[(di * 3 + s) % shops.length];
    const kg = (Math.round(between(8, 30) * 10) / 10).toFixed(1);
    const amount = Number(receiptAmount(kg, shop.rate.toFixed(2)));
    const pay = payment(amount);
    const r = await book(driverId, {
      type: "createReceipt",
      requestId: randomUUID(),
      customerId: shop.id,
      kg,
      rate: shop.rate.toFixed(2),
      cash: pay.cash.toFixed(2),
      upi: pay.upi.toFixed(2),
      upiRef: pay.upi ? "7731" : "",
      signature: sigFor(di * 10 + s),
      signedBy: pick(names),
      note: "",
    });
    if (s === 0)
      await db.deliveryReceipt.update({
        where: { id: r.id },
        data: { confirmedAt: new Date(), confirmedVia: "WHATSAPP" },
      });
  }
  await book(driverId, {
    type: "addExpense",
    requestId: randomUUID(),
    category: "PETROL",
    amount: (300 + di * 40).toFixed(2),
    note: "Petrol",
  });
}
await book(drivers[0], {
  type: "handover",
  requestId: randomUUID(),
  amount: "1500.00",
  note: "After morning round",
});
// Chicken bought each day: a little more than was sold (2–5% shrinkage).
const soldByDay = await db.$queryRaw<{ date: string; kg: number }[]>`
  SELECT date, sum(kg)::float AS kg FROM "DeliveryReceipt"
  WHERE "cancelledAt" IS NULL AND date >= ${shift(today, -59)}
  GROUP BY date ORDER BY date`;
const farms = ["Venky's Farm", "Al Ameen Poultry"];
for (const [i, d] of soldByDay.entries()) {
  const kg = (d.kg * (1.02 + (i % 4) * 0.01)).toFixed(3);
  const rate = 150 + (i % 3) * 2;
  const amount = Math.round(Number(kg) * rate * 100) / 100;
  await book(owner, {
    type: "createPurchase",
    requestId: randomUUID(),
    date: d.date,
    supplier: farms[i % 2],
    kg,
    birds: Math.round(Number(kg) / 2.1),
    rate: rate.toFixed(2),
    cash: (i % 3 === 0 ? amount : Math.round(amount * 0.6)).toFixed(2),
    upi: "0",
    note: "",
  });
}

// Receipt settings. The UPI ID stays empty: the owner types his own in
// Settings, so a demo QR can never send money to a stranger.
await book(owner, {
  type: "saveSettings",
  businessName: "SK Chicken",
  address: "Kurla West, Mumbai",
  phone: "",
  upiId: "",
  upiName: "",
  bankName: "",
  accountName: "",
  accountNumber: "",
  ifsc: "",
  showBank: true,
  showUpiQr: true,
  footer: "Thank you for your business",
  theme: "red",
});

// Staff and salary: the three drivers plus two cleaners. One is absent
// today; one took salary mid-month; one had an amount cut.
const month = businessDate().slice(0, 7);
const joined = month + "-01";
const staffIds: string[] = [];
for (const [i, name] of ["Ramesh", "Suresh", "Imran"].entries())
  staffIds.push(
    (
      await book(owner, {
        type: "addStaff",
        name,
        role: "DRIVER",
        mobile: "",
        monthlySalary: (15000 + i * 1000).toFixed(2),
        absentCut: "500.00",
        joinedOn: joined,
        userId: drivers[i],
      })
    ).id,
  );
for (const name of ["Raju", "Salim"])
  staffIds.push(
    (
      await book(owner, {
        type: "addStaff",
        name,
        role: "CLEANER",
        mobile: "",
        monthlySalary: "12000.00",
        absentCut: "400.00",
        joinedOn: joined,
      })
    ).id,
  );
await book(owner, {
  type: "setAbsent",
  staffId: staffIds[3],
  date: businessDate(),
  absent: true,
});
await book(owner, {
  type: "addSalaryEntry",
  requestId: randomUUID(),
  staffId: staffIds[1],
  kind: "ADVANCE",
  amount: "2000.00",
  date: businessDate(),
  month,
  note: "Family function",
});
await book(owner, {
  type: "addSalaryEntry",
  requestId: randomUUID(),
  staffId: staffIds[4],
  kind: "DEDUCTION",
  amount: "500.00",
  date: businessDate(),
  month,
  note: "Crate broken",
});

console.log("Delivery book demo ready");
await db.$disconnect();
