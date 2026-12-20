-- plugins: 插件安装记录、每日AI新闻生成记录，以及聊天消息上的插件卡片列。可以重复执行。

CREATE TABLE IF NOT EXISTS plugin_installations (
  user_id      bigint      NOT NULL,
  plugin_id    varchar(40) NOT NULL,
  installed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, plugin_id)
);

CREATE TABLE IF NOT EXISTS plugin_ai_news_digests (
  user_id       bigint      PRIMARY KEY,
  digest_date   date        NOT NULL,
  status        varchar(16) NOT NULL,
  items         jsonb,
  output_tokens int,
  generated_at  timestamptz,
  claimed_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_plugin_ai_news_digests_status
    CHECK (status IN ('generating', 'ready', 'failed'))
);

ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS plugin_cards jsonb;
