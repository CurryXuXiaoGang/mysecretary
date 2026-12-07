-- email-password-login：邮箱 + 密码登录
-- 只放宽和新增，不删除任何旧列或旧数据；回滚时旧代码忽略新列即可。
-- production 的 synchronize 是关闭的，需要手工执行；开发环境由 TypeORM 自动同步。

BEGIN;

ALTER TABLE users ALTER COLUMN wechat_unionid DROP NOT NULL;
ALTER TABLE users ALTER COLUMN wechat_openid  DROP NOT NULL;

ALTER TABLE users
  ADD COLUMN email varchar(254) UNIQUE,
  ADD COLUMN password_hash varchar(255),
  ADD COLUMN password_updated_at timestamptz,
  ADD COLUMN failed_login_count smallint NOT NULL DEFAULT 0,
  ADD COLUMN locked_until timestamptz;

CREATE TABLE auth_verification_codes (
  id          bigserial PRIMARY KEY,
  email       varchar(254) NOT NULL,
  purpose     varchar(20)  NOT NULL,
  code_hash   varchar(64)  NOT NULL,
  expires_at  timestamptz  NOT NULL,
  attempts    smallint     NOT NULL DEFAULT 0,
  consumed_at timestamptz,
  created_at  timestamptz  NOT NULL DEFAULT now()
);

CREATE INDEX idx_auth_codes_email_purpose_created
  ON auth_verification_codes (email, purpose, created_at);

COMMIT;
