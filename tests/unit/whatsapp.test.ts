import { afterEach, expect, it, vi } from "vitest";
import {
  MetaCloudProvider,
  metaSign,
  verifyMetaSignature,
  isRetryableCode,
} from "../../src/lib/integrations/whatsapp/provider";
import { messagingStatus } from "../../src/lib/integrations/whatsapp/config";
import { clean } from "../../src/lib/integrations/whatsapp/messages";
import { normalizePhone } from "../../src/lib/integrations/whatsapp/service";

const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
  vi.unstubAllGlobals();
});

it("WA-UNIT-01 X-Hub-Signature-256 verification over the raw body", () => {
  const raw = '{"object":"whatsapp_business_account","entry":[]}';
  const secret = "unit-app-secret-0123456789";
  const header = metaSign(raw, secret);
  expect(header).toMatch(/^sha256=[0-9a-f]{64}$/);
  expect(verifyMetaSignature(raw, header, secret)).toBe(true);
  expect(verifyMetaSignature(raw + "\n", header, secret)).toBe(false);
  expect(verifyMetaSignature(raw, header.replace("sha256=", ""), secret)).toBe(
    false,
  );
  expect(verifyMetaSignature(raw, header, "other-secret-value-123")).toBe(
    false,
  );
  expect(verifyMetaSignature(raw, header, "")).toBe(false);
});

it("WA-UNIT-02 Cloud API template request matches the documented message shape", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(
        JSON.stringify({
          messaging_product: "whatsapp",
          contacts: [{ input: "919876543210", wa_id: "919876543210" }],
          messages: [{ id: "wamid.ABC" }],
        }),
        { status: 200 },
      );
    }),
  );
  const p = new MetaCloudProvider("token-value", "1234567890", "v24.0", "test");
  const r = await p.sendTemplate({
    to: "919876543210",
    name: "skc_invoice_notification",
    language: "en",
    parameters: ["A", "B"],
    document: { link: "https://example.invalid/doc", filename: "inv.pdf" },
  });
  expect(r.messageId).toBe("wamid.ABC");
  expect(calls[0].url).toBe(
    "https://graph.facebook.com/v24.0/1234567890/messages",
  );
  expect((calls[0].init.headers as Record<string, string>).Authorization).toBe(
    "Bearer token-value",
  );
  expect(JSON.parse(String(calls[0].init.body))).toEqual({
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: "919876543210",
    type: "template",
    template: {
      name: "skc_invoice_notification",
      language: { code: "en" },
      components: [
        {
          type: "header",
          parameters: [
            {
              type: "document",
              document: {
                link: "https://example.invalid/doc",
                filename: "inv.pdf",
              },
            },
          ],
        },
        {
          type: "body",
          parameters: [
            { type: "text", text: "A" },
            { type: "text", text: "B" },
          ],
        },
      ],
    },
  });
});

it("WA-UNIT-03 errors are classified retryable or permanent without exposing the token", async () => {
  const p = new MetaCloudProvider(
    "secret-token-value",
    "1234567890",
    "v24.0",
    "test",
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: { code: 131026, message: "Message undeliverable" },
          }),
          { status: 400 },
        ),
    ),
  );
  await expect(
    p.sendTemplate({ to: "91", name: "x", language: "en", parameters: [] }),
  ).rejects.toMatchObject({ code: "131026", retryable: false });
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: { code: 130429, message: "Rate limit hit" },
          }),
          { status: 400 },
        ),
    ),
  );
  await expect(
    p.sendTemplate({ to: "91", name: "x", language: "en", parameters: [] }),
  ).rejects.toMatchObject({ retryable: true });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new Error("secret-token-value socket");
    }),
  );
  const e = (await p
    .sendTemplate({ to: "91", name: "x", language: "en", parameters: [] })
    .catch((x: Error) => x)) as Error;
  expect(e.message).not.toContain("secret-token-value");
  expect(isRetryableCode("131056")).toBe(true);
  expect(isRetryableCode("132001")).toBe(false);
});

it("WA-UNIT-04 parameters and phone numbers are normalised safely", () => {
  expect(clean("Line1\nLine2\t\tx     y")).toBe("Line1 Line2 x y");
  expect(clean("   ")).toBe("-");
  expect(normalizePhone("98765 43210")).toBe("919876543210");
  expect(normalizePhone("+91-98765-43210")).toBe("919876543210");
  expect(normalizePhone("0044 7700 900123")).toBe("447700900123");
});

it("WA-UNIT-05 live WhatsApp sending is refused without approval and secrets are not reported", () => {
  process.env.WHATSAPP_PROVIDER = "meta";
  process.env.WHATSAPP_MODE = "live";
  process.env.WHATSAPP_ACCESS_TOKEN = "live-token-value";
  process.env.WHATSAPP_PHONE_NUMBER_ID = "1234567890";
  process.env.WHATSAPP_BUSINESS_ACCOUNT_ID = "9876543210";
  process.env.WHATSAPP_APP_SECRET = "app-secret-value-123";
  process.env.WHATSAPP_VERIFY_TOKEN = "verify-token-value-1";
  delete process.env.WHATSAPP_LIVE_APPROVED;
  const s = messagingStatus();
  expect(s.problem).toMatch(/not approved/);
  expect(JSON.stringify(s)).not.toMatch(
    /live-token-value|app-secret-value|verify-token-value/,
  );
  process.env.WHATSAPP_MODE = "test";
  expect(messagingStatus()).toMatchObject({ mode: "test", problem: null });
  delete process.env.WHATSAPP_PROVIDER;
  expect(messagingStatus().provider).toBe("disabled");
});
