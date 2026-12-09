import { z } from "zod";

// Commands for the simple delivery book (docs/SIMPLE-FLOW.md).
const id = z.string().min(1).max(80);
const requestId = z.uuid();
const money = z
  .string()
  .regex(/^\d{1,8}(\.\d{1,2})?$/, "Enter an amount like 1250 or 1250.50");
const positiveMoney = money.refine((v) => Number(v) > 0, "Must be above 0");
const kg = z
  .string()
  .regex(/^\d{1,6}(\.\d{1,3})?$/, "Enter kg like 12.5 (up to 3 decimals)")
  .refine((v) => Number(v) > 0, "Kg must be above 0");
const note = z.string().trim().max(500).default("");
const reason = z.string().trim().min(3, "Give a reason").max(300);
const phone = z
  .string()
  .trim()
  .regex(/^\+?[0-9]{10,15}$/, "Enter a 10-digit mobile number");
const upiRef = z.string().trim().max(60).default("");

const businessDay = z.iso.date("Pick a date");
const photo = z
  .string()
  .regex(/^data:image\/(jpeg|png|webp);base64,/, "Photo must be an image")
  .max(700000, "Photo too large; take it again");

export const EXPENSE_CATEGORIES = [
  "PETROL",
  "FOOD",
  "TOLL",
  "REPAIR",
  "OTHER",
] as const;
export const STAFF_ROLES = [
  "DRIVER",
  "CLEANER",
  "HELPER",
  "CUTTER",
  "OTHER",
] as const;
export const SALARY_KINDS = [
  "ADVANCE",
  "DEDUCTION",
  "BONUS",
  "PAYMENT",
] as const;
export const THEMES = ["red", "green", "blue", "orange", "black"] as const;
const vehicle = z
  .string()
  .trim()
  .toUpperCase()
  .max(20, "Vehicle number is too long")
  .default("");
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Pick a month");
const optionalPhone = phone.or(z.literal("")).default("");

/** Common shop expenses, offered as quick choices; any other name is allowed. */
export const BUSINESS_EXPENSE_SUGGESTIONS = [
  "Rent",
  "Electricity",
  "Water",
  "Ice",
  "Packaging / bags",
  "Cutting tools",
  "Cleaning",
  "Staff tea & food",
  "Vehicle diesel",
  "Vehicle repair",
  "Vehicle EMI / insurance",
  "Phone recharge",
  "Licence / fees",
  "Bank charges",
  "CA / accountant",
  "Donation",
  "Miscellaneous",
] as const;

export const SIGNATURE_PREFIX = "data:image/png;base64,";

export const bookCommand = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("createShop"),
      name: z.string().trim().min(2).max(100),
      mobile: phone,
      whatsapp: phone.optional().or(z.literal("")),
      address: z.string().trim().max(300).default(""),
      // Optional: many shops are billed at the day's rate, set on each receipt.
      rate: positiveMoney.optional(),
      openingDue: money.default("0"),
      whatsappConsent: z.boolean().default(false),
      traderId: id.nullable().optional(),
      weeklyBill: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("updateShop"),
      id,
      name: z.string().trim().min(2).max(100),
      mobile: phone,
      whatsapp: phone.optional().or(z.literal("")),
      address: z.string().trim().max(300).default(""),
      openingDue: money,
      active: z.boolean(),
      whatsappConsent: z.boolean(),
      traderId: id.nullable().optional(),
      weeklyBill: z.boolean().optional(),
    })
    .strict(),
  // Traders: one buyer for several shops, billed and paid together.
  z
    .object({
      type: z.literal("createTrader"),
      // Old due from before the app (kept on his own account).
      openingDue: money.optional(),
      name: z.string().trim().min(2).max(100),
      mobile: phone,
      whatsapp: phone.optional().or(z.literal("")),
      weeklyBill: z.boolean().default(false),
    })
    .strict(),
  z
    .object({
      type: z.literal("updateTrader"),
      // Old due from before the app (kept on his own account).
      openingDue: money.optional(),
      id,
      name: z.string().trim().min(2).max(100),
      mobile: phone,
      whatsapp: phone.optional().or(z.literal("")),
      weeklyBill: z.boolean(),
      active: z.boolean(),
    })
    .strict(),
  z
    .object({
      type: z.literal("setShopTrader"),
      customerId: id,
      traderId: id.nullable(),
    })
    .strict(),
  z
    .object({
      type: z.literal("collectTrader"),
      requestId,
      traderId: id,
      date: businessDay.optional(),
      cash: money,
      upi: money,
      upiRef,
      note,
    })
    .strict(),
  z
    .object({ type: z.literal("setRate"), customerId: id, rate: positiveMoney })
    .strict(),
  z
    .object({
      type: z.literal("createReceipt"),
      // Edit: this entry replaces that one (kept as "Edited").
      replaces: id.optional(),
      requestId,
      customerId: id,
      kg,
      rate: positiveMoney,
      cash: money,
      upi: money,
      upiRef,
      signature: z
        .string()
        .startsWith(SIGNATURE_PREFIX, "Signature image is not valid")
        .min(200, "Signature image is not valid")
        .max(400000, "Signature image too large")
        .optional(),
      // Owner entry only: a driver, a past date, and a paper-signed receipt.
      driverId: id.optional(),
      date: businessDay.optional(),
      paperSigned: z.boolean().default(false),
      paperPhoto: photo.optional(),
      signedBy: z.string().trim().max(80).default(""),
      vehicle: vehicle.optional(),
      birds: z.number().int().positive().max(1000000).optional(),
      note,
    })
    .strict(),
  z.object({ type: z.literal("cancelReceipt"), id, reason }).strict(),
  // A trader buys and sells on to his own shops (not our customers): one
  // receipt with a line per drop, and the money he paid at the time.
  z
    .object({
      type: z.literal("createTraderReceipt"),
      // Edit: replaces that receipt and keeps its bill number.
      replacesBatch: z.string().regex(/^T\d{5,}$/).optional(),
      requestId,
      traderId: id,
      date: businessDay.optional(),
      lines: z
        .array(
          z
            .object({
              deliveredAt: z
                .string()
                .trim()
                .min(1, "Where was it delivered?")
                .max(120),
              birds: z.number().int().positive().max(1000000).optional(),
              kg,
              rate: positiveMoney,
            })
            .strict(),
        )
        .min(1, "Add at least one delivery")
        .max(40),
      cash: money,
      upi: money,
      upiRef,
      note,
    })
    .strict(),
  z
    .object({
      type: z.literal("cancelTraderReceipt"),
      batch: z.string().regex(/^T\d{5,}$/),
      reason,
    })
    .strict(),
  // The day's rate changed after saving: the receipt is replaced by a new one
  // at the new rate (same kg and payments); the old one is kept as deleted.
  z
    .object({
      type: z.literal("changeReceiptRate"),
      id,
      requestId,
      rate: positiveMoney,
    })
    .strict(),
  z
    .object({
      type: z.literal("collectDue"),
      // Edit: this entry replaces that one (kept as "Edited").
      replaces: id.optional(),
      requestId,
      collectorId: id.optional(),
      date: businessDay.optional(),
      customerId: id,
      cash: money,
      upi: money,
      upiRef,
      note,
    })
    .strict(),
  z.object({ type: z.literal("cancelDuePayment"), id, reason }).strict(),
  z
    .object({
      type: z.literal("addExpense"),
      // Edit: this entry replaces that one (kept as "Edited").
      replaces: id.optional(),
      requestId,
      driverId: id.optional(),
      date: businessDay.optional(),
      category: z.enum(EXPENSE_CATEGORIES),
      amount: positiveMoney,
      note,
      photo: photo.optional(),
    })
    .strict(),
  z.object({ type: z.literal("cancelExpense"), id, reason }).strict(),
  z
    .object({
      type: z.literal("giveAdvance"),
      // Edit: this entry replaces that one (kept as "Edited").
      replaces: id.optional(),
      requestId,
      driverId: id,
      date: businessDay.optional(),
      amount: positiveMoney,
      note,
    })
    .strict(),
  z
    .object({
      type: z.literal("handover"),
      // Edit: this entry replaces that one (kept as "Edited").
      replaces: id.optional(),
      requestId,
      driverId: id.optional(),
      date: businessDay.optional(),
      amount: positiveMoney,
      note,
    })
    .strict(),
  z.object({ type: z.literal("confirmHandover"), id }).strict(),
  z.object({ type: z.literal("confirmReceipt"), id }).strict(),
  z.object({ type: z.literal("cancelCash"), id, reason }).strict(),
  z
    .object({
      type: z.literal("addDriver"),
      name: z.string().trim().min(2, "Enter the driver's name").max(100),
      // Optional: most drivers have no login; the owner enters for them.
      email: z.email().toLowerCase().optional().or(z.literal("")),
      password: z
        .string()
        .min(12, "Password needs 12+ characters")
        .max(128)
        .optional()
        .or(z.literal("")),
    })
    .strict(),
  z
    .object({ type: z.literal("setDriverActive"), id, active: z.boolean() })
    .strict(),
  z
    .object({
      type: z.literal("saveSettings"),
      businessName: z
        .string()
        .trim()
        .min(1, "Enter the business name")
        .max(100),
      tagline: z.string().trim().max(100).default(""),
      address: z.string().trim().max(300).default(""),
      phone: z.string().trim().max(40).default(""),
      upiId: z
        .string()
        .trim()
        .regex(
          /^([A-Za-z0-9._-]{2,255}@[A-Za-z0-9.-]{2,64})?$/,
          "UPI ID looks like name@bank",
        )
        .default(""),
      upiName: z.string().trim().max(100).default(""),
      bankName: z.string().trim().max(100).default(""),
      accountName: z.string().trim().max(100).default(""),
      accountNumber: z
        .string()
        .trim()
        .regex(/^([0-9]{6,20})?$/, "Account number: digits only")
        .default(""),
      ifsc: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^([A-Z]{4}0[A-Z0-9]{6})?$/, "IFSC looks like UTIB0001234")
        .default(""),
      showBank: z.boolean(),
      showUpiQr: z.boolean(),
      footer: z.string().trim().max(500).default(""),
      paymentTerms: z.string().trim().max(800).default(""),
      theme: z.enum(THEMES),
    })
    .strict(),
  z
    .object({
      type: z.literal("addStaff"),
      name: z.string().trim().min(2, "Enter the name").max(100),
      role: z.enum(STAFF_ROLES),
      mobile: optionalPhone,
      monthlySalary: money,
      absentCut: money.default("0"),
      joinedOn: businessDay,
      userId: id.optional().or(z.literal("")),
      /** Also add this person as a driver (no login) for receipts. */
      asDriver: z.boolean().default(false),
    })
    .strict(),
  z
    .object({
      type: z.literal("updateStaff"),
      id,
      name: z.string().trim().min(2, "Enter the name").max(100),
      role: z.enum(STAFF_ROLES),
      mobile: optionalPhone,
      monthlySalary: money,
      absentCut: money.default("0"),
      joinedOn: businessDay,
      userId: id.optional().or(z.literal("")),
      active: z.boolean(),
    })
    .strict(),
  z
    .object({
      type: z.literal("setAbsent"),
      staffId: id,
      date: businessDay,
      absent: z.boolean(),
    })
    .strict(),
  z
    .object({
      type: z.literal("addSalaryEntry"),
      // Edit: this entry replaces that one (kept as "Edited").
      replaces: id.optional(),
      requestId,
      staffId: id,
      kind: z.enum(SALARY_KINDS),
      amount: positiveMoney,
      date: businessDay,
      month,
      note,
    })
    .strict(),
  z.object({ type: z.literal("cancelSalaryEntry"), id, reason }).strict(),
  z
    .object({
      type: z.literal("createPurchase"),
      // Edit: this entry replaces that one (kept as "Edited").
      replaces: id.optional(),
      requestId,
      date: businessDay.optional(),
      supplier: z.string().trim().min(2, "Enter the supplier name").max(100),
      kg,
      birds: z.number().int().positive().max(1000000).optional(),
      rate: positiveMoney,
      cash: money.default("0"),
      upi: money.default("0"),
      note,
    })
    .strict(),
  z.object({ type: z.literal("cancelPurchase"), id, reason }).strict(),
  z
    .object({
      type: z.literal("addBusinessExpense"),
      // Edit: this entry replaces that one (kept as "Edited").
      replaces: id.optional(),
      requestId,
      date: businessDay.optional(),
      category: z
        .string()
        .trim()
        .min(2, "Choose or type what it was for")
        .max(40),
      amount: positiveMoney,
      paidVia: z.enum(["CASH", "UPI", "BANK"]),
      vehicle,
      note,
      photo: photo.optional(),
    })
    .strict(),
  z.object({ type: z.literal("cancelBusinessExpense"), id, reason }).strict(),
]);
export type BookCommand = z.infer<typeof bookCommand>;
