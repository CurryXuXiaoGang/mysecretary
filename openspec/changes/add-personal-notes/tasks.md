## 1. 地基

- [x] 1.1 MCP 客户端（SSE 和 HTTP、超时、上限、不跟跳转、两类错误）；验证 `mcp-client.spec.ts`
- [x] 1.2 填密钥的账号连接和接口、详情里的 keyGuide；验证 `plugin-connection.key.http.spec.ts`

## 2. 两个插件

- [ ] 2.1 共用的笔记插件（四项能力、插件页、出错处理、长度上限、测试账户前缀）；验证用假适配器的单元测试
- [ ] 2.2 有道适配器（工具匹配、返回解析、记工具列表日志）；验证用假 MCP 服务器的测试
- [ ] 2.3 印象适配器（记、搜、最近、读、核对，错误码）；验证用假 HTTP 服务器的测试
- [ ] 2.4 登记、名单配置、统计取值、多个笔记插件的规则、飞书能力说明；验证相关单元测试和 `config.example.yaml`

## 3. 两端

- [ ] 3.1 网页详情页的填密钥区块；对照 `mockups/plugin-detail-web.html` 编号 1 到 4；验证网页测试
- [ ] 3.2 手机详情页的填密钥区块；对照 `mockups/plugin-detail.html` 编号 1 到 4；验证 Flutter 测试

## 4. 收尾

- [ ] 4.1 真模型评测脚本（多个笔记插件时记到哪），假模型跑通
- [ ] 4.2 网页和手机各实际走一遍（假的对方服务）
- [ ] 4.3 最后一次 rebase 后更新 prd.md、arch.md、README、docs/、deploy/README.md
