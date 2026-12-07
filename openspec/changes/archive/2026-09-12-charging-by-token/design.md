## Context

The current system stores usage entitlements in two places: a Redis counter (`daily_free:{userId}:{date}`) for daily free quota and `purchase_orders.credit_count` for purchased session packs. `QuotaService.checkAndConsume()` decrements both before each LLM call. `LlmService` discards token usage metadata from LangChain responses.

The new system requires a persistent per-user milli-point balance, per-reply deduction proportional to output token count, and a balance pre-check/post-deduct split that preserves the streaming UX.

See proposal.md for motivation.

## Goals / Non-Goals

**Goals:**
- Introduce `user_credits` and `credit_transactions` tables with atomic balance operations
- Split quota check into a lightweight pre-check (balance > 0) and a post-reply deduction
- Extract output token counts from LangChain responses to drive deduction
- Expose `GET /billing/quota` (new format) and `POST /billing/topup` endpoints
- Gift 50 points idempotently to every new user at registration

**Non-Goals:**
- Input token billing
- Migration of existing purchased session counts to points
- Integration with Apple IAP or WeChat Pay SDKs (payment SDK calls remain stubbed in this change)
- Per-model pricing tiers

## Decisions

### D1: Milli-point precision in bigint column

Points are stored as milli-points (1 point = 1000 milli-points) in a `BIGINT` column instead of a decimal or float. This avoids floating-point rounding while preserving the option to introduce sub-point pricing in the future without a schema change.

*Alternative considered:* `DECIMAL(12,3)` — rejected because integer arithmetic on bigint is simpler to reason about in concurrent UPDATE statements.

### D2: Atomic deduction via single UPDATE with WHERE guard

```sql
UPDATE user_credits
SET balance = balance - $delta, updated_at = NOW()
WHERE user_id = $userId AND balance >= $delta
RETURNING balance
```

If `RETURNING` returns 0 rows, the balance was insufficient. This eliminates the need for SELECT-then-UPDATE and is safe under concurrent requests because PostgreSQL row-level locking serializes competing updates to the same row.

*Alternative considered:* Optimistic locking (read version, write with version check) — adds a retry loop; the WHERE-guard pattern is simpler and equally correct.

### D3: QuotaService moved to BillingModule

`QuotaService` previously lived in `ChatModule`, creating a potential dual-instance problem once `CreditService` was added to `BillingModule`. Moving `QuotaService` into `BillingModule` (alongside `CreditService`) and exporting both avoids this. `ChatModule` imports `BillingModule` instead of declaring its own `QuotaService`.

### D4: Output token fallback when LangChain returns 0

LangChain's `usage_metadata.output_tokens` may be absent on some model configurations. When the extracted count is 0, `ChatService` falls back to `Math.ceil(assistantContent.length / 2)` (character count halved, approximating Chinese token density) rather than charging 0 points. This ensures at least 1 point is always charged for a completed reply.

### D5: Pre-check / post-deduct split

The pre-check only verifies `balance > 0`; it does not reserve or escrow points. This means a reply could theoretically complete when the balance drops to 0 between pre-check and post-deduct (race via concurrent sessions). Accepted: users typically have a single active session, and under-charging by at most 1 point per race is a minor revenue loss, far outweighed by implementation simplicity over a two-phase commit approach.

### D6: New user gift is idempotent via existence check

`initNewUser()` checks whether a `user_credits` row already exists before inserting and gifting. This is safe for all three login paths (WeChat, dev, Apple) because only the first call inserts. A unique constraint on `user_id` provides a hard safety net.

## Risks / Trade-offs

- **RISK: LangChain token metadata unavailable** → character-length fallback (D4) may over- or under-charge by ~20%; acceptable for MVP. Mitigation: log `outputTokens` in every `done` SSE event to detect how often the fallback fires.

- **RISK: Balance goes slightly negative under concurrent sessions** → accepted per D5. Mitigation: `consumeAfterReply` catches `INSUFFICIENT_CREDITS` from the DB guard and logs a warning rather than surfacing an error to the user (reply already delivered).

- **RISK: Existing purchased session counts are forfeited** → communicated to product as an out-of-scope data migration; in-app notice recommended before cutover.

## Migration Plan

1. Deploy backend with new entities — TypeORM `synchronize: true` (non-production) creates `user_credits` and `credit_transactions` tables automatically. For production, run the explicit migration SQL from `arch-充点.md § 3.2`.
2. The legacy `daily_free` Redis keys expire naturally (TTL = 1 day).
3. `purchase_orders.credit_count` column is left in place but no longer decremented; old balances are frozen.
4. New user gift fires on first login post-deploy via `initNewUser()`.
5. Rollback: re-deploy previous backend version; `user_credits` / `credit_transactions` tables remain but are unused. Frontend falls back to old quota response format only if frontend is also rolled back.

## Open Questions

- Should existing users with non-zero `purchase_orders.credit_count` receive a compensating point grant? (Product decision — deferred, not blocking this change.)
