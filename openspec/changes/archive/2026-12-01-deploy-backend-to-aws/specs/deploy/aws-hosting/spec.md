## Purpose

Defines how the backend must behave once it is deployed on AWS: a reachable and secure HTTPS endpoint on its own domain name, an isolated database, secrets kept out of artifacts, real email delivery, and safe rollout of new versions.

## ADDED Requirements

### Requirement: HTTPS endpoint on the project domain

The deployed backend SHALL be reachable at `https://mysecretary.curryxu.com` with a publicly trusted certificate valid for that exact name. Plain HTTP requests to the same name SHALL be redirected to HTTPS.

#### Scenario: HTTPS request succeeds

WHEN a client requests `https://mysecretary.curryxu.com/health`
THEN the TLS handshake SHALL succeed with a trusted certificate for that name and the response SHALL be HTTP 200.

#### Scenario: HTTP is redirected

WHEN a client requests `http://mysecretary.curryxu.com/health`
THEN the response SHALL be a redirect to the same path over HTTPS and SHALL NOT return the application's response over plain HTTP.

### Requirement: Streaming chat replies survive the load balancer

Streamed chat replies SHALL be delivered incrementally through the public endpoint and SHALL NOT be cut off while the server is still sending data or heartbeats.

#### Scenario: Long streamed reply

WHEN a chat reply streams for longer than two minutes with periodic heartbeats
THEN the connection SHALL stay open until the reply finishes and the client SHALL receive the final `done` event.

### Requirement: Network isolation

The database SHALL NOT be reachable from the public internet and SHALL accept connections only from the backend service. Backend tasks SHALL accept inbound traffic only from the load balancer.

#### Scenario: Database from the internet

WHEN a client on the public internet attempts to connect to the database endpoint
THEN the connection SHALL fail.

#### Scenario: Task bypassing the load balancer

WHEN a client on the public internet connects directly to a backend task's address on the application port
THEN the connection SHALL fail.

### Requirement: Secrets stay out of images, templates and the repository

API keys, the JWT signing secret, and the database password SHALL be stored only in the platform's secret store. They SHALL NOT appear in the container image, in infrastructure templates, in template parameters, in command-line arguments, or in any file tracked by git.

#### Scenario: Image contents

WHEN the built container image is inspected
THEN it SHALL NOT contain `config.yaml` or any file with a secret value.

#### Scenario: Repository contents

WHEN the repository and the infrastructure templates are searched for the DeepSeek API key, the JWT secret and the database password
THEN no occurrence SHALL be found.

### Requirement: Configuration is assembled at container start

The container SHALL build its `config.yaml` at start from the secret store and non-secret settings, without changing how the application loads configuration. If a required setting is missing, the container SHALL exit with an error that names the missing setting and SHALL NOT report healthy.

#### Scenario: Missing required setting

WHEN a new task starts without the model provider's API key
THEN the task SHALL exit with an error message naming that setting, and the previously running version SHALL keep serving.

### Requirement: Cloud runtime configuration

The deployed backend SHALL run with schema auto-sync disabled, development billing mode (top-ups credit points immediately), DeepSeek as the model provider, SES as the email provider, and the process time zone set to `Asia/Shanghai`.

#### Scenario: Schema is never auto-modified

WHEN the backend starts against the production database after an entity definition has changed
THEN no table or column SHALL be created, altered or dropped automatically.

#### Scenario: Top-up credits immediately

WHEN a registered user creates a top-up order of 10 yuan
THEN the user's balance SHALL increase by 1000 points before the response is returned.

#### Scenario: Database timestamps match Beijing time

WHEN the backend inserts a row into a table whose timestamp column (without time zone) takes the database's `now()` as its default
THEN the stored wall-clock value SHALL be Beijing time, the same time zone as the backend process, even though the managed database's own default time zone is UTC.

#### Scenario: Scheduled jobs use Beijing time

WHEN the nightly batch job is scheduled for 02:00
THEN it SHALL run at 02:00 Asia/Shanghai, not at 02:00 UTC.

### Requirement: Real email delivery through SES

Verification-code emails SHALL be sent through the cloud email service from `no-reply@curryxu.com`. The sending domain SHALL publish DKIM records and a DMARC record. While the account is still in the email service's sandbox, only recipients verified there SHALL receive mail; after production access is granted, any recipient SHALL.

#### Scenario: Code delivered to a verified recipient

WHEN a user registers with an email address that is verified in the sending account
THEN the verification-code email SHALL be delivered to that address.

#### Scenario: Sender authentication records

WHEN the DNS records of `curryxu.com` are inspected after deployment
THEN the DKIM CNAME records and a DMARC TXT record SHALL be present.

### Requirement: Safe rollout with automatic rollback

A new version SHALL replace the running version only after the new tasks pass the health check. If the new tasks fail to become healthy, the deployment SHALL roll back to the previous version automatically, and the previous version SHALL keep serving throughout.

#### Scenario: Broken release

WHEN a release whose tasks never become healthy is deployed
THEN the service SHALL return to the previous task definition without downtime, and the deployment SHALL be reported as failed.

### Requirement: Single running task

Outside of a deployment, exactly one backend task SHALL be running, so that scheduled jobs such as the nightly batch run once.

#### Scenario: Steady state

WHEN no deployment is in progress
THEN the service SHALL have exactly one running task.

### Requirement: Operational safeguards

Application logs SHALL be retained for 14 days. The database SHALL have automated backups for 7 days and deletion protection enabled. A monthly cost budget alert SHALL be configured to notify the account owner by email.

#### Scenario: Log retention

WHEN the log group's retention is inspected
THEN it SHALL be 14 days.

#### Scenario: Database protection

WHEN the database instance's settings are inspected
THEN backups SHALL be retained for 7 days and deletion protection SHALL be enabled.

#### Scenario: Budget alert

WHEN forecast monthly spend crosses the configured threshold
THEN the account owner SHALL be notified by email.
