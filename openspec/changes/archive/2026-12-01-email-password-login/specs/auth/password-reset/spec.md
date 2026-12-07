## Purpose

Lets a user who forgot their password regain access by proving ownership of their email address with a verification code and choosing a new password, while making sure old sessions cannot be used afterwards.

## ADDED Requirements

### Requirement: Reset code request does not reveal account existence

The system SHALL respond to a password-reset code request for any well-formed email address with the same success response, and SHALL send a code only when an active account with that email exists.

#### Scenario: Registered email

WHEN a reset code is requested for the email of an active account
THEN the system SHALL send a reset code and respond with HTTP 200.

#### Scenario: Unregistered email

WHEN a reset code is requested for an email with no account
THEN the system SHALL respond with the same HTTP 200 response and SHALL NOT send an email.

### Requirement: Reset with verification code

The system SHALL change an account's password only when given the account's email, a valid password-reset verification code for it, and a new password that satisfies the password rules. A reset SHALL NOT sign the user in.

#### Scenario: Successful reset

WHEN a user submits the correct reset code and a valid new password
THEN the system SHALL update the password, consume the code, clear any login lock and failure count, and respond with HTTP 200 without returning tokens.

#### Scenario: Code for the wrong purpose

WHEN a user submits a registration code to the password-reset endpoint
THEN the system SHALL respond with HTTP 400 and "验证码错误或已过期".

#### Scenario: Reset for an unregistered email

WHEN a user submits any code and a new password for an email that has no account
THEN the system SHALL respond with HTTP 400 and "验证码错误或已过期".

### Requirement: Previous sessions end after a reset

The system SHALL reject every access token and refresh token issued before the moment the password was reset.

#### Scenario: Old token after reset

WHEN a password is reset and a client later uses an access token issued before the reset
THEN the system SHALL respond with HTTP 401.

#### Scenario: New login after reset

WHEN a user logs in with the new password after a reset
THEN the login SHALL succeed and the tokens issued SHALL be accepted.

### Requirement: Old password stops working

The system SHALL reject the previous password for login once a reset has completed.

#### Scenario: Old password rejected

WHEN a user logs in with the password that was in effect before the reset
THEN the system SHALL respond with HTTP 401 and "邮箱或密码错误".
