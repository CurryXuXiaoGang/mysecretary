## Purpose

Handles the recharge flow that lets users add points to their account via fixed packages or a custom amount, supporting both iOS (Apple IAP) and Android (WeChat Pay) payment platforms.

## ADDED Requirements

### Requirement: Fixed package purchase

The system SHALL offer four fixed point packages: Starter (100 pts / ¥1), Standard (600 pts / ¥5), Premium (1500 pts / ¥10), Professional (4000 pts / ¥20).

#### Scenario: Package purchase triggers correct point grant

WHEN a user completes payment for the Standard package (¥5)
THEN the system SHALL credit exactly 600 points to the user's account and record a purchase transaction.

#### Scenario: Package list displayed in billing page

WHEN a user opens the billing page
THEN the system SHALL display all four packages with their point count and price; the Standard package SHALL be visually marked as recommended.

### Requirement: Custom amount top-up

The system SHALL accept a custom top-up amount in yuan (minimum ¥1, maximum ¥200 per transaction) and convert at a fixed rate of 100 points per yuan with no discount.

#### Scenario: Valid custom amount

WHEN a user enters ¥10 and confirms payment
THEN the system SHALL credit exactly 1000 points upon successful payment.

#### Scenario: Amount below minimum

WHEN a user enters an amount less than ¥1
THEN the system SHALL disable the payment button and display "最低充值金额为 ¥1".

#### Scenario: Amount above maximum

WHEN a user enters an amount greater than ¥200
THEN the system SHALL disable the payment button and display "单次最高充值 ¥200".

### Requirement: Top-up idempotency

The system SHALL ensure that duplicate payment callbacks for the same order do not result in duplicate point grants.

#### Scenario: Duplicate callback ignored

WHEN a payment success callback is received for an order that has already been processed
THEN the system SHALL return success without crediting additional points.

### Requirement: Immediate point availability

The system SHALL credit points to the user's account immediately upon verified payment success; there SHALL be no deferred or delayed crediting.

#### Scenario: Points credited synchronously

WHEN the payment backend callback is processed and verified
THEN the user's balance SHALL reflect the new points before the API response is returned.

### Requirement: Top-up history

The system SHALL provide a retrievable list of the user's past top-up transactions.

#### Scenario: History returns transactions in reverse chronological order

WHEN a user requests their top-up history
THEN the system SHALL return completed purchase and gift transactions, most recent first.

#### Scenario: Empty history

WHEN a user has no prior transactions
THEN the system SHALL return an empty list without error.
