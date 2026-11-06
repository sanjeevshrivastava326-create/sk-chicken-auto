// Server module: reads WhatsApp credentials from the environment. Never import from client components.
import {
  MetaCloudProvider,
  MockMessagingProvider,
  type MessagingProvider,
} from "./provider";

export type MessagingStatus = {
  provider: "disabled" | "mock" | "meta";
  mode: "disabled" | "mock" | "test" | "live";
  tokenConfigured: boolean;
  phoneNumberConfigured: boolean;
  businessAccountConfigured: boolean;
  appSecretConfigured: boolean;
  verifyTokenConfigured: boolean;
  documentLinksConfigured: boolean;
  liveApproved: boolean;
  graphVersion: string;
  problem: string | null;
};
// Reports presence only; never values.
export function messagingStatus(): MessagingStatus {
  const p = process.env.WHATSAPP_PROVIDER ?? "disabled";
  const s: MessagingStatus = {
    provider: p === "mock" || p === "meta" ? p : "disabled",
    mode: "disabled",
    tokenConfigured: !!process.env.WHATSAPP_ACCESS_TOKEN,
    phoneNumberConfigured: /^\d{5,30}$/.test(
      process.env.WHATSAPP_PHONE_NUMBER_ID ?? "",
    ),
    businessAccountConfigured: /^\d{5,30}$/.test(
      process.env.WHATSAPP_BUSINESS_ACCOUNT_ID ?? "",
    ),
    appSecretConfigured: (process.env.WHATSAPP_APP_SECRET ?? "").length >= 16,
    verifyTokenConfigured:
      (process.env.WHATSAPP_VERIFY_TOKEN ?? "").length >= 16,
    documentLinksConfigured:
      (process.env.DOCUMENT_LINK_SECRET ?? "").length >= 32,
    liveApproved: process.env.WHATSAPP_LIVE_APPROVED === "true",
    graphVersion: /^v\d{2}\.\d$/.test(process.env.WHATSAPP_GRAPH_VERSION ?? "")
      ? process.env.WHATSAPP_GRAPH_VERSION!
      : "v24.0",
    problem: null,
  };
  if (s.provider === "mock") s.mode = "mock";
  else if (s.provider === "meta") {
    s.mode = process.env.WHATSAPP_MODE === "live" ? "live" : "test";
    if (
      !s.tokenConfigured ||
      !s.phoneNumberConfigured ||
      !s.businessAccountConfigured
    )
      s.problem =
        "Meta access token, phone number ID or business account ID missing";
    else if (s.mode === "live" && !s.liveApproved)
      s.problem = "Live WhatsApp sending is not approved";
  } else s.problem = "WhatsApp disabled (WHATSAPP_PROVIDER not set)";
  if (!s.problem && (!s.appSecretConfigured || !s.verifyTokenConfigured))
    s.problem = "Webhook app secret or verify token missing (16+ characters)";
  if (
    process.env.NODE_ENV === "production" &&
    s.provider === "mock" &&
    process.env.ALLOW_MOCK_PROVIDER !== "true"
  )
    s.problem =
      "Mock provider is not permitted in production without ALLOW_MOCK_PROVIDER";
  return s;
}
export const messagingEnabled = () => messagingStatus().provider !== "disabled";
export function messagingProvider(): MessagingProvider {
  const s = messagingStatus();
  if (s.problem) throw new Error("MESSAGING_UNAVAILABLE: " + s.problem);
  if (s.provider === "mock") return new MockMessagingProvider();
  return new MetaCloudProvider(
    process.env.WHATSAPP_ACCESS_TOKEN!,
    process.env.WHATSAPP_PHONE_NUMBER_ID!,
    s.graphVersion,
    s.mode as "test" | "live",
  );
}
export const appSecret = () => process.env.WHATSAPP_APP_SECRET ?? "";
export const verifyToken = () => process.env.WHATSAPP_VERIFY_TOKEN ?? "";
export const configuredPhoneNumberId = () =>
  process.env.WHATSAPP_PHONE_NUMBER_ID ??
  (messagingStatus().provider === "mock" ? "mock-phone-number" : "");
export const sendsPerMinute = () =>
  Math.min(
    Math.max(Number(process.env.WHATSAPP_MAX_PER_MINUTE ?? 60) || 60, 1),
    600,
  );
