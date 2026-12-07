## Purpose

Guards each AI message send by verifying the user has sufficient point balance, and ensures that when the balance check fails the client receives a typed stream event rather than an unhandled exception, so the insufficient-credits UI is reliably triggered.

## ADDED Requirements

### Requirement: Insufficient credits error delivered as stream event

When the pre-send balance check rejects a message due to zero balance, the client SHALL receive the error as a stream event `{type: 'error', code: 'INSUFFICIENT_CREDITS'}` rather than an unhandled HTTP exception, so that the insufficient-credits UI (banner, prompt) is reliably triggered.

#### Scenario: 402 response converted to stream error event

WHEN the server returns HTTP 402 in response to a message send request
THEN the client stream SHALL yield exactly one event `{type: 'error', code: 'INSUFFICIENT_CREDITS'}` and then terminate normally without throwing an exception.

#### Scenario: Insufficient credits banner appears after send attempt

WHEN a user sends a message with zero balance
THEN the insufficient-credits banner SHALL appear in the chat UI after the stream terminates.
