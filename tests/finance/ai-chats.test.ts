import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "../../src/lib/db";
import { initFixture, owner, driver } from "../helpers/historical";
import {
  askInChat,
  chatMessages,
  CONTEXT_MESSAGES,
  deleteChat,
  listChats,
  purgeOldChats,
} from "../../src/lib/ai/chats";
import type { AiProvider, Turn } from "../../src/lib/ai/provider";
import { resetRateLimit } from "../../src/lib/ai/service";
beforeAll(initFixture);
beforeEach(() => resetRateLimit());
afterAll(() => db.$disconnect());

// Answers with a fixed text and records what the model was sent.
function recorder(answer = "Sales today: ₹100.00") {
  const seen: Turn[][] = [];
  const provider: AiProvider = {
    async generate({ contents }) {
      seen.push(structuredClone(contents));
      return [{ text: answer }];
    },
  };
  return { provider, seen };
}

it("AI-C1 a question starts a saved chat; follow-ups get the earlier messages", async () => {
  const { provider, seen } = recorder();
  const first = await askInChat(
    owner,
    { question: "How much did we sell today?" },
    provider,
  );
  expect(first.conversationId).toMatch(/^[0-9a-f-]{36}$/);
  const second = await askInChat(
    owner,
    { question: "and yesterday?", conversationId: first.conversationId },
    provider,
  );
  expect(second.conversationId).toBe(first.conversationId);
  // The model saw the earlier question and answer before the follow-up.
  const sent = seen[1].map((t) =>
    "text" in t.parts[0] ? t.parts[0].text : "",
  );
  expect(sent).toEqual([
    "How much did we sell today?",
    "Sales today: ₹100.00",
    "and yesterday?",
  ]);
  const msgs = await chatMessages(owner, first.conversationId);
  expect(msgs.map((m) => m.role)).toEqual(["user", "model", "user", "model"]);
  expect(msgs[1].createdAt).toBeTruthy();
  const chats = await listChats(owner);
  expect(chats[0]).toMatchObject({
    id: first.conversationId,
    title: "How much did we sell today?",
  });
});

it("AI-C2 only the last messages are sent as context", async () => {
  const { provider, seen } = recorder("ok");
  let id: string | undefined;
  for (let i = 0; i < 8; i++)
    id = (
      await askInChat(
        owner,
        { question: `question ${i}`, conversationId: id },
        provider,
      )
    ).conversationId;
  const last = seen.at(-1)!;
  expect(last.length).toBe(CONTEXT_MESSAGES + 1); // history + the new question
});

it("AI-C3 chats are private: other logins cannot read, continue or delete them", async () => {
  const { provider } = recorder();
  const { conversationId } = await askInChat(
    owner,
    { question: "private?" },
    provider,
  );
  await expect(chatMessages(driver, conversationId)).rejects.toMatchObject({
    status: 404,
  });
  await expect(deleteChat(driver, conversationId)).rejects.toMatchObject({
    status: 404,
  });
  await expect(
    askInChat(driver, { question: "continue", conversationId }, provider),
  ).rejects.toMatchObject({ status: 404 });
  expect((await listChats(driver)).some((c) => c.id === conversationId)).toBe(
    false,
  );
  await deleteChat(owner, conversationId);
  await expect(chatMessages(owner, conversationId)).rejects.toMatchObject({
    status: 404,
  });
  expect(await db.aiMessage.count({ where: { conversationId } })).toBe(0);
});

it("AI-C4 failed answers are not saved, and chats older than 90 days are deleted", async () => {
  const failing: AiProvider = {
    async generate() {
      return [];
    },
  };
  const before = await db.aiConversation.count({ where: { userId: owner } });
  await expect(
    askInChat(owner, { question: "will fail" }, failing),
  ).rejects.toThrow();
  expect(await db.aiConversation.count({ where: { userId: owner } })).toBe(
    before,
  );

  const old = randomUUID();
  const ago = new Date(Date.now() - 91 * 86_400_000);
  await db.aiConversation.create({
    data: {
      id: old,
      userId: owner,
      title: "old",
      createdAt: ago,
      updatedAt: ago,
    },
  });
  await purgeOldChats(owner);
  expect(await db.aiConversation.findUnique({ where: { id: old } })).toBeNull();
});
