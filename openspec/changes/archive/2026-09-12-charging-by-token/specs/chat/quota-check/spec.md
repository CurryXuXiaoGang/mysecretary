## Purpose

Guards each AI message send by verifying the user has sufficient point balance before invoking the LLM, and deducts the proportional cost in points after the reply completes.

## ADDED Requirements

### Requirement: Pre-send balance check

The system SHALL check that the user's point balance is greater than zero before forwarding a message to the AI. No points are deducted at this stage.

#### Scenario: Sufficient balance allows send

WHEN a user sends a message and the point balance is greater than zero
THEN the system SHALL allow the message to be forwarded to the AI without any pre-deduction.

#### Scenario: Zero balance blocks send

WHEN a user sends a message and the point balance is zero
THEN the system SHALL reject the request immediately with HTTP 402 and the error code INSUFFICIENT_CREDITS, and the AI SHALL NOT be invoked.

### Requirement: Post-reply point deduction

The system SHALL deduct points from the user's balance after the AI reply completes, proportional to the output token count using the formula ⌈output_tokens / 4500⌉ (minimum 1 point).

#### Scenario: Deduction after normal reply

WHEN an AI reply completes with 3000 output tokens and the user has 199 points
THEN the system SHALL deduct 1 point, leaving the balance at 198 points.

#### Scenario: No deduction for zero output tokens

WHEN the output token count is zero or unavailable and a character-length fallback is also zero
THEN the system SHALL NOT deduct any points.

### Requirement: Batch-compute window enforcement

The system SHALL block all message sends during the batch-compute maintenance window (02:00–05:00 in the user's configured timezone), regardless of point balance.

#### Scenario: Message blocked during maintenance window

WHEN a user sends a message during the maintenance window
THEN the system SHALL reject the request with an appropriate maintenance message, and no points SHALL be deducted.
