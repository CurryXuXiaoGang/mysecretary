-- 复盘归类：按事情名字的摘要存分类，不另存标题；claims 是「正在归类」的占位
CREATE TABLE IF NOT EXISTS review_labels (
  user_id bigint NOT NULL,
  title_hash varchar(64) NOT NULL,
  major varchar(20) NOT NULL, -- 自带大类的键，或长出来、用户自己写的名字
  sub varchar(20),
  by_user boolean NOT NULL DEFAULT false,
  grown boolean NOT NULL DEFAULT false,
  asked_goal_ids jsonb NOT NULL DEFAULT '[]',
  goal_ids jsonb NOT NULL DEFAULT '[]',
  rejected_goal_ids jsonb NOT NULL DEFAULT '[]',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, title_hash)
);

CREATE TABLE IF NOT EXISTS review_label_claims (
  user_id bigint PRIMARY KEY,
  claimed_at timestamptz NOT NULL
);
