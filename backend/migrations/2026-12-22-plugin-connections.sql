-- plugin-connections: account connections, oauth states, and Feishu notes targets.
-- Idempotent: safe to run twice.

CREATE TABLE IF NOT EXISTS plugin_connections (
  user_id            bigint       NOT NULL,
  plugin_id          varchar(40)  NOT NULL,
  status             varchar(16)  NOT NULL,
  access_token_enc   text,
  refresh_token_enc  text,
  access_expires_at  timestamptz,
  refresh_expires_at timestamptz,
  scopes             text,
  consented_at       timestamptz  NOT NULL,
  created_at         timestamptz  NOT NULL DEFAULT now(),
  updated_at         timestamptz  NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, plugin_id),
  CONSTRAINT chk_plugin_connections_status
    CHECK (status IN ('connected', 'needs_reauth'))
);

CREATE TABLE IF NOT EXISTS plugin_oauth_states (
  state          varchar(64)  PRIMARY KEY,
  user_id        bigint       NOT NULL,
  plugin_id      varchar(40)  NOT NULL,
  code_verifier  varchar(128) NOT NULL,
  consented_at   timestamptz  NOT NULL,
  expires_at     timestamptz  NOT NULL,
  created_at     timestamptz  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_plugin_oauth_states_user_id
  ON plugin_oauth_states (user_id);

CREATE TABLE IF NOT EXISTS plugin_feishu_notes_targets (
  user_id    bigint       PRIMARY KEY,
  app_token  varchar(64)  NOT NULL,
  table_id   varchar(64)  NOT NULL,
  table_url  text         NOT NULL,
  created_at timestamptz  NOT NULL DEFAULT now(),
  updated_at timestamptz  NOT NULL DEFAULT now()
);
