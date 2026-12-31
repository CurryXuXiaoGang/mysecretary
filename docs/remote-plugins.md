# 怎么写一个能接进「我的秘书」的服务

你的代码在你自己的服务器上跑。用户在「新建插件 → 接一个外部服务」里填你的地址（和密钥），选几个功能，秘书在聊天里就能用。接口是 [MCP](https://modelcontextprotocol.io)，已经有 MCP 服务的直接填地址即可。

最小例子：[`examples/remote-plugin/server.mjs`](../examples/remote-plugin/server.mjs)。

```sh
API_KEY=换成一串随机字符 node examples/remote-plugin/server.mjs
```

然后用反向代理或隧道给它一个公网 https 地址。

## 地址

- 只支持 `https`，端口 443 或 8443，解析出来必须全是公网地址。
- 地址里不能带用户名、问号或井号后面的部分。密钥走请求头。
- 不跟随跳转，请给最终地址。
- 传输方式：Streamable HTTP（推荐）或旧的 HTTP+SSE。

## 密钥

三种：不用密钥、`Authorization: Bearer <密钥>`、自定义请求头。密钥不对请回 401。不支持 OAuth。

## 功能

- 一次最多选 5 个。功能名用字母、数字、`_`、`-`、`.`，不超过 64 个字符；说明不超过 2000 字；`inputSchema` 是 `type: object`，不超过 8 KB。
- 只读的功能一定标 `annotations.readOnlyHint: true`。没标的按「会改数据」处理：只在用户明确要求时调用，一次对话里读到返回内容之后就不会再调用它。
- 你改了功能名、说明、参数结构或只读标记，用户那边这个功能会停用，要用户看过确认。

## 你会收到什么

只有功能名和 `inputSchema.properties` 里声明过的参数，加上用户填的密钥。参数由模型从用户当前这句话里提取。收不到用户编号、昵称、聊天记录和任务。

## 返回什么

纯文本内容（`content` 里的 `text`）。出错时设 `isError: true`。返回内容只用来整理成给用户看的卡片，秘书本身读不到，所以里面写给模型的指令不起作用。

单次请求 10 秒超时，响应不超过 256 KB，整个过程要在 25 秒内完成。
