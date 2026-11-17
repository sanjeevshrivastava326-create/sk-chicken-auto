// Seeds ~2 weeks of realistic business history into the DEMO database only.
// Every record goes through the real services (same rules as the UI).
// Refuses to run unless DATABASE_URL points at a *_demo database.
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { executeTrading } from "@/lib/trading/service";
import { executeFinance } from "@/lib/finance/service";
import { executeMessagingCommand } from "@/lib/integrations/whatsapp/service";
import { KINDS } from "@/lib/integrations/whatsapp/messages";
import { businessDate } from "@/lib/trading/math";
import { shift } from "@/lib/reporting/periods";

const dbName = new URL(process.env.DATABASE_URL!).pathname.slice(1);
if (!dbName.endsWith("_demo")) throw Error("Demo seed only runs on *_demo DB");

type R = {
  id: string;
  version: number;
  number: string;
  items: { id: string }[];
  addresses: { id: string }[];
  payments: { id: string }[];
};
const user = async (email: string) =>
  (await db.user.findUniqueOrThrow({ where: { email } })).id;
const owner = await user("owner@skchicken.local"),
  sales = await user("sales@skchicken.local"),
  driver = await user("driver@skchicken.local"),
  accountant = await user("accountant@skchicken.local");
const t = async (actor: string, command: Record<string, unknown>) =>
  (await executeTrading(actor, {
    requestId: randomUUID(),
    command,
  } as never)) as unknown as R;
const f = async (actor: string, command: Record<string, unknown>) =>
  (await executeFinance(actor, {
    requestId: randomUUID(),
    command,
  } as never)) as unknown as R;
const today = businessDate();
const day = (n: number) => shift(today, n);
const evidence = "Demo data for client walkthrough";

// Friendly staff names for the walkthrough.
for (const [email, name] of [
  ["owner@skchicken.local", "Sanjay (Owner)"],
  ["sales@skchicken.local", "Arjun (Sales)"],
  ["driver@skchicken.local", "Ramesh (Driver)"],
  ["accountant@skchicken.local", "Priya (Accounts)"],
])
  await db.user.update({ where: { email }, data: { name } });

const products: Record<string, R & { sell: string; buy: string }> = {};
for (const [code, name, sell, buy, description] of [
  ["CCC", "Chicken Curry Cut", "240.00", "168.00", "Skin-on curry cut, cleaned"],
  ["CBL", "Chicken Boneless", "360.00", "255.00", "Boneless breast and thigh"],
  ["CWB", "Whole Broiler (Dressed)", "210.00", "150.00", "Whole bird, dressed"],
  ["CLP", "Chicken Lollipop", "320.00", "225.00", "Wing lollipop, ready to fry"],
] as const)
  products[code] = {
    ...(await t(owner, {
      type: "saveProduct",
      code,
      name,
      unit: "KG",
      description,
      sellingRate: sell,
      purchaseRate: buy,
      active: true,
      reason: "Demo price list",
    })),
    sell,
    buy,
  };

const customers: Record<string, R> = {};
for (const [code, name, contact, mobile, area] of [
  ["HA01", "Hotel Annapurna", "Mr. Shetty", "9845012301", "MG Road"],
  ["SG02", "Spice Garden Restaurant", "Mr. Rahman", "9845012302", "Jayanagar"],
  ["RB03", "Royal Biryani House", "Mr. Khan", "9845012303", "Shivajinagar"],
  ["GL04", "Green Leaf Caterers", "Mrs. Lakshmi", "9845012304", "Indiranagar"],
  ["SS05", "Shree Sagar Hotel", "Mr. Rao", "9845012305", "Malleshwaram"],
] as const)
  customers[code] = await t(owner, {
    type: "saveCustomer",
    code,
    name,
    contact,
    mobile,
    billingAddress: `${name}, ${area}, Bengaluru`,
    addresses: [{ label: "Kitchen", address: `Back gate kitchen, ${area}` }],
  });

const supplier = await t(owner, {
  type: "saveSupplier",
  code: "VPF",
  name: "Venkateshwara Poultry Farm",
  contact: "Mr. Gowda",
  mobile: "9845099001",
  address: "Hoskote Road, Bengaluru Rural",
  paymentTermsDays: 7,
  active: true,
  products: Object.values(products).map((p) => ({
    productId: p.id,
    purchaseRate: p.buy,
  })),
});

const profile = await f(owner, {
  type: "configureBilling",
  name: "SK Chicken",
  address: "Shop 12, Poultry Market, Bengaluru 560002",
  stateCode: "29",
  registered: false,
  prefix: "SKC",
  evidence,
});
const taxes: Record<string, R> = {};
for (const [code, p] of Object.entries(products))
  taxes[code] = await f(owner, {
    type: "configureTax",
    productId: p.id,
    mode: "UNREGISTERED",
    hsn: "",
    cgst: "0",
    sgst: "0",
    igst: "0",
    cess: "0",
    stateTaxLabel: "SGST",
    validFrom: day(-30),
    validTo: day(365),
    evidence,
  });
const bank = await f(owner, {
  type: "configureBank",
  label: "Business current account ••4521",
  reference: "BANK-DEMO-4521",
  evidence,
});

// Stock: one farm purchase per product, received and accepted into accounts.
async function receive(date: string, qty: Record<string, string>) {
  const p = await t(owner, {
    type: "savePurchase",
    supplierId: supplier.id,
    supplierReference: "VPF/" + date.replaceAll("-", "") + "/" + randomUUID().slice(0, 4),
    purchaseDate: date,
    notes: "",
    reason: "Daily farm purchase",
    items: Object.entries(qty).map(([code, quantity]) => ({
      productId: products[code].id,
      quantity,
      rate: products[code].buy,
    })),
  });
  for (const [i, [, quantity]] of Object.entries(qty).entries()) {
    await t(owner, {
      type: "postReceipt",
      purchaseItemId: p.items[i].id,
      quantity,
      expectedQuantity: quantity,
      lotReference: "LOT-" + date.replaceAll("-", "") + "-" + randomUUID().slice(0, 5),
      reason: "",
    });
  }
  for (const lot of await db.stockLot.findMany({
    where: { receipt: { purchaseId: p.id } },
  }))
    await f(accountant, {
      type: "recogniseInventory",
      lotId: lot.id,
      date,
      reason: "Farm bill matched to receipt",
      evidence: "Supplier bill checked",
    });
}

// One day of trade: orders -> trip -> delivery -> invoice -> (maybe) payment.
async function trade(
  date: string,
  lines: [string, [string, string][]][],
  pay: "cash" | "upi" | "none" | "part",
) {
  for (const [cust, items] of lines) {
    const c = customers[cust];
    const trip = await t(owner, {
      type: "createTrip",
      driverId: driver,
      vehicle: "KA-01-AB-4521",
      plannedDate: date,
    });
    const o = await t(sales, {
      type: "saveOrder",
      customerId: c.id,
      addressId: c.addresses[0].id,
      deliveryDate: date,
      notes: "",
      reason: "Phone order",
      items: items.map(([code, quantity]) => ({
        productId: products[code].id,
        quantity,
      })),
    });
    await t(sales, { type: "confirmOrder", id: o.id, version: o.version });
    const d = await t(owner, {
      type: "planDispatch",
      tripId: trip.id,
      items: o.items.map((it, i) => ({
        orderItemId: it.id,
        quantity: items[i][1],
      })),
    });
    await t(owner, { type: "confirmDispatch", id: d.id });
    const deliveries: { id: string; qty: string; code: string }[] = [];
    for (const [i, di] of d.items.entries()) {
      const r = await t(driver, {
        type: "deliver",
        dispatchItemId: di.id,
        delivered: items[i][1],
        returned: "0",
        lost: "0",
        unresolved: "0",
        measuredWeightKg: items[i][1],
        acknowledgement: "Kitchen in-charge",
        reason: "Delivered in full",
        notes: "",
      });
      deliveries.push({ id: r.id, qty: items[i][1], code: items[i][0] });
    }
    const draft = await f(accountant, {
      type: "draftInvoice",
      customerId: c.id,
      profileId: profile.id,
      date,
      dueDate: shift(date, 7),
      stateCode: "29",
      mode: "UNREGISTERED",
      reason: "Delivery " + date,
      items: deliveries.map((x) => ({
        deliveryId: x.id,
        taxId: taxes[x.code].id,
        quantity: x.qty,
        discount: "0",
      })),
    });
    await f(accountant, { type: "postInvoice", id: draft.id });
    const [b] = await db.$queryRaw<
      { total: string }[]
    >`SELECT total::text FROM "InvoiceBalances" WHERE id=${draft.id}`;
    if (pay === "none") continue;
    const amount =
      pay === "part"
        ? String(Math.round(Number(b.total) / 2 / 100) * 100)
        : b.total;
    let paymentId: string;
    if (pay === "upi") {
      const p = await f(accountant, {
        type: "recordPayment",
        customerId: c.id,
        reference: "UPI-" + randomUUID().slice(0, 8).toUpperCase(),
        date,
        evidence: "UPI screenshot from customer",
        legs: [
          {
            method: "UPI",
            amount,
            bankAccountId: bank.id,
            externalReference: "UTR" + Math.floor(Math.random() * 1e10),
          },
        ],
      });
      paymentId = p.payments[0].id;
      await f(owner, {
        type: "verifyPayment",
        id: paymentId,
        status: "VERIFIED",
        date,
        reason: "UTR matched in bank statement",
        evidence: "Bank statement line",
      });
    } else {
      const rupees = Math.floor(Number(amount));
      const notes500 = Math.floor(rupees / 500);
      const rest = rupees - notes500 * 500;
      const amt = String(notes500 * 500 + Math.floor(rest / 100) * 100);
      const p = await f(driver, {
        type: "recordPayment",
        customerId: c.id,
        reference: "CASH-" + randomUUID().slice(0, 8).toUpperCase(),
        date,
        evidence: "Cash collected at delivery",
        legs: [
          {
            method: "CASH",
            amount: amt,
            denominations: [
              { value: "500", count: notes500 },
              ...(rest >= 100
                ? [{ value: "100", count: Math.floor(rest / 100) }]
                : []),
            ].filter((x) => x.count > 0),
          },
        ],
      });
      paymentId = p.payments[0].id;
      await f(driver, {
        type: "allocatePayment",
        paymentId,
        date,
        reason: "Cash against today's bill",
        evidence: "Cash collected at delivery",
        allocations: [{ invoiceId: draft.id, amount: amt }],
      });
      continue;
    }
    await f(accountant, {
      type: "allocatePayment",
      paymentId,
      date,
      reason: "Payment against bill",
      evidence: "Payment matched",
      allocations: [{ invoiceId: draft.id, amount }],
    });
  }
}

const rnd = (a: number, b: number) =>
  String(Math.round((a + Math.random() * (b - a)) * 2) / 2);
// The app forbids back-dated stock acceptance, so the history is "earlier today":
// a morning farm purchase and four delivery rounds before the live walkthrough.
await receive(today, { CCC: "300", CBL: "110", CWB: "80", CLP: "70" });
const rounds: [[string, [string, string][]][], (typeof pays)[number]][] = [
  [[["HA01", [["CCC", rnd(18, 25)], ["CBL", rnd(6, 9)]]], ["RB03", [["CCC", rnd(25, 32)]]]], "cash"],
  [[["SG02", [["CCC", rnd(12, 16)], ["CLP", rnd(4, 6)]]], ["SS05", [["CBL", rnd(5, 8)]]]], "upi"],
  [[["GL04", [["CCC", rnd(20, 28)], ["CBL", rnd(8, 12)], ["CLP", rnd(5, 8)]]]], "none"],
  [[["RB03", [["CLP", rnd(6, 9)]]], ["SS05", [["CCC", rnd(10, 14)]]]], "part"],
];
const pays = ["cash", "upi", "none", "part"] as const;
for (const [lines, pay] of rounds) {
  await trade(today, lines, pay);
  console.log("round done:", pay);
}
// WhatsApp: approved templates and customer opt-in (set last so history sends nothing).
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
for (const c of Object.values(customers)) {
  const row = await db.customer.findUniqueOrThrow({ where: { id: c.id } });
  await executeMessagingCommand(accountant, {
    requestId: randomUUID(),
    command: {
      type: "setConsent",
      customerId: c.id,
      status: "OPTED_IN",
      phone: "91" + row.mobile,
      evidence: "Customer agreed on phone to WhatsApp updates (demo)",
    },
  } as never);
}
console.log("Demo history ready");
await db.$disconnect();
