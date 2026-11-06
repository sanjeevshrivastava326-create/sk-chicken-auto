# Phase 4 external verification checklist (Owner)

6 November 2026. Everything that can be verified without external accounts has passed (see [UAT](UAT-Phase4.md) and [results](evidence/phase4/test-results.json)). The items below need the Owner. **Never send secrets by chat or email, and never commit them.** Put them only in the server's runtime environment (local: the ignored `.env`), then tell the developer they are in place.

## A. Shared prerequisites

| #   | Item                                                                                                                                       | Why                                                           |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| A1  | Public HTTPS address that reaches the app (production domain, or a TLS tunnel such as Cloudflare Tunnel/ngrok to the local server)         | Razorpay and Meta can only call public HTTPS URLs on port 443 |
| A2  | Set `PUBLIC_APP_URL=https://<that address>`                                                                                                | Customer links in WhatsApp messages                           |
| A3  | Generate `DOCUMENT_LINK_SECRET` (random, 32+ characters) and `INTEGRATION_WORKER_TOKEN` (random, 32+ characters)                           | Signed invoice/statement links; retry scheduler               |
| A4  | Schedule `POST https://<address>/api/integrations/worker` with header `Authorization: Bearer <INTEGRATION_WORKER_TOKEN>` every 2-5 minutes | Retries failed events and sends queued messages               |
| A5  | Remove `ALLOW_MOCK_PROVIDER` from any deployed environment                                                                                 | Mock providers must not run outside local testing             |

## B. Razorpay test mode (unblocks UAT P4-R01 to P4-R06)

| #   | Owner action                                                                                                                                                                                                                                                                                    | Setting                                                                                |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| B1  | Razorpay account with **Test Mode** enabled (live KYC not needed for testing)                                                                                                                                                                                                                   | -                                                                                      |
| B2  | Dashboard > Account & Settings > API Keys (Test Mode) > generate key                                                                                                                                                                                                                            | `RAZORPAY_KEY_ID=rzp_test_...`, `RAZORPAY_KEY_SECRET=...`, `PAYMENT_PROVIDER=razorpay` |
| B3  | Dashboard > Webhooks (Test Mode) > add `https://<address>/api/webhooks/razorpay` with a new strong secret (16+ characters); events: `payment_link.paid`, `payment_link.partially_paid`, `payment_link.expired`, `payment_link.cancelled`, `payment.failed`, `refund.processed`, `refund.failed` | `RAZORPAY_WEBHOOK_SECRET=...`                                                          |
| B4  | Optional customer redirect after payment (informational only)                                                                                                                                                                                                                                   | `PAYMENT_CALLBACK_URL=https://<address>/pay/return`                                    |
| B5  | Confirm the settlement bank account exists in SK Chicken (Payments > settings, Owner)                                                                                                                                                                                                           | Masked reference only                                                                  |
| B6  | Keep `PAYMENT_LIVE_APPROVED` unset                                                                                                                                                                                                                                                              | Live keys are refused                                                                  |

Test mode allows at most 30 Payment Links per business and does not support UPI Payment Links, so P4-R tests use card/netbanking test instruments.

## C. Meta WhatsApp test number (unblocks UAT P4-W01 to P4-W05)

| #   | Owner action                                                                                                                                                       | Setting                                                            |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| C1  | Meta Business portfolio and a Meta developer app with the WhatsApp product                                                                                         | -                                                                  |
| C2  | From WhatsApp > API Setup: the test **phone number ID** and **WhatsApp Business Account ID**                                                                       | `WHATSAPP_PHONE_NUMBER_ID=...`, `WHATSAPP_BUSINESS_ACCOUNT_ID=...` |
| C3  | System-user access token with `whatsapp_business_messaging` and `whatsapp_business_management` permissions (not the 24-hour temporary token)                       | `WHATSAPP_ACCESS_TOKEN=...`                                        |
| C4  | App Settings > Basic > App secret                                                                                                                                  | `WHATSAPP_APP_SECRET=...`                                          |
| C5  | Choose a verify token (random, 16+ characters); configure webhook callback `https://<address>/api/webhooks/whatsapp` with it and subscribe to the `messages` field | `WHATSAPP_VERIFY_TOKEN=...`                                        |
| C6  | Add up to five test recipient phone numbers (staff phones) in API Setup and verify them                                                                            | Test customers' consent uses these numbers                         |
| C7  | Create seven **Utility** templates in WhatsApp Manager, language English, with body variables in exactly this order, and wait for approval                         | See table below                                                    |
| C8  | Set `WHATSAPP_PROVIDER=meta`, `WHATSAPP_MODE=test`; keep `WHATSAPP_LIVE_APPROVED` unset                                                                            | Live sending refused                                               |
| C9  | After approval, record each template in SK Chicken > Integrations > WhatsApp templates (Owner) with the Meta template ID as evidence                               | Unapproved templates are never used                                |

| Template              | Body variables {{1}}..{{n}}                                              |
| --------------------- | ------------------------------------------------------------------------ |
| Order confirmation    | customer name, order reference, items, delivery date                     |
| Invoice notification  | customer name, invoice number, invoice amount, due date, document link   |
| Payment confirmation  | customer name, amount, payment reference, invoice reference, outstanding |
| Outstanding reminder  | customer name, outstanding, invoice number, due date, payment link       |
| Delivery notification | customer name, order reference, delivery status, quantity                |
| Customer statement    | customer name, outstanding, open invoices, statement link                |
| Payment link          | customer name, amount, invoice reference, payment link, expires          |

## D. Approvals and decisions (Owner/accountant)

| #   | Decision                                                                                                                            | Status                                               |
| --- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| D1  | Authorise executing provider test-mode tests with synthetic customers and staff test phones                                         | Needed before P4-R/P4-W                              |
| D2  | Accountant approval of gateway fee and GST-on-fee treatment (currently expensed, provisional)                                       | Pending                                              |
| D3  | Customer consent wording and how consent evidence is captured                                                                       | Pending                                              |
| D4  | Live activation (`PAYMENT_LIVE_APPROVED`, `WHATSAPP_LIVE_APPROVED`, Razorpay live KYC, Meta business verification and display name) | Separate later approval; not part of Phase 4 testing |

## After credentials are in place

The developer restarts the app, checks Integrations > Overview (both providers show test mode with no problem), runs P4-R01 to P4-R06 and P4-W01 to P4-W05, records the results in UAT and reruns the full regression.
