import { randomUUID, createHmac, timingSafeEqual } from "node:crypto";

export type TemplateSend = {
  to: string;
  name: string;
  language: string;
  parameters: string[];
  document?: { link: string; filename: string };
};
export interface MessagingProvider {
  readonly name: "mock" | "meta";
  readonly mode: "mock" | "test" | "live";
  sendTemplate(i: TemplateSend): Promise<{ messageId: string }>;
  /** Free text, allowed only within 24 hours of the customer's last message. */
  sendText(to: string, body: string): Promise<{ messageId: string }>;
  /** Downloads a photo / voice note / document a customer sent. */
  fetchMedia(
    mediaId: string,
  ): Promise<{ bytes: ArrayBuffer; mimeType: string }>;
}
// retryable: temporary outage/throttling; otherwise the request will not succeed as-is.
export class MessagingError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  constructor(message: string, code: string, retryable: boolean) {
    super(message);
    this.code = code;
    this.retryable = retryable;
    this.name = "MessagingError";
  }
}
// Meta throttling/temporary codes: 4 app rate, 80007 WABA rate, 130429 throughput,
// 131056 pair rate, 131000 generic, 131016 service unavailable, 133004 server unavailable.
const RETRYABLE = new Set([
  "4",
  "80007",
  "130429",
  "131000",
  "131016",
  "131056",
  "133004",
]);
export const isRetryableCode = (code: string) => RETRYABLE.has(code);

// Meta signs the raw body with the app secret: X-Hub-Signature-256: sha256=<hex>.
export function verifyMetaSignature(
  raw: string,
  header: string,
  secret: string,
) {
  const m = /^sha256=([0-9a-f]{64})$/i.exec(header);
  if (!secret || !m) return false;
  const expected = createHmac("sha256", secret).update(raw, "utf8").digest();
  const given = Buffer.from(m[1], "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}
export const metaSign = (raw: string, secret: string) =>
  "sha256=" + createHmac("sha256", secret).update(raw, "utf8").digest("hex");

export class MetaCloudProvider implements MessagingProvider {
  readonly name = "meta" as const;
  private token: string;
  private phoneNumberId: string;
  private version: string;
  readonly mode: "test" | "live";
  constructor(
    token: string,
    phoneNumberId: string,
    version: string,
    mode: "test" | "live",
  ) {
    this.token = token;
    this.phoneNumberId = phoneNumberId;
    this.version = version;
    this.mode = mode;
  }
  async sendTemplate(i: TemplateSend) {
    const components: unknown[] = [];
    if (i.document)
      components.push({
        type: "header",
        parameters: [
          {
            type: "document",
            document: { link: i.document.link, filename: i.document.filename },
          },
        ],
      });
    if (i.parameters.length)
      components.push({
        type: "body",
        parameters: i.parameters.map((text) => ({ type: "text", text })),
      });
    return this.post({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: i.to,
      type: "template",
      template: {
        name: i.name,
        language: { code: i.language },
        components,
      },
    });
  }
  async sendText(to: string, body: string) {
    return this.post({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "text",
      text: { preview_url: false, body },
    });
  }
  async fetchMedia(mediaId: string) {
    const auth = { Authorization: "Bearer " + this.token };
    try {
      const meta = await fetch(
        `https://graph.facebook.com/${this.version}/${encodeURIComponent(mediaId)}`,
        { headers: auth, signal: AbortSignal.timeout(10000) },
      );
      const info = (await meta.json().catch(() => ({}))) as {
        url?: string;
        mime_type?: string;
      };
      // Media URLs are only ever on Meta's own hosts.
      if (
        !meta.ok ||
        !info.url ||
        !/^https:\/\/[a-z0-9.-]+\.(fbsbx|facebook|whatsapp)\.(com|net)\//.test(
          info.url,
        )
      )
        throw new MessagingError("Media not available", "MEDIA", false);
      const file = await fetch(info.url, {
        headers: auth,
        signal: AbortSignal.timeout(20000),
      });
      if (!file.ok)
        throw new MessagingError("Media not available", "MEDIA", false);
      return {
        bytes: await file.arrayBuffer(),
        mimeType:
          info.mime_type ??
          file.headers.get("content-type") ??
          "application/octet-stream",
      };
    } catch (e) {
      if (e instanceof MessagingError) throw e;
      throw new MessagingError("WhatsApp API unreachable", "NETWORK", true);
    }
  }
  private async post(payload: unknown) {
    let res: Response;
    try {
      res = await fetch(
        `https://graph.facebook.com/${this.version}/${encodeURIComponent(this.phoneNumberId)}/messages`,
        {
          method: "POST",
          headers: {
            Authorization: "Bearer " + this.token,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(10000),
        },
      );
    } catch {
      throw new MessagingError("WhatsApp API unreachable", "NETWORK", true);
    }
    const data = (await res.json().catch(() => ({}))) as {
      messages?: { id?: string }[];
      error?: { code?: number; message?: string };
    };
    if (!res.ok || !data.messages?.[0]?.id) {
      const code = String(data.error?.code ?? res.status);
      throw new MessagingError(
        String(
          data.error?.message ?? "WhatsApp API rejected the message",
        ).slice(0, 200),
        code,
        res.status >= 500 || res.status === 429 || isRetryableCode(code),
      );
    }
    return { messageId: data.messages[0].id };
  }
}

// Offline provider for automated tests; never contacts Meta.
export class MockMessagingProvider implements MessagingProvider {
  readonly name = "mock" as const;
  readonly mode = "mock" as const;
  async sendTemplate(i: TemplateSend) {
    if (process.env.MOCK_WHATSAPP_DOWN === "true")
      throw new MessagingError("Mock WhatsApp unavailable", "131016", true);
    const code = process.env.MOCK_WHATSAPP_FAIL_CODE;
    if (code)
      throw new MessagingError(
        "Mock rejection " + code,
        code,
        isRetryableCode(code),
      );
    if (!/^[1-9]\d{7,14}$/.test(i.to))
      throw new MessagingError("Invalid recipient", "131026", false);
    return { messageId: "wamid.mock" + randomUUID().replaceAll("-", "") };
  }
  async sendText(to: string, body: string) {
    if (process.env.MOCK_WHATSAPP_DOWN === "true")
      throw new MessagingError("Mock WhatsApp unavailable", "131016", true);
    if (!/^[1-9]\d{7,14}$/.test(to))
      throw new MessagingError("Invalid recipient", "131026", false);
    if (!body.trim()) throw new MessagingError("Empty message", "100", false);
    return { messageId: "wamid.mock" + randomUUID().replaceAll("-", "") };
  }
  async fetchMedia(): Promise<{ bytes: ArrayBuffer; mimeType: string }> {
    // Demo / tests: a tiny grey PNG stands in for any photo.
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mN89x8AAuEB74Y0o2cAAAAASUVORK5CYII=",
      "base64",
    );
    return {
      bytes: png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength),
      mimeType: "image/png",
    };
  }
}
