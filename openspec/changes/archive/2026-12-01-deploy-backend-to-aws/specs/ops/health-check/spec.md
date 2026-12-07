## Purpose

Gives load balancers and deployment tooling a cheap way to tell whether a backend process is alive and able to serve requests, without involving authentication, the database or any external service.

## ADDED Requirements

### Requirement: Unauthenticated liveness endpoint

The backend SHALL expose `GET /health` without requiring authentication. While the process is able to serve requests it SHALL respond with HTTP 200 and a JSON body containing `status` equal to `"ok"`.

#### Scenario: Healthy process

WHEN a client sends `GET /health` with no Authorization header to a running backend
THEN the backend SHALL respond with HTTP 200 and a JSON body whose `status` is `"ok"`.

#### Scenario: Not subject to account checks

WHEN the request carries no credentials, an expired token, or a token for a deactivated account
THEN the response SHALL still be HTTP 200.

### Requirement: Independent of downstream services

The health endpoint SHALL NOT query the database, the cache, the email service, the model provider, or any other external dependency, so that a downstream outage does not cause the platform to kill and restart otherwise healthy backend processes.

#### Scenario: Database unreachable

WHEN the database is unreachable and a client sends `GET /health`
THEN the backend SHALL still respond with HTTP 200 and `status` equal to `"ok"`.

#### Scenario: No side effects

WHEN `GET /health` is called repeatedly
THEN no database rows SHALL be written, no points SHALL be consumed, and no outbound request SHALL be made.
