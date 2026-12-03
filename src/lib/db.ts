import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
const create = () =>
  new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.DATABASE_URL,
      options: "-c timezone=UTC",
    }),
  });
const globalDb = globalThis as unknown as { prisma?: PrismaClient };

// Cloudflare Workers forbid using one request's database socket in another
// request, so there each request gets its own client (kept while it runs).
const onWorkers =
  typeof navigator !== "undefined" &&
  navigator.userAgent === "Cloudflare-Workers";
const perRequest = new WeakMap<object, PrismaClient>();
const current = () => {
  const ctx = (
    globalThis as unknown as Record<symbol, { ctx?: object } | undefined>
  )[Symbol.for("__cloudflare-context__")]?.ctx;
  if (!ctx) return create();
  let client = perRequest.get(ctx);
  if (!client) perRequest.set(ctx, (client = create()));
  return client;
};
export const db: PrismaClient = onWorkers
  ? new Proxy({} as PrismaClient, {
      get(_t, key) {
        const client = current();
        const value = Reflect.get(client, key);
        return typeof value === "function" ? value.bind(client) : value;
      },
      has: (_t, key) => key in current(),
    })
  : (globalDb.prisma ??= create());
