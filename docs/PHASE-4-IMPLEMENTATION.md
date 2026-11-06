# Phase 4 implementation - external integrations

Started 5 November 2026 from checkpoint `d2e1ea8`. Phase 4A (payment gateway), 4B (WhatsApp) and 4C (combined validation) are implemented and verified with mock providers only; Phase 4 remains INCOMPLETE until provider test modes are executed. Razorpay test-mode verification is **Blocked** because no `rzp_test_` credentials are configured. Live payments are not activated. Executed results: [progress](progress.md), [UAT](UAT-Phase4.md), [evidence](evidence/phase4).

Official documentation checked on 5 November 2026: Razorpay [create standard Payment Link](https://razorpay.com/docs/api/payments/payment-links/create-standard/), [validate webhooks](https://razorpay.com/docs/webhooks/validate-test/), [webhook best practices](https://razorpay.com/docs/webhooks/best-practices/), [Payment Link webhook payloads](https://razorpay.com/docs/webhooks/payloads/payment-links/), [normal refunds](https://razorpay.com/docs/api/refunds/create-normal/) and [settlement recon](https://razorpay.com/docs/api/settlements/fetch-recon/). Facts relied on: amounts in paise (minimum 100), `reference_id` unique and at most 40 characters, `expire_by` at least 15 minutes ahead, HMAC-SHA256 (hex) of the raw body in `X-Razorpay-Signature`, `x-razorpay-event-id` unique per event, at-least-once and unordered delivery, non-2xx or a response slower than 5 seconds is retried for 24 hours, refunds accept `X-Refund-Idempotency`, payment `fee` includes GST and `tax` is the GST part.

## 4A architecture

`src/lib/integrations/payments` holds a provider-neutral `PaymentProvider` interface (`provider.ts`) with `RazorpayProvider` (REST with Basic auth and 10-second timeouts) and `MockProvider` (deterministic, offline, labelled `mock` everywhere). `config.ts` chooses the provider from server environment variables and reports configuration presence only. `service.ts` holds commands, webhook ingestion, event processing and settlement. No new posting subsystem exists: captures, allocations and refunds use the Phase 3B `Payment`, `PaymentDecision`, `PaymentAllocation` and `PaymentRefund` sources, `journal()`/`lines()` and the database recipe `finance_expected_postings`, under the same TradingLock.

| Route                                   | Purpose                                                                       |
| --------------------------------------- | ----------------------------------------------------------------------------- |
| `POST /api/webhooks/razorpay`           | Public provider endpoint; signature-verified raw body; stores then processes  |
| `GET/POST /api/integrations/payments/*` | Owner/Accountant reads and commands (`commands` resource for writes)          |
| `POST /api/integrations/worker`         | Bearer-token scheduler endpoint that retries due events                       |
| `/integrations/[section]`               | Overview/health, payment links, transactions, refunds, reconciliation, events |
| `/pay/return`                           | Informational customer redirect page; never treated as proof of payment       |

## Payment states and accounting

Migration `202611060001_payment_gateway` (additive) adds `PaymentLink`, `PaymentLinkEvent`, `GatewayEvent`, `GatewayEventAttempt`, `GatewayPayment`, `GatewayRefund`, `GatewayRefundEvent`, `GatewaySettlement`, `GatewaySettlementItem`, four state views, ledger accounts `GATEWAY_CLEARING` (asset) and `GATEWAY_FEES` (expense), journal kind `GATEWAY_SETTLE`, and a non-login system identity `system-payment-gateway`. All new tables are insert-only.

| State                         | Source of truth                                                                   | Accounting                                                                               |
| ----------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Initiated (link CREATED)      | Provider API response                                                             | None                                                                                     |
| Pending / authorised / failed | Webhook payment status other than `captured`                                      | None; recorded as link history only                                                      |
| Verified (captured)           | Signature-verified `payment_link.paid` / `partially_paid` with payment `captured` | Dr GATEWAY_CLEARING / Cr ADVANCE (customer)                                              |
| Allocated                     | Automatic for invoice links, min(capture, invoice open)                           | Dr ADVANCE / Cr AR (existing ALLOCATION recipe)                                          |
| Refunded                      | Owner command accepted by provider                                                | Dr ADVANCE / Cr GATEWAY_CLEARING (REFUND, no cash/bank source)                           |
| Settlement pending            | Captured, no settlement item                                                      | Balance remains in GATEWAY_CLEARING                                                      |
| Settlement completed          | Provider recon item matched and posted                                            | Dr BANK net, Dr GATEWAY_FEES fee (incl. GST) / Cr GATEWAY_CLEARING captures less refunds |

Receivables fall only through allocations. A capture beyond the invoice's open balance stays a customer advance (no excess allocation). Settlements touch only BANK, GATEWAY_FEES and GATEWAY_CLEARING, so they never create revenue or change receivables. Reports count gateway captures in verified collections, show `gatewayFees` and `gatewayClearing`, and deduct gateway fees from operating profit (the existing operating-expense category total is unchanged). Treating the GST portion of fees as an expense rather than recoverable input tax is a **provisional policy** pending accountant approval.

Database controls (`gateway_guard`, `gateway_invariants`, updated `payment_source_guard`):

- a GATEWAY payment can be VERIFIED only by the system identity and only with a matching `GatewayPayment` recorded from a stored provider event; manual verification of gateway payments is rejected in the service and the database;
- a gateway capture must match its link's customer, bank account and provider, and its amount must equal the ledger payment;
- payment links must be requested by an active Owner/Accountant and cannot exceed the posted invoice outstanding;
- gateway refunds must have a matching provider refund record and can never use cash or bank sources; non-gateway refunds still require one;
- settlement items are unique per provider record (no double settlement) and settlement totals must equal their items; `net = payments - refunds - fees`;
- the system identity cannot hold credentials or sessions (`Account`/`Session` triggers).

## Webhook processing

1. Rate limit per client address, size limit 1 MB, HMAC-SHA256 verification over the exact raw body with `timingSafeEqual`. Invalid or missing signature returns 401 and stores nothing.
2. The event row is inserted (unique provider + event ID) with a SHA-256 body hash and a **sanitised** payload: contact, email, VPA, card and bank details are discarded; only `skc_` notes are kept. A duplicate event ID returns 200 `duplicate`.
3. 200 is returned only after that insert commits. Processing then runs after the response (`next/server` `after`) inside one locked transaction.
4. Every processing attempt is appended to `GatewayEventAttempt`: PROCESSED, IGNORED, FAILED (retry at 2^n minutes, capped at 6 hours) or DEAD after 8 attempts. `POST /api/integrations/worker` and the staff "Retry processing now" action reprocess due or dead events.
5. Idempotency: capture uniqueness by provider payment ID, deterministic journal request keys, and the global lock. Concurrent deliveries of one capture post exactly once (GW-12). Out-of-order events: a capture for a link not yet committed fails and retries (GW-06); a PAID outcome is never undone by a later expiry/cancel event.

## Setup (credentials never committed or printed)

1. Razorpay Dashboard, Test Mode: generate API keys. Put `RAZORPAY_KEY_ID=rzp_test_...` and `RAZORPAY_KEY_SECRET` in the server's runtime environment (local: ignored `.env`), and set `PAYMENT_PROVIDER=razorpay`.
2. Dashboard > Webhooks: URL `https://<public-host>/api/webhooks/razorpay` (ports 80/443 only), a strong secret (at least 16 characters) copied to `RAZORPAY_WEBHOOK_SECRET`, events `payment_link.paid`, `payment_link.partially_paid`, `payment_link.expired`, `payment_link.cancelled`, `payment.failed`, `refund.processed`, `refund.failed`. Local testing needs a TLS tunnel to the loopback server.
3. Schedule `POST /api/integrations/worker` with `Authorization: Bearer $INTEGRATION_WORKER_TOKEN` (at least 32 characters) every few minutes.
4. Configure the settlement bank account (Owner, Payments > settings) and use it when creating links and posting settlements.
5. Live keys (`rzp_live_`) are refused unless `PAYMENT_LIVE_APPROVED=true`, which requires separate Owner authorisation and is not set. `PAYMENT_PROVIDER=mock` is refused under `next start` unless `ALLOW_MOCK_PROVIDER=true` (local testing only).

## Reconciliation and troubleshooting

- Reconciliation screen: clearing ledger balance must equal unsettled captures less unsettled refunds (difference 0.00). Fetch the provider settlement report for a date; each batch lists items, matches and problems. Only fully matched batches can be posted. Adjustments/transfers are not auto-posted and need accountant handling.
- Event FAILED "Unknown payment link": the link transaction had not committed or belongs to another environment; it retries automatically. DEAD: inspect detail, fix the cause (for example reopen a closed day), then retry manually.
- Refund FAILED at the provider: the refund posting remains; the Owner reviews and reverses that refund journal with the existing reversal command.
- Today closed: captures and refunds dated today are refused by the closed-day guard until the Owner reopens; events retry.
- Provider unavailable: link creation, cancellation and refunds fail with no local record; retry with the same request ID (link references and refund idempotency keys are deterministic).

## Limitations

- Razorpay test-mode and live verification not executed (no credentials). The `findLinkByReference` recovery path and real recon pagination are unit-tested against documented shapes only.
- Fixed-window rate limiting is per process; multi-instance deployments need a shared store.
- Settlement reversal does not release settled items for re-settlement; corrections need accountant handling.
- Mock settlement batches are derived from unsettled mock records and change when new captures arrive (re-fetch before posting).
- The Phase 3B manual `GATEWAY` collection placeholder still records pending entries; these can only be rejected, never verified.

## 4B WhatsApp Business Cloud API

Implemented and verified with the mock provider only. Meta test-mode verification is **Blocked** (no access token, phone number ID or WhatsApp Business Account ID configured). Official Meta documentation checked on 5 November 2026: [webhook endpoint](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint), [status webhook](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/status), [incoming text](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/text), [template fundamentals](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/overview). Facts relied on: the verification GET echoes `hub.challenge` when `hub.verify_token` matches; POSTs carry `X-Hub-Signature-256: sha256=<HMAC-SHA256 of the raw body with the app secret>`; failed deliveries are retried for up to 7 days and may duplicate; statuses `sent`, `delivered`, `read`, `played`, `failed` can arrive out of order; only APPROVED templates can be sent, and templates are the only messages allowed outside the customer-service window. Sends use `POST https://graph.facebook.com/<version>/<PHONE_NUMBER_ID>/messages` with a bearer token and a `template` body (version configurable, default `v24.0`).

Code: `src/lib/integrations/whatsapp` (provider interface with `MetaCloudProvider` and `MockMessagingProvider`, config, message builders, outbox service, queries), `src/lib/integrations/documents.ts` (signed links), routes `GET/POST /api/webhooks/whatsapp`, `/api/integrations/messaging/*` and `GET /api/public/document`. Migrations `202611060002_whatsapp` and `202611060003_whatsapp_template_name` are additive; the second replaces a template-name check that exceeded the PostgreSQL limit of 255 regex repetitions.

### Notification flow

1. Business transactions insert one deduplicated `NotificationOutbox` row (`INSERT ... ON CONFLICT DO NOTHING`) and nothing else: order confirmation, dispatch, delivery, invoice posting, verified cash/UPI/bank payments, gateway captures and new payment links. When WhatsApp is disabled nothing is queued. Messaging failures can never roll back or block posting.
2. Staff actions queue overdue reminders (once per invoice per day, opted-in customers only) and customer statements.
3. The worker (`/api/integrations/worker`, "Send pending now", or after a gateway capture) checks current consent, per-type preferences and an APPROVED, active, current UTILITY template, then builds variables from the source record at send time. The source must belong to the outbox customer.
4. A `SENDING` attempt claims the message under an advisory lock, and only from a queued or retry state, so concurrent workers send once. Outcomes: SENT (with provider message ID), RETRY (2^n minutes, up to 6 hours), DEAD after 6 tries, FAILED (permanent provider code), SKIPPED (consent, template or preference), and UNKNOWN (a claim older than 10 minutes with no outcome; never resent automatically, and a manual resend requires acknowledging the duplicate risk).
5. A database trigger rejects a send claim unless the customer currently consents on that phone and the template is approved and current, even if the service is bypassed.
6. Only real provider sends count toward `WHATSAPP_MAX_PER_MINUTE` (per process).

Templates are Owner-only, versioned and fixed to category UTILITY. Positional variables {{1}}..{{n}}:

| Message               | Variables in order                                                             |
| --------------------- | ------------------------------------------------------------------------------ |
| Order confirmation    | customer_name, order_reference, items (product qty unit @ rate), delivery_date |
| Invoice notification  | customer_name, invoice_number, invoice_amount, due_date, document_link         |
| Payment confirmation  | customer_name, amount, payment_reference, invoice_reference, outstanding       |
| Outstanding reminder  | customer_name, outstanding, invoice_number, due_date, payment_link             |
| Delivery notification | customer_name, order_reference, delivery_status, quantity                      |
| Customer statement    | customer_name, outstanding, open_invoices, statement_link                      |
| Payment link          | customer_name, amount, invoice_reference, payment_link, expires                |

Consent: Owner, Accountant or Sales record opt-in or opt-out with the number and evidence (append-only; Indian 10-digit numbers get country code 91). Inbound STOP, UNSUBSCRIBE or OPT OUT opts out every customer consented on that number; START or SUBSCRIBE restores only an earlier consent for that number. MARKETING templates cannot be configured.

Inbound webhook: signature verified, body hash deduplicated, only events for the configured phone number ID accepted, statuses and messages stored with unique provider IDs, and customers matched by number (ambiguous or unknown numbers are stored unlinked). Free text never creates orders; the AI assistant belongs to Phase 5.

Signed document links: an HMAC-SHA256 token naming one posted invoice or one customer statement, with a 30-day expiry, keyed by `DOCUMENT_LINK_SECRET` (32+ characters), served as a no-store PDF and rate limited. Invoice PDFs are read through the existing invoice projection using the non-login system identity.

### Meta setup (credentials never committed or printed)

1. Create a Meta developer app with the WhatsApp product; note the test phone number ID and WhatsApp Business Account ID; add up to five verified test recipients.
2. Runtime environment: `WHATSAPP_PROVIDER=meta`, `WHATSAPP_MODE=test`, `WHATSAPP_ACCESS_TOKEN` (system-user token), `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `DOCUMENT_LINK_SECRET` and `PUBLIC_APP_URL` (public HTTPS origin).
3. Webhook callback `https://<public-host>/api/webhooks/whatsapp` with the verify token; subscribe to the `messages` field.
4. Create the seven UTILITY templates in WhatsApp Manager using the variable order above. After approval, record each in Integrations > WhatsApp templates (Owner) with evidence.
5. Record customer consent, then use "Send pending now" or the worker. `WHATSAPP_MODE=live` is refused unless `WHATSAPP_LIVE_APPROVED=true`, which needs separate Owner approval and is not set.

Troubleshooting: SKIPPED means missing consent, a disabled message type or no approved template; fix and retry. FAILED with 131026 means the number cannot receive WhatsApp. RETRY or DEAD with 130429 or 131056 means throttling, and the worker retries. UNKNOWN needs a person to confirm with the customer before resending.

### Cancellation rule

Only unpaid (`created`) payment links can be cancelled, matching Razorpay. Partially paid links stay open until paid or expired; a capture that races a cancellation is still posted.

### 4B limitations

- Meta test and live sending, real template approval, real delivery receipts and document-header rendering were not executed (no credentials).
- Rate limits are per process; per-recipient pacing relies on provider 131056 retries.
- Payment confirmation and reminder variables use the balance at send time, not at enqueue time.
- Template approval status is recorded by the Owner; it is not synchronised from Meta automatically.
