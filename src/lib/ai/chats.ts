import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { check } from "@/lib/trading/validation";
import { aiProvider, type AiProvider } from "./provider";
import { askAi } from "./service";
import type { Source } from "./tools";

// Saved Ask AI chats. Each login sees only its own chats. Only questions and
// answers are stored (never the data the tools read), the model gets the last
// few messages for follow-ups, and chats older than 90 days are deleted.

export const KEEP_DAYS = 90;
/** Messages sent back to the model as context for follow-up questions. */
export const CONTEXT_MESSAGES = 10;

export type ChatMessage = {
  id: string;
  role: "user" | "model";
  text: string;
  sources: Source[];
  createdAt: string;
};
export type ChatSummary = { id: string; title: string; updatedAt: string };

const askInput = z
  .object({
    question: z.string().trim().min(2).max(500),
    conversationId: z.string().uuid().nullish(),
  })
  .strict();

/** Deletes this user's chats untouched for longer than KEEP_DAYS. */
export async function purgeOldChats(userId: string, now = new Date()) {
  const cutoff = new Date(now.getTime() - KEEP_DAYS * 86_400_000);
  await db.aiConversation.deleteMany({
    where: { userId, updatedAt: { lt: cutoff } },
  });
}

async function ownChat(userId: string, id: string) {
  const c = await db.aiConversation.findUnique({ where: { id } });
  // Someone else's chat looks the same as a missing one.
  check(c && c.userId === userId, "Chat not found", 404);
  return c;
}

export async function listChats(
  userId: string,
  limit = 30,
): Promise<ChatSummary[]> {
  await purgeOldChats(userId);
  const rows = await db.aiConversation.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    take: limit,
  });
  return rows.map((c) => ({
    id: c.id,
    title: c.title,
    updatedAt: c.updatedAt.toISOString(),
  }));
}

export async function chatMessages(
  userId: string,
  id: string,
): Promise<ChatMessage[]> {
  await ownChat(userId, id);
  const rows = await db.aiMessage.findMany({
    where: { conversationId: id },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((m) => ({
    id: m.id,
    role: m.role as "user" | "model",
    text: m.text,
    sources: (m.sources ?? []) as Source[],
    createdAt: m.createdAt.toISOString(),
  }));
}

export async function deleteChat(userId: string, id: string) {
  await ownChat(userId, id);
  await db.aiConversation.delete({ where: { id } });
}

/**
 * Asks a question inside a saved chat (a new chat when no id is given). The
 * model sees the last CONTEXT_MESSAGES messages so "and yesterday?" works,
 * but always reads fresh figures through its tools. Failed answers are not
 * saved.
 */
export async function askInChat(
  userId: string,
  input: unknown,
  provider: AiProvider | null = aiProvider(),
) {
  const { question, conversationId } = askInput.parse(input);
  const past = conversationId
    ? (await chatMessages(userId, conversationId)).slice(-CONTEXT_MESSAGES)
    : [];
  const result = await askAi(
    userId,
    {
      question,
      history: past.map((m) => ({
        role: m.role,
        text: m.text.slice(0, 4000),
      })),
    },
    provider,
  );
  const now = new Date();
  const id = conversationId ?? randomUUID();
  await db.$transaction(async (tx) => {
    if (conversationId)
      await tx.aiConversation.update({
        where: { id },
        data: { updatedAt: now },
      });
    else
      await tx.aiConversation.create({
        data: {
          id,
          userId,
          title: question.replace(/\s+/g, " ").slice(0, 120),
          createdAt: now,
          updatedAt: now,
        },
      });
    await tx.aiMessage.create({
      data: {
        id: randomUUID(),
        conversationId: id,
        role: "user",
        text: question,
        createdAt: now,
      },
    });
    await tx.aiMessage.create({
      data: {
        id: randomUUID(),
        conversationId: id,
        role: "model",
        text: result.answer.slice(0, 8000),
        sources: result.sources,
        createdAt: new Date(now.getTime() + 1),
      },
    });
  });
  await purgeOldChats(userId, now);
  return { ...result, conversationId: id };
}
