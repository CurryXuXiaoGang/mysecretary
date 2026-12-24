CREATE TABLE IF NOT EXISTS user_plugins (
  id varchar(10) PRIMARY KEY,
  user_id bigint NOT NULL,
  package jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS user_plugins_user_id_idx ON user_plugins (user_id);

CREATE TABLE IF NOT EXISTS plugin_records (
  id bigserial PRIMARY KEY,
  user_id bigint NOT NULL,
  plugin_id varchar(40) NOT NULL,
  day date NOT NULL,
  data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS plugin_records_user_plugin_day_idx ON plugin_records (user_id, plugin_id, day DESC, id DESC);

CREATE TABLE IF NOT EXISTS plugin_daily_content (
  user_id bigint NOT NULL,
  plugin_id varchar(40) NOT NULL,
  day date NOT NULL,
  body text NOT NULL,
  settings_hash varchar(64) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, plugin_id, day)
);
