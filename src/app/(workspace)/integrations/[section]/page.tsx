import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import {
  GatewayEvents,
  GatewayOverview,
  GatewayReconciliation,
  GatewayRefunds,
  GatewayTransactions,
  PaymentLinks,
} from "@/components/integrations/payments";
import {
  Consent,
  Messages,
  MessagingOverview,
  Notifications,
  Templates,
} from "@/components/integrations/messaging";
import { titleFor } from "@/lib/titles";
import { PageHeader, SectionNav } from "@/ui/kit";
export async function generateMetadata({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  return { title: titleFor((await params).section, "Integrations") };
}

const sections = [
  "overview",
  "payment-links",
  "transactions",
  "refunds",
  "reconciliation",
  "webhook-events",
  "whatsapp-templates",
  "customer-consent",
  "notifications",
  "message-history",
];
// Sales may record customer consent; everything else is Owner/Accountant only.
const salesSections = ["customer-consent"];
export default async function IntegrationsPage({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const user = await requireUser(),
    { section } = await params;
  if (!sections.includes(section)) notFound();
  const admin = ["OWNER", "ACCOUNTANT"].includes(user.role);
  if (!admin && !(user.role === "SALES" && salesSections.includes(section)))
    redirect("/forbidden");
  const visible = admin ? sections : salesSections;
  return (
    <div className="trading-workspace">
      <PageHeader
        eyebrow="Integrations"
        title={"Integrations - " + titleFor(section)}
        description="Payment gateway and WhatsApp. Captures post only from signature-verified events; messages go only to consenting customers with approved templates."
      />
      <SectionNav
        label="Integration sections"
        groups={[
          { label: "Health", items: ["overview"] },
          {
            label: "Payments",
            items: [
              "payment-links",
              "transactions",
              "refunds",
              "reconciliation",
              "webhook-events",
            ],
          },
          {
            label: "WhatsApp",
            items: [
              "whatsapp-templates",
              "customer-consent",
              "notifications",
              "message-history",
            ],
          },
        ]
          .map((g) => ({
            label: g.label,
            items: g.items
              .filter((s) => visible.includes(s))
              .map((s) => ({ href: "/integrations/" + s, label: titleFor(s) })),
          }))
          .filter((g) => g.items.length)}
      />
      {section === "overview" && (
        <>
          <GatewayOverview />
          <MessagingOverview />
        </>
      )}
      {section === "payment-links" && <PaymentLinks role={user.role} />}
      {section === "transactions" && <GatewayTransactions role={user.role} />}
      {section === "refunds" && <GatewayRefunds />}
      {section === "reconciliation" && <GatewayReconciliation />}
      {section === "webhook-events" && <GatewayEvents />}
      {section === "whatsapp-templates" && <Templates role={user.role} />}
      {section === "customer-consent" && <Consent />}
      {section === "notifications" && <Notifications />}
      {section === "message-history" && <Messages />}
    </div>
  );
}
