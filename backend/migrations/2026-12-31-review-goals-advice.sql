-- 复盘：目标没做到的原因，和按月存着的秘书建议。可重复执行。
BEGIN;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS outcome_note varchar(200);
CREATE TABLE IF NOT EXISTS review_advices (
  user_id bigint NOT NULL,
  month varchar(7) NOT NULL,
  body text,
  data_hash varchar(64),
  written_at timestamptz,
  claimed_at timestamptz,
  PRIMARY KEY (user_id, month)
);
COMMIT;
