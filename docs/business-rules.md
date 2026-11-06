# Phase 3C financial rules - 5 November 2026

See [Phase3C implementation](PHASE-3C-IMPLEMENTATION.md) for current policy details. Personal employee expenses create employee payables, not a cash reduction; business-funded approved expenses reduce their actual cash/bank source. Reimbursements reduce payables once. Supplier disbursements cannot exceed chronological recognised AP. Independent approval, current category policy, immutable evidence and linked reversals apply.

Closing uses Asia/Kolkata business dates and signed CASH journal movements. Independent note counts are required for each active custodian. Unresolved differences block closure; only an independent Owner may record an evidenced difference to suspense. Customer receipts never change because of physical shortage. Explicit warning acknowledgement is mandatory. Closed dates block new backdated financial/physical postings; only Owner may reopen the latest closed date, preserving every snapshot.

Profit uses posted SALES minus existing FIFO COGS; operating profit additionally deducts posted OPEX, never purchases twice or advances/deposits as revenue. Provisional warnings cover unrecognised losses/adjustments and accountant policy acceptance. Ageing of supplier recognised costs uses labelled estimated allocation/current terms. Real-world accounting policy and statutory acceptance remain separate from automated tests.

# Business rules

## Phase 3A accounting rules

A draft has no accounting effect. Posting requires a currently verified delivery, active source-cost recognition and remaining authoritative quantity. The server and database enforce these conditions inside one locked transaction; original conflicting KG values are never chosen arbitrarily. New posting evidence freezes quantity, source cost and review IDs. Piece fractions and unsupported tax/registration combinations are rejected.

Recognised purchase cost debits INVENTORY/credits supplier AP; invoicing debits customer AR/credits SALES and configured output tax, then debits COGS/credits INVENTORY. Controlled openings balance against OPENING equity. Credits are value-only and proportionally reverse original tax; they are not returns, receipts or quantity release. Owner reversals use opposite immutable entries and respect dependent invoices/credits. Cost allocations preserve paise residuals. Recognition may be replaced only after reversal and cannot create two active payables for a lot.

No UPI reference, cash receipt, bank movement, expense or period close is implemented in3A. Financial inventory does not yet include all waste/adjustment accounting and is not presented as complete physical stock valuation. Accountant acceptance of tax, opening-balance and recognition policies is required before production. See [full policy](PHASE-3-IMPLEMENTATION.md).

## Units and values

Pieces are whole integers; kg supports three decimal places. Rates and terms use two decimal places. API quantities and money are decimal strings, never binary floating-point calculations. Decimal precision is set to 40 digits and each provisional line value is rounded half up to paise; order values sum these rounded lines. Actual measured kg can accompany a piece load/receipt/delivery, but never converts the product unit. Product unit is immutable; a different unit needs a different product.

Order and purchase costs are provisional operational values, not tax invoices, revenue, receipts or profit. GSTIN format is checked only; statutory validity/tax applicability is not inferred. Opening financial balances are deferred to Phase 3 ledger documents, not master totals.

## Rates and orders

Default product rates change prospectively; customer rates apply by expected delivery date. Customer rates have validity intervals; a new overlapping rate closes/supersedes older overlapping intervals without altering confirmed orders. Earlier replacement of an already scheduled future interval is rejected. Every rate revision stores actor, time, reason and before/after history.

Draft order lines record the selected effective selling rate. Confirmation locks those values. Sales can book/amend drafts at the effective rate; only Owner can override a rate or amend confirmed unshipped demand. Amendments require the expected version and reason, preserve an immutable snapshot, retain voided prior lines and recalculate reservations. Orders with any dispatch plan cannot be amended; cancel a draft plan and use a new order if necessary. This conservative restriction prevents changing referenced loading records.

Booking changes neither physical stock nor reservations. Confirmation reserves up to available stock. Remaining demand is an explicit backorder, not negative inventory. Newly received stock does not silently change priority: use Refresh reservation for the order. Reservation is product-level; FIFO lot allocation occurs at dispatch. No dispatch can borrow another order's reservation.

Order transitions: DRAFT to CONFIRMED; confirmed demand can become PARTIALLY_DISPATCHED or DISPATCHED; delivery outcomes yield PARTIALLY_DELIVERED or DELIVERED. Unresolved shortages yield EXCEPTION. Delivered quantities and unresolved in-transit commitments are subtracted before additional loads, so a returned/lost quantity can be refulfilled without exceeding demand. Cancelled/delivered orders cannot be reconfirmed. Only Owner cancels confirmed/partially fulfilled remaining demand, after in-transit quantities and draft plans are settled. Cancellation releases reservations and retains all history.

## Stock and purchases

Every physical movement is positive quantity from one bucket to another for a specific lot and product. The immutable movement ledger is the source of truth.

| Bucket         | Meaning                                                                                     |
| -------------- | ------------------------------------------------------------------------------------------- |
| EXTERNAL       | Supplier/opening/adjustment counterparty; negative net balance represents net inbound stock |
| WAREHOUSE      | Physically held stock in the warehouse                                                      |
| TRANSIT        | Loaded stock still in driver custody, including unresolved shortages                        |
| RETURN_PENDING | Driver-reported returns not yet physically received/inspected                               |
| DELIVERED      | Stock accepted by customers                                                                 |
| WASTE          | Recorded mortality, damage, wastage or loss                                                 |

Warehouse on hand = inbound movements to WAREHOUSE minus outbound movements from it. Reserved is a subset of warehouse stock. Available = warehouse - outstanding reservations. Physical custody = warehouse + transit + returns pending receipt. Reconciliation difference = net inbound - warehouse - transit - returns pending - delivered - waste. It is a ledger conservation check, not evidence of a manual physical stocktake. Owner adjustments require a documented physical observation/reason.

Draft purchases do not increase stock. Actual goods receipt transfers EXTERNAL to WAREHOUSE, with a unique lot reference and posting identity. Partial receipt requires actual/expected quantities and a reason for mismatch. Cumulative receipt cannot exceed the unreceived purchase amount. Received purchases/receipts cannot be rewritten; use documented stock corrections. A purchase without receipts may be amended with version/reason history. Goods receipt creates no payment or accounting entry.

Stock costs retain actual lot purchase rate. Dispatch/warehouse reductions use FIFO by lot creation time and ID. Warehouse cost report sums immutable allocated movement costs for warehouse stock, not transit stock or realised margin. Opening stock is allowed only before a product's first physical movement. Loss adjustments reduce only available warehouse stock; reserved stock must be released/reallocated by authorised order action first. Negative available stock has no bypass in this phase.

## Dispatch and delivery

Trip planning assigns an active Driver and vehicle and can include many orders. Draft dispatch plans change no physical stock; competing plans are permitted but only a plan with sufficient remaining demand/reservation can confirm. Confirmed dispatch transfers WAREHOUSE to TRANSIT and reduces that order's reservation atomically. Repeated confirmations never move stock twice.

Delivery outcomes must satisfy loaded = delivered + returned + lost + unresolved for each loaded line. Acknowledgement text is required for accepted quantity; reasons are required for every undelivered quantity. This is a typed acknowledgement, not a cryptographic signature, photo or OTP. Both server posting time and optional device capture time are retained. Original outcomes are immutable.

Delivered transfers TRANSIT to DELIVERED; reported return transfers TRANSIT to RETURN_PENDING; reported loss and unresolved shortages remain in TRANSIT and create open exceptions. Only an active Owner can classify these quantities into WASTE or RETURN_PENDING. Owner may classify an unresolved shortage as a pending return or verified loss. Owner physically receives a reported return as saleable into WAREHOUSE or damaged into WASTE; it is never silently available after the driver's report. All classifications/receipts have reasons, actor/time and stock postings. Trip completion means all loaded lines have recorded outcomes; discrepancies can remain open for Owner review.

No cash collection, bank posting or financial settlement occurs. Cash controls are explicitly disabled until Phase 3.

## Phase 2.1 integrity and residual policy

KG quantity is authoritative in its own unit. If an additional measuredWeightKg is entered for a KG receipt, load or delivery, it must equal the actual quantity for that event (delivered quantity for delivery). Pieces remain independent of optional measured kg; there is no conversion.

Each receipt allocates the difference between rounded cumulative received quantity times the agreed purchase-line rate and the previously rounded cumulative amount. Transfers carry proportional remaining lot/bucket cost, rounded half-up to paise, with the last transfer taking the residual. Costs are immutable and follow FIFO quantities through dispatch, delivery, return and verified loss. See PHASE-2.1-REMEDIATION.md for the tiny-lot example. The first migration derives these new cost fields for existing history; original quantities/rates/outcomes remain unchanged.

Completed trips are terminal. Cancel unused drafts and create a new trip for further demand. Cancellation preserves reason/actor/time. Product deactivation requires no open purchase, open order or physical stock. Verified discrepancies and posted purchase/order/load lines are protected at the database boundary. Direct DB reservations/outflows cannot consume unavailable stock.

Two intentionally invalid historical audit fixtures are flagged for review; they are not approved billing inputs. Their disposition remains a Phase 3 readiness blocker. Old immutable operation response JSON is historical evidence; current allocated receipt/movement cost reads are authoritative for valuation.

## Phase 2.2 authoritative source review

Historical corrections never overwrite captured delivery quantities, measured weights, original approvals or movements. Evidence-backed Owner KG reductions move DELIVERED to RETURN_PENDING; physical receipt is a separate operation. Rejected legacy losses move WASTE to unresolved TRANSIT custody. Costs follow the existing lot/bucket residual policy. A hold never removes stock from operational reporting. Original and effective quantities remain distinguishable.

The billing gate checks live and captured exceptions, Owner review state, unresolved custody and net delivered stock. Rejected, unreviewed and fixture-quarantined sources cannot supply an authoritative billing quantity. Future invoicing must call requireInvoiceReadyDelivery inside the posting transaction and reference its authoritative quantity and immutable review. Corrections increasing delivered KG and releasing terminal rejected decisions are deliberately unsupported and remain held. No tax or accounting assumptions were added.

## Phase 3B payment and custody rules

Confirmed receipts credit customer advances; only valid allocations reduce AR. Pending manual UPI/bank entries post nothing. Independent Owner/Accountant confirmation requires external evidence; gateway confirmation remains disabled. Unique references and stable request IDs prevent double collection. Allocations/refunds are bounded by active verified funds and invoice dues; corrections are linked reversals. Denominations must exactly match cash receipts, with nonnegative integer counts. Full-balance handovers reserve custody until independent counting/decision; Owner approves variances into suspense without changing customer credit. Deposits transfer custody through pending-bank clearing and never create revenue. Cash/bank cannot become negative, including by backdated withdrawals. See [state and correction details](PHASE-3-IMPLEMENTATION.md). Physical cash/bank and accountant policy acceptance remain open.

## Phase 4A gateway rules

- Only Owner/Accountant create or cancel payment links; links cannot exceed the posted invoice (or customer) outstanding and one open link per invoice/customer balance is allowed.
- Browser redirects never prove payment. Only signature-verified provider events with payment status `captured` post funds; pending, authorised or failed payments post nothing.
- A capture credits the customer advance via GATEWAY_CLEARING and is allocated to its link invoice up to the open balance; any excess remains an advance.
- Gateway refunds are Owner-only, limited to unallocated verified funds and post Dr ADVANCE / Cr GATEWAY_CLEARING. A provider-failed refund requires Owner review and reversal.
- Settlements post only fully matched provider batches: BANK net, GATEWAY_FEES fee (including GST, provisional policy), GATEWAY_CLEARING cleared. Each provider record settles once.
- Live keys are refused without separate approval; the mock provider is refused under production builds unless explicitly allowed for local testing.

## Phase 4B WhatsApp rules

- Messages go only to a customer's current opted-in number, for message types they have not disabled, using the current APPROVED, active UTILITY template; the database enforces this at the send claim.
- STOP (and similar words) opts the number out immediately; START restores only an earlier consent. Marketing messages are not supported.
- Each business event queues at most one message (deduplication key); a message is claimed once and an uncertain outcome is never resent automatically.
- WhatsApp outages or rejections never change orders, invoices, payments or ledgers.
- Incoming messages are stored for staff follow-up and never create orders.
- Reminders are queued only for overdue posted invoices of opted-in customers, once per invoice per day.
