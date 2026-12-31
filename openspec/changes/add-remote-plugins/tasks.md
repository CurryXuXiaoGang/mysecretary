## 1. 地址检查
- [ ] 1.1 `remote/safe-fetch.ts`：地址、解析、固定连接、不跳转、超时、大小。验证：`safe-fetch.spec.ts`
## 2. 插件包
- [ ] 2.1 `remote/contracts.ts`、`remote/remote-package.ts`：检查、功能快照和比较、审核材料。验证：单元测试
## 3. 执行器
- [ ] 3.1 `remote/delegate.ts`：隔离模型、轮次和只读限制、参数过滤、变化停用。验证：用恶意返回、恶意说明、照做的假模型测
- [ ] 3.2 `remote/remote.provider.ts`：能力、卡片、页面、重新确认。验证：单元测试
- [ ] 3.3 聊天桥和运行时把当前这句话交给插件方。验证：经 `LlmService.streamChat` 的测试，任务没有变化、秘书模型收不到对方文字
## 4. 存储和接口
- [ ] 4.1 实体、迁移、服务、接口、名单、目录、注销清理、统计编号归类。验证：HTTP 测试和迁移重复执行测试
## 5. 接上另外两个任务（它们推上来后）
- [ ] 5.1 rebase，换成真的 MCP 客户端（请求函数传 `safeFetch`）和「填密钥」。验证：对 6.1 的例子跑通
- [ ] 5.2 登记 `remote` 插件包种类。验证：单元测试
## 6. 开发者说明
- [ ] 6.1 `docs/remote-plugins.md` 和 `examples/remote-plugin/`。验证：例子能起来，能被客户端列出并调用
## 7. 网页
- [ ] 7.1 页面、入口、文案。验证：对照 `mockups/remote-new.html` 的 1–7，测试加浏览器实走（电脑和手机宽度）
## 8. 手机
- [ ] 8.1 同样的页面和入口。验证：对照同一原型的 1–7，widget 测试加模拟器实走
## 9. 收尾
- [ ] 9.1 真模型评测脚本（假模型跑通）
- [ ] 9.2 `openspec/prd.md`、`arch.md`、README、docs/、deploy/README.md。验证：人工核对
