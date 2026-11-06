// Browser tab titles: "Page name · SK Chicken" (the suffix comes from the root layout template).
const words: Record<string, string> = {
  deliveries: "Trips and dispatch",
  "delivery-history": "Delivery history",
  exceptions: "Exception review",
  accounts: "Accounts",
  movements: "Stock movements",
  stock: "Stock",
  "customer-ledger": "Customer ledger",
  "supplier-ledger": "Supplier ledger",
  "inventory-recognition": "Inventory recognition",
  "trial-balance": "Trial balance",
  "billing-settings": "Billing settings",
  "cash-count": "Cash count",
  "supplier-payments": "Supplier payments",
  "payment-links": "Payment links",
  "webhook-events": "Webhook events",
  "whatsapp-templates": "WhatsApp templates",
  "customer-consent": "Customer consent",
  "message-history": "Message history",
};
export function titleFor(section: string, area?: string) {
  const name =
    words[section] ??
    section.replaceAll("-", " ").replace(/^./, (c) => c.toUpperCase());
  return area ? `${name} · ${area}` : name;
}
