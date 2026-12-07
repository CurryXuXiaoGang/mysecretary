## Purpose

Specifies how the deployment scripts behave so that a single operator can create, update, inspect and remove the AWS deployment safely: every script can be re-run, one-time steps run only once, and destructive actions are protected.

## ADDED Requirements

### Requirement: Prerequisite checks before any change

Before creating or modifying anything, the deployment script SHALL verify that the AWS CLI is version 2 or newer, that the Docker daemon is running, that AWS credentials are valid for the expected account, and that the target region is `ap-southeast-1`. If a check fails it SHALL exit non-zero with a message that says what to fix and SHALL NOT have changed any AWS resource.

#### Scenario: Docker not running

WHEN the operator runs the deployment script while the Docker daemon is stopped
THEN the script SHALL exit non-zero, tell the operator to start Docker, and make no change in AWS.

#### Scenario: Old AWS CLI

WHEN the AWS CLI on the machine is version 1
THEN the script SHALL exit non-zero and tell the operator to install version 2.

### Requirement: Re-runnable infrastructure deployment

Running the infrastructure deployment repeatedly SHALL converge to the same result. When everything already matches the templates it SHALL change nothing and exit with status 0. When an earlier run failed part-way, the next run SHALL create only what is missing. A stack left in a failed-creation state SHALL be detected and cleaned up before it is created again.

#### Scenario: Second run with no changes

WHEN the infrastructure deployment is run twice in a row with no edits in between
THEN the second run SHALL report that there is nothing to change and SHALL exit with status 0.

#### Scenario: Recovery after a failed first run

WHEN the first deployment fails and leaves a stack in a rolled-back creation state
THEN the next run SHALL remove that stack, create it again, and complete successfully if the cause was fixed.

### Requirement: Release of a new application version

The release step SHALL build a `linux/arm64` image tagged with the current git commit, push it to the registry unless an image with that tag already exists, deploy it to the service, wait until the service is stable, and exit non-zero if the rollout fails or rolls back. When the working tree has uncommitted changes the tag SHALL say so, so that such an image can never be mistaken for a clean commit.

#### Scenario: Release unchanged commit

WHEN the release step is run twice for the same commit
THEN the image SHALL be pushed only once and the second run SHALL finish without replacing any task.

#### Scenario: Failed rollout

WHEN the new version cannot pass its health check
THEN the script SHALL exit non-zero, report that the service was rolled back, and the previous version SHALL still be serving.

#### Scenario: Dirty working tree

WHEN the release step is run with uncommitted changes
THEN the image tag SHALL include a dirty marker.

### Requirement: One-time steps run only once

The step that requests production email-sending access and the step that initializes the database SHALL each have a check that makes re-running safe. A pending, granted or denied email-access request SHALL NOT be submitted again, and its current status SHALL be printed. The database SHALL be initialized only when the application's tables do not exist yet.

#### Scenario: Email access already requested

WHEN the deployment script runs and a production-access request is already pending
THEN no new request SHALL be submitted and the script SHALL print that the request is pending.

#### Scenario: Request submitted with the right details

WHEN the production-access request is submitted for the first time
THEN it SHALL be a transactional-mail request that names `https://github.com/CurryXuXiaoGang` as the website and describes the use case as single-purpose verification-code emails sent only on a user's own request.

#### Scenario: Database already initialized

WHEN the database initialization step is run against a database that already has the application's tables
THEN it SHALL change nothing and SHALL say that initialization was skipped.

### Requirement: Secrets are supplied from outside the repository

The operator's own secrets (such as the model provider API key) SHALL be read from a local file that is excluded from git. The script SHALL refuse to run if that file is tracked by git or if it is missing required entries, and SHALL upload a secret value only when it differs from what is stored.

#### Scenario: Secrets file is tracked

WHEN the secrets file is tracked by git
THEN the script SHALL exit non-zero without uploading anything.

#### Scenario: Missing entry

WHEN the secrets file lacks the model provider API key
THEN the script SHALL exit non-zero and name the missing entry.

### Requirement: Administration tools

The scripts SHALL include a tool that lists registered users and a tool that runs a given SQL file against the production database. Both SHALL work without the operator's machine having network access to the database, and both SHALL print their results locally. The user listing SHALL show each account's email, status and creation time, and SHALL NOT show password hashes.

#### Scenario: List users

WHEN the operator runs the user-listing tool
THEN it SHALL print one line per registered user with email, status and creation time, and no password hashes.

#### Scenario: Run an SQL file

WHEN the operator runs the SQL tool with a file
THEN the statements SHALL be executed against the production database and the output or error SHALL be printed locally.

### Requirement: Protected teardown

The teardown script SHALL require the operator to type the project name to confirm. It SHALL take a final snapshot of the database before deleting it, SHALL remove only resources created by these scripts, and SHALL leave the registered domain and its hosted zone untouched.

#### Scenario: Confirmation not given

WHEN the operator runs the teardown script and does not type the project name
THEN nothing SHALL be deleted.

#### Scenario: Confirmed teardown

WHEN the operator confirms
THEN a final database snapshot SHALL exist before the database is removed, and `curryxu.com` and its hosted zone SHALL still exist afterwards.

### Requirement: Clear result summary

At the end of a successful run the scripts SHALL print the public URL, the status of each stack, the email-access request status, and the next manual step if one remains.

#### Scenario: Successful run

WHEN a deployment completes
THEN the output SHALL include the URL `https://mysecretary.curryxu.com` and the current email-access request status.
