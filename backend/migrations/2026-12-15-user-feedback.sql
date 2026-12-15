-- 用户反馈：先存进这张表，再由后端的定时任务同步调用分诊 Lambda，开成 GitHub Issue。可以重复执行。
-- status：pending 待同步、syncing 同步中、created 已同步、failed 放弃（从提交起超过 24 小时仍没成功）
CREATE TABLE IF NOT EXISTS user_feedback (
  id bigserial PRIMARY KEY,
  user_id bigint NOT NULL,
  category varchar(16) NOT NULL DEFAULT 'bug',
  content text NOT NULL,
  platform varchar(16),
  app_version varchar(32),
  status varchar(16) NOT NULL DEFAULT 'pending',
  attempts smallint NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  issue_number integer,
  issue_url varchar(255),
  synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_user_feedback_category CHECK (category IN ('bug', 'idea', 'other')),
  CONSTRAINT chk_user_feedback_content CHECK (char_length(content) BETWEEN 1 AND 2000),
  CONSTRAINT chk_user_feedback_status CHECK (status IN ('pending', 'syncing', 'created', 'failed'))
);

CREATE INDEX IF NOT EXISTS idx_user_feedback_user_created ON user_feedback (user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_user_feedback_sync ON user_feedback (status, next_attempt_at);
