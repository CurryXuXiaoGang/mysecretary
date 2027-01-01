-- 有道云笔记：用户选的「记到哪个文件夹」，存在账号连接那一行上（断开、卸载、注销时一起删）。可重复执行。
ALTER TABLE plugin_connections ADD COLUMN IF NOT EXISTS folder_id varchar(100);
ALTER TABLE plugin_connections ADD COLUMN IF NOT EXISTS folder_name text;
