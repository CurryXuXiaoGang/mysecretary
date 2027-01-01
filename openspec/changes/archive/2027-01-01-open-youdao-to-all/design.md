## Context

`NotesProvider.isAvailableTo` 只比对用户编号。另外三个名单（`plugin_market`、`user_plugins`、`remote_plugins`）都认 `"*"`。

## Decisions

- 只在 `isAvailableTo` 加一处 `"*"` 判断。密钥、选的文件夹本来就按账户存在 `plugin_connections` 那一行上，不用改。
- 不抽公共的名单函数：四处各一行，抽出来要动三个不相关的服务。

## Risks / Trade-offs

- 开放后用的人变多，日志和统计的内容不变。关闭方法和原来一样：把名单清空（已连接的人仍能断开、卸载）。
