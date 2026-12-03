import path from "node:path";

const cloudflare = process.env.CF_BUILD === "1";
const config = {
  ...(cloudflare ? {} : { serverExternalPackages: ["playwright"] }),
  webpack(c, { isServer }) {
    // Cloudflare build only: wrangler bundles Prisma's WebAssembly itself, and
    // there is no browser for the old accounting PDFs (bill PDFs are made on
    // the owner's phone and are not affected).
    if (cloudflare && isServer)
      c.externals = [
        ({ context, request }, cb) =>
          request?.endsWith(".wasm?module")
            ? cb(null, "import " + path.resolve(context, request))
            : request === "playwright"
              ? cb(null, "var {}")
              : cb(),
        ...[c.externals].flat(),
      ];
    return c;
  },
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "same-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(self), geolocation=()",
          },
          {
            key: "Content-Security-Policy",
            value: `default-src 'self'; script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "production" ? "" : " 'unsafe-eval'"}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`,
          },
        ],
      },
    ];
  },
};
export default config;
