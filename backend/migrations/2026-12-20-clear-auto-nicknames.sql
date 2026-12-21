-- 清掉系统自动取的昵称（邮箱 @ 前面的部分，最多 64 个字符）。
-- 2026-12-20 之前注册的账号昵称都是这样来的，用户从没自己选过，不能当作名字发给模型。
-- 只清「等于自己邮箱前缀」的行：用户改过的昵称、邮箱为空的旧微信账号、已注销账号都不动。
-- 可以重复执行；新代码上线后再跑一次，用来清掉发布窗口里旧版后端新写入的前缀。
BEGIN;

UPDATE users
   SET nickname = NULL
 WHERE email IS NOT NULL
   AND nickname = left(split_part(email, '@', 1), 64);

COMMIT;
