## 1. Database Entities

- [x] 1.1 Create `UserCredits` TypeORM entity (`backend/src/billing/entities/user-credits.entity.ts`) with bigint balance column; verify TypeORM creates `user_credits` table on next startup
- [x] 1.2 Create `CreditTransaction` TypeORM entity (`backend/src/billing/entities/credit-transaction.entity.ts`); verify `credit_transactions` table is created with index on `user_id`
- [x] 1.3 Register both entities in `app.module.ts` entity array; verify no TypeORM startup errors

## 2. CreditService

- [x] 2.1 Implement `CreditService.hasBalance(userId)` — queries `user_credits` and returns `true` iff `balance > 0`; verify unit test passes
- [x] 2.2 Implement `CreditService.consume(userId, outputTokens)` — atomic `UPDATE ... WHERE balance >= delta RETURNING balance`; verify concurrent-100 test does not over-deduct
- [x] 2.3 Implement `CreditService.topUp(userId, points, reason, orderId?)` — upsert balance and record transaction; verify idempotency when called twice
- [x] 2.4 Implement `CreditService.initNewUser(userId)` — checks existence before gifting 50 points; verify calling twice leaves balance at exactly 50
- [x] 2.5 Implement `CreditService.getBalance(userId)` — returns `{ balance, estimatedReplies }` in points (floor of milli-points / 1000); verify zero-balance case returns 0

## 3. QuotaService Rewrite

- [x] 3.1 Replace `checkAndConsume` with `preCheck(userId, tz)` in `quota.service.ts`; verify `preCheck` throws HTTP 402 with code `INSUFFICIENT_CREDITS` when balance is 0
- [x] 3.2 Add `consumeAfterReply(userId, outputTokens)` that delegates to `CreditService.consume`; verify no-op for `outputTokens <= 0`
- [x] 3.3 Remove Redis `daily_free` logic and `purchase_orders` decrement from `QuotaService`; verify no Redis import remains in the file
- [x] 3.4 Move `QuotaService` provider declaration from `ChatModule` to `BillingModule` and export it; verify `ChatModule` can inject `QuotaService` via `BillingModule` import

## 4. LlmService Output Token Extraction

- [x] 4.1 Extract `outputTokens` from LangChain response (`usage_metadata?.output_tokens ?? llmOutput?.tokenUsage?.completionTokens ?? 0`) in `llm.service.ts`; verify value is logged in the `done` SSE event
- [x] 4.2 Include `outputTokens` in the `done` SSE event payload: `{ type: 'done', outputTokens }`; verify SSE stream ends with this event

## 5. ChatService Integration

- [x] 5.1 Call `quotaService.preCheck(user.id, user.timezone)` at the start of `handleMessage`; verify a 402 is returned before any SSE output when balance is 0
- [x] 5.2 Parse `outputTokens` from the `done` SSE chunk and call `quotaService.consumeAfterReply` after reply completes; apply character-length fallback when `outputTokens === 0`; verify balance decreases after a successful reply

## 6. Auth — New User Gift

- [x] 6.1 Inject `CreditService` into `AuthService` via `AuthModule` importing `BillingModule`; verify no circular dependency errors
- [x] 6.2 Call `creditService.initNewUser(user.id)` on first login for all three login paths (wechatLogin, devLogin, devLoginApple); verify `GET /billing/quota` returns `balance: 50` for a newly registered user

## 7. Billing API

- [x] 7.1 Add `POST /billing/topup` endpoint in `billing.controller.ts` and `createTopupOrder` in `billing.service.ts`; verify the endpoint accepts `{ amountCents, platform }` and credits points on success (dev mode auto-completes)
- [x] 7.2 Update `GET /billing/quota` to return `{ balance, estimatedReplies }` from `CreditService.getBalance()`; verify old fields (`freeRemaining`, `purchasedTotal`) are no longer returned
- [x] 7.3 Wire IAP and WeChat Pay callbacks to call `creditService.topUp()` after payment verification; verify idempotency on duplicate callbacks

## 8. Frontend — Model and API

- [x] 8.1 Create `CreditBalance` model (`frontend/lib/models/credit_balance.dart`) with `balance` and `estimatedReplies` fields; verify `fromJson` parses both fields correctly
- [x] 8.2 Replace `getQuota()` with `getBalance()` in `api_service.dart` returning `CreditBalance`; verify settings page compiles and shows point balance
- [x] 8.3 Add `createTopupOrder({ amountCents, platform })` to `api_service.dart`; verify billing page calls it on package tap
- [x] 8.4 Add 402 interceptor in Dio `onError` that navigates to `/billing`; verify interceptor triggers on simulated 402 response

## 9. Frontend — Billing Page

- [x] 9.1 Rebuild `billing_page.dart` with gradient balance card showing point balance and estimated replies; verify card renders correct values from API
- [x] 9.2 Add 2×2 fixed package grid with Standard package highlighted; verify tapping a package calls `createTopupOrder` and shows result snackbar
- [x] 9.3 Add custom amount input with real-time point calculation (amount × 100) and validation (1–200 integers); verify input below ¥1 disables button and shows error

## 10. Frontend — Chat Page Insufficient Credits Banner

- [x] 10.1 Add `errorCode` field to `ChatState` in `chat_provider.dart`; verify `copyWith` propagates and clears the field correctly
- [x] 10.2 Set `errorCode = 'insufficient_credits'` when SSE error chunk carries `code: 'INSUFFICIENT_CREDITS'`; verify provider state updates on simulated error
- [x] 10.3 Show `_InsufficientCreditsBanner` in `chat_page.dart` when `errorCode == 'insufficient_credits'`; verify banner appears and tapping it navigates to `/billing`
