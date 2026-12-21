## 1. 机械取证（脚本，不靠记忆）

- [x] 1.1 用脚本从 `frontend/lib/theme/app_theme.dart` 提取令牌，生成 Markdown 表：22 个颜色角色的浅色、深色值，`alipayBlue`，`AppText` 8 档，`AppRadius` 4 档；验证：表里颜色角色数为 22、字号档数为 8、圆角档数为 4，随机抽 5 行与源文件逐字比对一致
- [x] 1.2 用脚本列出路由（`frontend/lib/main.dart`）、后端模块目录（`backend/src`）、前端 `lib` 分层、`@Public()` 的全部使用处、`backend/migrations/` 文件、36 份规格的 Purpose；验证：路由数为 14（合并 #58 后重核为 18），规格数为 36，`@Public()` 清单与 `auth/session-guard` 规格里列的公开路由逐条比对，有出入的记入 design.md「与旧文档的差异」
- [x] 1.3 逐条回代码核对 `config.yaml` 约定段列出的架构红线（`/api` 前缀与 `/health` 例外、默认全部要登录、按用户查询带 `user_id`、毫点整数与条件更新恰好一次、不用 Redis、生产库不自动改表、密钥不进仓库）；验证：每条红线记下一个代码出处（文件和行号），出处找不到的那条不写进 arch.md

## 2. 只读取证（子代理，三路并行）

- [x] 2.1 prd 一路：读 36 份规格的 Purpose 和关键 Requirement、README、`config.yaml` 的 context，产出能力地图草稿、核心原则、明确不做清单；验证：每条结论带规格路径或代码出处，核心原则每一条我自己抽查对应代码
- [x] 2.2 design 一路：读 `app_theme.dart` 的 `AppTheme._build`、各页面文件、`message_bubble.dart`、两份 ARB，产出设计原则、14 条路由的用途、聊天界面约定、双语文案约定；验证：每条带文件和行号；页面用途与页面文件里实际的标题和入口一致
- [x] 2.3 arch 一路：读后端各模块入口、`app.module.ts`、`deploy/` 和归档变更的 `design.md`，产出模块边界、关键决策与理由、部署拓扑摘要；验证：每条理由带规格、归档变更或代码注释的出处（design.md D5），没有出处的只留事实

## 3. 写 prd.md

- [x] 3.1 按 design.md D2 的大纲写 `openspec/prd.md`；验证：6 节齐全；能力地图覆盖全部 14 个领域；文中没有规格里已规定的具体数字（用 grep 查「点」「次/分钟」「小时」「天」等数字加单位的写法，逐处确认是链接说明而不是抄的数值）；全部规格链接指向的路径都存在（用脚本检查）；行数不超过 250
- [x] 3.2 对照 `add-profile-names` 和 `improve-implied-completion` 两个在飞变更，prd.md 里涉及它们的地方只写到能力级别；验证：prd.md 里没有提到这两个变更尚未合进主规格的 Requirement 细节

## 4. 写 design.md（基线）

- [x] 4.1 按 D3 的大纲写 `openspec/design.md`，令牌表用 1.1 的脚本输出直接放入；验证：用脚本回读 design.md 的令牌表，与 `app_theme.dart` 逐项比对，零差异
- [x] 4.2 页面清单写满 14 条路由，每条说明用途和从哪里进入；验证：路由数与 `main.dart` 一致（写完时 14 条，合并 #58 后补成 18 条），路径字符串逐条相同；`user/appearance`、`user/language` 两份规格里「见设计文档」所指的内容（深色规则、语言入口）都能在 design.md 里找到
- [x] 4.3 检查篇幅和不抄规格数字；验证：行数不超过 250，且没有重复规格里已规定的数值

## 5. 写 arch.md

- [x] 5.1 按 D4 的大纲写 `openspec/arch.md`，红线只写 1.3 里有出处的；验证：每条红线在文末有出处（文件和行号），条数与 1.3 通过核对的条数一致
- [x] 5.2 关键决策与理由按 D5 只写有出处的理由；验证：每条理由旁都有规格、归档变更或代码注释的出处，抽查 3 条打开出处确认原文确实这样写
- [x] 5.3 总览图沿用 README 的 mermaid 并重新核对节点（ALB、Fargate、RDS、DeepSeek/Claude、Tavily、SES、支付宝）；验证：图里每个节点在代码或 `deploy/cfn/` 里能找到对应；`docs/architecture.md` 的内容没有被整段复制，行数不超过 250

## 6. 联动改动

- [x] 6.1 按 D6 改 `openspec/config.yaml`：重写 context 的文档分工段、删掉界面段的具体色值和尺寸数字并指向 design.md、给 `rules.proposal` 加一条基线同步规则；验证：用 Python 的 yaml 解析成功，`grep` 确认 `#4F6AF0`、`#F7F8F8`、`#0F1011`、`#8296F7` 不再出现在 config.yaml，`openspec instructions proposal --change add-project-baseline --json` 的 rules 里能看到新增的那一条
- [x] 6.2 按 D7 在 `docs/architecture.md`、`docs/agent-architecture.md` 开头各加一行指引，在 `README.md` 文档表加一行；验证：`git diff --stat` 显示这三个文件各只多出 1–2 行，没有别的改动，README 里新增的链接路径存在

## 7. 校验与核对表

- [x] 7.1 在本变更的 `design.md` 末尾追加「逐节核对表」（结论 → 出处）和「未核实 / 省略」；验证：三份基线里每一节至少对应核对表中的一行，核实不了而省略的内容都列在「未核实 / 省略」
- [x] 7.2 运行 `openspec validate add-project-baseline --strict` 和 `openspec validate --all`；验证：两条命令都通过，且根目录多出三个 md 文件没有引起报错
- [x] 7.3 检查在飞变更的状态：`add-profile-names`、`improve-implied-completion`、`add-plugin-framework` 如果在本变更归档前已经归档，重新核对 prd.md 能力地图和 `user/profile-settings` 相关的描述，并把 `plugin` 一行、design.md 第 5 节开头的「规格还在进行中的变更」说明改成普通规格引用；验证：核对结果写在 PR 描述里（需要改就改，不需要就写「已核对，无需改动」）

## 8. 同步上游 main（写基线期间合入的 #58 插件框架）

- [x] 8.1 把分支快进到最新的 `origin/main`（先 stash 本地改动、快进、再还原）；验证：没有冲突，`git log -1` 是 #58 的提交，`git status` 里只有本变更的改动
- [x] 8.2 按 #58 补 prd.md（插件定位、`plugin` 能力行、插件计费、不做项）、design.md（4 条新路由、插件界面约定）、arch.md（`plugins` 模块、S3 依赖、总览图、插件红线）；验证：design 脚本回读 18 条路由与 `main.dart` 一致、令牌零差异，prd 链接脚本主规格全覆盖且 `plugin` 行的 4 份规格路径存在，arch 的模块依赖与各 `*.module.ts` 一致
- [x] 8.3 合并后重新核对第 1 组的机械事实；验证：`@Public()` 仍是 11 处并与白名单一致，两份 ARB 键数相等（355），引用到的文件都存在，按 id 查询重新扫描后发现聊天历史翻页的锚点已带 `user_id`，红线里的例外由两处改成一处

## 9. 提交

- [ ] 9.1 在这个分支上提交，开 PR，等 CI 全绿后停下，由用户合并，不执行合并命令；验证：PR 页面的检查全部通过，PR 描述里列出三份基线的行数、核对表位置和 7.3 的结论
