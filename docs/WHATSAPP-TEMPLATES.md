# WhatsApp templates (copy and paste)

Create these 8 templates in **WhatsApp Manager → Message templates → Create template**. For every template choose:

- **Category:** Utility
- **Type:** Default
- **Name:** exactly as shown (lowercase, underscores)
- **Language:** English (`en`)

Paste the body exactly; the `{{n}}` numbers must stay in this order because SK Chicken fills them in that order. Meta asks for a sample value for each variable: use the samples given. Header, footer and buttons are optional; leave them empty.

After a template shows **Active / Approved**, open SK Chicken → Integrations → WhatsApp templates (Owner) and record it with the same name, language `en`, and the Meta template ID as evidence.

## 1. skc_order_confirmation (Order confirmation)

```
Hello {{1}}, your SK Chicken order {{2}} is confirmed. Items: {{3}}. Delivery date: {{4}}. Thank you for ordering with us.
```

Samples: `Hotel Annapurna` · `ORD-1024` · `Curry Cut 25 kg` · `18 Nov 2026`

## 2. skc_invoice_notification (Invoice notification)

```
Hello {{1}}, your SK Chicken bill {{2}} for {{3}} is ready. Please pay by {{4}}. View or download the bill here: {{5}} Thank you.
```

Samples: `Hotel Annapurna` · `SKC-0012` · `INR 6,000.00` · `25 Nov 2026` · `https://example.com/doc/abc`

## 3. skc_payment_confirmation (Payment confirmation)

```
Hello {{1}}, we have received your payment of {{2}} (reference {{3}}) against {{4}}. Balance still due: {{5}}. Thank you for your payment.
```

Samples: `Hotel Annapurna` · `INR 6,000.00` · `PAY-778` · `SKC-0012` · `INR 0.00`

## 4. skc_outstanding_reminder (Outstanding reminder)

```
Hello {{1}}, a friendly reminder from SK Chicken: {{2}} is due on bill {{3}} (due date {{4}}). You can pay online here: {{5}} Please ignore this if you have already paid.
```

Samples: `Hotel Annapurna` · `INR 6,000.00` · `SKC-0012` · `25 Nov 2026` · `https://example.com/pay/abc`

## 5. skc_delivery_notification (Delivery notification)

```
Hello {{1}}, update on your SK Chicken order {{2}}: {{3}}. Quantity delivered: {{4}}. Thank you.
```

Samples: `Hotel Annapurna` · `ORD-1024` · `Delivered` · `25 kg`

## 6. skc_customer_statement (Customer statement)

```
Hello {{1}}, your SK Chicken account balance is {{2}} across {{3}} open bills. View your full statement here: {{4}} Thank you.
```

Samples: `Hotel Annapurna` · `INR 12,000.00` · `2` · `https://example.com/doc/xyz`

## 7. skc_payment_link (Payment link)

```
Hello {{1}}, please pay {{2}} for {{3}} securely using this link: {{4}} The link is valid until {{5}}. Thank you.
```

Samples: `Hotel Annapurna` · `INR 6,000.00` · `SKC-0012` · `https://example.com/pay/abc` · `20 Nov 2026`

## 8. skc_delivery_receipt (Delivery receipt)

Sent to the shop right after the driver saves a signed receipt. Add one **Quick reply** button with the text `Confirm receipt`: tapping it (or replying OK / Confirm) marks the receipt as confirmed by the shop. The link opens the receipt, where the shop can also confirm it.

```
Hello {{1}}, SK Chicken delivery receipt {{2}}: {{3}}. Paid: {{4}}. Your total due now: {{5}}. View and confirm the receipt here: {{6}} If anything is wrong, reply to this message.
```

Samples: `Al Noor Chicken Centre` · `R00012 (2026-11-20)` · `12.5 kg x INR 185.00 = INR 2312.50` · `Cash INR 1000.00, UPI INR 1000.00` · `INR 312.50` · `https://example.com/r/abc`

Due payments collected later reuse **skc_payment_confirmation** (template 3), with "Previous dues" in place of the bill number.
