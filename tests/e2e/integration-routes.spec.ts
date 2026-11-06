import "dotenv/config";
import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { db } from "../../src/lib/db";
import { sample, fin } from "../helpers/finance";
import { initFixture } from "../helpers/historical";
import { documentToken } from "../../src/lib/integrations/documents";
import { sign } from "../../src/lib/integrations/payments/provider";

// Route-level checks with mock providers; no external service is contacted.
const origin = "http://127.0.0.1:3000";
test.beforeAll(initFixture);
test.afterAll(() => db.$disconnect());

test("INT-UI-01 signed document links serve one posted invoice or statement PDF and refuse anything else", async ({
  request,
}) => {
  const f = await sample();
  await f.recognise();
  const posted = await f.draft();
  await fin({ type: "postInvoice", id: posted.id });
  const g = await sample();
  await g.recognise();
  const draft = await g.draft();
  const invoice = await request.get(
    "/api/public/document?token=" + documentToken("inv", posted.id),
  );
  expect(invoice.status()).toBe(200);
  expect(invoice.headers()["content-type"]).toBe("application/pdf");
  expect(invoice.headers()["cache-control"]).toContain("no-store");
  expect((await invoice.body()).subarray(0, 5).toString()).toBe("%PDF-");
  const statement = await request.get(
    "/api/public/document?token=" + documentToken("stmt", f.customer.id),
  );
  expect(statement.status()).toBe(200);
  expect((await statement.body()).subarray(0, 5).toString()).toBe("%PDF-");
  const token = documentToken("inv", posted.id)!;
  expect(
    (
      await request.get(
        "/api/public/document?token=" + token.slice(0, -3) + "abc",
      )
    ).status(),
  ).toBe(404);
  expect(
    (
      await request.get(
        "/api/public/document?token=" + documentToken("inv", posted.id, -1),
      )
    ).status(),
  ).toBe(404);
  expect((await request.get("/api/public/document")).status()).toBe(404);
  expect(
    (
      await request.get(
        "/api/public/document?token=" + documentToken("inv", draft.id),
      )
    ).status(),
  ).toBe(404);
});

test("INT-UI-02 worker requires its bearer token; webhook route acknowledges duplicates; return page never claims payment", async ({
  request,
  page,
}) => {
  expect(
    (
      await request.post("/api/integrations/worker", {
        headers: {
          authorization: "Bearer wrong-token-value-that-is-long-enough",
        },
      })
    ).status(),
  ).toBe(401);
  const worker = await request.post("/api/integrations/worker", {
    headers: {
      authorization: "Bearer " + process.env.INTEGRATION_WORKER_TOKEN,
    },
  });
  expect(worker.status()).toBe(200);
  const body = await worker.json();
  expect(Array.isArray(body.gateway)).toBe(true);
  expect(Array.isArray(body.whatsapp)).toBe(true);
  const raw = JSON.stringify({
    entity: "event",
    event: "payment.captured",
    payload: {},
    created_at: 1,
  });
  const headers = {
    "content-type": "application/json",
    "x-razorpay-signature": sign(raw, process.env.RAZORPAY_WEBHOOK_SECRET!),
    "x-razorpay-event-id": "evt_" + randomUUID().replaceAll("-", ""),
  };
  const first = await fetch(origin + "/api/webhooks/razorpay", {
    method: "POST",
    headers,
    body: raw,
  });
  expect(first.status).toBe(200);
  const second = await fetch(origin + "/api/webhooks/razorpay", {
    method: "POST",
    headers,
    body: raw,
  });
  expect(second.status).toBe(200);
  expect(await second.json()).toMatchObject({ duplicate: true });
  expect((await fetch(origin + "/api/webhooks/razorpay")).status).toBe(405);
  await page.goto("/pay/return?razorpay_payment_link_status=paid");
  await expect(
    page.getByText("being confirmed with the payment provider"),
  ).toBeVisible();
  await expect(page.getByText(/payment (successful|received)/i)).toHaveCount(0);
});
