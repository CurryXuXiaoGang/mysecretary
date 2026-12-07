## Purpose

Lets Android users pay for points with Alipay: the server prices and creates the order, Alipay's signed confirmation (or the server's own query to Alipay) is the only thing that grants points, and every order is credited exactly once.

## ADDED Requirements

### Requirement: Server-priced order creation

The system SHALL create an Alipay payment order only for an authenticated user, and SHALL determine the amount and the points to grant on the server, from the fixed package that the user chose. Any amount or point count sent by the client SHALL be ignored. The response SHALL contain the order identifier and the signed payment string that the Alipay app needs to take the payment.

#### Scenario: Package order

WHEN an authenticated user requests an order for the Standard package
THEN the system SHALL create a pending order of ¥10.00 granting 1200 points and return its identifier and the signed payment string.

#### Scenario: Client-supplied amount is ignored

WHEN a request names the Standard package but also carries a different amount or point count
THEN the system SHALL price the order from the package definition on the server and ignore the client's values.

#### Scenario: Invalid package

WHEN a request names a package that does not exist or is not active, names no package, or carries only an amount
THEN the system SHALL reject the request and SHALL NOT create an order.

#### Scenario: Not signed in

WHEN a request to create an order carries no valid sign-in token
THEN the system SHALL reject it as unauthenticated.

### Requirement: Unpaid orders expire

A pending order that is not paid within 30 minutes SHALL stop being payable. The expiry time SHALL be given to Alipay when the order is created, and the system SHALL mark an expired unpaid order as closed only after confirming with Alipay that it was not paid.

#### Scenario: Order expires unpaid

WHEN 30 minutes pass without payment and Alipay reports the trade as closed or not existing
THEN the system SHALL mark the order closed and grant no points.

#### Scenario: Payment arrives at the last moment

WHEN Alipay reports that an order was paid just before its expiry
THEN the system SHALL credit the order and SHALL NOT mark it closed.

### Requirement: Payment confirmation by verified notification

The system SHALL accept Alipay's asynchronous payment notification at a public endpoint that does not require a user sign-in. It SHALL verify the notification's signature with Alipay's public key, and SHALL check that the application id and seller match the configured payment account, that the order exists, and that the paid amount equals the order's amount. Only a payment-success trade status that is not a refund, close or split event SHALL credit points. The system SHALL answer with the plain text `success` once the notification has been fully handled and with `fail` when the signature or the order data does not check out, so that Alipay retries.

#### Scenario: Valid success notification

WHEN a correctly signed success notification arrives for a pending order whose amount matches
THEN the system SHALL mark the order paid, credit its points, record one purchase transaction, and answer `success`.

#### Scenario: Invalid signature

WHEN a notification arrives whose signature does not verify
THEN the system SHALL NOT change any order or balance and SHALL answer `fail`.

#### Scenario: Amount or merchant mismatch

WHEN a correctly signed notification carries an amount different from the order, or a different application id or seller
THEN the system SHALL NOT credit points, SHALL log the discrepancy without secrets, and SHALL answer `fail`.

#### Scenario: Not a payment-success event

WHEN a correctly signed notification reports a refund, a closed trade or a still-waiting trade
THEN the system SHALL NOT credit points and SHALL answer `success` so that Alipay stops resending it.

#### Scenario: Unknown order

WHEN a correctly signed notification refers to an order number that does not exist
THEN the system SHALL NOT credit anything, SHALL log it, and SHALL answer `success`.

#### Scenario: No sign-in required

WHEN Alipay posts a notification without any user token
THEN the system SHALL process it normally rather than rejecting it as unauthenticated.

### Requirement: Exactly-once crediting

However the confirmation of a payment arrives (the notification, the system's own query, or several of them at the same time, on one server or on two), the system SHALL credit an order exactly once and SHALL record exactly one purchase transaction for it.

#### Scenario: Repeated notification

WHEN Alipay sends the same success notification three times
THEN the order SHALL be credited once, the later notifications SHALL be answered `success`, and the balance SHALL increase only once.

#### Scenario: Notification and query race

WHEN a success notification and an active query result for the same order are processed at the same moment
THEN the points SHALL be granted once and exactly one purchase transaction SHALL exist.

#### Scenario: Two service instances

WHEN two running instances of the backend (as during a rolling release) both confirm the same paid order
THEN the points SHALL be granted once.

### Requirement: Full refund takes the points back

When a verified notification reports that an order the system had marked paid was closed by a full refund, the system SHALL mark the order refunded, deduct that order's points from the user's balance (even if the user has already spent them, so the balance may become negative), and record exactly one refund transaction for it, all in one database transaction. The system SHALL do this exactly once however many times, or on however many running instances, the refund is confirmed. A partial refund, or a close notification whose refund amount is not the order's amount, SHALL NOT change any balance; the system SHALL instead write a log line containing the fixed keyword `ALIPAY_PARTIAL_REFUND` so an operator can decide what to do.

#### Scenario: Full refund of a paid order

WHEN a correctly signed close notification arrives for an order that is paid and whose amount matches
THEN the system SHALL mark the order refunded, deduct the order's points, record one refund transaction, and answer `success`.

#### Scenario: Repeated or concurrent refund notification

WHEN the same close notification arrives several times, or at the same moment on two instances
THEN the points SHALL be deducted once and exactly one refund transaction SHALL exist.

#### Scenario: Points already spent

WHEN the user has spent some of the refunded order's points before the refund
THEN the system SHALL still deduct the full order's points, the balance MAY become negative, and a later top-up SHALL first pay off the negative balance.

#### Scenario: Partial refund

WHEN a correctly signed notification reports a refund of an amount smaller than the order, or a close notification names a refund amount different from the order's amount
THEN the system SHALL NOT deduct any points, SHALL log `ALIPAY_PARTIAL_REFUND` with the order id, and SHALL answer `success`.

#### Scenario: Close of an order that was never paid

WHEN a correctly signed close notification arrives for an order that is pending, closed or already refunded
THEN the system SHALL NOT change any balance and SHALL answer `success`.

#### Scenario: Forged or mismatching close notification

WHEN a close notification has an invalid signature, another application id or seller, or an amount different from the order
THEN the system SHALL NOT deduct any points and SHALL answer `fail`.

#### Scenario: Deduction fails

WHEN deducting the points fails
THEN the order SHALL stay paid with its balance unchanged and the system SHALL answer `fail` so that Alipay retries.

### Requirement: Active confirmation of pending orders

The system SHALL actively confirm orders that are still pending by querying Alipay for their trade status, so that a lost or delayed notification never leaves a paid order uncredited. A query result SHALL be applied with the same checks and the same crediting rule as a notification.

#### Scenario: Missed notification

WHEN a user has paid but no notification ever reaches the system
THEN the order SHALL be credited by an active query within 5 minutes of the payment.

#### Scenario: Still waiting for payment

WHEN Alipay reports that the buyer has not paid yet
THEN the order SHALL stay pending and no points SHALL be granted.

#### Scenario: Alipay unreachable

WHEN the query to Alipay fails or times out
THEN the order SHALL stay pending and SHALL be queried again later, and the failure SHALL NOT be treated as non-payment.

### Requirement: Order status for the signed-in user

The system SHALL let the signed-in user read the status of their own orders (pending, paid or closed) and SHALL NOT reveal any other user's order. When asked about a pending order, the system SHALL check with Alipay before answering, so that a payment that has just completed is reflected without waiting for the notification.

#### Scenario: Own order

WHEN a user asks for the status of their own order
THEN the system SHALL return its current status.

#### Scenario: Someone else's order

WHEN a user asks for the status of an order that belongs to another user
THEN the system SHALL answer as if the order does not exist.

#### Scenario: Paid but not yet notified

WHEN a user asks for the status of a pending order that has in fact just been paid at Alipay
THEN the system SHALL confirm it with Alipay, credit it once, and return paid.

### Requirement: Billing modes

In production billing mode the system SHALL grant points only for orders confirmed paid by Alipay. In development billing mode, intended for local development, creating an order SHALL grant its points immediately without contacting Alipay.

#### Scenario: Production mode

WHEN an order is created in production billing mode and has not been paid
THEN its status SHALL be pending and the user's balance SHALL be unchanged.

#### Scenario: Development mode

WHEN an order is created in development billing mode
THEN the order SHALL be marked paid, its points granted once, and Alipay SHALL NOT be contacted.

### Requirement: Payment configuration and secrets

The Alipay application id, the application private key, Alipay's public key, the seller id, the gateway (Alipay's sandbox or production) and the notification URL SHALL come from configuration. In production billing mode the backend SHALL refuse to start when any of them is missing. The application private key SHALL NOT appear in logs, API responses, the container image or the repository.

#### Scenario: Missing setting in production mode

WHEN the backend starts in production billing mode without one of these settings
THEN it SHALL exit with an error that names the missing setting.

#### Scenario: Sandbox and production gateways

WHEN the gateway is configured as Alipay's sandbox
THEN orders and queries SHALL go to the sandbox, and switching to the production gateway SHALL require only a configuration change.

#### Scenario: Secrets not logged

WHEN an order is created, a notification is handled or a query fails
THEN no log line SHALL contain the application private key or the signed payment string's signature.

### Requirement: Android payment flow

On Android, the app SHALL start a payment by asking the server for an order, hand the returned payment string to the Alipay app, and tell the user the payment succeeded only after the server reports the order as paid. A result reported by the Alipay app SHALL be treated only as a hint to ask the server.

#### Scenario: Successful payment

WHEN the user completes payment in the Alipay app and the server reports the order paid
THEN the app SHALL show success with the points added and refresh the balance.

#### Scenario: User cancels

WHEN the user backs out of the Alipay app without paying
THEN the app SHALL tell the user the payment was cancelled and SHALL NOT show success.

#### Scenario: Result unknown

WHEN the Alipay app returns without a clear result, or reports that the result is still being processed
THEN the app SHALL show that the payment is being confirmed, ask the server for the order status for a bounded time, and if the order is still pending say that points will arrive automatically once the payment is confirmed.

#### Scenario: Points arrive after the confirmation window

WHEN the confirmation window has ended with the order still pending and the payment is confirmed later, for example by Alipay's notification
THEN the app, while the billing page is open, SHALL notice the increased balance within about 10 seconds and tell the user how many points arrived; it SHALL also refresh the balance when the user comes back to the app, and SHALL stop checking after 10 minutes.

#### Scenario: Alipay app not installed

WHEN the Alipay app is not installed on the phone
THEN the app SHALL tell the user so, and no points SHALL be granted.

### Requirement: WeChat Pay endpoints are retired

The backend SHALL NOT expose the placeholder WeChat Pay endpoints, and the app SHALL NOT call them.

#### Scenario: Retired endpoints

WHEN a client calls the former WeChat Pay order or notification endpoints
THEN the backend SHALL answer that they do not exist.
