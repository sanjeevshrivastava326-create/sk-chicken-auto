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

## Receipt settings, UPI QR and payroll (25 Nov 2026)

- **Settings** (owner): business name, address and phone on top of every receipt; theme colour; extra lines at the bottom; bank details (account name, bank, account number, IFSC) with an on/off switch; the UPI ID of the owner's bank account.
- **UPI QR**: built from the owner's UPI ID with the amount filled in (`upi://pay`). Shown in the receipt form and the Collect due form (button "Show UPI QR to the shop"), and on the receipt and the shop's WhatsApp receipt page for the shop's current due. Money goes straight to the bank account; there is no gateway, so the app does not detect the payment: the driver still marks UPI, and the owner checks the bank statement.
- **Vehicle number**: the owner sets a driver's usual vehicle on the driver page; each receipt copies it and the form lets it be changed for one trip.
- **Staff & salary** (owner): staff with work type, monthly salary and an optional driver login. Everyone is present unless marked absent for a day (absences are counted but do not cut salary, the owner's current rule). Per month: salary + bonus − salary taken − cuts (reason required) − paid = left to pay. Entries are cancelled with a reason, never deleted.

### Client answers (25 Nov 2026)

- Vehicles are shared between drivers: the per-driver vehicle was removed; a receipt has an optional vehicle box.
- Absent days cut a fixed amount per day, set per person ("Cut per absent day"). Everyone works every day; salary is due on the 10th of the next month (the Staff page shows a reminder from the 1st to the 10th while last month is unpaid).
- **Purchases** (`/buy`, owner): chicken bought from a supplier, kg × rate, birds (optional), paid in cash / UPI now or later (shows what is still owed to suppliers). Numbered B00001; cancelled with a reason.
- **Profit & shrinkage** (`/profit`, owner, by month): sales − chicken bought − driver expenses − salary cost = profit. Salary cost is the monthly salary (current month: only the days so far) less absent-day cuts and amounts cut, plus bonuses. Shrinkage = (kg sold − kg bought) ÷ kg bought × 100, for the month and per day. Today shows kg bought and shrinkage for the day. Ask AI also reads purchases and shrinkage.

## Share on WhatsApp (28 Nov 2026)

The owner keeps using his own WhatsApp Business app (chats, voice notes, profile), so automatic sending is off (`WHATSAPP_PROVIDER` disabled; the inbox menu is hidden). Instead:

- **Receipt page:** "Share on WhatsApp" opens his WhatsApp on the shop's chat (`wa.me/<number>?text=…`) with the receipt (kg × rate, paid, credit, total due) and a signed link `/r/<token>` where the shop can view and confirm it. He checks it and taps Send.
- **Shop page:** "Send due reminder" (total due + statement link) and, after Collect due, "Share payment on WhatsApp".
- **Shop statement link** `/s/<token>` (signed, 15 days): the shop's receipts, payments, current due, bank details and UPI QR.
- "Copy message" fallback on every share button.

The automatic WhatsApp code (templates, webhook, inbox) stays in place and can be switched on later with the Meta settings.

## Owner-only use: drivers without a login (28 Nov 2026)

Only the owner uses the app. **Drivers → Add a driver** takes just a name; the owner picks that driver on receipts, expenses, advances and cash. Such drivers have no password and an `@no-login.invalid` address, so they can never sign in. A login stays optional (tick "Give him a login"). On their page the button is "Mark as left / Working again" instead of login on/off. In Staff & salary, adding someone with work "Driver" also adds him as a driver for receipts (tick on by default), so he is entered once.

## Owner's first-week needs (28 Nov 2026)

- **Expenses** (`/costs`): shop and other costs (rent, electricity, water, ice, bags, tools, cleaning, staff tea, vehicle diesel/repair/EMI, phone, licence, bank, CA, donation, **Miscellaneous**, or any name typed), paid by cash/UPI/bank, optional vehicle and bill photo. Counted in Profit as "Shop & other expenses"; driver trip expenses stay on `/trip-expenses`.
- **Attendance history**: everyone is present unless marked absent; Staff & salary shows a week grid (everyone × 7 days, earlier weeks) and each person has a month calendar. Any past day can be corrected by tapping it.
- **Download** (`/export`): receipts, due payments, shop dues, expenses, purchases, salary, attendance, profit, as **PDF** (printable page; "Save as PDF" from the phone's print/share menu) or **Excel** (CSV with ₹ intact; formula-like text neutralised).
- **App feel**: light theme by default; installable app (manifest, iPhone home-screen support, safe areas, 16px inputs so iPhones do not zoom, Android shortcuts, "Install" card on Today). One responsive app for phone and desktop, no separate store apps.

## Bill picture and changing rates (28 Nov 2026)

- **Send bill on WhatsApp** (receipt page): draws the bill in the owner's paper format (business name and address, bill date, party name; Date / No. of birds / Kgs / Rate / Amount; previous balance, payments received (cash / UPI), total balance; UPI ID when set) as a PNG and opens the phone's share sheet (WhatsApp Business → shop → Send). On a computer it downloads the picture and opens the shop's chat. The text message stays as an option.
- **Rates change by shop and day**: a new receipt starts at the newest of the owner's set rate and the rate on that shop's last receipt, with a hint "Last rate for … change it if today's rate is different". The "rate changed" warning is gone.
- **No. of birds** is recorded on receipts (optional) and shown on the receipt, the shop's link, the bill and the receipts download.

## No signature, no links (28 Nov 2026)

At the owner's request: receipts no longer ask for a shop signature or "signed by" (migration `202611280003_signature_optional` drops the database rule; older receipts keep their signatures and still show them). WhatsApp messages carry no links: "Send bill on WhatsApp" sends only the bill picture (caption "SK Chicken – Bill R…"); the text message and due reminder have no links. Tests updated to the new rule: BK-U5, BK-03, BK-10 (receipt saves without a signature; broken signature images, overpayment, date and driver limits still refused) and BK-E1 (no signature step).

## Traders and weekly bills

- **Traders** (menu → Traders): a trader takes chicken for several shops.
  Add the trader, then put his shops under him (or add new shops for him).
  Each delivery is still a normal receipt for that shop.
- **One bill for the trader**: trader page → *Make bill* → This week / Last
  week / any dates → *Send bill on WhatsApp*. The picture lists every
  receipt of all his shops (with the shop name), the old balance, payments
  and the total balance.
- **One payment from the trader**: trader page → *Receive payment*. The
  money is shared across his shops, the shop that owes most first; each
  share is a normal payment (P number) on that shop.
- **Weekly bills** (menu → Weekly bills): every shop or trader with
  "Pays weekly" ticked, with last week's (or this week's) bill ready to
  send. Any shop can also get a bill for any dates from its own page
  (*Weekly bill*).
