-- feishu-own-app：各人用自己的飞书应用连接。只建表、加列，可重复执行。

ALTER TABLE plugin_connections ADD COLUMN IF NOT EXISTS app_id varchar(64);
ALTER TABLE plugin_connections ADD COLUMN IF NOT EXISTS app_secret_enc text;

-- 进行中（或刚失败）的两步连接，连上就删；超过 7 天的由夜里的任务删
CREATE TABLE IF NOT EXISTS plugin_app_flows (
  user_id            bigint      NOT NULL,
  plugin_id          varchar(40) NOT NULL,
  run_id             uuid        NOT NULL DEFAULT gen_random_uuid(),
  phase              varchar(16) NOT NULL,
  reason             varchar(16),
  notice             varchar(16),
  total_steps        smallint    NOT NULL,
  app_id             varchar(64),
  app_secret_enc     text,
  device_code_enc    text,
  link               text,
  link_expires_at    timestamptz,
  interval_seconds   integer     NOT NULL DEFAULT 5,
  next_poll_at       timestamptz NOT NULL DEFAULT now(),
  relinks            smallint    NOT NULL DEFAULT 0,
  access_token_enc   text,
  refresh_token_enc  text,
  access_expires_at  timestamptz,
  refresh_expires_at timestamptz,
  scopes             text,
  base_token         varchar(64),
  base_url           text,
  base_requested_at  timestamptz,
  consented_at       timestamptz NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, plugin_id)
);
