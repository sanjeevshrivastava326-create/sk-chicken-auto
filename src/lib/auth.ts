import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { db } from "./db";
export const auth = betterAuth({
  appName: "SK Chicken",
  baseURL: process.env.BETTER_AUTH_URL,
  secret: process.env.BETTER_AUTH_SECRET,
  database: prismaAdapter(db, { provider: "postgresql", transaction: true }),
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    minPasswordLength: 12,
    maxPasswordLength: 128,
  },
  user: {
    additionalFields: {
      role: { type: "string", defaultValue: "SALES", input: false },
      active: { type: "boolean", defaultValue: true, input: false },
    },
  },
  session: {
    expiresIn: 60 * 60 * 8,
    updateAge: 60 * 30,
    cookieCache: { enabled: false },
  },
  rateLimit: {
    enabled: true,
    storage: "database",
    window: 60,
    max: 100,
    customRules: { "/sign-in/email": { window: 60, max: 5 } },
  },
  // Rate limits per phone, not one shared bucket. Render sits behind
  // Cloudflare, which sets these single-value headers itself; X-Forwarded-For
  // is left out because Render keeps whatever the client sent in it (spoofable).
  // If neither header arrives, Better Auth falls back to the shared bucket.
  advanced: {
    ipAddress: { ipAddressHeaders: ["true-client-ip", "cf-connecting-ip"] },
  },
  databaseHooks: {
    session: {
      create: {
        before: async (session) => {
          const user = await db.user.findUnique({
            where: { id: session.userId },
          });
          if (!user?.active) return false;
          return { data: session };
        },
        after: async (session) => {
          await db.auditLog.create({
            data: {
              actorId: session.userId,
              action: "AUTH_SIGN_IN",
              entityType: "Session",
              entityId: session.id,
              requestId: `signin:${session.id}`,
            },
          });
        },
      },
      delete: {
        after: async (session) => {
          await db.auditLog.create({
            data: {
              actorId: session.userId,
              action: "AUTH_SIGN_OUT",
              entityType: "Session",
              entityId: session.id,
              requestId: `signout:${session.id}`,
            },
          });
        },
      },
    },
  },
  plugins: [nextCookies()],
});
