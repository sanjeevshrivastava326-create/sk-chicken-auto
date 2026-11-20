# SK Chicken: simple delivery-receipt flow

The client found the full system (stockist orders, stock, ledgers, journals) too
complex. This version starts at delivery and replaces the paper receipt book.

## People

| Who                | Logs in? | Does                                                                      |
| ------------------ | -------- | ------------------------------------------------------------------------- |
| Owner (client)     | Yes      | Sees everything, sets shop rates, confirms cash handovers, Ask AI         |
| Driver (2 or more) | Yes      | Makes receipts, collects dues, adds expenses, hands over cash             |
| Shop owner         | No       | Signs on the driver's phone, gets the receipt on WhatsApp and confirms it |

## Flow

1. **Receipt at the shop.** The driver picks the shop. The rate is filled in from
   that shop's current rate (each shop has its own rate; the driver can change it
   and the owner sees that it was changed). The driver enters kg (up to 3 decimals).
   Total = kg × rate.
2. **Payment.** Cash, UPI, part cash + part UPI, or pay later. Anything not paid
   becomes the shop's due.
3. **Signature (required).** The shop owner signs with a finger on the driver's
   phone and the receipt is saved.
4. **WhatsApp.** The shop gets the receipt with a **Confirm** button. When the shop
   taps it, the receipt shows "Confirmed by shop". Until Meta approves the template,
   messages are simulated in the app.
5. **Dues paid later.** The driver or owner records a later cash/UPI payment against
   a shop. The shop gets a WhatsApp payment receipt.
6. **Driver expenses.** Petrol, food, toll, repair, other: amount, note and an
   optional photo of the bill. Paid from the driver's collected cash. The owner sees
   all of them.
7. **Cash handover.** The driver hands cash to the owner and records the amount. The
   owner confirms it.
   The owner can also give a driver an advance in the morning.
   Driver's cash in hand = advances + cash collected − expenses − cash handed over
   (confirmed by the owner).

## Screens

**Driver (phone first)**

- Today: my deliveries, kg, cash in hand, and big buttons for New receipt,
  Collect due, Add expense and Hand over cash
- New receipt: shop → kg → rate → payment → signature → done

**Owner**

- Today: total kg, sales, cash, UPI, new dues, and a card per driver (deliveries,
  kg, cash in hand, expenses)
- Receipts: list with filters (date, driver, shop), with detail showing signature
  and WhatsApp status
- Shops: add/edit shop, set rate, dues per shop, shop statement
- Drivers: cash in hand, expenses with photos, handovers to confirm
- Ask AI: answers from receipts, dues, expenses and cash

## What happens to the old modules

The orders, purchases, stock, invoices and ledgers, payments, integrations and
closing screens are hidden from the menu. Their code and data are kept, and
logins, roles, security, audit log, WhatsApp sending and the PDF document links are
reused. They can be switched back on later if the client grows into them.

## Data (new tables)

- `Receipt`: number, shop, driver, date, kg, rate, rateChanged, amount, cash, upi,
  upiRef, due, signature image, signer name, WhatsApp status, confirmedAt,
  cancelled with reason (owner only, never deleted)
- `ShopRate`: shop, rate, from date, set by
- `DuePayment`: shop, collector, cash, upi, upiRef, date
- `DriverExpense`: driver, category, amount, note, optional photo, date
- `DriverCash`: ADVANCE (owner gives the driver cash) or HANDOVER (driver gives
  cash to the owner, counted once the owner confirms it)

Shop dues = receipts − amounts paid on receipts − later payments.

## Modes

`APP_MODE` unset (or `simple`) shows only the delivery book. `APP_MODE=full`
shows every older module as well, with the delivery book alongside. The browser
test suite runs in full mode so the older screens stay covered.
