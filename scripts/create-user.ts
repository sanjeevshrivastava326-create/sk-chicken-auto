import "dotenv/config";
import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { z } from "zod";
import { db } from "../src/lib/db";
import { roles } from "../src/lib/permissions";
export async function createUser(input: unknown) {
  const value = z
    .object({
      name: z.string().trim().min(1).max(100),
      email: z.email().toLowerCase(),
      password: z.string().min(12).max(128),
      role: z.enum(roles),
    })
    .parse(input);
  const id = randomUUID();
  const password = await hashPassword(value.password);
  return db.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        id,
        name: value.name,
        email: value.email,
        role: value.role,
        emailVerified: true,
      },
    });
    await tx.account.create({
      data: {
        id: randomUUID(),
        accountId: id,
        providerId: "credential",
        userId: id,
        password,
      },
    });
    await tx.auditLog.create({
      data: {
        actorId: id,
        action: "USER_PROVISIONED",
        entityType: "User",
        entityId: id,
        requestId: randomUUID(),
      },
    });
    return user;
  });
}
if (process.argv[2] === "create-user") {
  try {
    await createUser({
      name: process.env.NEW_USER_NAME,
      email: process.env.NEW_USER_EMAIL,
      password: process.env.NEW_USER_PASSWORD,
      role: process.env.NEW_USER_ROLE,
    });
    console.log("User provisioned.");
  } finally {
    await db.$disconnect();
  }
}
