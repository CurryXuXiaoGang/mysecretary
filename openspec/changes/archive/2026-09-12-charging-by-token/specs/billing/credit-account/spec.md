## Purpose

Manages users' point balance accounts — supporting top-ups, deductions, gifts, and balance queries as the foundation of the token-based billing system.

## ADDED Requirements

### Requirement: Point balance account per user

The system SHALL maintain exactly one point balance account per registered user, stored with milli-point precision (1 point = 1000 milli-points) to allow future sub-point granularity without schema changes.

#### Scenario: New user account initialization

WHEN a new user registers
THEN the system SHALL automatically gift 50 points (50,000 milli-points) to the account exactly once, idempotently.

#### Scenario: Duplicate gift prevention

WHEN the gift initialization is triggered more than once for the same user
THEN the system SHALL skip subsequent calls and leave the balance unchanged.

### Requirement: Atomic point deduction

The system SHALL deduct points atomically after each AI reply completes, using the formula: deduction = ⌈output_tokens / 4500⌉ points (ceiling division, minimum 1 point).

#### Scenario: Normal deduction

WHEN an AI reply completes with 3000 output tokens and the user has 200 points
THEN the system SHALL deduct 1 point (⌈3000/4500⌉ = 1), leaving the balance at 199 points.

#### Scenario: Cross-boundary deduction

WHEN an AI reply completes with 4501 output tokens and the user has 200 points
THEN the system SHALL deduct 2 points (⌈4501/4500⌉ = 2), leaving the balance at 198 points.

#### Scenario: Insufficient balance during deduction

WHEN the computed deduction exceeds the current balance
THEN the system SHALL reject the deduction and return an INSUFFICIENT_CREDITS error; the balance SHALL remain unchanged.

#### Scenario: Concurrent deductions do not over-deduct

WHEN multiple concurrent deduction requests are made against the same account
THEN the system SHALL guarantee the balance never goes below zero; requests that would cause negative balance SHALL be rejected atomically.

### Requirement: Balance pre-check before sending

The system SHALL check that the user's balance is greater than zero before allowing a message to be sent to the AI.

#### Scenario: Balance sufficient

WHEN a user attempts to send a message and the balance is greater than zero
THEN the system SHALL allow the message to proceed.

#### Scenario: Balance exhausted

WHEN a user attempts to send a message and the balance is zero
THEN the system SHALL reject the request with HTTP 402 and error code INSUFFICIENT_CREDITS.

### Requirement: Transaction ledger

The system SHALL record every balance change (top-up, deduction, gift) as an immutable transaction entry including: delta milli-points, reason, output tokens (for consume entries), related order ID (for purchase entries), and balance snapshot after the operation.

#### Scenario: Transaction recorded on deduction

WHEN a point deduction succeeds
THEN a credit_transactions row SHALL be created with negative delta, reason=consume, the output token count, and the post-deduction balance.

#### Scenario: Transaction recorded on top-up

WHEN a top-up succeeds
THEN a credit_transactions row SHALL be created with positive delta, reason=purchase or gift_new_user, and the post-top-up balance.

### Requirement: Balance query

The system SHALL provide a balance query that returns the current point balance (integer points, rounded down) and an estimated number of AI replies remaining.

#### Scenario: Balance query for existing account

WHEN the balance query is called for a user with 199,000 milli-points
THEN the system SHALL return balance=199 and estimatedReplies reflecting an approximation of remaining replies.

#### Scenario: Balance query for user without account

WHEN the balance query is called for a user with no account record
THEN the system SHALL return balance=0 and estimatedReplies=0.
