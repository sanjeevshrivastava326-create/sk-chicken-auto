# Phase 5 implementation - Ask AI

Owner-only assistant at `/ask` (nav: Overview → Ask AI). It answers business questions in English, Hindi or Hinglish using only the existing, permission-checked reports.

## How it works

1. `POST /api/ai` with `{ question, history }` (2–500 characters, at most 10 earlier turns).
2. `src/lib/ai/service.ts` checks the user is an active OWNER, applies a per-user limit of 8 questions per minute and calls the model.
3. The model can call two read-only tools (`src/lib/ai/tools.ts`):
   - `get_report`: any report in `reportNames`, through `readReport`, so normal report permissions still apply.
   - `search_records`: the global search.
4. Every tool result is recorded as a source with its report name, business dates and read time. Sources are shown under each answer.
5. There is no SQL generation, no write tool and no command access. A question needing more than 5 tool steps is refused.

## Provider

- `AI_PROVIDER=gemini` with `GEMINI_API_KEY` from https://aistudio.google.com/apikey (free tier). The model is set by `GEMINI_MODEL` (default `gemini-flash-latest`, Google's current Flash model). If it is busy, retired or rate-limited, Ask AI retries and then uses `GEMINI_FALLBACK_MODEL` (default `gemini-3.5-flash-lite`). The key goes in the `x-goog-api-key` header, never in the URL.
- `AI_PROVIDER=mock` gives deterministic answers for tests and demos.
- If neither is set, Ask AI shows "not set up".

**Privacy:** Google may use free-tier prompts to improve its products. Report figures and customer names are sent to Google when the Owner asks a question. Use a paid Gemini key, or leave AI disabled, if the business does not accept this.

## Tests

- `tests/unit/ai.test.ts`: provider selection, Owner-only permission, Gemini request shape, 429 handling.
- `tests/finance/ask-ai.test.ts` (AI-01 to AI-05):
  - grounded dated source;
  - other roles refused;
  - unknown or extra tool arguments rejected;
  - report permissions still enforced;
  - tool errors returned to the model;
  - question length limits and runaway loops refused.

## Limits

- Answers are a convenience. Check important figures on the report screen.
- The rate limit is per server process, held in memory.
- The free-tier quota is shared by everyone using the same key.
