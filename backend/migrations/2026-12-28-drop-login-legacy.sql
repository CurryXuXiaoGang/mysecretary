-- 账号已移到登录服务（2026-12-26 切换并验证），删掉秘书库里的旧身份数据。可重复执行，删掉的数据只能从数据库快照找回。
BEGIN;
ALTER TABLE users
  DROP COLUMN IF EXISTS email,
  DROP COLUMN IF EXISTS password_hash,
  DROP COLUMN IF EXISTS password_updated_at,
  DROP COLUMN IF EXISTS failed_login_count,
  DROP COLUMN IF EXISTS locked_until,
  DROP COLUMN IF EXISTS wechat_unionid,
  DROP COLUMN IF EXISTS wechat_openid,
  DROP COLUMN IF EXISTS terms_version,
  DROP COLUMN IF EXISTS terms_agreed_at;
-- 编号取自访问令牌，不再由数据库分配
ALTER TABLE users ALTER COLUMN id DROP DEFAULT;
DROP SEQUENCE IF EXISTS users_id_seq;
DROP TABLE IF EXISTS auth_verification_codes;
DROP TABLE IF EXISTS legal_documents;
COMMIT;
