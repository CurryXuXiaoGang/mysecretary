-- plugin-daily-pool: 记下用户自己写好的内容出到第几轮、这一轮的第几个，下次接着往后出。
-- 幂等：ADD COLUMN IF NOT EXISTS，可以重复执行；原有的行两列为空。

ALTER TABLE plugin_daily_content ADD COLUMN IF NOT EXISTS pool_pos   integer NULL;
ALTER TABLE plugin_daily_content ADD COLUMN IF NOT EXISTS pool_round integer NULL;
