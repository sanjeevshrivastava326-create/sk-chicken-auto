import { createHash, createHmac, timingSafeEqual } from "node:crypto";

// Provider-neutral contract. Amounts cross this boundary in integer paise.
export type ProviderLink = {
  id: string;
  shortUrl: string;
  status: string;
  amountPaise: number;
  amountPaidPaise: number;
  referenceId: string;
  expireBy: number;
};
export type CreateLinkInput = {
  referenceId: string;
  amountPaise: number;
  acceptPartial: boolean;
  minPartialPaise?: number;
  expireBy: number;
  description: string;
  customer: { name: string; contact?: string };
  notes: Record<string, string>;
  callbackUrl?: string;
};
export type ProviderRefund = {
  id: string;
  status: "PENDING" | "PROCESSED" | "FAILED";
  amountPaise: number;
};
export type ReconItem = {
  entityId: string;
  type: string;
  amountPaise: number;
  feePaise: number;
  taxPaise: number;
  creditPaise: number;
  debitPaise: number;
  settled: boolean;
  settlementId: string | null;
  settlementUtr: string | null;
  paymentId: string | null;
};
export interface PaymentProvider {
  readonly name: "mock" | "razorpay";
  readonly mode: "mock" | "test" | "live";
  createLink(input: CreateLinkInput): Promise<ProviderLink>;
  findLinkByReference(referenceId: string): Promise<ProviderLink | null>;
  cancelLink(id: string): Promise<ProviderLink>;
  refund(
    providerPaymentId: string,
    amountPaise: number,
    idempotencyKey: string,
    notes: Record<string, string>,
  ): Promise<ProviderRefund>;
  settlementRecon(date: string): Promise<ReconItem[]>;
}
export class ProviderError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(message: string, status: number, code: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.name = "ProviderError";
  }
}

// Razorpay signs the exact raw body with HMAC-SHA256 (hex) using the webhook secret.
export function verifySignature(
  raw: string,
  signature: string,
  secret: string,
) {
  if (!secret || !/^[0-9a-f]{64}$/i.test(signature)) return false;
  const expected = createHmac("sha256", secret).update(raw, "utf8").digest();
  const given = Buffer.from(signature, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}
export const sign = (raw: string, secret: string) =>
  createHmac("sha256", secret).update(raw, "utf8").digest("hex");
export const sha256 = (v: string) =>
  createHash("sha256").update(v, "utf8").digest("hex");

const RAZORPAY = "https://api.razorpay.com/v1";
export class RazorpayProvider implements PaymentProvider {
  readonly name = "razorpay" as const;
  private keyId: string;
  private keySecret: string;
  readonly mode: "test" | "live";
  constructor(keyId: string, keySecret: string, mode: "test" | "live") {
    this.keyId = keyId;
    this.keySecret = keySecret;
    this.mode = mode;
  }
  private async call<T>(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<T> {
    let res: Response;
    try {
      res = await fetch(RAZORPAY + path, {
        method,
        headers: {
          Authorization:
            "Basic " +
            Buffer.from(this.keyId + ":" + this.keySecret).toString("base64"),
          "Content-Type": "application/json",
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      throw new ProviderError(
        "Payment provider unreachable; retry later",
        503,
        "UNAVAILABLE",
      );
    }
    const data = (await res.json().catch(() => ({}))) as {
      error?: { code?: string; description?: string };
    };
    if (!res.ok)
      throw new ProviderError(
        // Provider descriptions never contain our credentials; keep them short.
        String(data.error?.description ?? "Provider rejected request").slice(
          0,
          200,
        ),
        res.status >= 500 ? 503 : res.status === 429 ? 429 : 422,
        String(data.error?.code ?? "PROVIDER_ERROR"),
      );
    return data as T;
  }
  private link(l: Record<string, unknown>): ProviderLink {
    return {
      id: String(l.id),
      shortUrl: String(l.short_url),
      status: String(l.status),
      amountPaise: Number(l.amount),
      amountPaidPaise: Number(l.amount_paid ?? 0),
      referenceId: String(l.reference_id ?? ""),
      expireBy: Number(l.expire_by ?? 0),
    };
  }
  async createLink(i: CreateLinkInput) {
    const body: Record<string, unknown> = {
      amount: i.amountPaise,
      currency: "INR",
      accept_partial: i.acceptPartial,
      expire_by: i.expireBy,
      reference_id: i.referenceId,
      description: i.description,
      customer: i.customer,
      // The business shares links itself (WhatsApp in Phase 4B); no provider SMS/email.
      notify: { sms: false, email: false },
      reminder_enable: false,
      notes: i.notes,
    };
    if (i.acceptPartial) body.first_min_partial_amount = i.minPartialPaise;
    if (i.callbackUrl) {
      body.callback_url = i.callbackUrl;
      body.callback_method = "get";
    }
    return this.link(await this.call("POST", "/payment_links", body));
  }
  async findLinkByReference(referenceId: string) {
    const r = await this.call<{ payment_links?: Record<string, unknown>[] }>(
      "GET",
      "/payment_links?reference_id=" + encodeURIComponent(referenceId),
    );
    const l = r.payment_links?.[0];
    return l ? this.link(l) : null;
  }
  async cancelLink(id: string) {
    return this.link(
      await this.call(
        "POST",
        "/payment_links/" + encodeURIComponent(id) + "/cancel",
      ),
    );
  }
  async refund(
    paymentId: string,
    amountPaise: number,
    key: string,
    notes: Record<string, string>,
  ): Promise<ProviderRefund> {
    const r = await this.call<Record<string, unknown>>(
      "POST",
      "/payments/" + encodeURIComponent(paymentId) + "/refund",
      {
        amount: amountPaise,
        speed: "normal",
        notes,
        receipt: key.slice(0, 40),
      },
      { "X-Refund-Idempotency": key },
    );
    const status = String(r.status);
    return {
      id: String(r.id),
      amountPaise: Number(r.amount),
      status:
        status === "processed"
          ? "PROCESSED"
          : status === "failed"
            ? "FAILED"
            : "PENDING",
    };
  }
  async settlementRecon(date: string) {
    const [y, m, d] = date.split("-").map(Number);
    const items: ReconItem[] = [];
    for (let skip = 0; skip < 10000; skip += 1000) {
      const r = await this.call<{ items?: Record<string, unknown>[] }>(
        "GET",
        `/settlements/recon/combined?year=${y}&month=${m}&day=${d}&count=1000&skip=${skip}`,
      );
      const page = r.items ?? [];
      for (const x of page)
        items.push({
          entityId: String(x.entity_id),
          type: String(x.type),
          amountPaise: Number(x.amount ?? 0),
          feePaise: Number(x.fee ?? 0),
          taxPaise: Number(x.tax ?? 0),
          creditPaise: Number(x.credit ?? 0),
          debitPaise: Number(x.debit ?? 0),
          settled: x.settled === true,
          settlementId: x.settlement_id ? String(x.settlement_id) : null,
          settlementUtr: x.settlement_utr ? String(x.settlement_utr) : null,
          paymentId: x.payment_id ? String(x.payment_id) : null,
        });
      if (page.length < 1000) break;
    }
    return items;
  }
}

// Deterministic offline provider for automated tests. It never moves money and
// every record it produces is labelled mock in the database and UI.
export class MockProvider implements PaymentProvider {
  readonly name = "mock" as const;
  readonly mode = "mock" as const;
  private recon: (date: string) => Promise<ReconItem[]>;
  constructor(recon: (date: string) => Promise<ReconItem[]>) {
    this.recon = recon;
  }
  private id(prefix: string, seed: string) {
    return prefix + "_mock" + sha256(seed).slice(0, 14);
  }
  async createLink(i: CreateLinkInput) {
    if (process.env.MOCK_PAYMENT_PROVIDER_DOWN === "true")
      throw new ProviderError("Mock provider unavailable", 503, "UNAVAILABLE");
    const id = this.id("plink", i.referenceId);
    return {
      id,
      shortUrl: "https://mock-payments.invalid/l/" + id,
      status: "created",
      amountPaise: i.amountPaise,
      amountPaidPaise: 0,
      referenceId: i.referenceId,
      expireBy: i.expireBy,
    };
  }
  async findLinkByReference() {
    return null;
  }
  async cancelLink(id: string) {
    return {
      id,
      shortUrl: "https://mock-payments.invalid/l/" + id,
      status: "cancelled",
      amountPaise: 0,
      amountPaidPaise: 0,
      referenceId: "",
      expireBy: 0,
    };
  }
  async refund(paymentId: string, amountPaise: number, key: string) {
    return {
      id: this.id("rfnd", key),
      amountPaise,
      status: "PENDING" as const,
    };
  }
  settlementRecon(date: string) {
    return this.recon(date);
  }
}
