-- 使用统计：原始事件（180 天）、按天汇总、每个账号的开关。可重复执行。
-- usage_events 里没有用户编号，subject 是带密钥的摘要（见 backend/src/analytics/analytics.service.ts）
BEGIN;

CREATE TABLE IF NOT EXISTS usage_events (
  event_id uuid PRIMARY KEY,
  subject varchar(64) NOT NULL,
  name varchar(40) NOT NULL,
  occurred_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  platform varchar(10),
  app_version varchar(32),
  language varchar(5),
  session_id uuid,
  seq integer,
  props jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS usage_events_subject_occurred_idx ON usage_events (subject, occurred_at);
CREATE INDEX IF NOT EXISTS usage_events_occurred_idx ON usage_events (occurred_at);

CREATE TABLE IF NOT EXISTS usage_daily (
  day date NOT NULL,
  name varchar(40) NOT NULL,
  platform varchar(10) NOT NULL,
  events integer NOT NULL,
  users integer NOT NULL,
  PRIMARY KEY (day, name, platform)
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS usage_stats boolean NOT NULL DEFAULT true;

COMMIT;
