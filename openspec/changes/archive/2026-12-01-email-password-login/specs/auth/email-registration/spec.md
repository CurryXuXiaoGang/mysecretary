## Purpose

Lets a new user create an account with an email address and password, after proving ownership of the address with a verification code. Replaces WeChat OAuth as the way accounts come into existence.

## ADDED Requirements

### Requirement: Registration requires a verified email

The system SHALL create an account only when the request carries an email address, a valid registration verification code for that address, and a password that satisfies the password rules. No account SHALL exist for an email address whose code has not been verified.

#### Scenario: Successful registration

WHEN a user submits an email, the correct unexpired registration code for that email, and a valid password
THEN the system SHALL create the account, consume the code, and return an access token, a refresh token and the user profile with `isNew` set to true.

#### Scenario: Wrong or expired code

WHEN a user submits an incorrect, expired or already used registration code
THEN the system SHALL respond with HTTP 400 and the message "验证码错误或已过期" and SHALL NOT create an account.

### Requirement: Email address normalization and uniqueness

The system SHALL treat email addresses case-insensitively and ignore leading and trailing whitespace, and SHALL allow at most one account per normalized address.

#### Scenario: Case-insensitive duplicate

WHEN an account exists for `alice@example.com` and someone requests a registration code for `Alice@Example.com`
THEN the system SHALL respond with HTTP 409 and the message "该邮箱已注册" and SHALL NOT send a code.

#### Scenario: Concurrent registration

WHEN two registration requests for the same new email are submitted at the same time with the same valid code
THEN exactly one account SHALL be created and the other request SHALL fail without creating a second account.

#### Scenario: Malformed address

WHEN a code is requested for a string that is not a well-formed email address
THEN the system SHALL respond with HTTP 400 and SHALL NOT send an email.

### Requirement: Password rules

The system SHALL require passwords to be 8 to 64 characters long and to contain at least one letter and at least one digit.

#### Scenario: Password too short

WHEN a user registers with the password "abc1234"
THEN the system SHALL respond with HTTP 400 stating the password must be at least 8 characters and SHALL NOT create an account or consume the code.

#### Scenario: Password without a digit

WHEN a user registers with the password "abcdefghij"
THEN the system SHALL respond with HTTP 400 stating the password must contain letters and digits.

### Requirement: Password storage

The system SHALL store only a salted, slow, one-way hash of each password and SHALL NOT store, log or return the plaintext password or the hash in any API response.

#### Scenario: Profile response omits credentials

WHEN any authentication endpoint returns a user profile
THEN the profile SHALL NOT include the password or its hash.

### Requirement: New account initialization

The system SHALL initialize a newly registered account with default settings, a default nickname equal to the part of the email address before the `@`, and the new-user point gift defined in `billing/credit-account`.

#### Scenario: Welcome points granted once

WHEN a user completes registration
THEN the account SHALL receive the new-user point gift exactly once.

### Requirement: Terms acknowledgement at registration

The client SHALL NOT request a verification code or submit a registration until the user has ticked the agreement to the Terms of Service and Privacy Policy, and the terms version SHALL be recorded through the existing consent flow. The "get code" and "register" actions SHALL stay tappable rather than being greyed out, so that the user is always told why nothing happened.

#### Scenario: Agreement not ticked

WHEN the registration form is shown, the agreement checkbox is not ticked, and the user taps "获取验证码" or "注册并登录"
THEN the app SHALL NOT send any request and SHALL show the message "请先勾选同意《用户协议》和《隐私政策》".

### Requirement: Actions explain missing or invalid input

The login, registration and password-reset screens SHALL NOT leave a tapped action silently doing nothing: when required input is missing or invalid, the app SHALL send no request and SHALL show the specific reason.

#### Scenario: Invalid input on submit

WHEN a user taps a submit action with an invalid email address, a verification code that is not 6 digits, or a password that breaks the password rules
THEN the app SHALL show the first problem found (for example "请输入正确的邮箱地址" or "密码至少需要 8 位") and SHALL NOT send any request.
