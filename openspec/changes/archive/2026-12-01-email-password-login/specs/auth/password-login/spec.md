## Purpose

Authenticates returning users with email and password and manages their sessions through access and refresh tokens. Email and password is the only supported way to sign in.

## ADDED Requirements

### Requirement: Email and password login

The system SHALL authenticate a user who submits the email address and password of an active account, and SHALL return an access token, a refresh token and the user profile with `isNew` set to false.

#### Scenario: Successful login

WHEN a user submits the correct email and password of an active account
THEN the system SHALL return HTTP 200 with tokens and the user profile.

#### Scenario: Email matching is case-insensitive

WHEN an account was registered as `alice@example.com` and the user logs in with `ALICE@example.com` and the correct password
THEN the login SHALL succeed.

### Requirement: Uniform failure response

The system SHALL respond to every failed login with HTTP 401 and the same message "邮箱或密码错误", whether the email is unknown, the password is wrong, or the account is deactivated or banned, so that responses do not reveal which accounts exist.

#### Scenario: Unknown email

WHEN a user logs in with an email that has no account
THEN the system SHALL respond with HTTP 401 and "邮箱或密码错误".

#### Scenario: Wrong password

WHEN a user logs in with a registered email and the wrong password
THEN the system SHALL respond with HTTP 401 and the same message "邮箱或密码错误".

#### Scenario: Deactivated account

WHEN the owner of a deactivated account submits the correct email and password
THEN the system SHALL respond with HTTP 401 and "邮箱或密码错误" and SHALL NOT issue tokens.

### Requirement: Brute-force protection

The system SHALL lock an account against password login for 15 minutes after 5 consecutive failed attempts, SHALL reset the failure count on a successful login, and SHALL additionally limit each client IP address to 10 requests per minute across the login, registration, code-request and password-reset endpoints.

#### Scenario: Account locked after repeated failures

WHEN 5 consecutive login attempts for the same account fail
THEN the sixth attempt within 15 minutes SHALL be rejected with HTTP 429 stating the account is temporarily locked, even if the password is correct.

#### Scenario: Counter reset

WHEN a user fails 3 times and then logs in successfully
THEN the failure count SHALL be reset to zero.

#### Scenario: IP rate limit

WHEN one IP address sends more than 10 requests within a minute to the login, registration, code-request or password-reset endpoints
THEN further requests in that minute SHALL be rejected with HTTP 429.

### Requirement: Token refresh

The system SHALL issue a new access token and refresh token in exchange for a valid refresh token belonging to an active account that has an email address, and SHALL reject refresh tokens issued before the account's most recent password change.

#### Scenario: Valid refresh

WHEN a client submits an unexpired refresh token for an active account
THEN the system SHALL return a new token pair.

#### Scenario: Refresh after password change

WHEN a client submits a refresh token that was issued before the account's password was last changed
THEN the system SHALL respond with HTTP 401 and the client SHALL be returned to the login screen.

### Requirement: Legacy accounts are signed out

The system SHALL reject, on every authenticated request and on token refresh, any token that belongs to an account without an email address (accounts created through the former WeChat or development login), so those sessions end immediately.

#### Scenario: Old WeChat session

WHEN a client presents a still-unexpired access token issued to a legacy account that has no email address
THEN the system SHALL respond with HTTP 401 and the app SHALL show the login screen.

### Requirement: Email and password is the only login method

The system SHALL NOT expose WeChat login, development auto-login or any other credential-free login endpoint.

#### Scenario: Removed endpoints

WHEN a client calls `POST /auth/wechat/login`, `POST /auth/dev-login` or `POST /auth/dev-login-apple`
THEN the system SHALL respond with HTTP 404.

#### Scenario: Login screen offers email only

WHEN the login screen is shown
THEN it SHALL offer email and password sign-in, a link to register and a link to reset a forgotten password, and SHALL NOT show a WeChat or auto-login option.
