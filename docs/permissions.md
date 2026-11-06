# Phase 3C role additions - 5 November 2026

| Action                                              | Owner                     | Accountant                             | Sales / Driver                                       |
| --------------------------------------------------- | ------------------------- | -------------------------------------- | ---------------------------------------------------- |
| Create own cash/personal expense                    | Yes                       | Yes                                    | Yes; assigned trip only                              |
| Create expense for another employee / bank funding  | Yes                       | Yes                                    | No                                                   |
| Configure category threshold                        | Yes                       | No                                     | No                                                   |
| Approve/reject expense                              | Independent only          | Independent, within category threshold | No                                                   |
| Post approved expense / reimburse / supplier payout | Yes                       | Yes; no own reimbursement approval     | No                                                   |
| Reverse posted financial journal                    | Yes, linked correction    | No                                     | No                                                   |
| Count cash / review / close                         | Independent count; yes    | Independent count; yes                 | No                                                   |
| Authorise closing difference / reopen latest day    | Independent Owner / Owner | No                                     | No                                                   |
| Company financial reports and exports               | Yes                       | Yes                                    | No                                                   |
| Own financial dashboard and evidence                | Yes                       | Yes                                    | Own scoped records; Sales permitted invoice balances |

Checks run at API/service and source-trigger levels; UI visibility is not authorisation. Receipt download requires creator/current paid-by or Owner/Accountant. All roles must have active validated sessions. Existing invoice readiness and historical holds remain enforced. See [implementation](PHASE-3C-IMPLEMENTATION.md).

# Permissions

## Phase 3A financial permissions

| Capability                                 | Owner      | Accountant | Sales              | Driver |
| ------------------------------------------ | ---------- | ---------- | ------------------ | ------ |
| Seller/tax configuration                   | Write/read | Read       | No                 | No     |
| Invoice draft/post/cancel and value credit | Yes        | Yes        | Read invoices only | No     |
| Purchased stock recognition                | Yes        | Yes        | No                 | No     |
| Opening stock recognition / party opening  | Yes        | No         | No                 | No     |
| Journal reversal                           | Yes        | No         | No                 | No     |
| Customer statements / ageing               | Yes        | Yes        | Read               | No     |
| Supplier ledger / trial balance / journals | Yes        | Yes        | No                 | No     |
| Invoice PDF                                | Yes        | Yes        | Yes                | No     |

Active role checks run in API/page/service layers. Sales projections remove item cost and posting cost evidence; financial documents are no-store. Driver-specific payments/cash will be defined in3B, not granted speculatively here. Normal runtime DB access cannot edit journals, delete invoices or create accounts. Financial audit/idempotency history is immutable. Existing operational restrictions below remain in force.

All pages require an active authenticated user. Every read/write API rechecks session/current role; trading writes recheck the active user inside the transaction. Navigation visibility is not authorisation. Anonymous reads/writes return 401, unauthorised actions return 403. Mutation requests also require application Origin and strict JSON validation.

| Capability                           | Owner                               | Sales                                         | Driver                                          | Accountant            |
| ------------------------------------ | ----------------------------------- | --------------------------------------------- | ----------------------------------------------- | --------------------- |
| Live operational dashboard           | All operations                      | Sales/stock counts                            | Own assigned trips/outcomes                     | Operational read view |
| Customers and addresses              | Create/read/update/deactivate       | Create/read/update contacts/addresses         | Only contact/address attached to assigned trips | Read                  |
| Customer credit/terms/status         | Modify                              | Read only                                     | No                                              | Read only             |
| Supplier masters/purchases/receipts  | Modify/post                         | No                                            | No                                              | Read only             |
| Product masters/default rates        | Modify                              | Selling rate/unit read only                   | Assigned line product/unit only                 | Read only             |
| Customer rates                       | Modify with history                 | Read                                          | No                                              | Read only             |
| Draft orders                         | Create/amend/confirm/cancel         | Create/amend/confirm/cancel at effective rate | No                                              | Read only             |
| Confirmed rate override/amend/cancel | Owner approval with reason/version  | No                                            | No                                              | No                    |
| Refresh order reservation            | Yes                                 | Yes                                           | No                                              | No                    |
| Stock quantities/movements           | Read                                | Read                                          | Own loading/outcomes only                       | Read                  |
| Cost valuation/purchase prices       | Read                                | No                                            | No                                              | Read                  |
| Stock adjustment/loss approval       | Yes                                 | No                                            | No                                              | No                    |
| Trip planning/dispatch confirmation  | Yes                                 | No                                            | No                                              | Read only             |
| Delivery confirmation                | Yes, explicit override actor logged | No                                            | Own assigned confirmed loads only               | Read only             |
| Physical return/shortage resolution  | Yes                                 | No                                            | Report outcome only                             | Read only             |
| Audit trail / isolated Phase 1 demo  | Yes                                 | No                                            | No                                              | No                    |

Owner remains the stock-adjustment approver in this release. Accountant has no trading mutation permission. Product units cannot change even for Owner. No role can post negative available stock, silently edit an outcome or bypass conservation rules. Driver requests for another driver's trip return no records or reject mutation.

Canonical command roles and read scopes: src/lib/trading/service.ts. Route/navigation permissions: src/lib/permissions.ts. Safe driver projection: src/lib/trading/queries.ts. Owner/Sales update customer contact fields, but Sales payloads containing financial terms or status are rejected, even when the UI disables those fields.

## Phase 2.1 enforcement

Drivers may report lost quantity but cannot resolve/approve it, post WASTE, alter posted cost, or edit verified discrepancies. Loss remains in TRANSIT until an active Owner verifies it. Owner resolution requires reason, preserves actor/time and is idempotent. Accountant remains read-only for trading. Runtime database identity is independently non-administrative; application roles are still checked server-side on every read/write. Historical driver approval from the original audit remains flagged for independent Owner review, not silently grandfathered as compliant.

## Phase 2.2 review permissions

Owner alone may scan/register historical exceptions or append START/correction/approval/rejection/quarantine decisions. Accountant may read review evidence and billing readiness. Sales/Driver cannot read these review APIs or submit decisions; their existing operational access is preserved. DB checks independently require an active Owner and immutable sequence/history. No application role can classify provenance by editing the registry. Unknown origins remain protected as potentially real. See [Phase 2.2](PHASE-2.2-REMEDIATION.md).

## Phase 3B permissions

Owner/Accountant read company payment reconciliation and custody. Sales records customer collections; Driver records only assigned-customer collections. Sales/Driver read only their own payment/refund/transfer history and custody; authorised customer invoice balances omit costs/profit. They can allocate only their own verified collections and cannot verify funds, approve discrepancies, configure accounts, refund or reverse journals. Digital confirmation requires an independent Owner/Accountant; handover count requires the designated independent recipient. Only independent Owner approves a discrepancy. Owner alone configures bank/denominations, refunds and reverses postings. Deposits are Owner/Accountant-only, independently confirmed. Every API and PDF enforces session and scope; browser navigation is not the security boundary. Evidence references remain in permitted history; no unrestricted evidence file access exists.

## Phase 4A integrations

| Action                                             | Owner | Accountant | Sales / Driver |
| -------------------------------------------------- | ----- | ---------- | -------------- |
| View integrations, links, events, reconciliation   | Yes   | Yes        | No             |
| Create/cancel payment link; post settlement; retry | Yes   | Yes        | No             |
| Gateway refund                                     | Yes   | No         | No             |
| Verify gateway payment manually                    | No    | No         | No             |

The `system-payment-gateway` identity records provider-verified captures/allocations; it has no credentials or sessions (database enforced). Webhooks authenticate by HMAC signature; the worker endpoint by bearer token.

## Phase 4B messaging

| Action                                                        | Owner | Accountant | Sales | Driver |
| ------------------------------------------------------------- | ----- | ---------- | ----- | ------ |
| Configure WhatsApp templates                                  | Yes   | No         | No    | No     |
| Record customer consent/preferences                           | Yes   | Yes        | Yes   | No     |
| View notifications, history; send reminders/statements; retry | Yes   | Yes        | No    | No     |

Meta webhooks authenticate by X-Hub-Signature-256; customer document links by signed, expiring token naming one document.
