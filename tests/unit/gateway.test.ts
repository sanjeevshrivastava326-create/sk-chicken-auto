import { afterEach, expect, it, vi } from "vitest";
import {
  RazorpayProvider,
  sign,
  verifySignature,
} from "../../src/lib/integrations/payments/provider";
import { gatewayStatus } from "../../src/lib/integrations/payments/config";

const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
  vi.unstubAllGlobals();
});

it("GW-UNIT-01 HMAC-SHA256 webhook signatures use the exact raw body", () => {
  const raw = '{"event":"payment_link.paid","payload":{}}';
  const secret = "unit-test-secret-0123456789";
  const signature = sign(raw, secret);
  expect(verifySignature(raw, signature, secret)).toBe(true);
  expect(verifySignature(raw + " ", signature, secret)).toBe(false);
  expect(verifySignature(raw, signature, secret + "x")).toBe(false);
  expect(verifySignature(raw, signature.slice(0, 63), secret)).toBe(false);
  expect(verifySignature(raw, "", secret)).toBe(false);
  expect(verifySignature(raw, signature, "")).toBe(false);
});

it("GW-UNIT-02 Razorpay adapter sends documented Payment Link and refund requests", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const body = url.includes("/refund")
        ? { id: "rfnd_1", amount: 5000, status: "pending" }
        : {
            id: "plink_1",
            short_url: "https://rzp.io/i/abc",
            status: "created",
            amount: 500000,
            amount_paid: 0,
            reference_id: "SKCref",
            expire_by: 1900000000,
          };
      return new Response(JSON.stringify(body), { status: 200 });
    }),
  );
  const p = new RazorpayProvider("rzp_test_key", "secret_value", "test");
  const link = await p.createLink({
    referenceId: "SKCref",
    amountPaise: 500000,
    acceptPartial: true,
    minPartialPaise: 100000,
    expireBy: 1900000000,
    description: "Invoice",
    customer: { name: "Customer" },
    notes: { skc_reference: "SKCref" },
  });
  expect(link).toMatchObject({
    id: "plink_1",
    shortUrl: "https://rzp.io/i/abc",
  });
  const create = calls[0];
  expect(create.url).toBe("https://api.razorpay.com/v1/payment_links");
  expect(create.init.method).toBe("POST");
  const headers = create.init.headers as Record<string, string>;
  expect(headers.Authorization).toBe(
    "Basic " + Buffer.from("rzp_test_key:secret_value").toString("base64"),
  );
  expect(JSON.parse(String(create.init.body))).toMatchObject({
    amount: 500000,
    currency: "INR",
    accept_partial: true,
    first_min_partial_amount: 100000,
    reference_id: "SKCref",
    notify: { sms: false, email: false },
  });
  const r = await p.refund("pay_1", 5000, "key-1", {});
  expect(r.status).toBe("PENDING");
  expect(calls[1].url).toBe(
    "https://api.razorpay.com/v1/payments/pay_1/refund",
  );
  expect(
    (calls[1].init.headers as Record<string, string>)["X-Refund-Idempotency"],
  ).toBe("key-1");
});

it("GW-UNIT-03 provider errors and outages never leak credentials", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: { code: "BAD_REQUEST_ERROR", description: "amount invalid" },
          }),
          { status: 400 },
        ),
    ),
  );
  const p = new RazorpayProvider("rzp_test_key", "secret_value", "test");
  await expect(p.cancelLink("plink_1")).rejects.toMatchObject({
    status: 422,
    code: "BAD_REQUEST_ERROR",
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new Error("socket secret_value");
    }),
  );
  const e = (await p.cancelLink("plink_1").catch((x: Error) => x)) as Error;
  expect(e.message).not.toContain("secret_value");
  expect((e as { status?: number }).status).toBe(503);
});

it("GW-UNIT-04 environment isolation: live keys refused without approval; secrets never reported", () => {
  process.env.PAYMENT_PROVIDER = "razorpay";
  process.env.RAZORPAY_KEY_ID = "rzp_live_abc";
  process.env.RAZORPAY_KEY_SECRET = "live-secret-value";
  process.env.RAZORPAY_WEBHOOK_SECRET = "webhook-secret-value-123";
  delete process.env.PAYMENT_LIVE_APPROVED;
  const s = gatewayStatus();
  expect(s.mode).toBe("live");
  expect(s.problem).toMatch(/not approved/);
  expect(JSON.stringify(s)).not.toMatch(
    /live-secret-value|webhook-secret-value|rzp_live_abc/,
  );
  process.env.RAZORPAY_KEY_ID = "rzp_test_abc";
  expect(gatewayStatus()).toMatchObject({ mode: "test", problem: null });
  process.env.RAZORPAY_KEY_ID = "not-a-key";
  expect(gatewayStatus().problem).toMatch(/missing/);
  delete process.env.PAYMENT_PROVIDER;
  expect(gatewayStatus().provider).toBe("disabled");
});

it("GW-UNIT-05 settlement recon follows count/skip pagination and maps documented fields", async () => {
  const urls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      urls.push(url);
      const skip = Number(new URL(url).searchParams.get("skip"));
      const n = skip === 0 ? 1000 : 2;
      const items = Array.from({ length: n }, (_, i) => ({
        entity_id: "pay_" + (skip + i),
        type: "payment",
        amount: 1000,
        fee: 24,
        tax: 4,
        credit: 976,
        debit: 0,
        settled: true,
        settlement_id: "setl_1",
        settlement_utr: "UTR1",
      }));
      return new Response(
        JSON.stringify({ entity: "collection", count: n, items }),
        { status: 200 },
      );
    }),
  );
  const items = await new RazorpayProvider(
    "rzp_test_key",
    "secret_value",
    "test",
  ).settlementRecon("2026-11-06");
  expect(items).toHaveLength(1002);
  expect(urls).toEqual([
    "https://api.razorpay.com/v1/settlements/recon/combined?year=2026&month=11&day=6&count=1000&skip=0",
    "https://api.razorpay.com/v1/settlements/recon/combined?year=2026&month=11&day=6&count=1000&skip=1000",
  ]);
  expect(items[0]).toMatchObject({
    entityId: "pay_0",
    amountPaise: 1000,
    feePaise: 24,
    taxPaise: 4,
    creditPaise: 976,
    settled: true,
    settlementId: "setl_1",
    settlementUtr: "UTR1",
  });
});
