-- task-undo：记录一次对话里对任务做的整批改动，支持「撤销刚才的修改」整批回退。
-- 只新增表，不改旧表；可以重复执行。操作记录随批次级联删除。
BEGIN;

CREATE TABLE IF NOT EXISTS task_undo_batches (
  id                bigserial PRIMARY KEY,
  user_id           bigint NOT NULL,
  batch_key         varchar(64) NOT NULL,
  source_message_id bigint,
  undone_at         timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_task_undo_batches_user_key
  ON task_undo_batches (user_id, batch_key);
CREATE INDEX IF NOT EXISTS idx_task_undo_batches_user_latest
  ON task_undo_batches (user_id, undone_at, id);

CREATE TABLE IF NOT EXISTS task_undo_operations (
  id           bigserial PRIMARY KEY,
  batch_id     bigint NOT NULL REFERENCES task_undo_batches (id) ON DELETE CASCADE,
  kind         varchar(16) NOT NULL,
  task_id      bigint NOT NULL,
  before_state jsonb,
  after_state  jsonb,
  payload      jsonb,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_task_undo_operations_batch
  ON task_undo_operations (batch_id);

COMMIT;
