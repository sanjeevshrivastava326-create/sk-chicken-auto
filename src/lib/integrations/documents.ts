import { createHmac, timingSafeEqual } from "node:crypto";

// Signed, expiring, read-only document links for customers. The token names one
// document; it grants nothing else. Requires DOCUMENT_LINK_SECRET (>= 32 chars).
export type DocumentKind = "inv" | "stmt" | "rcpt" | "shop";
const secret = () => process.env.DOCUMENT_LINK_SECRET ?? "";
const b64 = (s: string) => Buffer.from(s).toString("base64url");
const mac = (body: string) =>
  createHmac("sha256", secret()).update(body).digest("base64url");
export const documentLinksEnabled = () => secret().length >= 32;
export function documentToken(
  kind: DocumentKind,
  id: string,
  days = kind === "rcpt" ? 90 : kind === "shop" ? 15 : 30,
  now = Date.now(),
) {
  if (!documentLinksEnabled()) return null;
  const body = b64(
    JSON.stringify({ k: kind, id, exp: Math.floor(now / 1000) + days * 86400 }),
  );
  return body + "." + mac(body);
}
export function documentUrl(kind: DocumentKind, id: string) {
  const token = documentToken(kind, id);
  const base = process.env.PUBLIC_APP_URL || process.env.BETTER_AUTH_URL;
  if (!token || !base) return null;
  // Delivery receipts open as a page where the shop can also confirm them;
  // a shop statement opens as a page with its dues and how to pay.
  return kind === "rcpt"
    ? new URL("/r/" + token, base).toString()
    : kind === "shop"
      ? new URL("/s/" + token, base).toString()
      : new URL("/api/public/document?token=" + token, base).toString();
}
export function readDocumentToken(
  token: string,
  now = Date.now(),
): { kind: DocumentKind; id: string } | null {
  if (!documentLinksEnabled() || token.length > 600) return null;
  const [body, signature] = token.split(".");
  if (!body || !signature) return null;
  const a = Buffer.from(signature),
    b = Buffer.from(mac(body));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString()) as {
      k?: string;
      id?: string;
      exp?: number;
    };
    if (
      (p.k !== "inv" && p.k !== "stmt" && p.k !== "rcpt" && p.k !== "shop") ||
      typeof p.id !== "string" ||
      !p.id ||
      typeof p.exp !== "number" ||
      p.exp * 1000 < now
    )
      return null;
    return { kind: p.k, id: p.id };
  } catch {
    return null;
  }
}
