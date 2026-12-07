## MODIFIED Requirements

### Requirement: Fixed package purchase

The system SHALL offer four fixed point packages: Starter (500 pts / ¥5), Standard (1200 pts / ¥10), Premium (3000 pts / ¥25), Professional (5000 pts / ¥40). Their prices and point grants SHALL be defined on the server, and the app SHALL display what the server returns.

#### Scenario: Package purchase triggers correct point grant

WHEN a user completes payment for the Standard package (¥10) and the payment is confirmed
THEN the system SHALL credit exactly 1200 points to the user's account and record a purchase transaction.

#### Scenario: Package list displayed in billing page

WHEN a user opens the billing page
THEN the system SHALL display all four packages with their point count and price; the Standard package SHALL be visually marked as recommended.

#### Scenario: Package catalog comes from the server

WHEN the app asks the server for the package list
THEN the server SHALL return the four active packages with their code, name, point count and price, and the app SHALL NOT rely on prices or point counts built into the app.

#### Scenario: Choosing a package does not start a payment

WHEN a user taps a package on the billing page
THEN the app SHALL only select it and show what will be paid on the pay button (for example "支付宝支付 ¥10（1200 点）"), and SHALL start a payment only when the user taps that button; the page SHALL name Alipay as the payment method.

### Requirement: Top-up idempotency

The system SHALL ensure that duplicate payment callbacks for the same order, and a callback and an active query for the same order arriving together, do not result in duplicate point grants.

#### Scenario: Duplicate callback ignored

WHEN a payment success callback is received for an order that has already been processed
THEN the system SHALL return success without crediting additional points.

#### Scenario: Callback and query arrive together

WHEN a payment success callback and an active query result for the same order are processed at the same time
THEN the system SHALL credit the points once.

### Requirement: Immediate point availability

The system SHALL credit points to the user's account immediately upon verified payment success, where verified means a signed notification from the payment provider or the system's own query to the payment provider; there SHALL be no deferred or delayed crediting once the payment is verified. The system SHALL NOT credit points on the strength of anything the mobile app reports about the payment.

#### Scenario: Points credited synchronously

WHEN the payment backend callback is processed and verified
THEN the user's balance SHALL reflect the new points before the API response is returned.

#### Scenario: App-reported success does not credit

WHEN the app reports that a payment succeeded but the payment provider has not confirmed it
THEN the system SHALL leave the order pending and the balance unchanged.

## REMOVED Requirements

### Requirement: Custom amount top-up

**Reason**: Top-ups are sold only as the four fixed packages. The custom-amount field, the server's custom-amount ordering and its ¥1 to ¥200 rule are removed.
