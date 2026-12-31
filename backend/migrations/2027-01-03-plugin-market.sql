-- 插件市场（add-plugin-market）：只加表，可重复执行
CREATE TABLE IF NOT EXISTS market_plugins (
  id varchar(10) PRIMARY KEY,
  author_id bigint,
  source_id varchar(40) NOT NULL,
  kind varchar(16) NOT NULL,
  state varchar(10) NOT NULL DEFAULT 'new',
  package jsonb,
  author_name varchar(40),
  name varchar(80) NOT NULL,
  icon jsonb NOT NULL,
  published_at timestamptz,
  block_reason varchar(200),
  pending_package jsonb,
  pending_author_name varchar(40),
  pending_rev int NOT NULL DEFAULT 0,
  submitted_at timestamptz,
  reject_reason varchar(200),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS market_plugins_author_source_idx ON market_plugins (author_id, source_id);

CREATE TABLE IF NOT EXISTS market_reports (
  user_id bigint NOT NULL,
  market_id varchar(10) NOT NULL,
  text varchar(200) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, market_id)
);
