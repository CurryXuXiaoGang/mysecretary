## MODIFIED Requirements

### Requirement: Secrets stay out of images, templates and the repository

API keys, the JWT signing secret, the database password, and the payment application private key SHALL be stored only in the platform's secret store. They SHALL NOT appear in the container image, in infrastructure templates, in template parameters, in command-line arguments, or in any file tracked by git.

#### Scenario: Image contents

WHEN the built container image is inspected
THEN it SHALL NOT contain `config.yaml` or any file with a secret value.

#### Scenario: Repository contents

WHEN the repository and the infrastructure templates are searched for the DeepSeek API key, the JWT secret, the database password and the Alipay application private key
THEN no occurrence SHALL be found.

### Requirement: Configuration is assembled at container start

The container SHALL build its `config.yaml` at start from the secret store and non-secret settings, without changing how the application loads configuration. If a required setting is missing, the container SHALL exit with an error that names the missing setting and SHALL NOT report healthy. In production billing mode the payment settings (application id, application private key, Alipay public key, seller id, notification URL) are required settings.

#### Scenario: Missing required setting

WHEN a new task starts without the model provider's API key
THEN the task SHALL exit with an error message naming that setting, and the previously running version SHALL keep serving.

#### Scenario: Missing payment setting

WHEN a new task starts in production billing mode without one of the payment settings
THEN the task SHALL exit with an error message naming that setting, without printing any secret value, and the previously running version SHALL keep serving.

### Requirement: Cloud runtime configuration

The deployed backend SHALL run with schema auto-sync disabled, production billing mode (points are granted only for payments confirmed by the payment provider), DeepSeek as the model provider, SES as the email provider, and the process time zone set to `Asia/Shanghai`.

#### Scenario: Schema is never auto-modified

WHEN the backend starts against the production database after an entity definition has changed
THEN no table or column SHALL be created, altered or dropped automatically.

#### Scenario: Top-up credits immediately

WHEN the payment provider confirms the payment of a 10 yuan order
THEN the user's balance SHALL increase by 1000 points before the confirmation is acknowledged.

#### Scenario: Unpaid orders never credit points

WHEN a registered user creates a top-up order of 10 yuan and does not pay it
THEN the user's balance SHALL be unchanged.

#### Scenario: Database timestamps match Beijing time

WHEN the backend inserts a row into a table whose timestamp column (without time zone) takes the database's `now()` as its default
THEN the stored wall-clock value SHALL be Beijing time, the same time zone as the backend process, even though the managed database's own default time zone is UTC.

#### Scenario: Scheduled jobs use Beijing time

WHEN the nightly batch job is scheduled for 02:00
THEN it SHALL run at 02:00 Asia/Shanghai, not at 02:00 UTC.
