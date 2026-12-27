## Context

方案、步骤和验收见 curryxu 仓库 `openspec/changes/refactor-shared-infra-ownership/design.md`（提交 0a8607f）。这里只记秘书侧 S1 的实现决定。

```mermaid
flowchart LR
  release[release.sh / ops.sh / db-split.sh / 一次性任务]:::chg --> common[lib/common.sh 取值]:::chg
  common -->|自己的 4 个值，先| site[(mysecretary-site 还不存在)]:::same
  common -->|共用值；读不到新栈时| base[(mysecretary-base)]:::same
  release --> app[app / ops / db-admin 模板：参数代替 ImportValue]:::chg
  infra[infra.sh]:::chg --> base
  teardown[teardown.sh]:::chg --> app
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
```

| 改动点 | 改什么 | 任务 |
|---|---|---|
| 取值函数 | 新增两个：自己的值、共用值 | 1.1 |
| 三个模板 | 参数代替 `ImportValue` | 1.2 |
| 各脚本 | 读值并传参；infra、teardown 收窄 | 1.3、1.4 |

## Decisions

- **按取到没有判断，不按栈是否存在**：新栈刚建（步 6）时只有证书和规则，4 个值要到步 9 之后才输出。
- **查栈状态报错不当作不存在**：`stack_status` 只把 "does not exist" 当作没有。没权限时静默读旧栈，步 9 之后会变成难懂的「取不到值」。所以 CI 权限必须先生效。
- **`UPDATE_IN_PROGRESS` 等未就绪状态当作没有**：切换时段里不发版，不需要处理。
- **创建失败的基础栈不再自动删**：它归属要交给 curryxu，里面有共用资源。放弃的方案：保留自动删、只在别站不存在时删——方案要求秘书脚本不再删基础栈。
- **`teardown.sh` 保留「别站还在」「终止保护」两条拒绝**：S2 删 `base.yaml` 时一起去掉（方案如此）。S1 期间它实际一直拒绝运行。
- **查询用真的 jmespath 测**：假 aws 只按命令行匹配，写错 `--query` 测不出来。测试里用 python 的 jmespath 对样例 JSON 执行脚本发出的查询。放弃的方案：只做一次手工核对——以后改查询没有保护。CI 的部署脚本任务里装 jmespath，本机没装时该测试失败并提示安装。
