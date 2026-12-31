CREATE TABLE IF NOT EXISTS remote_plugins (
  id varchar(10) PRIMARY KEY,
  user_id bigint NOT NULL,
  package jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS remote_plugins_user_id_idx ON remote_plugins (user_id);

CREATE TABLE IF NOT EXISTS remote_plugin_disabled (
  user_id bigint NOT NULL,
  plugin_id varchar(40) NOT NULL,
  tool varchar(64) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, plugin_id, tool)
);
