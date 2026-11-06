// Server module: reads credentials from the environment. Never import from client components.
import {
  MockProvider,
  RazorpayProvider,
  type PaymentProvider,
  type ReconItem,
} from "./provider";

export type GatewayStatus = {
  provider: "disabled" | "mock" | "razorpay";
  mode: "disabled" | "mock" | "test" | "live";
  keyConfigured: boolean;
  webhookSecretConfigured: boolean;
  liveApproved: boolean;
  problem: string | null;
};

// Status for the health screen. It reports presence, never values.
export function gatewayStatus(): GatewayStatus {
  const p = process.env.PAYMENT_PROVIDER ?? "disabled";
  const key = process.env.RAZORPAY_KEY_ID ?? "";
  const status: GatewayStatus = {
    provider: p === "mock" || p === "razorpay" ? p : "disabled",
    mode: "disabled",
    keyConfigured: Boolean(key && process.env.RAZORPAY_KEY_SECRET),
    webhookSecretConfigured:
      (process.env.RAZORPAY_WEBHOOK_SECRET ?? "").length >= 16,
    liveApproved: process.env.PAYMENT_LIVE_APPROVED === "true",
    problem: null,
  };
  if (status.provider === "mock") status.mode = "mock";
  else if (status.provider === "razorpay") {
    status.mode = key.startsWith("rzp_live_")
      ? "live"
      : key.startsWith("rzp_test_")
        ? "test"
        : "disabled";
    if (!status.keyConfigured || status.mode === "disabled")
      status.problem =
        "Razorpay key ID/secret missing or not a rzp_test_/rzp_live_ key";
    else if (status.mode === "live" && !status.liveApproved)
      status.problem = "Live keys present but live activation is not approved";
  } else status.problem = "Payment gateway disabled (PAYMENT_PROVIDER not set)";
  if (!status.problem && !status.webhookSecretConfigured)
    status.problem = "Webhook secret missing or shorter than 16 characters";
  if (
    process.env.NODE_ENV === "production" &&
    status.provider === "mock" &&
    process.env.ALLOW_MOCK_PROVIDER !== "true"
  )
    status.problem =
      "Mock provider is not permitted in production without ALLOW_MOCK_PROVIDER";
  return status;
}

let recon: ((date: string) => Promise<ReconItem[]>) | null = null;
export function setMockRecon(fn: (date: string) => Promise<ReconItem[]>) {
  recon = fn;
}
export function paymentProvider(): PaymentProvider {
  const s = gatewayStatus();
  if (s.problem) throw new Error("GATEWAY_UNAVAILABLE: " + s.problem);
  if (s.provider === "mock")
    return new MockProvider((d) => (recon ? recon(d) : Promise.resolve([])));
  return new RazorpayProvider(
    process.env.RAZORPAY_KEY_ID!,
    process.env.RAZORPAY_KEY_SECRET!,
    s.mode as "test" | "live",
  );
}
export const webhookSecret = () => process.env.RAZORPAY_WEBHOOK_SECRET ?? "";
