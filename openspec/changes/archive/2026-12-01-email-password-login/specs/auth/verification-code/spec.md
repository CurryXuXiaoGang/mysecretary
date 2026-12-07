## Purpose

Issues and verifies one-time email verification codes that prove a user controls an email address. Shared by account registration and password reset so both flows get the same expiry, resend and brute-force protections.

## ADDED Requirements

### Requirement: Code issuance

The system SHALL generate a random 6-digit numeric code for a given email address and purpose (registration or password reset), deliver it to that address by email, and treat it as valid for 10 minutes from issuance. The code SHALL NOT appear in any API response.

#### Scenario: Code sent and valid for 10 minutes

WHEN a code is requested for a well-formed email address and purpose
THEN the system SHALL email a 6-digit code to that address and the code SHALL be accepted for verification until 10 minutes after it was issued.

#### Scenario: Code expired

WHEN a user submits a code more than 10 minutes after it was issued
THEN the system SHALL reject it with the message "验证码错误或已过期".

#### Scenario: Code never returned by the API

WHEN a code is requested
THEN the response body SHALL NOT contain the code or any part of it.

### Requirement: Latest code only

The system SHALL keep at most one usable code per email address and purpose; issuing a new code SHALL invalidate any earlier unused code for the same address and purpose.

#### Scenario: Older code superseded

WHEN a user requests a second code for the same email and purpose before using the first
THEN the first code SHALL be rejected and only the second code SHALL be accepted.

### Requirement: Single use

The system SHALL consume a code on its first successful verification so it cannot be used again.

#### Scenario: Replay rejected

WHEN a code that was already used successfully is submitted again
THEN the system SHALL reject it with the message "验证码错误或已过期".

### Requirement: Resend cooldown

The system SHALL reject a request for a new code for the same email address and purpose within 60 seconds of the previous request, and SHALL tell the client how many seconds remain.

#### Scenario: Request during cooldown

WHEN a user requests a code 20 seconds after a previous request for the same email and purpose
THEN the system SHALL respond with HTTP 429, SHALL NOT send an email, and the response SHALL state that about 40 seconds remain.

### Requirement: Hourly send limit

The system SHALL allow at most 5 code emails per email address and purpose within any rolling one-hour window.

#### Scenario: Sixth request within an hour

WHEN a sixth code is requested for the same email and purpose within one hour
THEN the system SHALL respond with HTTP 429 and SHALL NOT send an email.

### Requirement: Wrong-attempt limit

The system SHALL invalidate a code after 5 incorrect verification attempts against it, so that even the correct code is then rejected and a new code must be requested.

#### Scenario: Fifth wrong guess invalidates the code

WHEN a user submits 5 incorrect codes for an active code and then submits the correct one
THEN the system SHALL reject the correct code with the message "验证码错误或已过期".

### Requirement: Delivery failure handling

The system SHALL report an email delivery failure to the client and SHALL NOT count a failed delivery toward the resend cooldown or the hourly limit.

#### Scenario: Email provider unavailable

WHEN the email provider fails to deliver a requested code
THEN the system SHALL respond with an error stating the email could not be sent and the user SHALL be able to request again immediately.
