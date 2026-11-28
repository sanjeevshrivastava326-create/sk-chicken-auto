BEGIN;
-- Ask AI conversations, private to each login. Only the question and the
-- answer (with its sources) are kept, never the data the tools read.
-- Chats are deleted by their owner or automatically after 90 days.

CREATE TABLE "AiConversation"(
 id text PRIMARY KEY,
 "userId" text NOT NULL REFERENCES "User"(id),
 title text NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 120),
 "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "AiConversation_user_idx" ON "AiConversation"("userId","updatedAt");

CREATE TABLE "AiMessage"(
 id text PRIMARY KEY,
 "conversationId" text NOT NULL REFERENCES "AiConversation"(id) ON DELETE CASCADE,
 role text NOT NULL CHECK(role IN ('user','model')),
 text text NOT NULL CHECK(length(text) BETWEEN 1 AND 8000),
 sources jsonb NOT NULL DEFAULT '[]'::jsonb,
 "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "AiMessage_conversation_idx" ON "AiMessage"("conversationId","createdAt");

GRANT SELECT,INSERT,DELETE ON "AiConversation","AiMessage" TO skchicken_runtime;
GRANT UPDATE("updatedAt") ON "AiConversation" TO skchicken_runtime;
COMMIT;
